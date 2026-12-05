import { describe, expect, it } from "vitest"

import {
  assertIntakePromotable,
  resolveCheckoutStrategy,
} from "../domain/index.js"

describe("CheckoutStrategy & intake quarantine contracts", () => {
  it("supports quote_inquiry without a payment gateway", () => {
    const plan = resolveCheckoutStrategy({
      mode: "quote_inquiry",
      brandId: "brand-beta",
      totalMinor: 35_000,
      hasPaymentGateway: false,
    })
    expect(plan.requiresPaymentGateway).toBe(false)
    expect(plan.immediateChargeMinor).toBe(0)
    expect(plan.initialStatus).toBe("INQUIRY_SUBMITTED")
  })

  it("requires payment gateway for deposit_reservation and direct_checkout", () => {
    expect(() =>
      resolveCheckoutStrategy({
        mode: "direct_checkout",
        brandId: "brand-alpha",
        totalMinor: 50_000,
        hasPaymentGateway: false,
      })
    ).toThrow(/requires an active PaymentProvider/)

    const deposit = resolveCheckoutStrategy({
      mode: "deposit_reservation",
      brandId: "brand-beta",
      totalMinor: 100_000,
      depositBps: 2500,
      hasPaymentGateway: true,
    })
    expect(deposit.immediateChargeMinor).toBe(25_000)
  })

  it("blocks promotion of un-scanned or rejected intake files", () => {
    const base = {
      id: "in-1",
      brandId: "brand-alpha",
      quarantineBucket: "ros-intake",
      objectKey: "2026/11/receipt.jpg",
      sha256: "a".repeat(64),
      mimeType: "image/jpeg",
      byteSize: 120_000,
      scanStatus: "QUARANTINED" as const,
      promotedBucket: null,
      promotedKey: null,
    }
    expect(() => assertIntakePromotable(base)).toThrow(/QUARANTINED/)
    expect(() =>
      assertIntakePromotable({ ...base, scanStatus: "CLEAN" })
    ).not.toThrow()
  })
})
