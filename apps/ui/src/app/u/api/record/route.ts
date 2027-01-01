import { connection, NextResponse, type NextRequest } from "next/server"

import {
  buildUmamiForwardHeaders,
  isJsonLikeContentType,
  normalizeUmamiBaseUrl,
  normalizeUmamiRecordBody,
} from "@/lib/umami-proxy"

export async function POST(req: NextRequest) {
  await connection()
  const internalBaseUrl = normalizeUmamiBaseUrl(process.env.UMAMI_INTERNAL_URL)

  if (!internalBaseUrl) {
    return NextResponse.json({ ok: false }, { status: 503 })
  }

  const contentType = req.headers.get("content-type")
  const body = isJsonLikeContentType(contentType)
    ? normalizeUmamiRecordBody(await req.text(), contentType)
    : await req.arrayBuffer()
  const headers = buildUmamiForwardHeaders(req)

  try {
    const upstream = await fetch(`${internalBaseUrl}/api/record`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(5000),
    })

    const text = await upstream.text()

    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      },
    })
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 })
  }
}
