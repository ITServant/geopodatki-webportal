import { connection, NextResponse, type NextRequest } from "next/server"

import {
  buildUmamiForwardHeaders,
  getUmamiCandidateUrls,
  normalizeUmamiBaseUrl,
} from "@/lib/umami-proxy"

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
  const headers = buildUmamiForwardHeaders(req)

  for (const baseUrl of candidates) {
    const isInternal = internalBaseUrl !== null && baseUrl === internalBaseUrl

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
