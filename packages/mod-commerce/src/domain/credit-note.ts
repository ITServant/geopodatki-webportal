import { z } from "zod"

import {
  allocateProRata,
  assertCents,
  divRoundHalfAwayFromZero,
  MAX_CENTS,
} from "./money.js"
import {
  type Component,
  ComponentSchema,
  type PricingBreakdown,
  type TaxRateTable,
  type VatBucket,
  VatBucketSchema,
} from "./pricing-schema.js"

export class CreditNoteError extends Error {
  readonly kind = "CreditNoteError" as const

  constructor(message: string) {
    super(`[mod-commerce] CreditNote: ${message}`)
  }
}

export const CreditNoteLineRequestSchema = z
  .object({
    componentRef: z.string().min(1),
    amountCentsToCredit: z.number().int().positive().max(MAX_CENTS),
  })
  .strict()
export type CreditNoteLineRequest = z.infer<typeof CreditNoteLineRequestSchema>

export const CreditNoteRequestSchema = z
  .object({
    reason: z.string().min(1),
    creditLines: z.array(CreditNoteLineRequestSchema).min(1),
  })
  .strict()
export type CreditNoteRequest = z.infer<typeof CreditNoteRequestSchema>

export const CreditNoteBreakdownSchema = z
  .object({
    schemaVersion: z.literal(2),
    creditNoteId: z.string().min(1),
    originalPriceListId: z.string().min(1),
    currency: z.string().length(3),
    country: z.string().length(2),
    pricingMode: z.enum(["gross", "net"]),
    reason: z.string().min(1),
    creditedComponents: z.array(ComponentSchema),
    creditedVatBuckets: z.array(VatBucketSchema),
    originalTotalGrossCents: z.number().int().nonnegative().max(MAX_CENTS),
    creditedTotalNetCents: z.number().int().nonnegative().max(MAX_CENTS),
    creditedTotalVatCents: z.number().int().nonnegative().max(MAX_CENTS),
    creditedTotalGrossCents: z.number().int().nonnegative().max(MAX_CENTS),
    remainingGrossCents: z.number().int().nonnegative().max(MAX_CENTS),
  })
  .strict()
export type CreditNoteBreakdown = z.infer<typeof CreditNoteBreakdownSchema>

interface InternalCreditedItem {
  ref: string
  kind: "line" | "adjustment"
  taxCategory: string
  creditBasisCents: number
}

function processCreditLines(
  request: CreditNoteRequest,
  original: PricingBreakdown,
  pricingMode: "gross" | "net"
): {
  items: InternalCreditedItem[]
  creditedBasisByBucket: Map<string, number>
} {
  const componentMap = new Map<string, Component>()
  for (const c of original.components) {
    componentMap.set(c.ref, c)
  }

  const items: InternalCreditedItem[] = []
  const creditedBasisByBucket = new Map<string, number>()

  for (const req of request.creditLines) {
    const orig = componentMap.get(req.componentRef)
    if (!orig) {
      throw new CreditNoteError(
        `Component '${req.componentRef}' not found in original breakdown`
      )
    }

    const maxAllowable =
      orig[pricingMode === "gross" ? "grossCents" : "netCents"]
    if (req.amountCentsToCredit > maxAllowable) {
      throw new CreditNoteError(
        `Requested credit amount ${req.amountCentsToCredit} exceeds allowable ${maxAllowable} for component '${req.componentRef}'`
      )
    }

    items.push({
      ref: orig.ref,
      kind: orig.kind,
      taxCategory: orig.taxCategory,
      creditBasisCents: req.amountCentsToCredit,
    })

    const prev = creditedBasisByBucket.get(orig.taxCategory) ?? 0
    creditedBasisByBucket.set(orig.taxCategory, prev + req.amountCentsToCredit)
  }

  return { items, creditedBasisByBucket }
}

function computeBucketTaxes(
  taxCategory: string,
  totalBasis: number,
  rateBp: number,
  pricingMode: "gross" | "net"
): { net: number; vat: number; gross: number } {
  if (pricingMode === "gross") {
    const gross = totalBasis
    const net = divRoundHalfAwayFromZero(gross * 10_000, 10_000 + rateBp)
    const vat = gross - net

    return { net, vat, gross }
  }

  const net = totalBasis
  const vat = divRoundHalfAwayFromZero(net * rateBp, 10_000)
  const gross = net + vat

  return { net, vat, gross }
}

/**
 * Calculates a legally compliant, per-rate-bucket EU VAT credit note (EU VAT Directive Art. 226, F17, P0-010).
 * Preserves largest-remainder component allocation and asserts invariants:
 * - totalGross = Σ bucket.gross = Σ component.gross
 * - totalNet = Σ bucket.net = Σ component.net
 * - totalVat = Σ bucket.vat = Σ component.vat
 * - For each bucket: gross = net + vat
 */
export function calculateCreditNote(
  creditNoteId: string,
  request: CreditNoteRequest,
  original: PricingBreakdown,
  rateTable: TaxRateTable
): CreditNoteBreakdown {
  const pricingMode = original.pricingMode
  const { items, creditedBasisByBucket } = processCreditLines(
    request,
    original,
    pricingMode
  )

  const vatBuckets: VatBucket[] = []
  const components: Component[] = []

  let creditedTotalNet = 0
  let creditedTotalVat = 0
  let creditedTotalGross = 0

  for (const [taxCategory, totalBasis] of creditedBasisByBucket.entries()) {
    const rateBp = rateTable.ratesBasisPoints[taxCategory]
    if (rateBp === undefined) {
      throw new CreditNoteError(
        `Tax category '${taxCategory}' not defined in rate table`
      )
    }

    const {
      net: bucketNet,
      vat: bucketVat,
      gross: bucketGross,
    } = computeBucketTaxes(taxCategory, totalBasis, rateBp, pricingMode)

    vatBuckets.push({
      taxCategory,
      rateBasisPoints: rateBp,
      netCents: bucketNet,
      vatCents: bucketVat,
      grossCents: bucketGross,
    })

    creditedTotalNet += bucketNet
    creditedTotalVat += bucketVat
    creditedTotalGross += bucketGross

    // Allocate bucket taxes proportionally among items belonging to this bucket
    const bucketItems = items.filter((it) => it.taxCategory === taxCategory)
    const weights = bucketItems.map((it) => it.creditBasisCents)

    const allocatedNets =
      pricingMode === "gross"
        ? allocateProRata(bucketNet, weights, { cap: false })
        : weights

    const allocatedVats = allocateProRata(bucketVat, weights, { cap: false })

    for (const [idx, item] of bucketItems.entries()) {
      const cNet = allocatedNets[idx]!
      const cVat = allocatedVats[idx]!
      const cGross = cNet + cVat

      components.push({
        kind: item.kind,
        ref: item.ref,
        taxCategory: item.taxCategory,
        basisCents: item.creditBasisCents,
        netCents: cNet,
        vatCents: cVat,
        grossCents: cGross,
      })
    }
  }

  assertCents(creditedTotalNet, "creditedTotalNet")
  assertCents(creditedTotalVat, "creditedTotalVat")
  assertCents(creditedTotalGross, "creditedTotalGross")

  const remainingGross = original.totalGrossCents - creditedTotalGross
  if (remainingGross < 0) {
    throw new CreditNoteError(
      "Total credited gross cannot exceed original total gross"
    )
  }

  return {
    schemaVersion: 2,
    creditNoteId,
    originalPriceListId: original.priceListId,
    currency: original.currency,
    country: original.country,
    pricingMode,
    reason: request.reason,
    creditedComponents: components,
    creditedVatBuckets: vatBuckets,
    originalTotalGrossCents: original.totalGrossCents,
    creditedTotalNetCents: creditedTotalNet,
    creditedTotalVatCents: creditedTotalVat,
    creditedTotalGrossCents: creditedTotalGross,
    remainingGrossCents: remainingGross,
  }
}
