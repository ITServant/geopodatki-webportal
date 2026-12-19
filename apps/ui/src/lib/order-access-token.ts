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
  const secret =
    process.env.PROMO_SIGNING_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim()
  if (secret && secret.length >= 32) {
    return secret
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "PROMO_SIGNING_SECRET or BETTER_AUTH_SECRET (>= 32 chars) is required in production."
    )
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
  ttlSeconds = 7 * 24 * 3600
): string {
  const payload: OrderAccessTokenPayload = {
    orderId,
    parcelEid: parcelEid?.trim() || null,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("hex")
  const sig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("hex")

  return `${encoded}.${sig}`
}

export function verifyOrderAccessToken(
  token: string | null | undefined,
  orderId: string | null | undefined,
  parcelEid?: string | null
): boolean {
  if (!token || !orderId) return false
  const dotIdx = token.indexOf(".")
  if (dotIdx <= 0) return false

  const encoded = token.slice(0, dotIdx)
  const sig = token.slice(dotIdx + 1)
  if (!encoded || !sig) return false

  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("hex")

  const sigBuf = Buffer.from(sig, "utf8")
  const expBuf = Buffer.from(expectedSig, "utf8")
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return false
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "hex").toString("utf8")
    ) as Partial<OrderAccessTokenPayload>
    if (
      typeof parsed.exp !== "number" ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return false
    }
    if (parsed.orderId !== orderId) {
      return false
    }
    if (
      parsed.parcelEid &&
      parcelEid?.trim() &&
      parsed.parcelEid !== parcelEid.trim()
    ) {
      return false
    }

    return true
  } catch {
    return false
  }
}
