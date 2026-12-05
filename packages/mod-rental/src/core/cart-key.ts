import { createHash } from "node:crypto"

export interface CartLineIdentity {
  readonly brandId: string
  readonly sku: string
  readonly startDate: string
  readonly endDate: string
  readonly variantKey?: string
}

/**
 * Canonical SHA-256 cart-line deduplication key so identical SKU + date range +
 * variant + brand map deterministically to the same cart bucket.
 */
export function computeCartLineKey(identity: CartLineIdentity): string {
  const canonical = JSON.stringify([
    identity.brandId,
    identity.sku.trim().toUpperCase(),
    identity.startDate,
    identity.endDate,
    identity.variantKey ?? "",
  ])

  return createHash("sha256").update(canonical).digest("hex")
}
