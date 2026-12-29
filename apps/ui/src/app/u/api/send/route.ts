import { connection, NextResponse, type NextRequest } from "next/server"

const DEFAULT_UMAMI_UPSTREAM_URL = "https://stats.sluga.me"

function normalizeUmamiBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null

  let base = trimmed
  while (base.endsWith("/")) {
    base = base.slice(0, -1)
  }

  return base || null
}

function getUmamiCandidateUrls(): string[] {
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

function buildSafeHeaders(req: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": req.headers.get("content-type") || "application/json",
  }

  const userAgent = req.headers.get("user-agent")
  if (userAgent) headers["User-Agent"] = userAgent

  const acceptLanguage = req.headers.get("accept-language")
  if (acceptLanguage) headers["Accept-Language"] = acceptLanguage

  return headers
}

function buildInternalHeaders(
  req: NextRequest,
  safeHeaders: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = { ...safeHeaders }

  const cfConnectingIp = req.headers.get("cf-connecting-ip")
  const realIp = req.headers.get("x-real-ip")
  if (realIp) headers["X-Real-IP"] = realIp

  const forwardedFor =
    req.headers.get("x-forwarded-for") || cfConnectingIp || realIp
  if (forwardedFor) headers["X-Forwarded-For"] = forwardedFor

  return headers
}

function isCloudflareError1000(status: number, body: string): boolean {
  if (status !== 403) return false

  return /\b(?:error(?:\s+code)?[:\s]*1000|dns points to prohibited ip)\b/i.test(
    body
  )
}

export async function POST(req: NextRequest) {
  await connection()
  const internalBaseUrl = normalizeUmamiBaseUrl(process.env.UMAMI_INTERNAL_URL)
  const candidates = getUmamiCandidateUrls()
  const body = await req.text()
  const safeHeaders = buildSafeHeaders(req)

  for (const baseUrl of candidates) {
    const isInternal = internalBaseUrl !== null && baseUrl === internalBaseUrl
    const headers = isInternal
      ? buildInternalHeaders(req, safeHeaders)
      : safeHeaders

    try {
      const upstream = await fetch(`${baseUrl}/api/send`, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(5000),
      })

      if (upstream.status >= 500) {
        continue
      }

      const text = await upstream.text()

      if (isCloudflareError1000(upstream.status, text)) {
        console.warn(
          "[umami-proxy] upstream returned 403 (Cloudflare Error 1000)",
          {
            isInternal,
            status: upstream.status,
          }
        )
        continue
      }

      return new NextResponse(text, {
        status: upstream.status,
        headers: {
          "Content-Type":
            upstream.headers.get("content-type") || "application/json",
          "Cache-Control": "no-store",
        },
      })
    } catch {
      continue
    }
  }

  return NextResponse.json({ ok: false }, { status: 502 })
}
