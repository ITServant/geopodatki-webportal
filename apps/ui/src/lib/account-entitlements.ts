import {
  getFeatureLimit,
  isFeatureEnabled,
  resolveFeatureEntitlement,
  type FeatureEntitlementRow,
  type FeatureEntitlementTier,
  type FeatureKey,
} from "@itservant/mod-ops"

export type AccountPlanTier =
  | "free"
  | "pro"
  | "pro_plus"
  | "studio"
  | "institutional"

const KNOWN_FEATURE_TIERS = new Set<string>([
  "pro",
  "pro_plus",
  "studio",
  "institutional",
  "one_off",
])

type TierInput =
  | AccountPlanTier
  | FeatureEntitlementTier
  | string
  | null
  | undefined

function normalizeFeatureTier(tier: TierInput): FeatureEntitlementTier {
  if (tier && KNOWN_FEATURE_TIERS.has(tier)) {
    return tier as FeatureEntitlementTier
  }

  return "free"
}

/**
 * Resolves whether a canonical `feature_key` is enabled for the given account tier.
 * Uses `ops.feature_entitlement` seed (with optional live DB overrides).
 */
export function isTierFeatureEnabled(
  featureKey: FeatureKey,
  tier: TierInput,
  overrides?: readonly FeatureEntitlementRow[]
): boolean {
  return isFeatureEnabled(featureKey, normalizeFeatureTier(tier), overrides)
}

/**
 * Resolves the numeric limit for a canonical `feature_key` on the given account tier.
 */
export function getTierFeatureLimit(
  featureKey: FeatureKey,
  tier: TierInput,
  overrides?: readonly FeatureEntitlementRow[]
): number {
  return getFeatureLimit(featureKey, normalizeFeatureTier(tier), overrides)
}

export { resolveFeatureEntitlement }

/**
 * Returns true if the given subscription tier unlocks `X-API-Key` creation.
 * Pro, Pro+, Studio, and Institutional subscriptions all unlock API keys.
 */
export function canCreateApiKeys(
  tier: AccountPlanTier | string | null | undefined
): boolean {
  return getTierFeatureLimit("api_req_per_month", tier) > 0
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
