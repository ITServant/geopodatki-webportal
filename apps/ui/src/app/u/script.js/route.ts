import { connection, NextResponse } from "next/server"

function getUmamiBaseUrl(): string | null {
  const raw = (
    process.env.UMAMI_UPSTREAM_URL ??
    process.env.UMAMI_INTERNAL_URL ??
    "https://stats.sluga.me"
  ).trim()
  if (!raw) return null

  let base = raw
  while (base.endsWith("/")) {
    base = base.slice(0, -1)
  }

  return base || null
}

export async function GET() {
  await connection()
  const baseUrl = getUmamiBaseUrl()
  if (!baseUrl) {
    return new NextResponse("/* Umami not configured */", {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    })
  }

  try {
    const upstream = await fetch(`${baseUrl}/script.js`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    })
    if (!upstream.ok) {
      return new NextResponse("/* Umami unavailable */", {
        status: 502,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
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
    return new NextResponse("/* Umami unreachable */", {
      status: 502,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    })
  }
}
