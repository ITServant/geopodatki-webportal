import { type OutboxTx, recordOutboxEvent } from "@itservant/core"
import type { Money, PricingPort, Sku } from "@repo/types"

import {
  resolveRentalLinePrice,
  type RentalCatalogProduct,
} from "../core/pricing.js"

export class RentalPricingService implements PricingPort {
  private readonly catalog: ReadonlyMap<string, RentalCatalogProduct>

  constructor(products: readonly RentalCatalogProduct[]) {
    this.catalog = new Map(products.map((p) => [p.sku.toUpperCase(), p]))
  }

  async priceItem(input: {
    sku: Sku
    quantity: number
    billingDays: number
    variantKey?: string
  }): Promise<Money> {
    const product = this.catalog.get(input.sku.toUpperCase())
    if (!product) {
      throw new Error(`Rental SKU not found: ${input.sku}`)
    }

    return resolveRentalLinePrice({
      product,
      quantity: input.quantity,
      days: input.billingDays,
      variantKey: input.variantKey,
    })
  }
}

export async function emitRentalBookingConfirmedOutbox(
  tx: OutboxTx,
  input: {
    brandId: string
    reservationId: string
    assetId: string
    email?: string
    vatId?: string
    totalMinor?: number
  },
  outboxTable?: unknown
): Promise<void> {
  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "reservations.confirmed",
      brandId: input.brandId,
      aggregateType: "reservation",
      aggregateId: input.reservationId,
      payload: {
        reservationId: input.reservationId,
        assetId: input.assetId,
        ...(input.email && { email: input.email }),
        ...(input.vatId && { vatId: input.vatId }),
        ...(input.totalMinor !== undefined && {
          totalMinor: Math.trunc(input.totalMinor),
        }),
      },
    },
    outboxTable
  )
}
