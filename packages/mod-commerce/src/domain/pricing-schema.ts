import { z } from "zod"

import { MAX_CENTS } from "./money.js"

export class TaxConfigurationError extends Error {
  readonly kind = "TaxConfigurationError" as const

  constructor(
    public readonly taxCategory: string,
    public readonly country: string,
    public readonly rateTableVersion: string
  ) {
    super(
      `[mod-commerce] No tax rate for "${taxCategory}" in ${country} (table ${rateTableVersion})`
    )
  }
}

export class PricingInvariantError extends Error {
  readonly kind = "PricingInvariantError" as const
}

const AdjustmentSourceSchema = z.object({
  type: z.enum([
    "promotion",
    "loyalty",
    "packaging",
    "delivery",
    "manual",
    "system",
  ]),
  ref: z.string().optional(),
})

export const AdjustmentSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["discount", "surcharge", "fee"]), // "rounding" removed: undefined semantics (F19/F20)
    labelKey: z.string().min(1),
    amountCents: z.number().int().nonnegative().max(MAX_CENTS),
    priority: z.number().int().min(0).max(1000).default(100),
    /** Only for discounts: reduce goods lines or reduce fees (e.g. free delivery). */
    target: z.enum(["lines", "fees"]).default("lines"),
    taxAllocation: z.enum(["follows_principal", "fixed_rate", "non_taxable"]),
    taxCategory: z.string().min(1).optional(),
    appliesToLineIds: z.array(z.string().min(1)).default([]),
    appliesToAdjustmentIds: z.array(z.string().min(1)).default([]),
    source: AdjustmentSourceSchema,
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.taxAllocation === "fixed_rate" && !a.taxCategory) {
      ctx.addIssue({
        code: "custom",
        message: "fixed_rate requires taxCategory (no default)",
      })
    }
    if (a.taxAllocation !== "fixed_rate" && a.taxCategory) {
      ctx.addIssue({
        code: "custom",
        message: "taxCategory only allowed with fixed_rate",
      })
    }
    if (a.kind === "discount" && a.taxAllocation !== "follows_principal") {
      ctx.addIssue({
        code: "custom",
        message: "discounts reduce the basis they target",
      })
    }
    if (a.kind !== "discount" && a.target !== "lines") {
      ctx.addIssue({
        code: "custom",
        message: "target is only meaningful for discounts",
      })
    }
  })
export type Adjustment = z.infer<typeof AdjustmentSchema>

const RatesBasisPointsSchema = z.record(
  z.string().min(1),
  z.number().int().min(0).max(10_000)
)

/** Rate tables SHIP WITH THE MODULE (code, reviewed, versioned). The envelope can only select a version. */
export const TaxRateTableSchema = z
  .object({
    version: z.string().min(1),
    country: z.string().length(2),
    effectiveFrom: z.iso.datetime({ offset: true }),
    effectiveTo: z.iso.datetime({ offset: true }).optional(),
    ratesBasisPoints: RatesBasisPointsSchema,
    exemptCategory: z.string().min(1), // must map to 0 bp
    ancillaryFallbackCategory: z.string().min(1), // explicit; used only when principal basis is 0
  })
  .strict()
export type TaxRateTable = z.infer<typeof TaxRateTableSchema>

const Cents = z.number().int().nonnegative().max(MAX_CENTS)

export const ComponentSchema = z.object({
  kind: z.enum(["line", "adjustment"]),
  ref: z.string().min(1), // lineId or adjustment id
  taxCategory: z.string().min(1),
  basisCents: Cents,
  netCents: Cents,
  vatCents: Cents,
  grossCents: Cents,
})
export type Component = z.infer<typeof ComponentSchema>

export const VatBucketSchema = z.object({
  taxCategory: z.string().min(1),
  rateBasisPoints: z.number().int().min(0).max(10_000),
  netCents: Cents,
  vatCents: Cents,
  grossCents: Cents,
})
export type VatBucket = z.infer<typeof VatBucketSchema>

export const DiscountOutcomeSchema = z.object({
  id: z.string().min(1),
  requestedCents: Cents,
  appliedCents: Cents,
  unappliedCents: Cents,
})
export type DiscountOutcome = z.infer<typeof DiscountOutcomeSchema>

export const PricingBreakdownSchema = z
  .object({
    schemaVersion: z.literal(2),
    configEpoch: z.number().int().nonnegative(),
    currency: z.string().length(3),
    country: z.string().length(2),
    priceListId: z.string().min(1),
    pricingMode: z.enum(["gross", "net"]),
    rateTableVersion: z.string().min(1),
    roundingPolicy: z.literal("half_away_from_zero"),
    vatRounding: z.literal("per_rate_bucket"),
    components: z.array(ComponentSchema),
    vatBuckets: z.array(VatBucketSchema),
    discounts: z.array(DiscountOutcomeSchema),
    subtotalBasisCents: Cents,
    appliedDiscountCents: Cents,
    feesBasisCents: Cents,
    totalNetCents: Cents,
    totalVatCents: Cents,
    totalGrossCents: Cents,
    paymentRequirement: z.enum(["none", "required"]),
  })
  .strict()
export type PricingBreakdown = z.infer<typeof PricingBreakdownSchema>
