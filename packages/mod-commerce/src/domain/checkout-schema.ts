import { z } from "zod"

import { NamespacedMetadataSchema } from "./cart-schema.js"

const SelectedOptionInputSchema = z
  .object({
    groupKey: z.string().min(1).max(64),
    optionKey: z.string().min(1).max(64),
    quantity: z.number().int().min(1).max(20).default(1),
  })
  .strict()

export const CheckoutLineInputSchema = z
  .object({
    lineId: z.string().min(1).max(128),
    itemId: z.string().min(1).max(128),
    quantity: z.number().int().min(1).max(99),
    selected: z.array(SelectedOptionInputSchema).max(30).default([]),
  })
  .strict() // NO price, name, tax category, zone, fee
export type CheckoutLineInput = z.infer<typeof CheckoutLineInputSchema>

export const CustomerContactSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
    email: z.string().trim().email().max(254).optional().or(z.literal("")),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
export type CustomerContact = z.infer<typeof CustomerContactSchema>

export const DeliveryAddressSchema = z
  .object({
    country: z.string().length(2),
    street: z.string().trim().min(1).max(120),
    houseNumber: z.string().trim().min(1).max(20),
    postalCode: z.string().trim().min(1).max(12),
    city: z.string().trim().min(1).max(80),
    settlement: z.string().trim().max(80).optional(),
    entrance: z.string().max(50).optional(),
    floor: z.string().max(20).optional(),
    intercom: z.string().max(50).optional(),
  })
  .strict() // zoneId and fees are server-derived (DeliveryQuoteProvider), never client-supplied
export type DeliveryAddress = z.infer<typeof DeliveryAddressSchema>

const baseCheckoutFields = {
  schemaVersion: z.literal(2),
  cartVersion: z.number().int().nonnegative(),
  lines: z.array(CheckoutLineInputSchema).min(1).max(100),
  couponCode: z.string().trim().max(40).optional(),
  customer: CustomerContactSchema,
  paymentMethodId: z.string().min(1).max(64),
  /** What the customer saw. Server re-prices; mismatch -> 409 PRICE_CHANGED. */
  expectedTotalGrossCents: z.number().int().nonnegative(),
  consentRecordId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  metadata: NamespacedMetadataSchema,
}

export const CheckoutPayloadSchema = z.discriminatedUnion("fulfillmentType", [
  z
    .object({
      ...baseCheckoutFields,
      fulfillmentType: z.literal("delivery"),
      deliveryAddress: DeliveryAddressSchema,
      scheduledFor: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z
    .object({
      ...baseCheckoutFields,
      fulfillmentType: z.literal("pickup"),
      pickupLocationId: z.string().min(1).max(64),
      scheduledFor: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z
    .object({
      ...baseCheckoutFields,
      fulfillmentType: z.literal("digital"),
    })
    .strict(),
])
export type CheckoutPayload = z.infer<typeof CheckoutPayloadSchema>
