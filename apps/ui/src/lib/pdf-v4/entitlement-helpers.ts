import { isFeatureEnabled, resolveTierFromSku } from "@itservant/mod-ops"

import type { ReportV4Input } from "./types"

export type PartnerBrandMode = "standard" | "co_brand" | "white_label"

/**
 * Clamps a partner's requested PDF branding mode to the modes permitted by
 * their active subscription SKU according to `ops.feature_entitlement`:
 * - `pro` / lower -> `standard` (no co-brand, no white-label)
 * - `pro_plus` -> `co_brand` only (`white_label` clamped to `co_brand`)
 * - `studio` -> `co_brand` and `white_label`
 */
export function resolveAllowedPartnerBrandMode(
  sku: string | null | undefined,
  requestedMode: string | null | undefined
): PartnerBrandMode {
  if (requestedMode !== "co_brand" && requestedMode !== "white_label") {
    return "standard"
  }
  const tier = resolveTierFromSku(sku)
  const allowWhiteLabel = isFeatureEnabled("branding_white_label", tier)
  const allowCoBrand = isFeatureEnabled("branding_co_brand", tier)

  if (requestedMode === "white_label") {
    if (allowWhiteLabel) return "white_label"
    if (allowCoBrand) return "co_brand"

    return "standard"
  }

  return allowCoBrand ? "co_brand" : "standard"
}

export interface ComputePdfInvestorMetricsInput {
  investorUnlocked: boolean
  archetype: string
  etnSales?: null | {
    suppressed?: boolean
    medianEurM2?: number | null
    p25EurM2?: number | null
    p75EurM2?: number | null
    sampleCount?: number | null
  }
  etnRentals?: null | {
    suppressed?: boolean
    medianEurM2?: number | null
    sampleCount?: number | null
  }
  pricePercentileInKo?: number | null
}

/**
 * Computes investor rental-yield metrics for `pdf_report_investor` (19,90 €)
 * on `STANOVANJE` subjects using the canonical `s55-derived-metrics` formula.
 * Returns `null` when not unlocked or when archetype is not `STANOVANJE`.
 * Never fabricates numbers when rental or sales comps are missing/suppressed.
 */
export function computePdfInvestorMetrics(
  input: ComputePdfInvestorMetricsInput
): ReportV4Input["investorMetrics"] {
  if (!input.investorUnlocked || input.archetype !== "STANOVANJE") {
    return null
  }

  const salesMedian =
    input.etnSales && !input.etnSales.suppressed
      ? (input.etnSales.medianEurM2 ?? null)
      : null
  const rentMedian =
    input.etnRentals && !input.etnRentals.suppressed
      ? (input.etnRentals.medianEurM2 ?? null)
      : null

  const grossRentalYieldPct =
    rentMedian != null && salesMedian != null && salesMedian > 0
      ? Number((((rentMedian * 12) / salesMedian) * 100).toFixed(2))
      : null
  const paybackYears =
    grossRentalYieldPct !== null && grossRentalYieldPct > 0
      ? Number((100 / grossRentalYieldPct).toFixed(1))
      : null

  const p25 = input.etnSales?.p25EurM2 ?? null
  const p75 = input.etnSales?.p75EurM2 ?? null
  const iqrMedianDispersionPct =
    p25 != null && p75 != null && salesMedian != null && salesMedian > 0
      ? Number((((p75 - p25) / salesMedian) * 100).toFixed(1))
      : null

  const sampleCount =
    input.etnSales && !input.etnSales.suppressed
      ? (input.etnSales.sampleCount ?? 0)
      : 0

  return {
    grossRentalYieldPct,
    paybackYears,
    pricePercentileInKo: input.pricePercentileInKo ?? null,
    iqrMedianDispersionPct,
    sampleCount,
  }
}
