import { toNextJsHandler } from "better-auth/next-js"
import { NextResponse, type NextRequest } from "next/server"

import { auth } from "@/lib/auth"
import { normalizeAuthEmail, resolvePublicAuthOrigin } from "@/lib/auth-origin"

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

      return NextResponse.redirect(target, { status: 302 })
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
    try {
      const formOrJson = req.headers
        .get("content-type")
        ?.includes("application/json")
        ? ((await req.json()) as { token?: string; callbackURL?: string })
        : Object.fromEntries((await req.formData()).entries())
      const token =
        typeof formOrJson.token === "string" ? formOrJson.token.trim() : ""
      if (!token) {
        return NextResponse.json(
          { error: "Manjka žeton za prijavo." },
          { status: 400 }
        )
      }
      const publicOrigin = resolvePublicAuthOrigin(req.headers, process.env)
      const verifyUrl = new URL("/api/auth/magic-link/verify", publicOrigin)
      verifyUrl.searchParams.set("token", token)
      if (
        typeof formOrJson.callbackURL === "string" &&
        formOrJson.callbackURL.trim()
      ) {
        verifyUrl.searchParams.set("callbackURL", formOrJson.callbackURL.trim())
      }
      const verifyReq = new Request(verifyUrl.href, {
        method: "GET",
        headers: req.headers,
      })

      return baseGET(verifyReq)
    } catch {
      return NextResponse.json(
        { error: "Potrditev prijave ni uspela." },
        { status: 400 }
      )
    }
  }

  return basePOST(req)
}
