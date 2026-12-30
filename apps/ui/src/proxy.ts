import { NextResponse, type NextRequest } from "next/server"
import createMiddleware from "next-intl/middleware"

import { routing } from "@/lib/navigation"
import { authGuard } from "@/lib/proxies/authGuard"
import { authSitemap } from "@/lib/proxies/authSitemap"
import { basicAuth } from "@/lib/proxies/basicAuth"
import { disabledModulesProxy } from "@/lib/proxies/disabledModules"
import { dynamicRewrite } from "@/lib/proxies/dynamicRewrite"
import { httpsRedirect } from "@/lib/proxies/httpsRedirect"
import { maintenanceProxy } from "@/lib/proxies/maintenance"
import { redirectsProxy } from "@/lib/proxies/redirects"
import { withSecurityHeaders } from "@/lib/proxies/securityHeaders"

// https://next-intl-docs.vercel.app/docs/getting-started/app-router
const intlProxy = createMiddleware(routing)

/**
 * Collapses repeated leading slashes or backslashes so malformed paths such as
 * "//b" or "///evil.com" are normalized to a safe single-leading-slash path and
 * can never be interpreted as protocol-relative external redirects.
 */
export function collapseLeadingSlashes(pathname: string): string {
  const stripped = pathname.replace(/^[\\/]+/, "")

  return `/${stripped}`
}

function hasRepeatedLeadingSlashes(req: NextRequest): boolean {
  if (/^[\\/]{2,}/.test(req.nextUrl.pathname)) {
    return true
  }

  // Also guard the raw request URL in case NextURL partially normalized it.
  const rawPathMatch = /^https?:\/\/[^/]+([\\/]{2,})/i.exec(req.url)

  return Boolean(rawPathMatch)
}

export function normalizeLeadingSlashes(req: NextRequest): NextResponse | null {
  if (!hasRepeatedLeadingSlashes(req)) {
    return null
  }

  const normalized = collapseLeadingSlashes(req.nextUrl.pathname)
  const hasLocalePrefix =
    normalized === `/${routing.defaultLocale}` ||
    normalized.startsWith(`/${routing.defaultLocale}/`)
  const isApiPath = normalized === "/api" || normalized.startsWith("/api/")
  const targetPathname =
    hasLocalePrefix || isApiPath
      ? normalized
      : normalized === "/"
        ? `/${routing.defaultLocale}`
        : `/${routing.defaultLocale}${normalized}`

  const safeUrl = new URL(targetPathname, req.nextUrl.origin)
  safeUrl.search = req.nextUrl.search

  return NextResponse.rewrite(safeUrl)
}

const SUBPARCEL_SLASH_RE =
  /^(\/(?:sl|de|en))?\/(povzetek|analiza)\/(\d+)\/([^/]+)\/([^/]+)(\/(?:pdf|dokument\.pdf|skica\.dxf|skica\.gpkg))?\/?$/

const ROUTE_LEAF_SEGMENTS = new Set([
  "pdf",
  "dokument.pdf",
  "skica.dxf",
  "skica.gpkg",
])

const LEGACY_PDF_DASH_RE =
  /^(\/(?:sl|de|en))?\/povzetek\/(\d+)\/([^/]+)-pdf\/?$/

const PREDOGLED_ALIAS_RE = /^(\/(?:sl|de|en))?\/predogled(?:\/(.*))?\/?$/

const PREDLAGAJTE_ALIAS_RE = /^(\/(?:sl|de|en))?\/predlagajte\/?$/

const POVZETEK_BUILDING_PARAM_RE =
  /^(\/(?:sl|de|en))?\/povzetek\/(\d+)\/([^/]+)\/?$/

function normalizeSubparcelSlash(req: NextRequest): NextResponse | null {
  const predlagajteMatch = PREDLAGAJTE_ALIAS_RE.exec(req.nextUrl.pathname)
  if (predlagajteMatch) {
    const [, localePrefix = ""] = predlagajteMatch
    const url = req.nextUrl.clone()
    url.pathname = `${localePrefix}/predlogi`

    return NextResponse.redirect(url, 301)
  }

  const predogledMatch = PREDOGLED_ALIAS_RE.exec(req.nextUrl.pathname)
  if (predogledMatch) {
    const [, localePrefix = "", rest = ""] = predogledMatch
    const url = req.nextUrl.clone()
    url.pathname = rest
      ? `${localePrefix}/povzetek/${rest}`
      : `${localePrefix}/zemljevid`

    return NextResponse.redirect(url, 301)
  }

  const stavbaParam = req.nextUrl.searchParams.get("stavba")?.trim()
  if (stavbaParam) {
    const povMatch = POVZETEK_BUILDING_PARAM_RE.exec(req.nextUrl.pathname)
    if (povMatch) {
      const [, localePrefix = "", ko] = povMatch
      if (ko) {
        const url = req.nextUrl.clone()
        url.pathname = `${localePrefix}/stavba/${ko}/${encodeURIComponent(stavbaParam)}`
        url.searchParams.delete("stavba")

        return NextResponse.redirect(url, 301)
      }
    }
  }

  const legacyPdfMatch = LEGACY_PDF_DASH_RE.exec(req.nextUrl.pathname)
  if (legacyPdfMatch) {
    const [, localePrefix = "", ko, st] = legacyPdfMatch
    if (ko && st) {
      const url = req.nextUrl.clone()
      url.pathname = `${localePrefix}/povzetek/${ko}/${st}/pdf`

      return NextResponse.redirect(url, 308)
    }
  }

  const match = SUBPARCEL_SLASH_RE.exec(req.nextUrl.pathname)
  if (!match) return null
  const [, localePrefix = "", routeKind, ko, mainSt, subSt, suffix = ""] = match
  if (!mainSt || !subSt || ROUTE_LEAF_SEGMENTS.has(subSt)) return null
  const url = req.nextUrl.clone()
  url.pathname = `${localePrefix}/${routeKind}/${ko}/${mainSt}-${subSt}${suffix}`

  return NextResponse.redirect(url, 308)
}

// Ordered guards run before the intl fallback; the first to return a response
// wins. Each returns null to defer to the next.
const proxies: ((
  req: NextRequest
) => NextResponse | null | Promise<NextResponse | null>)[] = [
  maintenanceProxy,
  basicAuth,
  normalizeLeadingSlashes,
  httpsRedirect,
  normalizeSubparcelSlash,
  disabledModulesProxy,
  authSitemap,
  redirectsProxy,
  (req) => authGuard(req, intlProxy),
  (req) => dynamicRewrite(req, intlProxy),
]

export default async function proxy(req: NextRequest) {
  // First proxy to return a response wins; intlProxy always returns one, so the
  // chain never resolves to null.
  let response: NextResponse | null = null
  for (const runProxy of proxies) {
    response = await runProxy(req)
    if (response) break
  }
  if (!response && req.nextUrl.pathname.startsWith("/api/")) {
    response = NextResponse.next()
  }
  response ??= intlProxy(req)

  // CSP / X-Frame-Options are applied here (not next.config, which is build
  // time) because frame-ancestors depends on the runtime STRAPI_URL. Wrapping
  // the composed response applies them to redirects and guarded routes too.
  return withSecurityHeaders(req, response)
}

export const config = {
  // Match only internationalized pathnames
  matcher: [
    // Enable a redirect to a matching locale at the root
    "/",
    // Gate the generated sitemap in non-production deployed environments
    "/sitemap.xml",
    // Set a cookie to remember the previous locale for
    // all requests that have a locale prefix
    `/(sl)/:path*`,

    // Match /API/checkout so CHECKOUT_PAUSED / MAINTENANCE_MODE can intercept it
    "/api/checkout",
    "/api/checkout/:path*",

    // Skip all paths that should not be internationalized

    "/((?!_next|_vercel|api(?:/|$)|u(?:/|$)|images|maplibre-gl-worker.mjs|sw.js|robots.txt|llms.txt|llms-full.txt|favicon.ico|favicon.svg|icon.svg|apple-icon.png|icon-192.png|icon-512.png|maskable-512.png|manifest.json|manifest.webmanifest|sitemap).*)",
  ],
}
