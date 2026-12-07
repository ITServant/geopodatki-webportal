import { createHash, timingSafeEqual } from "node:crypto"

import { PhotonFallbackClient } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import {
  searchAddressSuggestions,
  type AddressSuggestion,
} from "@/lib/geo-summary"
import { getTrustedClientIp } from "@/lib/rate-limit"

const WINDOW_MS = 60_000
const ANON_LIMIT = 120
const B2B_LIMIT = 600
const MAX_BUCKETS = 5000
const SUGGEST_TIMEOUT_MS = 2500
const PUBLIC_PHOTON_URL = "https://photon.komoot.io/api"
const SLOVENIA_BBOX = "13.35,45.42,16.61,46.88"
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

async function fetchPublicPhoton(
  q: string,
  limit: number,
  biasLat: number | null,
  biasLon: number | null
): Promise<AddressSuggestion[]> {
  try {
    const clampedLimit = Math.min(Math.max(limit, 1), 8)
    const url = new URL(PUBLIC_PHOTON_URL)
    url.searchParams.set("q", q)
    url.searchParams.set("bbox", SLOVENIA_BBOX)
    url.searchParams.set("limit", String(clampedLimit))
    if (biasLat !== null && biasLon !== null) {
      url.searchParams.set("lat", String(biasLat))
      url.searchParams.set("lon", String(biasLon))
    }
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

export async function GET(req: NextRequest) {
  const apiKey = req.headers.get("x-api-key")
  const isB2b = isValidB2bApiKey(apiKey)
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
  if (q.length < 2) {
    return NextResponse.json({ suggestions: [], items: [] })
  }

  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "8")
  const maxItems = Number.isSafeInteger(limitParam)
    ? Math.min(Math.max(limitParam, 1), 20)
    : 8
  const biasLat = parseFiniteFloat(req.nextUrl.searchParams.get("lat"))
  const biasLon = parseFiniteFloat(req.nextUrl.searchParams.get("lon"))
  const maxDistKm = parseFiniteFloat(req.nextUrl.searchParams.get("maxDistKm"))

  const gursResults = await withTimeout(
    searchAddressSuggestions(q, maxItems),
    SUGGEST_TIMEOUT_MS,
    []
  )
  let suggestions: AddressSuggestion[] = [...gursResults]

  const photonUrl = process.env.PHOTON_INTERNAL_URL?.trim()
  let photonItems: AddressSuggestion[] = []

  if (gursResults.length < 5 && photonUrl) {
    try {
      const photon = new PhotonFallbackClient({
        baseUrl: photonUrl,
        timeoutMs: SUGGEST_TIMEOUT_MS,
      })
      const hits = await withTimeout(
        photon.search(
          q,
          Math.max(1, maxItems - gursResults.length),
          biasLat !== null && biasLon !== null
            ? { lat: biasLat, lon: biasLon }
            : undefined
        ),
        SUGGEST_TIMEOUT_MS,
        []
      )
      for (const hit of hits) {
        const label = [hit.name, hit.postcode, hit.city]
          .filter(Boolean)
          .join(", ")
        if (!label) continue
        const hasHouse = Boolean(hit.housenumber?.trim())
        const isStreet =
          Boolean(hit.street?.trim()) || hit.placeType === "street"
        photonItems.push({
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
    } catch {
      // Fall back to public Photon below
    }
  }

  if (gursResults.length < 5 && photonItems.length === 0) {
    photonItems = await fetchPublicPhoton(
      q,
      Math.max(1, maxItems - gursResults.length),
      biasLat,
      biasLon
    )
  }

  if (photonItems.length > 0) {
    const seen = new Set(suggestions.map((s) => s.addressLabel.toLowerCase()))
    const dedupedPhoton = photonItems.filter((item) => {
      const key = item.addressLabel.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)

      return true
    })
    const houseHits = dedupedPhoton.filter((item) => item.kind === "house")
    const otherPhoton = dedupedPhoton.filter((item) => item.kind !== "house")
    suggestions = [...houseHits, ...suggestions, ...otherPhoton]
  }

  if (
    biasLat !== null &&
    biasLon !== null &&
    maxDistKm !== null &&
    maxDistKm > 0
  ) {
    suggestions = suggestions.filter((item) => {
      if (!item.centroid) return false

      return (
        haversineKm(biasLat, biasLon, item.centroid[1], item.centroid[0]) <=
        maxDistKm
      )
    })
  }

  suggestions = suggestions.slice(0, maxItems)

  return NextResponse.json({ suggestions, items: suggestions })
}
