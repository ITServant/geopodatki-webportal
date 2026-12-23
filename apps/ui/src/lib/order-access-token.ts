import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * Short-lived HttpOnly order-access cookie set by `/api/checkout/return` after
 * a verified Stripe card return. Never auto-logs-in a Better Auth session;
 * it only unlocks the order's own parcel scope (`verifyOrderAccessToken`).
 */
export const ORDER_ACCESS_COOKIE = "gp_order_access"

interface OrderAccessTokenPayload {
  orderId: string
  parcelEid: string | null
  exp: number
}

function getSigningSecret(): string {
  const orderSecret = process.env.ORDER_TOKEN_SECRET?.trim()
  if (orderSecret && orderSecret.length >= 32) {
    return orderSecret
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "ORDER_TOKEN_SECRET (>= 32 chars) is required in production (no fallback to BETTER_AUTH_SECRET)."
    )
  }
  const devFallback = process.env.PROMO_SIGNING_SECRET?.trim()
  if (devFallback && devFallback.length >= 32) {
    return devFallback
  }

  return "dev-geopodatki-order-access-secret-32chars"
}

/**
 * Signs a short-lived guest order access token used in post-Stripe redirect URLs
 * so unauthenticated B2C buyers land directly on their unlocked /analiza page.
 */
export function signOrderAccessToken(
  orderId: string,
  parcelEid?: string | null,
  ttlSeconds = 72 * 3600
): string {
  const cappedTtl = Math.min(ttlSeconds, 72 * 3600)
  const payload: OrderAccessTokenPayload = {
    orderId,
    parcelEid: parcelEid?.trim() || null,
    exp: Math.floor(Date.now() / 1000) + cappedTtl,
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("hex")
  const sig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("hex")

  return `${encoded}.${sig}`
}

/**
 * Verifies the signature and expiry of an order access token and returns its
 * `{ orderId, parcelEid }` payload without requiring the caller to know
 * `orderId` up front (e.g. `gp_order_access` cookie when `?order=` is absent).
 */
export function parseOrderAccessToken(
  token: string | null | undefined
): null | { orderId: string; parcelEid: string | null } {
  if (!token) return null
  const dotIdx = token.indexOf(".")
  if (dotIdx <= 0) return null

  const encoded = token.slice(0, dotIdx)
  const sig = token.slice(dotIdx + 1)
  if (!encoded || !sig) return null

  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("hex")

  const sigBuf = Buffer.from(sig, "utf8")
  const expBuf = Buffer.from(expectedSig, "utf8")
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "hex").toString("utf8")
    ) as Partial<OrderAccessTokenPayload>
    if (
      typeof parsed.exp !== "number" ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null
    }
    if (typeof parsed.orderId !== "string" || !parsed.orderId.trim()) {
      return null
    }

    return {
      orderId: parsed.orderId.trim(),
      parcelEid:
        typeof parsed.parcelEid === "string" && parsed.parcelEid.trim()
          ? parsed.parcelEid.trim()
          : null,
    }
  } catch {
    return null
  }
}

export function verifyOrderAccessToken(
  token: string | null | undefined,
  orderId: string | null | undefined,
  parcelEid?: string | null
): boolean {
  if (!orderId) return false
  const parsed = parseOrderAccessToken(token)
  if (!parsed) return false
  if (parsed.orderId !== orderId) return false
  if (
    parsed.parcelEid &&
    parcelEid?.trim() &&
    parsed.parcelEid !== parcelEid.trim()
  ) {
    return false
  }

  return true
}
