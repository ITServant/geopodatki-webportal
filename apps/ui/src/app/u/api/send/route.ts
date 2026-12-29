import { connection, NextResponse, type NextRequest } from "next/server"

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

export async function POST(req: NextRequest) {
  await connection()
  const baseUrl = getUmamiBaseUrl()
  if (!baseUrl) {
    return NextResponse.json({ ok: false, skipped: true }, { status: 202 })
  }

  try {
    const body = await req.text()
    const headers: Record<string, string> = {
      "Content-Type": req.headers.get("content-type") || "application/json",
    }

    const userAgent = req.headers.get("user-agent")
    if (userAgent) headers["User-Agent"] = userAgent

    const acceptLanguage = req.headers.get("accept-language")
    if (acceptLanguage) headers["Accept-Language"] = acceptLanguage

    const cfConnectingIp = req.headers.get("cf-connecting-ip")
    if (cfConnectingIp) headers["CF-Connecting-IP"] = cfConnectingIp

    const cfIpCountry = req.headers.get("cf-ipcountry")
    if (cfIpCountry) headers["CF-IPCountry"] = cfIpCountry

    const realIp = req.headers.get("x-real-ip")
    if (realIp) headers["X-Real-IP"] = realIp

    const forwardedFor =
      req.headers.get("x-forwarded-for") || cfConnectingIp || realIp
    if (forwardedFor) headers["X-Forwarded-For"] = forwardedFor

    const upstream = await fetch(`${baseUrl}/api/send`, {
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
