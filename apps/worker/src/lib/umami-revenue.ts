export interface ServerOrderPaidEventInput {
  amountCents: number
  paymentMethod: string
  sku: string
  flow: "b2c" | "b2b"
  promoUsed?: boolean
  isTestMode?: boolean
  hostname?: string
}

const DEFAULT_HOSTNAME = "geopodatki.si"
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const UMAMI_TIMEOUT_MS = 2000

/**
 * Normalizes order payment method into a zero-PII Umami dimension.
 */
function normalizeMethod(raw: string): "card" | "sepa" {
  const lower = raw.trim().toLowerCase()
  if (
    lower.includes("bank") ||
    lower.includes("sepa") ||
    lower.includes("upn")
  ) {
    return "sepa"
  }

  return "card"
}

/**
 * Sends authoritative server-side `order_paid_confirmed` revenue event to
 * self-hosted Umami (`${UMAMI_INTERNAL_URL}/api/send`).
 *
 * Guarantees:
 * - Zero PII (no email, name, tax ID, orderId, parcel number, or promo string).
 * - Non-blocking and fault-tolerant (timeout <= 2s, never throws).
 * - Skips test-mode orders and missing env configuration cleanly.
 */
export async function sendOrderPaidUmamiEvent(
  input: ServerOrderPaidEventInput
): Promise<boolean> {
  if (input.isTestMode) return false

  const baseUrl = process.env.UMAMI_INTERNAL_URL?.trim().replace(/\/+$/, "")
  const websiteId = (
    process.env.UMAMI_WEBSITE_ID?.trim() ||
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim() ||
    ""
  ).trim()

  if (!baseUrl || !websiteId) return false

  const revenueEur = Number(
    (Math.max(0, Number(input.amountCents) || 0) / 100).toFixed(2)
  )
  const method = normalizeMethod(input.paymentMethod)
  const hostname =
    input.hostname?.trim() ||
    process.env.UMAMI_SITE_HOSTNAME?.trim() ||
    DEFAULT_HOSTNAME

  const payload = {
    type: "event",
    payload: {
      website: websiteId,
      hostname,
      url: input.flow === "b2b" ? "/narocilo/b2b" : "/analiza/:ko/:st",
      name: "order_paid_confirmed",
      data: {
        revenue: revenueEur,
        currency: "EUR",
        method,
        sku: input.sku.slice(0, 64),
        flow: input.flow,
        promo_used: Boolean(input.promoUsed),
      },
    },
  }

  try {
    const res = await fetch(`${baseUrl}/api/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(UMAMI_TIMEOUT_MS),
    })

    return res.ok
  } catch {
    return false
  }
}
