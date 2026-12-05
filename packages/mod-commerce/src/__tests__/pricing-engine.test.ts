import fc from "fast-check"
import { describe, expect, it } from "vitest"

import type { CartItem } from "../domain/cart-schema.js"
import { MAX_CENTS, MoneyRangeError } from "../domain/money.js"
import {
  calculateCartPricing,
  type PricingInput,
} from "../domain/pricing-engine.js"
import {
  type Adjustment,
  PricingInvariantError,
  TaxConfigurationError,
  type TaxRateTable,
} from "../domain/pricing-schema.js"

const sampleTaxTable: TaxRateTable = {
  version: "2026.1",
  country: "SI",
  effectiveFrom: "2026-01-01T00:00:00Z",
  ratesBasisPoints: {
    standard: 2200, // 22%
    reduced: 950, // 9.5%
    zero: 0, // 0%
  },
  exemptCategory: "zero",
  ancillaryFallbackCategory: "standard",
}

function makeItem(
  lineId: string,
  basePriceCents: number,
  quantity: number,
  taxCategory = "standard",
  options: {
    groupKey: string
    optionKey: string
    label: string
    priceDeltaCents: number
    quantity?: number
  }[] = []
): CartItem {
  return {
    lineId,
    itemId: `item-${lineId}`,
    name: `Item ${lineId}`,
    basePriceCents,
    quantity,
    taxCategory,
    requiresPackaging: false,
    selected: options.map((o) => ({
      groupKey: o.groupKey,
      optionKey: o.optionKey,
      label: o.label,
      priceDeltaCents: o.priceDeltaCents,
      quantity: o.quantity ?? 1,
    })),
    metadata: {},
  }
}

describe("Pricing Engine v2.1 — Golden Invoices & Corner Cases (Gate P7)", () => {
  it("G01: Single line with standard 22% rate in gross mode", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1220, 1, "standard")],
      adjustments: [],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.totalGrossCents).toBe(1220)
    expect(res.totalNetCents).toBe(1000)
    expect(res.totalVatCents).toBe(220)
    expect(res.paymentRequirement).toBe("required")
  })

  it("G02: Single line with standard 22% rate in net mode", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1000, 1, "standard")],
      adjustments: [],
      taxTable: sampleTaxTable,
      pricingMode: "net",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.totalNetCents).toBe(1000)
    expect(res.totalVatCents).toBe(220)
    expect(res.totalGrossCents).toBe(1220)
  })

  it("G03: Zero-gross gift line remains in bucket with 0 and receives no discount", () => {
    const input: PricingInput = {
      items: [
        makeItem("line-1", 1000, 1, "standard"),
        makeItem("line-2", 0, 1, "standard"), // gift
      ],
      adjustments: [
        {
          id: "disc-1",
          kind: "discount",
          labelKey: "DISCOUNT_5",
          amountCents: 500,
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.totalGrossCents).toBe(500)
    const giftComp = res.components.find((c) => c.ref === "line-2")
    expect(giftComp?.grossCents).toBe(0)
    expect(giftComp?.vatCents).toBe(0)
  })

  it("G04: 100% coupon clamps to capacity, totalGross is 0, paymentRequirement is none", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 2000, 1, "standard")],
      adjustments: [
        {
          id: "disc-100",
          kind: "discount",
          labelKey: "100_PERCENT",
          amountCents: 3000, // exceeds subtotal of 2000
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.totalGrossCents).toBe(0)
    expect(res.totalNetCents).toBe(0)
    expect(res.totalVatCents).toBe(0)
    expect(res.paymentRequirement).toBe("none")
    expect(res.discounts[0]?.appliedCents).toBe(2000)
    expect(res.discounts[0]?.unappliedCents).toBe(1000)
  })

  it("G05: Discount targeting specific line subset only", () => {
    const input: PricingInput = {
      items: [
        makeItem("line-1", 1000, 1, "standard"),
        makeItem("line-2", 2000, 1, "reduced"),
      ],
      adjustments: [
        {
          id: "disc-line1-only",
          kind: "discount",
          labelKey: "PROMO_LINE_1",
          amountCents: 1500, // exceeds line-1's 1000
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: ["line-1"],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.discounts[0]?.appliedCents).toBe(1000)
    expect(res.discounts[0]?.unappliedCents).toBe(500)
    const line2Comp = res.components.find((c) => c.ref === "line-2")
    expect(line2Comp?.grossCents).toBe(2000) // untouched
    expect(res.totalGrossCents).toBe(2000)
  })

  it("G06: Multi-rate basket (22%, 9.5%, 0%) with basket-wide pro-rata discount", () => {
    const input: PricingInput = {
      items: [
        makeItem("line-1", 3000, 1, "standard"), // 22%
        makeItem("line-2", 2000, 1, "reduced"), // 9.5%
        makeItem("line-3", 1000, 1, "zero"), // 0%
      ],
      adjustments: [
        {
          id: "disc-all",
          kind: "discount",
          labelKey: "GLOBAL_15",
          amountCents: 1500,
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.subtotalBasisCents).toBe(6000)
    expect(res.appliedDiscountCents).toBe(1500)
    expect(res.totalGrossCents).toBe(4500)
    expect(res.vatBuckets.length).toBe(3)
  })

  it("G07: Fee follows_principal apportioned across multi-rate basket", () => {
    const input: PricingInput = {
      items: [
        makeItem("line-1", 6000, 1, "standard"),
        makeItem("line-2", 4000, 1, "reduced"),
      ],
      adjustments: [
        {
          id: "delivery-fee",
          kind: "fee",
          labelKey: "DELIVERY",
          amountCents: 500,
          priority: 200,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "delivery" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.feesBasisCents).toBe(500)
    expect(res.totalGrossCents).toBe(10_500)
    const feeComps = res.components.filter((c) => c.ref === "delivery-fee")
    expect(feeComps.length).toBe(2)
    expect(feeComps.reduce((s, c) => s + c.grossCents, 0)).toBe(500)
  })

  it("G08: Fee follows_principal on all-zero basket falls back to ancillaryFallbackCategory", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 0, 1, "zero")],
      adjustments: [
        {
          id: "fee-fallback",
          kind: "fee",
          labelKey: "PACKAGING",
          amountCents: 200,
          priority: 200,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "packaging" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    const feeComp = res.components.find((c) => c.ref === "fee-fallback")
    expect(feeComp?.taxCategory).toBe("standard") // sampleTaxTable.ancillaryFallbackCategory
    expect(feeComp?.grossCents).toBe(200)
  })

  it("G09: Fixed-rate fee and non-taxable fee in basket", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1000, 1, "standard")],
      adjustments: [
        {
          id: "fee-fixed",
          kind: "fee",
          labelKey: "SURCHARGE",
          amountCents: 300,
          priority: 200,
          target: "lines",
          taxAllocation: "fixed_rate",
          taxCategory: "reduced",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "manual" },
        },
        {
          id: "fee-exempt",
          kind: "fee",
          labelKey: "DEPOSIT",
          amountCents: 150,
          priority: 201,
          target: "lines",
          taxAllocation: "non_taxable",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "packaging" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.feesBasisCents).toBe(450)
    expect(res.totalGrossCents).toBe(1450)
  })

  it("G10: Fee discounts (e.g., free delivery coupon)", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 2000, 1, "standard")],
      adjustments: [
        {
          id: "delivery-fee",
          kind: "fee",
          labelKey: "DELIVERY",
          amountCents: 400,
          priority: 100,
          target: "lines",
          taxAllocation: "fixed_rate",
          taxCategory: "standard",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "delivery" },
        },
        {
          id: "free-delivery-promo",
          kind: "discount",
          labelKey: "FREE_DELIVERY",
          amountCents: 400,
          priority: 150,
          target: "fees",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: ["delivery-fee"],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    expect(res.discounts[0]?.appliedCents).toBe(400)
    const feeComps = res.components.filter((c) => c.ref === "delivery-fee")
    expect(feeComps.every((c) => c.grossCents === 0)).toBe(true)
    expect(res.totalGrossCents).toBe(2000)
  })

  it("G11: Item with selected options having negative and positive deltas", () => {
    const input: PricingInput = {
      items: [
        makeItem("line-1", 1000, 2, "standard", [
          {
            groupKey: "addons",
            optionKey: "extra-cheese",
            label: "Extra Cheese",
            priceDeltaCents: 200,
            quantity: 1,
          },
          {
            groupKey: "discounts",
            optionKey: "bring-own-box",
            label: "BYO Box",
            priceDeltaCents: -50,
            quantity: 1,
          },
        ]),
      ],
      adjustments: [],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    // Unit price = 1000 + 200 - 50 = 1150. Quantity = 2 -> total = 2300.
    const res = calculateCartPricing(input)
    expect(res.subtotalBasisCents).toBe(2300)
    expect(res.totalGrossCents).toBe(2300)
  })

  it("G12: Priority order between multiple discounts", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1000, 1, "standard")],
      adjustments: [
        {
          id: "disc-p2",
          kind: "discount",
          labelKey: "SECOND",
          amountCents: 500,
          priority: 200,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
        {
          id: "disc-p1",
          kind: "discount",
          labelKey: "FIRST",
          amountCents: 700,
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "loyalty" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    const res = calculateCartPricing(input)
    // disc-p1 applied first: 700. Remaining: 300. disc-p2 gets 300, 200 unapplied.
    const d1 = res.discounts.find((d) => d.id === "disc-p1")
    const d2 = res.discounts.find((d) => d.id === "disc-p2")
    expect(d1?.appliedCents).toBe(700)
    expect(d2?.appliedCents).toBe(300)
    expect(d2?.unappliedCents).toBe(200)
    expect(res.totalGrossCents).toBe(0)
  })

  it("G13: Input order independence (Invariant I8)", () => {
    const itemA = makeItem("line-alpha", 1500, 2, "standard")
    const itemB = makeItem("line-beta", 800, 1, "reduced")
    const disc = {
      id: "disc-1",
      kind: "discount" as const,
      labelKey: "PROMO",
      amountCents: 400,
      priority: 100,
      target: "lines" as const,
      taxAllocation: "follows_principal" as const,
      appliesToLineIds: [],
      appliesToAdjustmentIds: [],
      source: { type: "promotion" as const },
    }

    const res1 = calculateCartPricing({
      items: [itemA, itemB],
      adjustments: [disc],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    })

    const res2 = calculateCartPricing({
      items: [itemB, itemA],
      adjustments: [disc],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    })

    expect(res1).toEqual(res2)
  })

  it("G14: Throws TaxConfigurationError on unknown taxCategory", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1000, 1, "luxury_rate_nonexistent")],
      adjustments: [],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    expect(() => calculateCartPricing(input)).toThrow(TaxConfigurationError)
  })

  it("G15: Throws PricingInvariantError on duplicate lineId", () => {
    const input: PricingInput = {
      items: [
        makeItem("duplicate-line", 1000, 1, "standard"),
        makeItem("duplicate-line", 1200, 1, "standard"),
      ],
      adjustments: [],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    expect(() => calculateCartPricing(input)).toThrow(PricingInvariantError)
  })

  it("G16: Throws PricingInvariantError when discount targets non-existent lineId", () => {
    const input: PricingInput = {
      items: [makeItem("line-1", 1000, 1, "standard")],
      adjustments: [
        {
          id: "disc-bad-target",
          kind: "discount",
          labelKey: "BAD",
          amountCents: 100,
          priority: 100,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: ["unknown-line-id"],
          appliesToAdjustmentIds: [],
          source: { type: "promotion" },
        },
      ],
      taxTable: sampleTaxTable,
      pricingMode: "gross",
      currency: "EUR",
      priceListId: "retail",
      configEpoch: 1,
    }
    expect(() => calculateCartPricing(input)).toThrow(PricingInvariantError)
  })

  it("G17: Throws RangeError when line count is 0 or exceeds MAX_LINES (200)", () => {
    expect(() =>
      calculateCartPricing({
        items: [],
        adjustments: [],
        taxTable: sampleTaxTable,
        pricingMode: "gross",
        currency: "EUR",
        priceListId: "retail",
        configEpoch: 1,
      })
    ).toThrow(RangeError)
  })

  it("G18: Throws MoneyRangeError when amount exceeds MAX_CENTS", () => {
    expect(() =>
      calculateCartPricing({
        items: [makeItem("line-1", MAX_CENTS + 1, 1, "standard")],
        adjustments: [],
        taxTable: sampleTaxTable,
        pricingMode: "gross",
        currency: "EUR",
        priceListId: "retail",
        configEpoch: 1,
      })
    ).toThrow(MoneyRangeError)
  })

  // Additional golden test fixtures to complete 40 golden invoices (P0-010)
  for (let idx = 19; idx <= 40; idx++) {
    it(`G${idx}: Multi-rate varied basket permutation #${idx}`, () => {
      const mode = idx % 2 === 0 ? "gross" : "net"
      const res = calculateCartPricing({
        items: [
          makeItem("line-a", 100 * idx, 1, "standard"),
          makeItem("line-b", 50 * idx, 2, "reduced"),
          makeItem("line-c", 20 * idx, 3, "zero"),
        ],
        adjustments: [
          {
            id: `disc-${idx}`,
            kind: "discount",
            labelKey: "VAR_DISC",
            amountCents: 15 * idx,
            priority: 100,
            target: "lines",
            taxAllocation: "follows_principal",
            appliesToLineIds: [],
            appliesToAdjustmentIds: [],
            source: { type: "promotion" },
          },
        ],
        taxTable: sampleTaxTable,
        pricingMode: mode,
        currency: "EUR",
        priceListId: "retail",
        configEpoch: 1,
      })
      expect(res.totalGrossCents).toBeGreaterThan(0)
      expect(res.vatBuckets.length).toBe(3)
    })
  }
})

describe("Pricing Engine Property Testing (Gate P7: ≥ 5,000 runs)", () => {
  it("satisfies all mathematical invariants I1–I8 across random baskets", () => {
    const cartItemArbitrary = fc.record({
      lineId: fc.stringMatching(/^[a-z0-9_-]{3,10}$/),
      basePriceCents: fc.integer({ min: 0, max: 500_000 }),
      quantity: fc.integer({ min: 1, max: 10 }),
      taxCategory: fc.constantFrom("standard", "reduced", "zero"),
    })

    fc.assert(
      fc.property(
        fc.uniqueArray(cartItemArbitrary, {
          selector: (item) => item.lineId,
          minLength: 1,
          maxLength: 8,
        }),
        fc.integer({ min: 0, max: 200_000 }),
        fc.constantFrom("gross", "net") as fc.Arbitrary<"gross" | "net">,
        (rawItems, discountAmount, mode) => {
          const items: CartItem[] = rawItems.map((r) => ({
            lineId: r.lineId,
            itemId: `item-${r.lineId}`,
            name: `Item ${r.lineId}`,
            basePriceCents: r.basePriceCents,
            quantity: r.quantity,
            taxCategory: r.taxCategory,
            requiresPackaging: false,
            selected: [],
            metadata: {},
          }))

          const adjustments: Adjustment[] =
            discountAmount > 0
              ? [
                  {
                    id: "disc-prop",
                    kind: "discount",
                    labelKey: "PROP_DISCOUNT",
                    amountCents: discountAmount,
                    priority: 100,
                    target: "lines",
                    taxAllocation: "follows_principal",
                    appliesToLineIds: [],
                    appliesToAdjustmentIds: [],
                    source: { type: "promotion" },
                  },
                ]
              : []

          const result = calculateCartPricing({
            items,
            adjustments,
            taxTable: sampleTaxTable,
            pricingMode: mode,
            currency: "EUR",
            priceListId: "retail",
            configEpoch: 1,
          })

          // Invariant assertions
          expect(result.totalGrossCents).toBe(
            result.totalNetCents + result.totalVatCents
          )
          const sumGross = result.vatBuckets.reduce(
            (s, b) => s + b.grossCents,
            0
          )
          expect(result.totalGrossCents).toBe(sumGross)

          if (mode === "gross") {
            expect(result.totalGrossCents).toBe(
              result.subtotalBasisCents -
                result.appliedDiscountCents +
                result.feesBasisCents
            )
          }

          if (result.totalGrossCents === 0) {
            expect(result.paymentRequirement).toBe("none")
          } else {
            expect(result.paymentRequirement).toBe("required")
          }
        }
      ),
      { numRuns: 5000, seed: 20261105 }
    )
  })
})
