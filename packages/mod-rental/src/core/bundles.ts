export interface BundleComponentItem {
  readonly sku: string
  readonly quantity: number
  readonly discountBps: number // e.g. 1000 = 10%
  readonly isBundle?: boolean
}

export interface BundleDefinition {
  readonly bundleSku: string
  readonly components: readonly BundleComponentItem[]
}

export interface ExpandedBundleLine {
  readonly sku: string
  readonly quantity: number
  readonly discountBps: number
}

/**
 * Non-recursive bundle expansion: rejects nested bundles to guarantee
 * bounded O(N) expansion with zero cycles.
 */
export function expandRentalBundle(
  bundle: BundleDefinition,
  bundleQuantity = 1
): ExpandedBundleLine[] {
  if (!Number.isSafeInteger(bundleQuantity) || bundleQuantity < 1) {
    throw new RangeError("bundleQuantity must be >= 1 integer")
  }

  return bundle.components.map((component) => {
    if (component.isBundle) {
      throw new Error(
        `Nested bundle detected in ${bundle.bundleSku}: ${component.sku}. Recursive bundles are forbidden.`
      )
    }

    return {
      sku: component.sku,
      quantity: component.quantity * bundleQuantity,
      discountBps: component.discountBps,
    }
  })
}
