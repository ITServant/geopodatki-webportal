import { PhotonFallbackClient } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import {
  searchAddressSuggestions,
  type AddressSuggestion,
} from "@/lib/geo-summary"

const WINDOW_MS = 60_000
const ANON_LIMIT = 60
const B2B_LIMIT = 600
const rateBucket = new Map<string, number[]>()

export function resetSuggestRateLimiter(): void {
  rateBucket.clear()
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")
  if (forwarded) {
    return forwarded.split(",", 1)[0]?.trim() ?? "unknown"
  }

  return req.headers.get("x-real-ip") ?? "unknown"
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

  return configured.includes(trimmed)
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
  rateBucket.set(bucketKey, recent)

  return { limited: false, retryAfterSec: 0 }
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
    return NextResponse.json({ suggestions: [] })
  }

  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "8")
  const maxItems = Number.isSafeInteger(limitParam)
    ? Math.min(Math.max(limitParam, 1), 20)
    : 8

  const gursResults = await searchAddressSuggestions(q, maxItems)
  let suggestions: AddressSuggestion[] = [...gursResults]

  const photonUrl = process.env.PHOTON_INTERNAL_URL?.trim()
  if (gursResults.length < 5 && photonUrl) {
    try {
      const photon = new PhotonFallbackClient({ baseUrl: photonUrl })
      const hits = await photon.search(
        q,
        Math.max(1, maxItems - gursResults.length)
      )
      const seen = new Set(suggestions.map((s) => s.addressLabel.toLowerCase()))
      const photonItems: AddressSuggestion[] = []
      for (const hit of hits) {
        const label = [hit.name, hit.postcode, hit.city]
          .filter(Boolean)
          .join(", ")
        if (!label || seen.has(label.toLowerCase())) continue
        seen.add(label.toLowerCase())
        photonItems.push({
          source: "photon",
          kind: hit.housenumber ? "house" : "street",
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
      const houseHits = photonItems.filter((item) => item.kind === "house")
      const otherPhoton = photonItems.filter((item) => item.kind !== "house")
      suggestions = [...houseHits, ...suggestions, ...otherPhoton].slice(
        0,
        maxItems
      )
    } catch {
      // Keep GURS / offline suggestions if Photon is temporarily unreachable
    }
  }

  return NextResponse.json({ suggestions })
}
