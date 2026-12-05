import { assertIntegerMinorUnits, money, type Money } from "@repo/types"

export interface RentalTierSchedule {
  readonly dailyMinor: number
  readonly weeklyMinor?: number
  readonly monthlyMinor?: number
  readonly minRentalDays?: number
}

export interface RentalVariantOption {
  readonly variantKey: string
  readonly deltaMinor: number
}

export interface RentalCatalogProduct {
  readonly sku: string
  readonly schedule: RentalTierSchedule
  readonly variants?: readonly RentalVariantOption[]
}

export function filterEligibleProducts<
  T extends { schedule: RentalTierSchedule },
>(products: readonly T[], requestedDays: number): T[] {
  return products.filter(
    (product) => requestedDays >= (product.schedule.minRentalDays ?? 1)
  )
}

export function resolveVariantDeltaMinor(
  variants: readonly RentalVariantOption[] | undefined,
  variantKey: string | undefined
): number {
  if (!variantKey || !variants) return 0
  const found = variants.find((v) => v.variantKey === variantKey)
  if (!found) {
    throw new RangeError(`Unknown variantKey: ${variantKey}`)
  }

  return assertIntegerMinorUnits(found.deltaMinor)
}

/**
 * Monotonic tier pricing in integer minor units (EUR cents):
 * - Daily rate applies for 1..6 days, capped at weekly rate if weekly <= daily * 6.
 * - Weekly rate applies per 7-day block + monotonic remainder capped at weekly rate.
 * - Monthly rate applies per 30-day block + monotonic remainder capped at monthly rate.
 * Guarantees `price(n + 1) >= price(n)` for all n >= 1.
 */
export function computeMonotonicTierTotalMinor(
  schedule: RentalTierSchedule,
  days: number,
  variantDeltaPerDayMinor = 0
): number {
  if (!Number.isSafeInteger(days) || days < 1) {
    throw new RangeError(
      `Billing days must be >= 1 integer (got ${String(days)})`
    )
  }

  const daily =
    assertIntegerMinorUnits(schedule.dailyMinor) +
    assertIntegerMinorUnits(variantDeltaPerDayMinor)
  if (daily < 0) {
    throw new RangeError("Effective daily rate cannot be negative")
  }

  const weekly =
    schedule.weeklyMinor !== undefined
      ? Math.min(
          assertIntegerMinorUnits(schedule.weeklyMinor) +
            assertIntegerMinorUnits(variantDeltaPerDayMinor) * 7,
          daily * 7
        )
      : daily * 7

  const monthly =
    schedule.monthlyMinor !== undefined
      ? Math.min(
          assertIntegerMinorUnits(schedule.monthlyMinor) +
            assertIntegerMinorUnits(variantDeltaPerDayMinor) * 30,
          weekly * 4 + daily * 2
        )
      : weekly * 4 + daily * 2

  const fullMonths = Math.floor(days / 30)
  const remAfterMonths = days % 30

  const fullWeeks = Math.floor(remAfterMonths / 7)
  const remDays = remAfterMonths % 7

  const remDaysCost = Math.min(remDays * daily, weekly)
  const subMonthCost = Math.min(fullWeeks * weekly + remDaysCost, monthly)

  return fullMonths * monthly + subMonthCost
}

export function resolveRentalLinePrice(params: {
  product: RentalCatalogProduct
  quantity: number
  days: number
  variantKey?: string
}): Money {
  if (!Number.isSafeInteger(params.quantity) || params.quantity < 1) {
    throw new RangeError(`Quantity must be >= 1 integer`)
  }

  const minDays = params.product.schedule.minRentalDays ?? 1
  if (params.days < minDays) {
    throw new RangeError(
      `Product ${params.product.sku} requires minimum ${minDays} days (requested ${params.days})`
    )
  }

  const variantDelta = resolveVariantDeltaMinor(
    params.product.variants,
    params.variantKey
  )
  const perUnitMinor = computeMonotonicTierTotalMinor(
    params.product.schedule,
    params.days,
    variantDelta
  )

  return money(perUnitMinor * params.quantity, "EUR")
}
