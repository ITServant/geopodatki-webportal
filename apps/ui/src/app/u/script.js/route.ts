import { connection, NextResponse } from "next/server"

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

export async function GET() {
  await connection()
  const candidates = getUmamiCandidateUrls()

  let sawUnavailable = false
  for (const baseUrl of candidates) {
    try {
      const upstream = await fetch(`${baseUrl}/script.js`, {
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      })
      if (!upstream.ok) {
        sawUnavailable = true
        continue
      }
      const scriptBody = await upstream.text()

      return new NextResponse(scriptBody, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      })
    } catch {
      continue
    }
  }

  return new NextResponse(
    sawUnavailable ? "/* Umami unavailable */" : "/* Umami unreachable */",
    {
      status: 502,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }
  )
}
