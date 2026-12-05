import { describe, expect, it } from "vitest"

import {
  CartItemSchema,
  CartStateSchema,
  NamespacedMetadataSchema,
} from "../domain/cart-schema.js"
import {
  CheckoutLineInputSchema,
  CheckoutPayloadSchema,
} from "../domain/checkout-schema.js"

describe("mod-commerce Cart & Discriminated Checkout Schemas (P0-004)", () => {
  const validBaseCheckout = {
    schemaVersion: 2 as const,
    cartVersion: 1,
    lines: [
      {
        lineId: "line-1",
        itemId: "item-1",
        quantity: 2,
        selected: [
          {
            groupKey: "addons",
            optionKey: "opt-1",
            quantity: 1,
          },
        ],
      },
    ],
    customer: {
      name: "Jane Doe",
      phoneE164: "+38640123456",
      email: "jane@example.com",
    },
    paymentMethodId: "pm_card_visa",
    expectedTotalGrossCents: 2400,
    consentRecordId: "11111111-1111-4111-a111-111111111111",
    idempotencyKey: "22222222-2222-4222-a222-222222222222",
    metadata: {
      "app.ref": "web-order-1",
      "analytics.source": "campaign-may",
    },
  }

  describe("NamespacedMetadataSchema", () => {
    it("accepts valid namespaced dot-separated keys", () => {
      const valid = {
        "order.promo_tag": "summer26",
        "custom.user_id": 42,
        "flag.is_vip": true,
        "nullable.field": null,
      }
      expect(NamespacedMetadataSchema.safeParse(valid).success).toBe(true)
    })

    it("rejects un-namespaced keys (keys without dot namespace)", () => {
      const invalid = {
        unnamespacedKey: "value",
      }
      expect(NamespacedMetadataSchema.safeParse(invalid).success).toBe(false)
    })

    it("rejects non-namespaced reserved keys like constructor and prototype", () => {
      const constructorAttempt = { constructor: "malicious" }
      expect(
        NamespacedMetadataSchema.safeParse(constructorAttempt).success
      ).toBe(false)

      const prototypeAttempt = { prototype: "malicious" }
      expect(NamespacedMetadataSchema.safeParse(prototypeAttempt).success).toBe(
        false
      )
    })

    it("rejects uppercase in namespace prefix", () => {
      const invalid = {
        "Order.tracking": "123",
      }
      expect(NamespacedMetadataSchema.safeParse(invalid).success).toBe(false)
    })
  })

  describe("CartItemSchema & CartStateSchema", () => {
    it("validates server-resolved CartItem with deterministic lineId and unit price", () => {
      const item = {
        lineId: "line-1",
        itemId: "item-pizza",
        name: "Pizza Margherita",
        basePriceCents: 1000,
        quantity: 2,
        selected: [],
        taxCategory: "standard",
        requiresPackaging: true,
        metadata: { "kitchen.notes": "extra-crispy" },
      }
      const parsed = CartItemSchema.safeParse(item)
      expect(parsed.success).toBe(true)
    })

    it("rejects CartItem when negative option deltas exceed basePrice", () => {
      const item = {
        lineId: "line-1",
        itemId: "item-coffee",
        name: "Coffee",
        basePriceCents: 200,
        quantity: 1,
        selected: [
          {
            groupKey: "discounts",
            optionKey: "huge-discount",
            label: "Discount",
            priceDeltaCents: -300, // unit would be -100
            quantity: 1,
          },
        ],
        taxCategory: "standard",
        requiresPackaging: false,
        metadata: {},
      }
      const parsed = CartItemSchema.safeParse(item)
      expect(parsed.success).toBe(false)
    })

    it("validates CartStateSchema with schemaVersion and cartVersion", () => {
      const cartState = {
        schemaVersion: 2,
        cartVersion: 5,
        currency: "EUR",
        country: "SI",
        items: [
          {
            lineId: "line-1",
            itemId: "item-1",
            name: "Bread",
            basePriceCents: 250,
            quantity: 1,
            selected: [],
            taxCategory: "reduced",
            requiresPackaging: false,
            metadata: {},
          },
        ],
        updatedAt: "2026-11-05T12:00:00+01:00",
      }
      expect(CartStateSchema.safeParse(cartState).success).toBe(true)
    })
  })

  describe("CheckoutPayloadSchema Discriminated Union", () => {
    it("accepts valid delivery checkout payload with timezone offset (+02:00)", () => {
      const payload = {
        ...validBaseCheckout,
        fulfillmentType: "delivery",
        deliveryAddress: {
          country: "SI",
          street: "Slovenska cesta",
          houseNumber: "1",
          postalCode: "1000",
          city: "Ljubljana",
        },
        scheduledFor: "2026-11-05T18:30:00+02:00",
      }
      const parsed = CheckoutPayloadSchema.safeParse(payload)
      expect(parsed.success).toBe(true)
      if (parsed.success && parsed.data.fulfillmentType === "delivery") {
        expect(parsed.data.scheduledFor).toBe("2026-11-05T18:30:00+02:00")
      }
    })

    it("rejects delivery checkout payload when deliveryAddress is missing", () => {
      const payload = {
        ...validBaseCheckout,
        fulfillmentType: "delivery",
        scheduledFor: "2026-11-05T18:30:00+02:00",
      }
      const parsed = CheckoutPayloadSchema.safeParse(payload)
      expect(parsed.success).toBe(false)
    })

    it("accepts valid pickup checkout payload with pickupLocationId", () => {
      const payload = {
        ...validBaseCheckout,
        fulfillmentType: "pickup",
        pickupLocationId: "store-ljubljana-center",
        scheduledFor: "2026-11-05T18:30:00Z",
      }
      const parsed = CheckoutPayloadSchema.safeParse(payload)
      expect(parsed.success).toBe(true)
    })

    it("rejects pickup checkout payload when pickupLocationId is missing", () => {
      const payload = {
        ...validBaseCheckout,
        fulfillmentType: "pickup",
        scheduledFor: "2026-11-05T18:30:00Z",
      }
      const parsed = CheckoutPayloadSchema.safeParse(payload)
      expect(parsed.success).toBe(false)
    })

    it("accepts valid digital checkout payload without address or scheduled time", () => {
      const payload = {
        ...validBaseCheckout,
        fulfillmentType: "digital",
      }
      const parsed = CheckoutPayloadSchema.safeParse(payload)
      expect(parsed.success).toBe(true)
    })

    it("rejects extra / client-injected pricing fields on CheckoutLineInputSchema (strict)", () => {
      const clientInjectedLine = {
        lineId: "line-1",
        itemId: "item-1",
        quantity: 1,
        selected: [],
        basePriceCents: 1, // Attacker tries to set price to 1 cent!
      }
      expect(
        CheckoutLineInputSchema.safeParse(clientInjectedLine).success
      ).toBe(false)
    })
  })
})
