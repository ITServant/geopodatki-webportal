import { connection, NextResponse } from "next/server"

import { normalizeUmamiBaseUrl } from "@/lib/umami-proxy"

export async function GET() {
  await connection()
  const internalBaseUrl = normalizeUmamiBaseUrl(process.env.UMAMI_INTERNAL_URL)

  if (!internalBaseUrl) {
    return new NextResponse("/* Umami recorder disabled */", {
      status: 503,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    })
  }

  try {
    const upstream = await fetch(`${internalBaseUrl}/recorder.js`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    })

    if (!upstream.ok) {
      return new NextResponse("/* Umami recorder unavailable */", {
        status: upstream.status >= 500 ? 502 : upstream.status,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      })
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
    return new NextResponse("/* Umami recorder unreachable */", {
      status: 502,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    })
  }
}
