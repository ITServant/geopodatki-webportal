import { NextResponse, type NextRequest } from "next/server"

import { ORDER_ACCESS_COOKIE } from "@/lib/order-access-token"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"

const returnLimiter = new BoundedRateLimiter(30, 60_000)
const ORDER_ACCESS_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60

const SAFE_RETURN_PATH_RE = /^\/(?!\/)[^\\\r\n?#]{0,500}$/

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

/**
 * Verified Stripe card return (blueprint §2.3, flow A).
 *
 * Read-only server-side checkout-token exchange: reconciles the order against
 * the STORED `stripe_session_id` (never the client-supplied one), then sets a
 * short-lived single-use HttpOnly order-access cookie (never an auto-login
 * Better Auth session) and redirects:
 * - parcel unlocks -> `/analiza/<ko>/<st>`
 * - packs / subscriptions -> `/racun`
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
      const pendingUrl = new URL(fallbackPath, publicOrigin)
      pendingUrl.searchParams.set("checkout", "pending")
      if (res.orderId) pendingUrl.searchParams.set("order", res.orderId)

      return NextResponse.redirect(pendingUrl, 302)
    }

    const targetUrl = new URL(fallbackPath, publicOrigin)
    targetUrl.searchParams.set("checkout", checkoutState)
    if (res.orderId) targetUrl.searchParams.set("order", res.orderId)

    const response = NextResponse.redirect(targetUrl, 302)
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

    return response
  } catch (err) {
    console.error("[checkout/return] reconciliation failed", err)
    const errorUrl = new URL(fallbackPath, publicOrigin)
    errorUrl.searchParams.set("checkout", "pending")

    return NextResponse.redirect(errorUrl, 302)
  }
}
