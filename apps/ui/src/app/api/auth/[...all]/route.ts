import { toNextJsHandler } from "better-auth/next-js"
import { NextResponse, type NextRequest } from "next/server"

import { auth } from "@/lib/auth"
import { normalizeAuthEmail, resolvePublicAuthOrigin } from "@/lib/auth-origin"
import { resolveSafeCallbackPath } from "@/lib/magic-link-utils"

const { POST: basePOST, GET: baseGET } = toNextJsHandler(auth)

const MAGIC_LINK_WINDOW_MS = 15 * 60 * 1000
const MAGIC_LINK_MAX_PER_EMAIL = 3
const magicLinkHits = new Map<string, number[]>()

function checkMagicLinkRateLimit(email: string): boolean {
  const key = email.trim().toLowerCase()
  if (!key) return true
  const now = Date.now()
  const recent = (magicLinkHits.get(key) ?? []).filter(
    (ts) => now - ts < MAGIC_LINK_WINDOW_MS
  )
  if (recent.length >= MAGIC_LINK_MAX_PER_EMAIL) {
    magicLinkHits.set(key, recent)

    return false
  }
  recent.push(now)
  magicLinkHits.set(key, recent)

  return true
}

function preserveThemeCookie(req: NextRequest, res: NextResponse): void {
  const theme = req.cookies.get("gp-theme")?.value
  if (theme === "dark" || theme === "light") {
    res.cookies.set("gp-theme", theme, {
      path: "/",
      sameSite: "lax",
      maxAge: 31_536_000,
    })
  }
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl
  // Safe Links / email scanner GET prefetch guard: redirect to a landing page
  // with a POST confirmation button instead of consuming the token on GET.
  if (url.pathname.endsWith("/magic-link/verify")) {
    const token = url.searchParams.get("token")
    if (token) {
      const publicOrigin = resolvePublicAuthOrigin(req.headers, process.env)
      const target = new URL("/sl/prijava/potrditev", publicOrigin)
      target.searchParams.set("token", token)
      const callbackURL = url.searchParams.get("callbackURL")
      if (callbackURL) target.searchParams.set("callbackURL", callbackURL)

      const redirectRes = NextResponse.redirect(target, { status: 302 })
      redirectRes.headers.set("Cache-Control", "no-store")
      redirectRes.headers.set("Referrer-Policy", "no-referrer")
      preserveThemeCookie(req, redirectRes)

      return redirectRes
    }
  }

  return baseGET(req)
}

export async function POST(req: NextRequest) {
  const url = req.nextUrl
  if (url.pathname.endsWith("/sign-in/magic-link")) {
    try {
      const body = (await req.clone().json()) as {
        email?: string
        [key: string]: unknown
      }
      if (typeof body?.email === "string") {
        const normalized = normalizeAuthEmail(body.email)
        if (!checkMagicLinkRateLimit(normalized)) {
          return NextResponse.json(
            {
              error:
                "Preveč zahtevkov za prijavno povezavo. Počakajte 15 minut in poskusite znova.",
            },
            { status: 429 }
          )
        }
        if (normalized !== body.email) {
          const normalizedReq = new Request(req.url, {
            method: req.method,
            headers: req.headers,
            body: JSON.stringify({ ...body, email: normalized }),
          })

          return basePOST(normalizedReq)
        }
      }
    } catch {
      // Let Better Auth handle malformed JSON
    }
  }

  // Confirmation POST from /prijava/potrditev consumes the Better Auth GET verify endpoint
  if (url.pathname.endsWith("/magic-link/verify")) {
    const isJsonRequest = Boolean(
      req.headers.get("content-type")?.includes("application/json")
    )
    const publicOrigin = resolvePublicAuthOrigin(req.headers, process.env)
    const sanitizeCallbackPath = resolveSafeCallbackPath

    try {
      const formOrJson = isJsonRequest
        ? ((await req.json()) as { token?: string; callbackURL?: string })
        : Object.fromEntries((await req.formData()).entries())
      const token =
        typeof formOrJson.token === "string" ? formOrJson.token.trim() : ""
      if (!token) {
        if (isJsonRequest) {
          return NextResponse.json(
            { error: "Manjka žeton za prijavo." },
            { status: 400 }
          )
        }
        const errorUrl = new URL("/sl/prijava/potrditev", publicOrigin)
        errorUrl.searchParams.set("error", "missing")

        return NextResponse.redirect(errorUrl, { status: 303 })
      }

      const safeCallback = sanitizeCallbackPath(formOrJson.callbackURL)
      const verifyUrl = new URL("/api/auth/magic-link/verify", publicOrigin)
      verifyUrl.searchParams.set("token", token)
      verifyUrl.searchParams.set("callbackURL", safeCallback)

      // Strip POST body headers before forwarding to Better Auth's GET handler
      const verifyHeaders = new Headers(req.headers)
      verifyHeaders.delete("content-type")
      verifyHeaders.delete("content-length")
      verifyHeaders.delete("transfer-encoding")

      const verifyReq = new Request(verifyUrl.href, {
        method: "GET",
        headers: verifyHeaders,
      })

      const authRes = await baseGET(verifyReq)
      const setCookies =
        typeof authRes.headers.getSetCookie === "function"
          ? authRes.headers.getSetCookie()
          : []

      // Always return a clean 303 redirect for browser form submissions so the
      // client never downloads a 0-byte octet-stream response.
      const rawLocation = authRes.headers.get("location")
      const isRedirect = authRes.status >= 300 && authRes.status < 400

      if (!isRedirect && !authRes.ok) {
        if (isJsonRequest) {
          return NextResponse.json(
            { error: "Prijavna povezava ni veljavna ali je potekla." },
            { status: authRes.status || 400 }
          )
        }
        const errorUrl = new URL("/sl/prijava/potrditev", publicOrigin)
        errorUrl.searchParams.set("error", "invalid")

        return NextResponse.redirect(errorUrl, { status: 303 })
      }

      if (isRedirect && rawLocation?.includes("error=")) {
        if (isJsonRequest) {
          return NextResponse.json(
            { error: "Prijavna povezava ni veljavna ali je potekla." },
            { status: 400 }
          )
        }
        const errorUrl = new URL("/sl/prijava/potrditev", publicOrigin)
        errorUrl.searchParams.set("error", "invalid")

        return NextResponse.redirect(errorUrl, { status: 303 })
      }

      let targetUrl: URL
      if (rawLocation) {
        try {
          const parsed = new URL(rawLocation, publicOrigin)
          targetUrl =
            parsed.origin === publicOrigin
              ? parsed
              : new URL(safeCallback, publicOrigin)
        } catch {
          targetUrl = new URL(safeCallback, publicOrigin)
        }
      } else {
        targetUrl = new URL(safeCallback, publicOrigin)
      }

      const redirectRes = NextResponse.redirect(targetUrl, { status: 303 })
      redirectRes.headers.delete("content-disposition")
      redirectRes.headers.set("Cache-Control", "no-store")
      redirectRes.headers.set("Referrer-Policy", "no-referrer")
      redirectRes.headers.set("Content-Type", "text/plain; charset=utf-8")
      for (const cookie of setCookies) {
        redirectRes.headers.append("set-cookie", cookie)
      }
      preserveThemeCookie(req, redirectRes)

      return redirectRes
    } catch {
      if (isJsonRequest) {
        return NextResponse.json(
          { error: "Potrditev prijave ni uspela." },
          { status: 400 }
        )
      }
      const errorUrl = new URL("/sl/prijava/potrditev", publicOrigin)
      errorUrl.searchParams.set("error", "invalid")

      return NextResponse.redirect(errorUrl, { status: 303 })
    }
  }

  return basePOST(req)
}
