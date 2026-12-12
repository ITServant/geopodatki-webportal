export type VatRateOption = 0 | 9.5 | 22

export const DEFAULT_NET_TO_GROSS_FACTOR_PCT = 82

export interface IzracunInput {
  landPriceEur: number
  areaM2: number
  fi?: number | null
  btpM2: number
  netFactorPct: number
  buildCostPerM2: number
  utilityContributionEur: number
  designSupervisionEur: number
  salePricePerM2: number
  vatRatePct: VatRateOption
}

export interface IzracunResult {
  maxPermissibleBtpM2: number | null
  exceedsMaxBtp: boolean
  netSellableM2: number
  constructionCostEur: number
  totalCostEur: number
  netRevenueEur: number
  vatAmountEur: number
  grossRevenueWithVatEur: number
  netMarginEur: number
  roiPct: number
}

export function computeMaxPermissibleBtpM2(
  areaM2: number,
  fi: number | null | undefined
): number | null {
  if (!Number.isFinite(areaM2) || areaM2 <= 0) return null
  if (fi === null || fi === undefined || !Number.isFinite(fi) || fi <= 0) {
    return null
  }

  return Math.round(areaM2 * fi)
}

export function calculateIzracun(input: IzracunInput): IzracunResult {
  const safeArea = Math.max(1, input.areaM2)
  const safeBtp = Math.max(0, input.btpM2)
  const safeFactor = Math.min(100, Math.max(10, input.netFactorPct))
  const maxPermissibleBtpM2 = computeMaxPermissibleBtpM2(safeArea, input.fi)
  const exceedsMaxBtp =
    maxPermissibleBtpM2 !== null && safeBtp > maxPermissibleBtpM2

  const netSellableM2 = safeBtp * (safeFactor / 100)
  const constructionCostEur = safeBtp * Math.max(0, input.buildCostPerM2)
  const totalCostEur =
    Math.max(0, input.landPriceEur) +
    constructionCostEur +
    Math.max(0, input.utilityContributionEur) +
    Math.max(0, input.designSupervisionEur)

  const netRevenueEur = netSellableM2 * Math.max(0, input.salePricePerM2)
  const vatAmountEur = netRevenueEur * (input.vatRatePct / 100)
  const grossRevenueWithVatEur = netRevenueEur + vatAmountEur
  const netMarginEur = netRevenueEur - totalCostEur
  const roiPct = totalCostEur > 0 ? (netMarginEur / totalCostEur) * 100 : 0

  return {
    maxPermissibleBtpM2,
    exceedsMaxBtp,
    netSellableM2,
    constructionCostEur,
    totalCostEur,
    netRevenueEur,
    vatAmountEur,
    grossRevenueWithVatEur,
    netMarginEur,
    roiPct,
  }
}
