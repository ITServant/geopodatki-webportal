import { type NextRequest, NextResponse } from "next/server"

import { isRouteDisabled } from "@/modules/registry.generated"

/**
 * Gate P10: Emits HTTP 410 Gone for disabled structural module routes.
 * Permanent removal signal for crawlers, preventing SEO degradation and
 * broken link penalties when a structural module is uninstalled.
 */
export const disabledModulesProxy = (req: NextRequest): NextResponse | null => {
  const pathname = req.nextUrl.pathname

  if (isRouteDisabled(pathname)) {
    return new NextResponse(
      "410 Gone: The requested module is not installed.",
      {
        status: 410,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=86400, s-maxage=86400",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      }
    )
  }

  return null
}
