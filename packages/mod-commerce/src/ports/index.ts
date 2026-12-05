import type { CartItem } from "../domain/cart-schema.js"
import type { CheckoutPayload } from "../domain/checkout-schema.js"
import type { Adjustment, TaxRateTable } from "../domain/pricing-schema.js"

export interface GeoPointLike {
  lat: number
  lng: number
}

/** Resolves authoritative price, tax category and availability from the catalogue (Strapi/DB). F13. */
export interface CatalogResolver {
  resolve: (
    lines: CheckoutPayload["lines"],
    ctx: { country: string; at: Date }
  ) => Promise<{
    items: readonly CartItem[]
    catalogVersion: string
    unavailable: readonly {
      lineId: string
      reason: "sold_out" | "inactive" | "lead_time"
    }[]
  }>
}

export interface DeliveryQuoteInput {
  /** Client supplies the ADDRESS only; the zone is derived by the provider. */
  destination: {
    country: string
    postalCode: string
    settlement?: string
    coordinates?: GeoPointLike
  }
  at: Date
  items: readonly CartItem[]
  subtotalBasisCents: number
}

export interface DeliveryQuoteResult {
  eligible: boolean
  zoneId?: string
  /** In the basis of the active pricingMode; becomes an Adjustment (kind "fee", follows_principal unless the zone rule says otherwise). */
  feeCents: number
  etaMinutes: number
  degraded: boolean
  ineligibleReason?:
    | "outside_boundary"
    | "below_minimum_order"
    | "zone_closed"
    | "capacity_exhausted"
}

export interface DeliveryQuoteProvider {
  quote: (input: DeliveryQuoteInput) => Promise<DeliveryQuoteResult>
}

export interface DiscountResolver {
  resolve: (ctx: {
    items: readonly CartItem[]
    couponCode?: string
    customerId?: string
    now: Date
  }) => Promise<readonly Adjustment[]>
}

/** Returns a table SHIPPED with the module (or a client-registered, code-reviewed table). Never from the envelope. */
export interface TaxRateResolver {
  getTable: (ctx: { country: string; at: Date }) => Promise<TaxRateTable>
}

export interface PaymentProvider {
  readonly providerId: string
  readonly supportedMethods: readonly string[]
  readonly minChargeCents: number // F19: reject 0 < total < min before calling the PSP
  createIntent: (input: {
    orderId: string
    amountGrossCents: number
    currency: string
    idempotencyKey: string
  }) => Promise<{
    clientSecret?: string
    redirectUrl?: string
    status: "requires_action" | "authorized"
  }>
}

export interface IdempotencyRecord {
  tenantId: string
  scopeHash: string
  idempotencyKey: string
  payloadHash: string
  status: "creating" | "completed" | "failed"
  responseBody?: string
  orderId?: string
  createdAt: Date
}

export interface IdempotencyStore {
  get: (
    tenantId: string,
    scopeHash: string,
    key: string
  ) => Promise<IdempotencyRecord | null>
  createOrLock: (record: {
    tenantId: string
    scopeHash: string
    idempotencyKey: string
    payloadHash: string
  }) => Promise<"acquired" | "conflict">
  complete: (
    tenantId: string,
    scopeHash: string,
    key: string,
    responseBody: string,
    orderId: string
  ) => Promise<void>
  fail: (tenantId: string, scopeHash: string, key: string) => Promise<void>
}
