import { describe, expect, it } from "vitest"

import type {
  CatalogResolver,
  DeliveryQuoteInput,
  DeliveryQuoteProvider,
  DiscountResolver,
  PaymentProvider,
  TaxRateResolver,
} from "../ports/index.js"

describe("P1-001 Hexagonal Ports in @itservant/mod-commerce/ports", () => {
  it("defines DeliveryQuoteProvider without importing mod-geo", async () => {
    const mockQuoteProvider: DeliveryQuoteProvider = {
      quote: async (input: DeliveryQuoteInput) => {
        expect(input.destination.country).toBe("SI")

        return {
          eligible: true,
          zoneId: "zone-central",
          feeCents: 350,
          etaMinutes: 25,
          degraded: false,
        }
      },
    }

    const res = await mockQuoteProvider.quote({
      destination: {
        country: "SI",
        postalCode: "1000",
        coordinates: { lat: 46.05, lng: 14.5 },
      },
      at: new Date(),
      items: [],
      subtotalBasisCents: 2500,
    })

    expect(res.eligible).toBe(true)
    expect(res.feeCents).toBe(350)
  })

  it("defines DiscountResolver contract for promotional engines", async () => {
    const mockDiscountResolver: DiscountResolver = {
      resolve: async (ctx) => {
        if (ctx.couponCode === "SAVE10") {
          return [
            {
              id: "coupon-1",
              kind: "discount",
              labelKey: "SAVE10",
              amountCents: 200,
              priority: 10,
              target: "lines",
              taxAllocation: "follows_principal",
              appliesToLineIds: [],
              appliesToAdjustmentIds: [],
              source: { type: "promotion", code: "SAVE10" },
            },
          ]
        }

        return []
      },
    }

    const discounts = await mockDiscountResolver.resolve({
      items: [],
      couponCode: "SAVE10",
      now: new Date(),
    })

    expect(discounts.length).toBe(1)
    expect(discounts[0]?.amountCents).toBe(200)
  })

  it("defines CatalogResolver and TaxRateResolver ports", async () => {
    const mockCatalog: CatalogResolver = {
      resolve: async () => ({
        items: [],
        catalogVersion: "2026-v1",
        unavailable: [],
      }),
    }

    const mockTaxRate: TaxRateResolver = {
      getTable: async () => ({
        version: "2026.1",
        country: "SI",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        ratesBasisPoints: { standard: 2200, reduced: 950 },
        exemptCategory: "exempt",
        ancillaryFallbackCategory: "standard",
      }),
    }

    const cat = await mockCatalog.resolve([], {
      country: "SI",
      at: new Date(),
    })
    const tax = await mockTaxRate.getTable({
      country: "SI",
      at: new Date(),
    })

    expect(cat.catalogVersion).toBe("2026-v1")
    expect(tax.country).toBe("SI")
  })

  it("defines PaymentProvider port with minChargeCents check", async () => {
    const mockPayment: PaymentProvider = {
      providerId: "stripe",
      supportedMethods: ["card", "apple_pay"],
      minChargeCents: 50,
      createIntent: async () => ({
        clientSecret: "pi_secret_123",
        status: "requires_action",
      }),
    }

    expect(mockPayment.providerId).toBe("stripe")
    expect(mockPayment.minChargeCents).toBe(50)
    expect(mockPayment.supportedMethods).toContain("card")
    expect(mockPayment.createIntent).toBeDefined()
  })
})
