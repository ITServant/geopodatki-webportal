import type { NextRequest } from "next/server"

import { normalizeUmamiUrl } from "@/lib/umami-url"

export const DEFAULT_UMAMI_UPSTREAM_URL = "https://stats.sluga.me"

const RECORD_URL_KEYS = new Set(["urlPath", "url"])

function normalizeRecordUrls(value: unknown): {
  changed: boolean
  value: unknown
} {
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item) => {
      const res = normalizeRecordUrls(item)
      if (res.changed) changed = true

      return res.value
    })

    return { changed, value: changed ? next : value }
  }

  if (value && typeof value === "object") {
    let changed = false
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (RECORD_URL_KEYS.has(key) && typeof entry === "string") {
        const normalized = normalizeUmamiUrl(entry)
        if (normalized !== entry) changed = true
        out[key] = normalized
      } else {
        const res = normalizeRecordUrls(entry)
        if (res.changed) changed = true
        out[key] = res.value
      }
    }

    return { changed, value: changed ? out : value }
  }

  return { changed: false, value }
}

export function isJsonLikeContentType(contentType: string | null): boolean {
  if (!contentType) return true

  return /json|text\/plain/i.test(contentType)
}

/**
 * Normalizes `urlPath` / `url` fields inside JSON `/u/api/record` payloads
 * (top-level and nested event/batch items) while leaving non-JSON/malformed
 * payloads untouched.
 */
export function normalizeUmamiRecordBody(
  rawBody: string,
  contentType: string | null = "application/json"
): string {
  if (!rawBody || !isJsonLikeContentType(contentType)) return rawBody
  const trimmed = rawBody.trimStart()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return rawBody

  try {
    const parsed: unknown = JSON.parse(rawBody)
    const result = normalizeRecordUrls(parsed)

    return result.changed ? JSON.stringify(result.value) : rawBody
  } catch {
    return rawBody
  }
}

export function normalizeUmamiBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null

  let base = trimmed
  while (base.endsWith("/")) {
    base = base.slice(0, -1)
  }

  return base || null
}

/**
 * Resolves the real visitor IP without logging it:
 * `cf-connecting-ip` -> `x-real-ip` -> first comma-separated IP in `x-forwarded-for`.
 */
export function resolveVisitorIp(headers: Headers): string | null {
  const cfConnectingIp = headers.get("cf-connecting-ip")?.trim()
  if (cfConnectingIp) return cfConnectingIp

  const realIp = headers.get("x-real-ip")?.trim()
  if (realIp) return realIp

  const xff = headers.get("x-forwarded-for")
  if (xff) {
    const first = xff.split(",", 1)[0]?.trim()
    if (first) return first
  }

  return null
}

/**
 * Builds forwarded headers for Umami ingestion endpoints (`/api/send`, `/api/record`).
 * Never logs visitor IPs.
 */
export function buildUmamiForwardHeaders(
  req: NextRequest
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": req.headers.get("content-type") || "application/json",
  }

  const userAgent = req.headers.get("user-agent")
  if (userAgent) headers["User-Agent"] = userAgent

  const acceptLanguage = req.headers.get("accept-language")
  if (acceptLanguage) headers["Accept-Language"] = acceptLanguage

  const visitorIp = resolveVisitorIp(req.headers)
  if (visitorIp) {
    headers["X-Real-IP"] = visitorIp
    headers["CF-Connecting-IP"] = visitorIp
  }

  const xff = req.headers.get("x-forwarded-for")?.trim() || visitorIp
  if (xff) {
    headers["X-Forwarded-For"] = xff
  }

  const cfCountry = req.headers.get("cf-ipcountry")?.trim()
  if (cfCountry) headers["CF-IPCountry"] = cfCountry

  const cfRegion = req.headers.get("cf-region-code")?.trim()
  if (cfRegion) headers["CF-Region-Code"] = cfRegion

  const cfCity = req.headers.get("cf-ipcity")?.trim()
  if (cfCity) headers["CF-IPCity"] = cfCity

  const umamiCache = req.headers.get("x-umami-cache")?.trim()
  if (umamiCache) headers["x-umami-cache"] = umamiCache

  const umamiWebsiteId = req.headers.get("x-umami-website-id")?.trim()
  if (umamiWebsiteId) headers["x-umami-website-id"] = umamiWebsiteId

  const umamiHostname = req.headers.get("x-umami-hostname")?.trim()
  if (umamiHostname) headers["x-umami-hostname"] = umamiHostname

  return headers
}

export function getUmamiCandidateUrls(): string[] {
  const rawCandidates = [
    process.env.UMAMI_INTERNAL_URL,
    process.env.UMAMI_UPSTREAM_URL ?? DEFAULT_UMAMI_UPSTREAM_URL,
    DEFAULT_UMAMI_UPSTREAM_URL,
  ]

  const candidates: string[] = []
  for (const raw of rawCandidates) {
    const normalized = normalizeUmamiBaseUrl(raw)
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized)
    }
  }

  return candidates
}
