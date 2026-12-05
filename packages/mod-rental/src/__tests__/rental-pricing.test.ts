import fc from "fast-check"
import { describe, expect, it } from "vitest"

import {
  computeCartLineKey,
  computeMonotonicTierTotalMinor,
  expandRentalBundle,
  filterEligibleProducts,
} from "../core/index.js"

describe("@itservant/mod-rental invariants", () => {
  it("property: price(n + 1) >= price(n) for all valid tier schedules", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 500_000 }),
        fc.integer({ min: 100, max: 3_000_000 }),
        fc.integer({ min: 100, max: 10_000_000 }),
        fc.integer({ min: 1, max: 90 }),
        (dailyMinor, weeklyMinor, monthlyMinor, days) => {
          const schedule = { dailyMinor, weeklyMinor, monthlyMinor }
          const pN = computeMonotonicTierTotalMinor(schedule, days)
          const pNext = computeMonotonicTierTotalMinor(schedule, days + 1)
          expect(pNext).toBeGreaterThanOrEqual(pN)
          expect(Number.isSafeInteger(pN)).toBe(true)
        }
      )
    )
  })

  it("filters by minRentalDays and rejects nested bundles", () => {
    const items = [
      { sku: "GEN-32", schedule: { dailyMinor: 15000, minRentalDays: 2 } },
      { sku: "CORD-40", schedule: { dailyMinor: 1500, minRentalDays: 1 } },
    ]
    expect(filterEligibleProducts(items, 1).map((i) => i.sku)).toEqual([
      "CORD-40",
    ])
    expect(filterEligibleProducts(items, 2).map((i) => i.sku)).toEqual([
      "GEN-32",
      "CORD-40",
    ])

    expect(() =>
      expandRentalBundle({
        bundleSku: "BAD",
        components: [
          { sku: "SUB-BUNDLE", quantity: 1, discountBps: 0, isBundle: true },
        ],
      })
    ).toThrow(/Nested bundle/)
  })

  it("computes deterministic sha256 cart-line keys", () => {
    const k1 = computeCartLineKey({
      brandId: "brand-beta",
      sku: "honda-eu32is",
      startDate: "2026-11-20",
      endDate: "2026-11-22",
      variantKey: "40m",
    })
    const k2 = computeCartLineKey({
      brandId: "brand-beta",
      sku: "HONDA-EU32IS",
      startDate: "2026-11-20",
      endDate: "2026-11-22",
      variantKey: "40m",
    })
    expect(k1).toBe(k2)
    expect(k1).toHaveLength(64)
  })
})
