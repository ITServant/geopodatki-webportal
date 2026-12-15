import { type NextRequest, NextResponse } from "next/server"

const CHECKOUT_ORDER_PATH_RE = /^\/(?:(?:sl|de|en)\/)?analiza\/.+\/narocilo\/?$/

const STATIC_EXT_RE =
  /\.(?:css|js|mjs|png|jpg|jpeg|webp|svg|ico|woff2?|ttf|json|pmtiles|xml|txt)$/i

function parseBypassIps(): Set<string> {
  const raw = process.env.MAINTENANCE_BYPASS_IPS?.trim()
  if (!raw) return new Set()

  return new Set(
    raw
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean)
  )
}

function getClientIp(req: NextRequest): string | null {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim()
  if (cfIp) return cfIp
  const xff = req.headers.get("x-forwarded-for")
  if (!xff) return null

  return xff.split(",", 1)[0]?.trim() || null
}

function isBypassedIp(req: NextRequest): boolean {
  const bypassIps = parseBypassIps()
  if (bypassIps.size === 0) return false
  const clientIp = getClientIp(req)

  return clientIp !== null && bypassIps.has(clientIp)
}

export const maintenanceProxy = (req: NextRequest): NextResponse | null => {
  const { pathname } = req.nextUrl

  if (pathname === "/api/health" || pathname.startsWith("/api/health/")) {
    return null
  }

  if (isBypassedIp(req)) {
    return null
  }

  if (process.env.MAINTENANCE_MODE === "true") {
    if (pathname.startsWith("/_next") || STATIC_EXT_RE.test(pathname)) {
      return null
    }

    const maintenanceHeaders = {
      "Retry-After": "300",
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    }

    if (pathname === "/sl/vzdrzevanje") {
      return NextResponse.next({
        status: 503,
        headers: maintenanceHeaders,
      })
    }

    const url = req.nextUrl.clone()
    url.pathname = "/sl/vzdrzevanje"

    return NextResponse.rewrite(url, {
      status: 503,
      headers: maintenanceHeaders,
    })
  }

  if (
    process.env.CHECKOUT_PAUSED === "true" &&
    (CHECKOUT_ORDER_PATH_RE.test(pathname) ||
      pathname === "/api/checkout" ||
      pathname.startsWith("/api/checkout/"))
  ) {
    const url = req.nextUrl.clone()
    url.pathname = "/vzdrzevanje"
    url.search = ""

    return NextResponse.redirect(url, {
      status: 307,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    })
  }

  return null
}
