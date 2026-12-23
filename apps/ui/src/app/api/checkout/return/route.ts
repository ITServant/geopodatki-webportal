import { randomBytes, randomUUID } from "node:crypto"

import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { auth } from "@/lib/auth"
import { normalizeAuthEmail } from "@/lib/auth-origin"
import { ORDER_ACCESS_COOKIE } from "@/lib/order-access-token"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"

const returnLimiter = new BoundedRateLimiter(30, 60_000)
const ORDER_ACCESS_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60

const SAFE_RETURN_PATH_RE = /^\/(?!\/)[^\\\r\n?#]{0,500}$/

interface VerificationInsertClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

function resolvePublicOrigin(req: NextRequest): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.APP_PUBLIC_URL?.trim()
  if (configured) {
    try {
      const parsed = new URL(configured)

      return parsed.origin
    } catch {
      // fall through to forwarded headers
    }
  }
  const forwardedHost = req.headers
    .get("x-forwarded-host")
    ?.split(",", 1)[0]
    ?.trim()
  if (forwardedHost) {
    const forwardedProto =
      req.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim() || "https"
    try {
      const parsed = new URL(`${forwardedProto}://${forwardedHost}`)

      return parsed.origin
    } catch {
      // fall through
    }
  }
  if (req.nextUrl.hostname === "0.0.0.0") {
    return "https://geopodatki.si"
  }

  return req.nextUrl.origin
}

function normalizeSlRedirectPath(rawPath: string): string {
  if (rawPath.startsWith("/sl/") || rawPath === "/sl") {
    return rawPath
  }
  if (rawPath.startsWith("/en/") || rawPath === "/en") {
    return rawPath
  }

  return `/sl${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`
}

async function mintBetterAuthSessionCookies(params: {
  buyerEmail: string
  publicOrigin: string
  callbackPath: string
  requestHeaders: Headers
}): Promise<string[]> {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return []

  const db = getAppDb(conn) as unknown as {
    $client?: VerificationInsertClient
    session?: { client?: VerificationInsertClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return []

  const token = randomBytes(24).toString("hex")
  const expiresAtDate = new Date(Date.now() + 5 * 60 * 1000)
  const expiresAt = expiresAtDate.toISOString()
  const normalizedEmail = normalizeAuthEmail(params.buyerEmail)

  await client.query(
    `INSERT INTO public."verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, now(), now())`,
    [
      randomUUID(),
      token,
      JSON.stringify({ email: normalizedEmail, name: "" }),
      expiresAt,
    ]
  )

  const verifyUrl = new URL("/api/auth/magic-link/verify", params.publicOrigin)
  verifyUrl.searchParams.set("token", token)
  verifyUrl.searchParams.set("callbackURL", params.callbackPath)

  const verifyHeaders = new Headers()
  const publicUrl = new URL(params.publicOrigin)
  verifyHeaders.set("host", publicUrl.host)
  verifyHeaders.set("x-forwarded-host", publicUrl.host)
  verifyHeaders.set("x-forwarded-proto", publicUrl.protocol.replace(":", ""))
  const userAgent = params.requestHeaders.get("user-agent")
  if (userAgent) {
    verifyHeaders.set("user-agent", userAgent)
  }

  const authRes = await auth.handler(
    new Request(verifyUrl.href, {
      method: "GET",
      headers: verifyHeaders,
    })
  )

  const sessionCookies =
    typeof authRes.headers.getSetCookie === "function"
      ? authRes.headers.getSetCookie()
      : []

  const location = authRes.headers.get("location") ?? ""
  if (sessionCookies.length === 0 || /[?&]error=/.test(location)) {
    console.error("[checkout/return] Better Auth magic-link verify failed", {
      status: authRes.status,
      cookieCount: sessionCookies.length,
      location: location || null,
      publicOrigin: params.publicOrigin,
    })
  }

  return sessionCookies
}

/**
 * Verified Stripe card return.
 *
 * Retrieves the Stripe Checkout Session directly on the server so it never
 * depends on webhook timing:
 * - If `payment_status === "paid"`: establishes the Better Auth session cookie
 *   for the buyer's email (upserting user if needed) + HttpOnly order-access
 *   cookie and returns a 303 redirect to `/sl/analiza/<ko>/<st>` (parcel
 *   report / bundle) or `/sl/racun` (B2B subscription / account order).
 * - If unpaid / pending (SEPA): does NOT grant paid `/analiza` access and
 *   redirects to `/sl/racun?checkout=pending&order=<id>`.
 */
export async function GET(req: NextRequest) {
  const publicOrigin = resolvePublicOrigin(req)
  const clientIp = getTrustedClientIp(req.headers)
  if (!returnLimiter.check(clientIp).allowed) {
    return NextResponse.redirect(
      new URL("/cenik?checkout=rate_limited", publicOrigin),
      302
    )
  }

  const orderId = req.nextUrl.searchParams.get("order")?.trim() || null
  const sessionId = req.nextUrl.searchParams.get("session_id")?.trim() || null
  const returnPathRaw = req.nextUrl.searchParams.get("return_path")?.trim()
  const checkoutState = req.nextUrl.searchParams.get("checkout") ?? "success"

  const fallbackPath =
    returnPathRaw && SAFE_RETURN_PATH_RE.test(returnPathRaw)
      ? returnPathRaw
      : "/racun"

  if (!orderId && !sessionId) {
    return NextResponse.redirect(new URL(fallbackPath, publicOrigin), 302)
  }

  try {
    const res = await reconcileOrderOnReturn(orderId, {
      sessionId,
      requestHeaders: req.headers,
    })

    if (!res.paid) {
      const pendingUrl = new URL("/sl/racun", publicOrigin)
      pendingUrl.searchParams.set("checkout", "pending")
      const pendingOrderId = res.orderId ?? orderId
      if (pendingOrderId) pendingUrl.searchParams.set("order", pendingOrderId)

      return NextResponse.redirect(pendingUrl, 303)
    }

    const localizedTarget = normalizeSlRedirectPath(fallbackPath)
    const targetUrl = new URL(localizedTarget, publicOrigin)
    targetUrl.searchParams.set("checkout", checkoutState)
    if (res.orderId) targetUrl.searchParams.set("order", res.orderId)

    const response = NextResponse.redirect(targetUrl, 303)
    response.headers.set("Cache-Control", "no-store")

    // Set ORDER_ACCESS_COOKIE first: NextResponse.cookies.set() rebuilds the
    // Set-Cookie header and would wipe raw headers appended before it.
    if (res.accessToken) {
      response.cookies.set(ORDER_ACCESS_COOKIE, res.accessToken, {
        httpOnly: true,
        secure:
          process.env.NODE_ENV === "production" &&
          process.env.DISABLE_HTTPS_REDIRECT !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: ORDER_ACCESS_COOKIE_TTL_SECONDS,
      })
    }

    if (res.buyerEmail) {
      try {
        const sessionCookies = await mintBetterAuthSessionCookies({
          buyerEmail: res.buyerEmail,
          publicOrigin,
          callbackPath: targetUrl.pathname + targetUrl.search,
          requestHeaders: req.headers,
        })
        if (sessionCookies.length === 0) {
          console.error(
            "[checkout/return] mintBetterAuthSessionCookies returned empty cookies",
            { orderId: res.orderId }
          )
        }
        for (const cookie of sessionCookies) {
          response.headers.append("set-cookie", cookie)
        }
      } catch (err) {
        console.error(
          "[checkout/return] Better Auth session minting failed",
          err
        )
      }
    }

    return response
  } catch (err) {
    console.error("[checkout/return] reconciliation failed", err)
    const errorUrl = new URL("/sl/racun", publicOrigin)
    errorUrl.searchParams.set("checkout", "pending")
    if (orderId) errorUrl.searchParams.set("order", orderId)

    return NextResponse.redirect(errorUrl, 303)
  }
}
