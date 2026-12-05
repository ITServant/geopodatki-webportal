export const BRAND_IDS = ["default"] as const
export type BrandId = string

export function isBrandId(value: string): value is BrandId {
  return value.trim().length > 0
}

export type CurrencyCode = "EUR"

export interface Money {
  readonly amountMinor: number
  readonly currency: CurrencyCode
}

export function assertIntegerMinorUnits(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError(
      `Money amountMinor must be a safe integer (received ${String(amountMinor)})`
    )
  }

  return amountMinor
}

export function money(
  amountMinor: number,
  currency: CurrencyCode = "EUR"
): Money {
  return {
    amountMinor: assertIntegerMinorUnits(amountMinor),
    currency,
  }
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`)
  }

  return money(a.amountMinor + b.amountMinor, a.currency)
}

export function subtractMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`)
  }

  return money(a.amountMinor - b.amountMinor, a.currency)
}

export function multiplyMoney(m: Money, factor: number): Money {
  if (!Number.isSafeInteger(factor) || factor < 0) {
    throw new RangeError(
      `Factor must be a non-negative integer: ${String(factor)}`
    )
  }

  return money(m.amountMinor * factor, m.currency)
}

export type Sku = string & { readonly __brand: "Sku" }

export function parseSku(raw: string): Sku {
  const trimmed = raw.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9-]{2,63}$/.test(trimmed)) {
    throw new RangeError(`Invalid SKU format: ${raw}`)
  }

  return trimmed as Sku
}

/**
 * Wall-clock date range in `Europe/Ljubljana` (YYYY-MM-DD, inclusive start, exclusive end)
 * corresponding to PostgreSQL `daterange` for billing_days.
 */
export interface DateRange {
  readonly startDate: string
  readonly endDate: string
  readonly timeZone: "Europe/Ljubljana"
}

/**
 * Instant timestamp range corresponding to PostgreSQL `tstzrange` for allocations.
 */
export interface TstzRange {
  readonly start: Date
  readonly end: Date
}

const LJUBLJANA_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Ljubljana",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

export function toLjubljanaDateString(instant: Date): string {
  return LJUBLJANA_DATE_FMT.format(instant)
}

/**
 * Compute calendar billing days in `Europe/Ljubljana` without UTC ms-division drift
 * across March (+1h) and October (-1h) DST transitions.
 */
export function countBillingDaysLjubljana(
  startInstant: Date,
  endInstant: Date
): number {
  if (endInstant.getTime() <= startInstant.getTime()) {
    throw new RangeError("End instant must be strictly after start instant")
  }

  const startLocal = toLjubljanaDateString(startInstant)
  const endLocal = toLjubljanaDateString(endInstant)

  const [sy, sm, sd] = startLocal.split("-").map(Number) as [
    number,
    number,
    number,
  ]
  const [ey, em, ed] = endLocal.split("-").map(Number) as [
    number,
    number,
    number,
  ]

  const startUtcMidnight = Date.UTC(sy, sm - 1, sd)
  const endUtcMidnight = Date.UTC(ey, em - 1, ed)
  const diffDays = Math.round((endUtcMidnight - startUtcMidnight) / 86_400_000)

  return Math.max(1, diffDays)
}

export interface QuoteRequestLine {
  readonly sku: Sku
  readonly quantity: number
  readonly period: TstzRange
  readonly variantKey?: string
}

export interface QuoteResult {
  readonly brandId: BrandId
  readonly totalMinor: number
  readonly currency: CurrencyCode
  readonly billingDays: number
}

export interface QuotePort {
  createQuote: (input: {
    brandId: BrandId
    requesterEmail: string
    lines: readonly QuoteRequestLine[]
  }) => Promise<QuoteResult>
}

export interface PricingPort {
  priceItem: (input: {
    sku: Sku
    quantity: number
    billingDays: number
    variantKey?: string
  }) => Promise<Money>
}

export interface AvailabilityPort {
  checkAvailable: (input: {
    brandId: BrandId
    assetId: string
    period: TstzRange
  }) => Promise<boolean>
}

export interface AccountingBatchInput {
  readonly brandId: BrandId
  readonly batchId: string
  readonly idempotencyKey: string
  readonly clientVatId: string | null
  readonly reverseCharge: boolean
  readonly totalNetMinor: number
  readonly totalVatMinor: number
}

export interface AccountingPort {
  pushDraftBatch: (
    batch: AccountingBatchInput
  ) => Promise<{ externalId: string }>
}

export interface MailPort {
  sendTransactional: (input: {
    to: string
    subject: string
    templateId: string
    variables: Record<string, string | number | boolean>
  }) => Promise<void>
}
