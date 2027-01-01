import { createHash, timingSafeEqual } from "node:crypto"

import {
  d96tmToWgs84,
  parseTrailingHouseNumber,
  PhotonFallbackClient,
} from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { withOpsApiKeyGuard } from "@/lib/api-key-auth"
import {
  normalizeSlDiacritics,
  searchAddressSuggestions,
  searchStructuredHouseSuggestions,
  type AddressSuggestion,
} from "@/lib/geo-summary"
import { getTrustedClientIp } from "@/lib/rate-limit"

const WINDOW_MS = 60_000
const ANON_LIMIT = 120
const B2B_LIMIT = 600
const MAX_BUCKETS = 5000
const SUGGEST_TIMEOUT_MS = 3000
const INTERNAL_GEOCODER_TIMEOUT_MS = 1500
const PUBLIC_PHOTON_URL = "https://photon.komoot.io/api"
const PUBLIC_NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
const SLOVENIA_BBOX = "13.37,45.42,16.61,46.88"
const SLOVENIA_CENTER_LAT = 46.15
const SLOVENIA_CENTER_LON = 14.99
const rateBucket = new Map<string, number[]>()

export function resetSuggestRateLimiter(): void {
  rateBucket.clear()
}

function getClientIp(req: NextRequest): string {
  return getTrustedClientIp(req.headers)
}

function isValidB2bApiKey(rawKey: string | null): boolean {
  if (!rawKey) return false
  const trimmed = rawKey.trim()
  if (trimmed.length < 12) return false
  const configured = process.env.B2B_API_KEYS?.split(",")
    .map((k) => k.trim())
    .filter(Boolean)
  if (!configured || configured.length === 0) {
    return false
  }

  const trimmedHash = createHash("sha256").update(trimmed, "utf8").digest()

  return configured.some((candidate) => {
    const candidateHash = createHash("sha256")
      .update(candidate, "utf8")
      .digest()

    return (
      trimmedHash.length === candidateHash.length &&
      timingSafeEqual(trimmedHash, candidateHash)
    )
  })
}

function checkRateLimit(
  bucketKey: string,
  maxRequests: number
): { limited: boolean; retryAfterSec: number } {
  const now = Date.now()
  const cutoff = now - WINDOW_MS
  const recent = (rateBucket.get(bucketKey) ?? []).filter((ts) => ts > cutoff)

  if (recent.length >= maxRequests) {
    rateBucket.set(bucketKey, recent)
    const oldest = recent[0] ?? now
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + WINDOW_MS - now) / 1000)
    )

    return { limited: true, retryAfterSec }
  }

  recent.push(now)
  if (!rateBucket.has(bucketKey) && rateBucket.size >= MAX_BUCKETS) {
    const oldestKey = rateBucket.keys().next().value
    if (oldestKey !== undefined) rateBucket.delete(oldestKey)
  }
  rateBucket.set(bucketKey, recent)

  return { limited: false, retryAfterSec: 0 }
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2

  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function parseFiniteFloat(raw: string | null): number | null {
  if (!raw) return null
  const num = Number(raw)

  return Number.isFinite(num) ? num : null
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms)
      }),
    ])
  } catch {
    return fallback
  } finally {
    if (timer) clearTimeout(timer)
  }
}

interface PublicPhotonFeature {
  properties?: {
    name?: string
    street?: string
    housenumber?: string
    postcode?: string
    city?: string
    town?: string
    village?: string
    district?: string
    countrycode?: string
    type?: string
  }
  geometry?: {
    coordinates?: [number, number]
  }
}

function mapPublicPhotonFeature(
  feature: PublicPhotonFeature
): AddressSuggestion | null {
  const p = feature.properties
  const coords = feature.geometry?.coordinates
  if (!p || !coords || coords.length < 2) return null
  if (p.countrycode && p.countrycode.toUpperCase() !== "SI") return null
  const locality = p.city ?? p.town ?? p.village ?? p.district
  const streetPart =
    p.street && p.housenumber
      ? `${p.street} ${p.housenumber}`
      : (p.name ?? p.street)
  const label = [streetPart, p.postcode, locality].filter(Boolean).join(", ")
  if (!label) return null
  const hasHouse = Boolean(p.housenumber?.trim())
  const isStreet = Boolean(p.street?.trim()) || p.type === "street"

  return {
    source: "photon",
    kind: hasHouse ? "house" : isStreet ? "street" : "settlement",
    street: p.street,
    housenumber: p.housenumber,
    eid: null,
    koId: null,
    koName: null,
    parcelNumber: null,
    addressLabel: label,
    centroid: [coords[0], coords[1]],
  }
}

async function fetchPublicPhotonOnce(
  q: string,
  limit: number,
  biasLat: number | null,
  biasLon: number | null
): Promise<AddressSuggestion[]> {
  try {
    const clampedLimit = Math.min(Math.max(limit, 1), 8)
    const url = new URL(PUBLIC_PHOTON_URL)
    url.searchParams.set("q", q)
    url.searchParams.set("lang", "default")
    url.searchParams.set("limit", String(clampedLimit))
    url.searchParams.set("lat", String(biasLat ?? SLOVENIA_CENTER_LAT))
    url.searchParams.set("lon", String(biasLon ?? SLOVENIA_CENTER_LON))
    url.searchParams.set("bbox", SLOVENIA_BBOX)
    const res = await fetch(url.href, {
      signal: AbortSignal.timeout(SUGGEST_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    })
    if (!res.ok) return []
    const payload = (await res.json()) as { features?: PublicPhotonFeature[] }

    return (payload.features ?? [])
      .map(mapPublicPhotonFeature)
      .filter((item): item is AddressSuggestion => item !== null)
  } catch {
    return []
  }
}

async function fetchPublicPhoton(
  q: string,
  limit: number,
  biasLat: number | null,
  biasLon: number | null
): Promise<AddressSuggestion[]> {
  const direct = await fetchPublicPhotonOnce(q, limit, biasLat, biasLon)
  if (direct.length > 0) return direct

  const ascii = normalizeSlDiacritics(q)
  if (ascii && ascii !== q) {
    return fetchPublicPhotonOnce(ascii, limit, biasLat, biasLon)
  }

  return []
}

interface NominatimItem {
  lat?: string
  lon?: string
  name?: string
  display_name?: string
  category?: string
  type?: string
  addresstype?: string
  address?: {
    road?: string
    pedestrian?: string
    footway?: string
    house_number?: string
    postcode?: string
    city?: string
    town?: string
    village?: string
    municipality?: string
    suburb?: string
    quarter?: string
    country_code?: string
  }
}

function mapNominatimItem(item: NominatimItem): AddressSuggestion | null {
  const lat = Number(item.lat)
  const lon = Number(item.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const addr = item.address ?? {}
  if (addr.country_code && addr.country_code.toLowerCase() !== "si") {
    return null
  }

  const street = addr.road ?? addr.pedestrian ?? addr.footway ?? item.name
  const housenumber = addr.house_number
  const locality = addr.city ?? addr.town ?? addr.village ?? addr.municipality
  const streetPart =
    street && housenumber ? `${street} ${housenumber}` : (street ?? item.name)
  const label = [streetPart, addr.postcode, locality].filter(Boolean).join(", ")
  const fallbackLabel =
    label || item.display_name?.split(",").slice(0, 3).join(",").trim()
  if (!fallbackLabel) return null

  const hasHouse = Boolean(housenumber?.trim())
  const isStreet =
    Boolean(street?.trim()) ||
    item.category === "highway" ||
    item.addresstype === "road" ||
    item.addresstype === "residential"

  return {
    source: "photon",
    kind: hasHouse ? "house" : isStreet ? "street" : "settlement",
    street: street ?? null,
    housenumber: housenumber ?? null,
    eid: null,
    koId: null,
    koName: null,
    parcelNumber: null,
    addressLabel: fallbackLabel,
    centroid: [lon, lat],
  }
}

async function fetchNominatimOnce(
  q: string,
  limit: number,
  timeoutMs: number
): Promise<AddressSuggestion[]> {
  if (timeoutMs < 250) return []
  try {
    const clampedLimit = Math.min(Math.max(limit, 1), 8)
    const url = new URL(PUBLIC_NOMINATIM_URL)
    url.searchParams.set("format", "jsonv2")
    url.searchParams.set("countrycodes", "si")
    url.searchParams.set("addressdetails", "1")
    url.searchParams.set("limit", String(clampedLimit))
    url.searchParams.set("q", q)

    const res = await fetch(url.href, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json",
        "Accept-Language": "sl,en;q=0.8",
        "User-Agent": "geopodatki.si/1.0 (https://geopodatki.si)",
      },
    })
    if (!res.ok) return []
    const payload = (await res.json()) as NominatimItem[]
    if (!Array.isArray(payload)) return []

    return payload
      .map(mapNominatimItem)
      .filter((item): item is AddressSuggestion => item !== null)
  } catch {
    return []
  }
}

async function fetchNominatimFallback(
  q: string,
  limit: number
): Promise<AddressSuggestion[]> {
  const deadline = Date.now() + SUGGEST_TIMEOUT_MS
  const direct = await fetchNominatimOnce(q, limit, SUGGEST_TIMEOUT_MS)
  if (direct.length > 0) return direct

  const ascii = normalizeSlDiacritics(q)
  if (
    !/\d/.test(ascii) &&
    ascii.length >= 4 &&
    !/(ova|eva|ina|ska|ska|ulica|cesta|pot|trg)$/i.test(ascii)
  ) {
    for (const suffix of ["ova", "eva", "ska", "a"]) {
      const remaining = deadline - Date.now()
      if (remaining < 350) break
      const hits = await fetchNominatimOnce(
        `${ascii}${suffix}`,
        limit,
        remaining
      )
      if (hits.length > 0) return hits
    }
  }

  return []
}

export async function GET(req: NextRequest) {
  const apiKey = req.headers.get("x-api-key")
  const isB2b = isValidB2bApiKey(apiKey)
  const runHandler = async () => {
    const ip = getClientIp(req)
    const limit = isB2b ? B2B_LIMIT : ANON_LIMIT
    const bucketKey = isB2b ? `key:${apiKey ?? ""}` : `ip:${ip}`

    const rate = checkRateLimit(bucketKey, limit)
    if (rate.limited) {
      return NextResponse.json(
        { error: "Preveč zahtev. Poskusite znova čez nekaj sekund." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSec) },
        }
      )
    }

    const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
    const streetParam = req.nextUrl.searchParams.get("street")?.trim() ?? ""
    const settlementParam =
      req.nextUrl.searchParams.get("settlement")?.trim() ?? ""
    const postalCodeParam =
      req.nextUrl.searchParams.get("postalCode")?.trim() ?? ""
    const housenumberParam =
      req.nextUrl.searchParams.get("housenumber")?.trim() ?? ""
    const isStructuredHouseLookup = Boolean(
      housenumberParam && (streetParam || settlementParam)
    )
    if (!isStructuredHouseLookup && q.length < 2) {
      return NextResponse.json({ suggestions: [], items: [] })
    }

    const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "8")
    const maxItems = Number.isSafeInteger(limitParam)
      ? Math.min(Math.max(limitParam, 1), 20)
      : 8
    const biasLat = parseFiniteFloat(req.nextUrl.searchParams.get("lat"))
    const biasLon = parseFiniteFloat(req.nextUrl.searchParams.get("lon"))
    const maxDistKm = parseFiniteFloat(
      req.nextUrl.searchParams.get("maxDistKm")
    )

    if (isStructuredHouseLookup) {
      let structured = await withTimeout(
        searchStructuredHouseSuggestions({
          street: streetParam || null,
          settlement: settlementParam || null,
          postalCode: postalCodeParam || null,
          housenumber: housenumberParam,
          limit: maxItems,
        }),
        SUGGEST_TIMEOUT_MS,
        []
      )
      if (structured.length === 0) {
        const basePart = streetParam
          ? `${streetParam} ${housenumberParam}`
          : `${settlementParam} ${housenumberParam}`
        const locPart = [postalCodeParam, settlementParam]
          .filter(Boolean)
          .join(" ")
        const fallbackQ = [basePart, locPart].filter(Boolean).join(", ")
        if (fallbackQ) {
          structured = await withTimeout(
            searchAddressSuggestions(fallbackQ, maxItems),
            SUGGEST_TIMEOUT_MS,
            []
          )
          if (structured.length === 0) {
            structured = await withTimeout(
              fetchPublicPhoton(fallbackQ, maxItems, biasLat, biasLon),
              2000,
              []
            )
          }
          if (structured.length === 0) {
            structured = await withTimeout(
              fetchNominatimFallback(fallbackQ, maxItems),
              2000,
              []
            )
          }
        }
      }
      if (
        biasLat !== null &&
        biasLon !== null &&
        maxDistKm !== null &&
        maxDistKm > 0
      ) {
        structured = structured.filter((item) => {
          if (!item.centroid) return false
          const [rawX, rawY] = item.centroid
          const [lon, lat] =
            Math.abs(rawX) > 180 || Math.abs(rawY) > 90
              ? d96tmToWgs84(rawX, rawY)
              : [rawX, rawY]

          return haversineKm(biasLat, biasLon, lat, lon) <= maxDistKm
        })
      }
      structured = structured.slice(0, maxItems)

      return NextResponse.json({ suggestions: structured, items: structured })
    }

    const internalGeocoderUrl =
      process.env.GEOCODER_INTERNAL_URL?.trim() ||
      process.env.PHOTON_INTERNAL_URL?.trim()

    const queryInternalGeocoder = async (): Promise<AddressSuggestion[]> => {
      if (!internalGeocoderUrl) return []
      try {
        const photon = new PhotonFallbackClient({
          baseUrl: internalGeocoderUrl,
          timeoutMs: INTERNAL_GEOCODER_TIMEOUT_MS,
        })
        const hits = await withTimeout(
          photon.search(
            q,
            maxItems,
            biasLat !== null && biasLon !== null
              ? { lat: biasLat, lon: biasLon }
              : undefined
          ),
          INTERNAL_GEOCODER_TIMEOUT_MS + 50,
          []
        )

        const items: AddressSuggestion[] = []
        for (const hit of hits) {
          const label = [hit.name, hit.postcode, hit.city]
            .filter(Boolean)
            .join(", ")
          if (!label) continue
          const hasHouse = Boolean(hit.housenumber?.trim())
          const isStreet =
            Boolean(hit.street?.trim()) || hit.placeType === "street"
          items.push({
            source: "photon",
            kind: hasHouse ? "house" : isStreet ? "street" : "settlement",
            street: hit.street,
            housenumber: hit.housenumber,
            eid: null,
            koId: null,
            koName: null,
            parcelNumber: null,
            addressLabel: label,
            centroid: [hit.lon, hit.lat],
          })
        }

        return items
      } catch {
        return []
      }
    }

    const [gursResults, internalGeocoderItems] = await Promise.all([
      withTimeout(
        searchAddressSuggestions(q, maxItems),
        SUGGEST_TIMEOUT_MS,
        []
      ),
      queryInternalGeocoder(),
    ])

    let suggestions: AddressSuggestion[] = [...gursResults]
    let photonItems: AddressSuggestion[] = [...internalGeocoderItems]

    if (gursResults.length === 0 && photonItems.length === 0) {
      photonItems = await fetchPublicPhoton(q, maxItems, biasLat, biasLon)
    }

    if (gursResults.length === 0 && photonItems.length === 0) {
      photonItems = await fetchNominatimFallback(q, maxItems)
    }

    if (photonItems.length > 0) {
      const normalizeKey = (label: string) =>
        label.toLowerCase().replaceAll(",", " ").replaceAll(/\s+/g, " ").trim()
      const seen = new Set(suggestions.map((s) => normalizeKey(s.addressLabel)))
      const dedupedPhoton = photonItems.filter((item) => {
        const key = normalizeKey(item.addressLabel)
        if (seen.has(key)) return false
        seen.add(key)

        return true
      })
      const { houseNumber } = parseTrailingHouseNumber(q)
      const exactGursHits = houseNumber
        ? suggestions.filter(
            (item) =>
              item.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ===
              houseNumber
          )
        : []
      const otherGursHits = suggestions.filter(
        (item) => !exactGursHits.includes(item)
      )
      const exactHouseHits = houseNumber
        ? dedupedPhoton.filter(
            (item) =>
              item.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ===
              houseNumber
          )
        : []
      const otherHouseHits = dedupedPhoton.filter(
        (item) => item.kind === "house" && !exactHouseHits.includes(item)
      )
      const otherPhoton = dedupedPhoton.filter((item) => item.kind !== "house")
      suggestions = [
        ...exactGursHits,
        ...otherGursHits,
        ...exactHouseHits,
        ...otherHouseHits,
        ...otherPhoton,
      ]
    }

    if (
      biasLat !== null &&
      biasLon !== null &&
      maxDistKm !== null &&
      maxDistKm > 0
    ) {
      suggestions = suggestions.filter((item) => {
        if (!item.centroid) return false
        const [rawX, rawY] = item.centroid
        const [lon, lat] =
          Math.abs(rawX) > 180 || Math.abs(rawY) > 90
            ? d96tmToWgs84(rawX, rawY)
            : [rawX, rawY]

        return haversineKm(biasLat, biasLon, lat, lon) <= maxDistKm
      })
    }

    suggestions = suggestions.slice(0, maxItems)

    return NextResponse.json({ suggestions, items: suggestions })
  }

  if (!isB2b && apiKey) {
    return withOpsApiKeyGuard(req, runHandler)
  }

  return runHandler()
}
