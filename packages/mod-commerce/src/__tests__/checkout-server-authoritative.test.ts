import { describe, expect, it } from "vitest"

import type { CartItem } from "../domain/cart-schema.js"
import {
  type CheckoutContext,
  type CheckoutServiceDependencies,
  processServerAuthoritativeCheckout,
} from "../domain/checkout-service.js"
import type { TaxRateTable } from "../domain/pricing-schema.js"
import type { IdempotencyRecord, IdempotencyStore } from "../ports/index.js"

class MemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>()

  private makeKey(tenantId: string, scopeHash: string, key: string): string {
    return `${tenantId}:${scopeHash}:${key}`
  }

  async get(
    tenantId: string,
    scopeHash: string,
    key: string
  ): Promise<IdempotencyRecord | null> {
    return this.records.get(this.makeKey(tenantId, scopeHash, key)) ?? null
  }

  async createOrLock(record: {
    tenantId: string
    scopeHash: string
    idempotencyKey: string
    payloadHash: string
  }): Promise<"acquired" | "conflict"> {
    const k = this.makeKey(
      record.tenantId,
      record.scopeHash,
      record.idempotencyKey
    )
    const existing = this.records.get(k)
    if (
      existing &&
      (existing.status === "creating" || existing.status === "completed")
    ) {
      return "conflict"
    }
    this.records.set(k, {
      ...record,
      status: "creating",
      createdAt: new Date(),
    })

    return "acquired"
  }

  async complete(
    tenantId: string,
    scopeHash: string,
    key: string,
    responseBody: string,
    orderId: string
  ): Promise<void> {
    const k = this.makeKey(tenantId, scopeHash, key)
    const existing = this.records.get(k)
    if (existing) {
      this.records.set(k, {
        ...existing,
        status: "completed",
        responseBody,
        orderId,
      })
    }
  }

  async fail(tenantId: string, scopeHash: string, key: string): Promise<void> {
    const k = this.makeKey(tenantId, scopeHash, key)
    this.records.delete(k)
  }
}

function createBaseContext(): CheckoutContext {
  return {
    tenantId: "tenant-alpha",
    cartSessionId: "session-cart-1234",
    sessionSecret: "super-secret-hmac-key",
    origin: "https://alpha.example.com",
    allowedOrigins: ["https://alpha.example.com"],
    configEpoch: 1,
    priceListId: "dine-in",
    pricingMode: "gross",
    currency: "EUR",
  }
}

describe("P0-011 Gate P13 Server-Authoritative Checkout Suite", () => {
  const taxTable: TaxRateTable = {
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

  const catalogItems: Record<string, CartItem> = {
    "item-burger": {
      lineId: "line-burger",
      itemId: "item-burger",
      name: "Truffle Burger",
      basePriceCents: 1220, // 22% VAT -> 1000 net + 220 vat
      quantity: 1,
      taxCategory: "standard",
      selected: [],
      requiresPackaging: false,
      metadata: {},
    },
    "item-drink": {
      lineId: "line-drink",
      itemId: "item-drink",
      name: "Mineral Water",
      basePriceCents: 200,
      quantity: 1,
      taxCategory: "reduced",
      selected: [],
      requiresPackaging: false,
      metadata: {},
    },
  }

  function createDeps(
    overrides: Partial<CheckoutServiceDependencies> = {}
  ): CheckoutServiceDependencies {
    return {
      catalogResolver: {
        async resolve(lines) {
          const items: CartItem[] = []
          for (const l of lines) {
            const cat = catalogItems[l.itemId]
            if (cat) {
              items.push({ ...cat, lineId: l.lineId, quantity: l.quantity })
            }
          }

          return {
            items,
            catalogVersion: "cat-v1",
            unavailable: [],
          }
        },
      },
      deliveryQuoteProvider: {
        async quote(input) {
          if (input.destination.postalCode === "9999") {
            return {
              eligible: false,
              feeCents: 0,
              etaMinutes: 0,
              degraded: false,
              ineligibleReason: "outside_boundary",
            }
          }

          return {
            eligible: true,
            zoneId: "zone-center",
            feeCents: 350,
            etaMinutes: 25,
            degraded: false,
          }
        },
      },
      discountResolver: {
        async resolve({ couponCode }) {
          if (couponCode === "SAVE100") {
            return [
              {
                id: "disc-save100",
                kind: "discount",
                labelKey: "COUPON_100",
                amountCents: 100,
                priority: 100,
                target: "lines",
                taxAllocation: "follows_principal",
                appliesToLineIds: [],
                appliesToAdjustmentIds: [],
                source: { type: "promotion" },
              },
            ]
          }

          return []
        },
      },
      taxRateResolver: {
        getTable: async () => taxTable,
      },
      idempotencyStore: new MemoryIdempotencyStore(),
      ...overrides,
    }
  }

  function createValidPayload(overrides: Record<string, unknown> = {}) {
    const base = {
      schemaVersion: 2,
      cartVersion: 1,
      fulfillmentType: "pickup" as const,
      pickupLocationId: "loc-central",
      scheduledFor: "2026-11-05T18:00:00+01:00",
      lines: [
        {
          lineId: "line-1",
          itemId: "item-burger",
          quantity: 1,
          selected: [],
        },
      ],
      customer: {
        name: "Janez Novak",
        phoneE164: "+38641123456",
        email: "janez@example.com",
      },
      paymentMethodId: "pm-card",
      expectedTotalGrossCents: 1220, // Burger alone = 1220
      consentRecordId: "33333333-3333-4333-a333-333333333333",
      idempotencyKey: "11111111-1111-4111-a111-111111111111",
      metadata: { "order.source": "web" },
    }

    if (overrides.fulfillmentType === "delivery") {
      delete (base as Record<string, unknown>).pickupLocationId
    }

    return {
      ...base,
      ...overrides,
    }
  }

  it("processes a valid checkout with server-authoritative prices", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const payload = createValidPayload()

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(200)
    if (outcome.status === 200) {
      expect(outcome.idempotentReplay).toBe(false)
      expect(outcome.pricing.totalGrossCents).toBe(1220)
      expect(outcome.pricing.vatBuckets[0]?.vatCents).toBe(220)
    }
  })

  it("ignores client attempt to forge prices (F13)", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    // Client injects basePriceCents: 1 into the line
    const payload = createValidPayload({
      lines: [
        {
          lineId: "line-1",
          itemId: "item-burger",
          quantity: 1,
          selected: [],
          basePriceCents: 1, // Malicious client attempts 1 cent!
        },
      ],
    })

    // Strict schema rejects unknown property basePriceCents on line input!
    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(422)
    if (outcome.status === 422) {
      expect(outcome.code).toBe("VALIDATION_FAILED")
    }
  })

  it("rejects prototype pollution attempts in metadata", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const payload = createValidPayload({
      metadata: { constructor: "exploit" },
    })

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(422)
  })

  it("rejects forbidden origin (403)", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    ctx.origin = "https://evil-phishing.com"

    const outcome = await processServerAuthoritativeCheckout(
      createValidPayload(),
      ctx,
      deps
    )
    expect(outcome.status).toBe(403)
  })

  it("rejects oversized payload exceeding 256 KB (422)", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const hugeNotes = "x".repeat(300 * 1024)
    const payload = createValidPayload({
      customer: {
        name: "Janez Novak",
        phoneE164: "+38641123456",
        notes: hugeNotes,
      },
    })

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(422)
  })

  it("returns identical response on same key + same payload (Idempotent Replay)", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const payload = createValidPayload()

    // 1st call
    const outcome1 = await processServerAuthoritativeCheckout(
      payload,
      ctx,
      deps
    )
    expect(outcome1.status).toBe(200)

    // 2nd call (same key, same payload)
    const outcome2 = await processServerAuthoritativeCheckout(
      payload,
      ctx,
      deps
    )
    expect(outcome2.status).toBe(200)
    if (outcome1.status === 200 && outcome2.status === 200) {
      expect(outcome2.idempotentReplay).toBe(true)
      expect(outcome2.orderId).toBe(outcome1.orderId)
      expect(outcome2.pricing.totalGrossCents).toBe(
        outcome1.pricing.totalGrossCents
      )
    }
  })

  it("returns 422 IDEMPOTENCY_PAYLOAD_MISMATCH on same key + different payload", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const payload1 = createValidPayload()
    const payload2 = createValidPayload({ expectedTotalGrossCents: 9999 }) // Different payload!

    await processServerAuthoritativeCheckout(payload1, ctx, deps)
    const outcome2 = await processServerAuthoritativeCheckout(
      payload2,
      ctx,
      deps
    )

    expect(outcome2.status).toBe(422)
    if (outcome2.status === 422) {
      expect(outcome2.code).toBe("IDEMPOTENCY_PAYLOAD_MISMATCH")
    }
  })

  it("returns 409 PRICE_CHANGED when expectedTotalGrossCents does not match authoritative price", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    // Customer saw 1000, but authoritative burger price is 1220
    const payload = createValidPayload({ expectedTotalGrossCents: 1000 })

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(409)
    if (outcome.status === 409) {
      expect(outcome.code).toBe("PRICE_CHANGED")
      expect(outcome.currentPricing?.totalGrossCents).toBe(1220)
    }
  })

  it("returns 422 DELIVERY_INELIGIBLE when outside delivery boundary", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    const payload = createValidPayload({
      fulfillmentType: "delivery",
      deliveryAddress: {
        country: "SI",
        street: "Planinska pot",
        houseNumber: "99",
        postalCode: "9999", // Trigger boundary failure in quote provider
        city: "Gora",
      },
    })

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(422)
    if (outcome.status === 422) {
      expect(outcome.code).toBe("DELIVERY_INELIGIBLE")
    }
  })

  it("handles delivery fulfillment with server-derived fee and tax follows_principal", async () => {
    const deps = createDeps()
    const ctx = createBaseContext()
    // Burger: 1220 + Delivery Fee: 350 -> total 1570
    const payload = createValidPayload({
      fulfillmentType: "delivery",
      expectedTotalGrossCents: 1570,
      deliveryAddress: {
        country: "SI",
        street: "Slovenska cesta",
        houseNumber: "1",
        postalCode: "1000",
        city: "Ljubljana",
      },
    })

    const outcome = await processServerAuthoritativeCheckout(payload, ctx, deps)
    expect(outcome.status).toBe(200)
    if (outcome.status === 200) {
      expect(outcome.pricing.totalGrossCents).toBe(1570)
      expect(outcome.pricing.feesBasisCents).toBe(350)
    }
  })

  it("different session scopes cannot replay the same idempotency key", async () => {
    const deps = createDeps()
    const ctx1 = createBaseContext()
    const ctx2 = {
      ...createBaseContext(),
      cartSessionId: "session-other-customer", // Different session!
    }
    const payload = createValidPayload()

    // Customer 1 places order
    const outcome1 = await processServerAuthoritativeCheckout(
      payload,
      ctx1,
      deps
    )
    expect(outcome1.status).toBe(200)

    // Customer 2 submits with same idempotency key: acquires their own scoped record and produces new order
    const outcome2 = await processServerAuthoritativeCheckout(
      payload,
      ctx2,
      deps
    )
    expect(outcome2.status).toBe(200)
    if (outcome1.status === 200 && outcome2.status === 200) {
      expect(outcome2.idempotentReplay).toBe(false)
      expect(outcome2.orderId).not.toBe(outcome1.orderId)
    }
  })
})
