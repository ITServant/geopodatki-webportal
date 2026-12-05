import { describe, expect, it } from "vitest"

import type { CartItem } from "../domain/cart-schema.js"
import {
  calculateCreditNote,
  CreditNoteError,
  type CreditNoteRequest,
} from "../domain/credit-note.js"
import { calculateCartPricing } from "../domain/pricing-engine.js"
import type { TaxRateTable } from "../domain/pricing-schema.js"

describe("P0-010 Credit Note Engine (EU VAT Directive Art. 226, F17)", () => {
  const rateTable: TaxRateTable = {
    version: "2026.1",
    country: "SI",
    effectiveFrom: "2026-01-01T00:00:00Z",
    ratesBasisPoints: {
      standard: 2200,
      reduced: 950,
      zero: 0,
    },
    exemptCategory: "zero",
    ancillaryFallbackCategory: "standard",
  }

  function createPricing() {
    const items: CartItem[] = [
      {
        lineId: "line-item-1",
        itemId: "p1",
        name: "Item 1",
        quantity: 1,
        basePriceCents: 1220, // 22% VAT -> 1000 net + 220 vat
        taxCategory: "standard",
        selected: [],
        requiresPackaging: false,
        metadata: {},
      },
      {
        lineId: "line-item-2",
        itemId: "p2",
        name: "Item 2",
        quantity: 1,
        basePriceCents: 1095, // 9.5% VAT -> 1000 net + 95 vat
        taxCategory: "reduced",
        selected: [],
        requiresPackaging: false,
        metadata: {},
      },
      {
        lineId: "line-item-3",
        itemId: "p3",
        name: "Item 3",
        quantity: 1,
        basePriceCents: 500, // 0% VAT -> 500 net + 0 vat
        taxCategory: "zero",
        selected: [],
        requiresPackaging: false,
        metadata: {},
      },
    ]

    return calculateCartPricing({
      currency: "EUR",
      priceListId: "pl-2026",
      pricingMode: "gross",
      taxTable: rateTable,
      items,
      adjustments: [],
      configEpoch: 1,
    })
  }

  it("calculates a full credit note for all items with exact VAT reversal", () => {
    const original = createPricing()
    const request: CreditNoteRequest = {
      reason: "Customer cancelled entire order",
      creditLines: [
        { componentRef: "line-item-1", amountCentsToCredit: 1220 },
        { componentRef: "line-item-2", amountCentsToCredit: 1095 },
        { componentRef: "line-item-3", amountCentsToCredit: 500 },
      ],
    }

    const cn = calculateCreditNote("cn-001", request, original, rateTable)

    expect(cn.creditedTotalGrossCents).toBe(original.totalGrossCents)
    expect(cn.creditedTotalNetCents).toBe(original.totalNetCents)
    expect(cn.creditedTotalVatCents).toBe(original.totalVatCents)
    expect(cn.remainingGrossCents).toBe(0)

    // Invariants
    const sumNet = cn.creditedVatBuckets.reduce((acc, b) => acc + b.netCents, 0)
    const sumVat = cn.creditedVatBuckets.reduce((acc, b) => acc + b.vatCents, 0)
    const sumGross = cn.creditedVatBuckets.reduce(
      (acc, b) => acc + b.grossCents,
      0
    )

    expect(sumNet).toBe(cn.creditedTotalNetCents)
    expect(sumVat).toBe(cn.creditedTotalVatCents)
    expect(sumGross).toBe(cn.creditedTotalGrossCents)
    expect(cn.creditedTotalGrossCents).toBe(
      cn.creditedTotalNetCents + cn.creditedTotalVatCents
    )
  })

  it("calculates a partial credit note for a single item", () => {
    const original = createPricing()
    const request: CreditNoteRequest = {
      reason: "Partial goodwill discount for item 1",
      creditLines: [
        { componentRef: "line-item-1", amountCentsToCredit: 610 }, // half of 1220
      ],
    }

    const cn = calculateCreditNote("cn-002", request, original, rateTable)

    expect(cn.creditedTotalGrossCents).toBe(610)
    expect(cn.remainingGrossCents).toBe(original.totalGrossCents - 610)
    expect(cn.creditedVatBuckets.length).toBe(1)
    expect(cn.creditedVatBuckets[0]?.taxCategory).toBe("standard")

    const b = cn.creditedVatBuckets[0]!
    expect(b.grossCents).toBe(b.netCents + b.vatCents)
    expect(b.grossCents).toBe(610)
  })

  it("rejects credit amount exceeding allowable component gross", () => {
    const original = createPricing()
    const request: CreditNoteRequest = {
      reason: "Attempting to refund more than paid",
      creditLines: [
        { componentRef: "line-item-1", amountCentsToCredit: 2000 }, // original is 1220
      ],
    }

    expect(() =>
      calculateCreditNote("cn-003", request, original, rateTable)
    ).toThrow(CreditNoteError)
  })

  it("rejects non-existent component reference", () => {
    const original = createPricing()
    const request: CreditNoteRequest = {
      reason: "Invalid reference",
      creditLines: [
        { componentRef: "non-existent-line", amountCentsToCredit: 500 },
      ],
    }

    expect(() =>
      calculateCreditNote("cn-004", request, original, rateTable)
    ).toThrow(CreditNoteError)
  })
})
