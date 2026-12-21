export type AccountPlanTier = "free" | "pro" | "pro_plus" | "studio"

const API_KEY_ELIGIBLE_TIERS = new Set<string>(["pro", "pro_plus", "studio"])

/**
 * Returns true if the given subscription tier unlocks `X-API-Key` creation.
 * Pro, Pro+, and Studio subscriptions all unlock API keys.
 */
export function canCreateApiKeys(
  tier: AccountPlanTier | string | null | undefined
): boolean {
  if (!tier) return false

  return API_KEY_ELIGIBLE_TIERS.has(tier)
}

/**
 * Groups an ISO 11649 RF reference into 4-character blocks for readability
 * (e.g. "RF430000000000001234" -> "RF43 0000 0000 0000 1234").
 */
export function formatGroupedRfReference(
  rf: string | null | undefined
): string {
  if (!rf) return ""
  const compact = rf.replaceAll(/\s+/g, "").toUpperCase()
  if (!compact) return ""

  return compact.replaceAll(/(.{4})(?=.)/g, "$1 ")
}

const ABANDONED_CARD_THRESHOLD_MS = 60 * 60 * 1000

/**
 * Returns true when a Stripe card checkout session has remained in `pending`
 * for more than 60 minutes (abandoned checkout).
 */
export function isAbandonedPendingCardOrder(
  order: {
    paymentMethod: string
    paymentState: string
    createdAt: string
  },
  nowMs: number = Date.now()
): boolean {
  if (order.paymentState !== "pending") return false
  if (order.paymentMethod === "bank_transfer") return false
  const createdMs = Date.parse(order.createdAt)
  if (!Number.isFinite(createdMs)) return false

  return nowMs - createdMs > ABANDONED_CARD_THRESHOLD_MS
}
