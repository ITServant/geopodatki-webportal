import { createHash, createHmac, timingSafeEqual } from "node:crypto"

import {
  type CheckoutPayload,
  CheckoutPayloadSchema,
} from "./checkout-schema.js"
import { calculateCartPricing } from "./pricing-engine.js"
import type { PricingBreakdown } from "./pricing-schema.js"
import type {
  CatalogResolver,
  DeliveryQuoteProvider,
  DiscountResolver,
  IdempotencyRecord,
  IdempotencyStore,
  TaxRateResolver,
} from "../ports/index.js"

export interface CheckoutContext {
  tenantId: string
  cartSessionId: string
  sessionSecret: string
  origin?: string
  allowedOrigins?: readonly string[]
  clientIp?: string
  now?: Date
  configEpoch: number
  priceListId: string
  pricingMode: "gross" | "net"
  currency: string
}

export interface CheckoutServiceDependencies {
  catalogResolver: CatalogResolver
  deliveryQuoteProvider?: DeliveryQuoteProvider
  discountResolver: DiscountResolver
  taxRateResolver: TaxRateResolver
  idempotencyStore: IdempotencyStore
}

export type CheckoutOutcome =
  | {
      status: 200
      orderId: string
      pricing: PricingBreakdown
      idempotentReplay: boolean
    }
  | {
      status: 409
      code: "PRICE_CHANGED" | "CONCURRENT_REQUEST"
      message: string
      currentPricing?: PricingBreakdown
      retryAfterMs?: number
    }
  | {
      status: 422
      code:
        | "VALIDATION_FAILED"
        | "IDEMPOTENCY_PAYLOAD_MISMATCH"
        | "ITEMS_UNAVAILABLE"
        | "DELIVERY_INELIGIBLE"
      message: string
      detail?: unknown
    }
  | {
      status: 403
      code: "FORBIDDEN_ORIGIN"
      message: string
    }

function canonicalizeJson(obj: unknown): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj)
  }
  if (Array.isArray(obj)) {
    return `[${obj.map((item) => canonicalizeJson(item)).join(",")}]`
  }
  const sortedKeys = Object.keys(obj as Record<string, unknown>).sort((a, b) =>
    a.localeCompare(b)
  )
  const entries = sortedKeys.map(
    (k) =>
      `${JSON.stringify(k)}:${canonicalizeJson((obj as Record<string, unknown>)[k])}`
  )

  return `{${entries.join(",")}}`
}

function validateCheckoutGuards(
  rawInput: unknown,
  ctx: CheckoutContext
): CheckoutOutcome | null {
  if (
    ctx.allowedOrigins &&
    ctx.allowedOrigins.length > 0 &&
    ctx.origin &&
    !ctx.allowedOrigins.includes(ctx.origin)
  ) {
    return {
      status: 403,
      code: "FORBIDDEN_ORIGIN",
      message: `Origin ${ctx.origin} is not in allowed origins`,
    }
  }

  const rawSize =
    typeof rawInput === "string"
      ? Buffer.byteLength(rawInput, "utf8")
      : Buffer.byteLength(JSON.stringify(rawInput), "utf8")

  if (rawSize > 256 * 1024) {
    return {
      status: 422,
      code: "VALIDATION_FAILED",
      message: "Body size exceeds 256 KB limit",
    }
  }

  return null
}

function checkExistingIdempotency(
  existing: IdempotencyRecord | null,
  payloadHash: string
): CheckoutOutcome | null {
  if (!existing) return null

  const isSamePayload = timingSafeEqual(
    Buffer.from(existing.payloadHash, "hex"),
    Buffer.from(payloadHash, "hex")
  )

  if (!isSamePayload) {
    return {
      status: 422,
      code: "IDEMPOTENCY_PAYLOAD_MISMATCH",
      message: "Idempotency key was previously used with a different payload",
    }
  }

  if (existing.status === "creating") {
    return {
      status: 409,
      code: "CONCURRENT_REQUEST",
      message: "Order creation in progress",
      retryAfterMs: 500,
    }
  }

  if (existing.status === "completed" && existing.responseBody) {
    const stored = JSON.parse(existing.responseBody)

    return {
      status: 200,
      orderId: existing.orderId ?? stored.orderId,
      pricing: stored.pricing,
      idempotentReplay: true,
    }
  }

  return null
}

export async function processServerAuthoritativeCheckout(
  rawInput: unknown,
  ctx: CheckoutContext,
  deps: CheckoutServiceDependencies
): Promise<CheckoutOutcome> {
  const guardOutcome = validateCheckoutGuards(rawInput, ctx)
  if (guardOutcome) return guardOutcome

  // 2. Parse payload strictly
  const parsed = CheckoutPayloadSchema.safeParse(rawInput)
  if (!parsed.success) {
    return {
      status: 422,
      code: "VALIDATION_FAILED",
      message: "Checkout payload validation failed",
      detail: parsed.error.issues,
    }
  }

  const payload: CheckoutPayload = structuredClone(parsed.data)
  const at = ctx.now ?? new Date()

  // 3. Compute Scope Hash & Payload Hash
  const scopeHash = createHmac("sha256", ctx.sessionSecret)
    .update(ctx.cartSessionId)
    .digest("hex")

  const payloadHash = createHash("sha256")
    .update(canonicalizeJson(payload))
    .digest("hex")

  // 3. Check Idempotency Store
  const existing = await deps.idempotencyStore.get(
    ctx.tenantId,
    scopeHash,
    payload.idempotencyKey
  )

  const idempotencyOutcome = checkExistingIdempotency(existing, payloadHash)
  if (idempotencyOutcome) return idempotencyOutcome

  // Acquire idempotency lock
  const lockAcquired = await deps.idempotencyStore.createOrLock({
    tenantId: ctx.tenantId,
    scopeHash,
    idempotencyKey: payload.idempotencyKey,
    payloadHash,
  })

  if (lockAcquired === "conflict") {
    return {
      status: 409,
      code: "CONCURRENT_REQUEST",
      message: "Concurrent checkout submission detected",
      retryAfterMs: 500,
    }
  }

  try {
    const country =
      payload.fulfillmentType === "delivery"
        ? payload.deliveryAddress.country
        : "SI" // Default venue country

    // 4. Server-Authoritative Catalogue Resolution
    const resolvedCatalog = await deps.catalogResolver.resolve(payload.lines, {
      country,
      at,
    })

    if (resolvedCatalog.unavailable.length > 0) {
      await deps.idempotencyStore.fail(
        ctx.tenantId,
        scopeHash,
        payload.idempotencyKey
      )

      return {
        status: 422,
        code: "ITEMS_UNAVAILABLE",
        message: "One or more cart items are unavailable",
        detail: resolvedCatalog.unavailable,
      }
    }

    // 4. Tax Table & Discounts Resolution
    const taxTable = await deps.taxRateResolver.getTable({ country, at })
    const adjustments = [
      ...(await deps.discountResolver.resolve({
        items: resolvedCatalog.items,
        couponCode: payload.couponCode,
        now: at,
      })),
    ]

    // 4. Delivery Quote Resolution (if delivery fulfillment)
    if (payload.fulfillmentType === "delivery") {
      if (!deps.deliveryQuoteProvider) {
        throw new Error("Delivery quote provider is not configured")
      }
      const quote = await deps.deliveryQuoteProvider.quote({
        destination: {
          country: payload.deliveryAddress.country,
          postalCode: payload.deliveryAddress.postalCode,
          settlement: payload.deliveryAddress.settlement,
        },
        at,
        items: resolvedCatalog.items,
        subtotalBasisCents: resolvedCatalog.items.reduce(
          (s, it) => s + it.basePriceCents * it.quantity,
          0
        ),
      })

      if (!quote.eligible) {
        await deps.idempotencyStore.fail(
          ctx.tenantId,
          scopeHash,
          payload.idempotencyKey
        )

        return {
          status: 422,
          code: "DELIVERY_INELIGIBLE",
          message: `Delivery not available: ${quote.ineligibleReason ?? "ineligible"}`,
        }
      }

      if (quote.feeCents > 0) {
        adjustments.push({
          id: "delivery-fee",
          kind: "fee",
          labelKey: "DELIVERY_FEE",
          amountCents: quote.feeCents,
          priority: 500,
          target: "lines",
          taxAllocation: "follows_principal",
          appliesToLineIds: [],
          appliesToAdjustmentIds: [],
          source: { type: "system" },
        })
      }
    }

    // 5. Compute Authoritative Pricing
    const pricing = calculateCartPricing({
      items: resolvedCatalog.items,
      adjustments,
      taxTable,
      pricingMode: ctx.pricingMode,
      currency: ctx.currency,
      priceListId: ctx.priceListId,
      configEpoch: ctx.configEpoch,
    })

    // Compare with expected gross
    if (pricing.totalGrossCents !== payload.expectedTotalGrossCents) {
      await deps.idempotencyStore.fail(
        ctx.tenantId,
        scopeHash,
        payload.idempotencyKey
      )

      return {
        status: 409,
        code: "PRICE_CHANGED",
        message: `Total price changed from ${payload.expectedTotalGrossCents} to ${pricing.totalGrossCents}`,
        currentPricing: pricing,
      }
    }

    // 6. Persist & complete
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const responseData = { orderId, pricing }

    await deps.idempotencyStore.complete(
      ctx.tenantId,
      scopeHash,
      payload.idempotencyKey,
      JSON.stringify(responseData),
      orderId
    )

    return {
      status: 200,
      orderId,
      pricing,
      idempotentReplay: false,
    }
  } catch (err) {
    await deps.idempotencyStore.fail(
      ctx.tenantId,
      scopeHash,
      payload.idempotencyKey
    )
    throw err
  }
}
