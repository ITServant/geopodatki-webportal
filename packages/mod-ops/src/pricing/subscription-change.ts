import { ANNUAL_BUSINESS_RATE_CARD, BUSINESS_RATE_CARD } from "./catalog.js"

export const PLAN_CHANGE_SKUS = [
  "b2b_pro_monthly",
  "b2b_pro_annual",
  "b2b_pro_plus_monthly",
  "b2b_pro_plus_annual",
  "b2b_studio_monthly",
  "b2b_studio_annual",
] as const

export type PlanChangeSku = (typeof PLAN_CHANGE_SKUS)[number]

export type PlanChangeDirection = "upgrade" | "downgrade" | "same"

export type PlanChangeReason =
  | "same"
  | "tier_upgrade"
  | "cycle_upgrade"
  | "tier_downgrade"
  | "cycle_downgrade"
  | "tier_upgrade_cycle_switch"

export interface PlanChangeClassification {
  direction: PlanChangeDirection
  changeReason: PlanChangeReason
}

export const TIER_RANK = {
  pro: 1,
  pro_plus: 2,
  studio: 3,
} as const

export interface StripePeriodSource {
  current_period_start?: number | null
  current_period_end?: number | null
  items?: {
    data?: {
      current_period_start?: number | null
      current_period_end?: number | null
    }[]
  }
}

/**
 * Extracts `current_period_start` and `current_period_end` safely across
 * Stripe API versions (root fields pre-2025-03-31.basil vs `items.data[0]`
 * on 2025-03-31.basil+).
 */
export function extractStripeSubscriptionPeriod(
  sub: StripePeriodSource | null | undefined
): { periodStartSec: number | null; periodEndSec: number | null } {
  const firstItem = sub?.items?.data?.[0]
  const periodStartSec =
    typeof sub?.current_period_start === "number"
      ? sub.current_period_start
      : typeof firstItem?.current_period_start === "number"
        ? firstItem.current_period_start
        : null
  const periodEndSec =
    typeof sub?.current_period_end === "number"
      ? sub.current_period_end
      : typeof firstItem?.current_period_end === "number"
        ? firstItem.current_period_end
        : null

  return { periodStartSec, periodEndSec }
}

export interface PlanChangeSpec {
  sku: PlanChangeSku
  tier: "pro" | "pro_plus" | "studio"
  nameSl: string
  billingPeriod: "monthly" | "annual"
  stripeInterval: "month" | "year"
  amountEur: number
  amountCents: number
  monthlyEquivalentEur: number
}

const PLAN_CHANGE_SKU_SET = new Set<string>(PLAN_CHANGE_SKUS)

const ALL_B2B_CARDS = [...BUSINESS_RATE_CARD, ...ANNUAL_BUSINESS_RATE_CARD]

export function isPlanChangeSku(sku: string): sku is PlanChangeSku {
  return PLAN_CHANGE_SKU_SET.has(sku)
}

export function getPlanChangeSpec(sku: string): PlanChangeSpec | null {
  if (!isPlanChangeSku(sku)) return null
  const item = ALL_B2B_CARDS.find((c) => c.sku === sku)
  if (!item) return null
  const tier = sku.startsWith("b2b_studio")
    ? "studio"
    : sku.startsWith("b2b_pro_plus")
      ? "pro_plus"
      : "pro"
  const billingPeriod = item.billingPeriod === "annual" ? "annual" : "monthly"

  return {
    sku,
    tier,
    nameSl: item.nameSl,
    billingPeriod,
    stripeInterval: billingPeriod === "annual" ? "year" : "month",
    amountEur: item.amountEur,
    amountCents: Math.round(item.amountEur * 100),
    monthlyEquivalentEur: item.annualMonthlyEur ?? item.amountEur,
  }
}

/**
 * Classifies a B2B subscription plan/cycle switch using BOTH tier rank and
 * actual cycle invoice amounts (`amountEur`):
 * - Any tier downgrade (e.g. `Studio monthly 199 EUR -> Pro annual 470.40 EUR`)
 *   is ALWAYS scheduled for `current_period_end` so features are never stripped
 *   mid-cycle.
 * - Any switch where `target.amountCents < current.amountCents` (including
 *   `Pro annual 470.40 EUR -> Studio monthly 199 EUR`) is scheduled for
 *   `current_period_end` to avoid 0 EUR / negative proration invoices.
 * - `changeReason` distinguishes `tier_upgrade_cycle_switch` from a real
 *   `tier_downgrade` so the UI never labels an annual->monthly tier upgrade as
 *   "Znižanje paketa".
 */
export function classifyPlanChangeDetails(
  currentSku: string,
  targetSku: string
): PlanChangeClassification {
  if (currentSku === targetSku) {
    return { direction: "same", changeReason: "same" }
  }
  const current = getPlanChangeSpec(currentSku)
  const target = getPlanChangeSpec(targetSku)
  if (!current || !target) {
    return { direction: "upgrade", changeReason: "tier_upgrade" }
  }

  const currentRank = TIER_RANK[current.tier]
  const targetRank = TIER_RANK[target.tier]

  if (targetRank < currentRank) {
    return { direction: "downgrade", changeReason: "tier_downgrade" }
  }
  if (target.amountCents < current.amountCents) {
    if (targetRank > currentRank) {
      return {
        direction: "downgrade",
        changeReason: "tier_upgrade_cycle_switch",
      }
    }

    return { direction: "downgrade", changeReason: "cycle_downgrade" }
  }
  if (target.amountCents > current.amountCents) {
    return {
      direction: "upgrade",
      changeReason: targetRank > currentRank ? "tier_upgrade" : "cycle_upgrade",
    }
  }

  return { direction: "same", changeReason: "same" }
}

export function classifyPlanChange(
  currentSku: string,
  targetSku: string
): PlanChangeDirection {
  return classifyPlanChangeDetails(currentSku, targetSku).direction
}

export function resolvePlanChangeSkuFromAmount(
  amountCents: number | null | undefined,
  interval: string | null | undefined
): PlanChangeSku | null {
  if (typeof amountCents !== "number" || !Number.isFinite(amountCents)) {
    return null
  }
  const normalizedInterval =
    interval === "year" || interval === "annual"
      ? "year"
      : interval === "month" || interval === "monthly"
        ? "month"
        : null
  if (!normalizedInterval) return null
  for (const sku of PLAN_CHANGE_SKUS) {
    const spec = getPlanChangeSpec(sku)
    if (
      spec &&
      spec.stripeInterval === normalizedInterval &&
      spec.amountCents === amountCents
    ) {
      return sku
    }
  }

  return null
}

export function getAllPlanChangeSpecs(): PlanChangeSpec[] {
  return PLAN_CHANGE_SKUS.map((sku) => getPlanChangeSpec(sku)).filter(
    (spec): spec is PlanChangeSpec => spec !== null
  )
}
