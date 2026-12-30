import { afterEach, describe, expect, it, vi } from "vitest"

import { assertEntitlement, SKU_ENTITLEMENTS } from "@/lib/analiza-export-gate"
import {
  assertStripeKeyMatchesPaymentMode,
  SandboxKeyMismatchError,
} from "@/lib/payment-mode"
import { createEntitlementCookieValue } from "@/lib/promo-entitlement"

describe("S43.3 Artifact Entitlements, GEODET-TEST Isolation & Sandbox Guard", () => {
  const origPaymentMode = process.env.PAYMENT_MODE
  const origNodeEnv = process.env.NODE_ENV

  afterEach(() => {
    if (origPaymentMode !== undefined) {
      process.env.PAYMENT_MODE = origPaymentMode
    } else {
      delete process.env.PAYMENT_MODE
    }
    vi.stubEnv("NODE_ENV", origNodeEnv ?? "test")
  })

  it("maps SKU_ENTITLEMENTS strictly per ADR-0009", () => {
    expect(SKU_ENTITLEMENTS.dxf_only).toEqual(["dxf", "gpkg"])
    expect(SKU_ENTITLEMENTS.pdf_report).toEqual([
      "summary_free",
      "pdf_report",
      "analiza_web",
    ])
    expect(SKU_ENTITLEMENTS.bundle_pdf_dxf).toEqual([
      "summary_free",
      "pdf_report",
      "analiza_web",
      "dxf",
      "gpkg",
    ])
    expect(SKU_ENTITLEMENTS.bundle_deep_opn).toContain("deep_opn")
  })

  it("returns 402 PAYMENT_REQUIRED when unauthenticated and 403 when promo lacks deep_opn", async () => {
    const unauth = await assertEntitlement(
      { orderId: null },
      "pdf_report",
      "10010000000001"
    )
    expect(unauth.allowed).toBe(false)
    expect(unauth.status).toBe(402)

    const regularPromoCookie = createEntitlementCookieValue(
      "PRIJATELJ100",
      "all",
      ["1735:118"],
      3
    )
    const regularPdf = await assertEntitlement(
      {
        orderId: null,
        parcelKey: "1735:118",
        entitlementCookie: regularPromoCookie,
      },
      "pdf_report",
      "10010000000001"
    )
    expect(regularPdf.allowed).toBe(true)

    const regularDeepOpn = await assertEntitlement(
      {
        orderId: null,
        parcelKey: "1735:118",
        entitlementCookie: regularPromoCookie,
      },
      "deep_opn",
      "10010000000001"
    )
    expect(regularDeepOpn.allowed).toBe(false)
    expect(regularDeepOpn.status).toBe(403)

    const geodetCookie = createEntitlementCookieValue(
      "GEODET-TEST",
      "all",
      ["1735:118"],
      3
    )
    const geodetDeepOpn = await assertEntitlement(
      {
        orderId: null,
        parcelKey: "1735:118",
        entitlementCookie: geodetCookie,
      },
      "deep_opn",
      "10010000000001"
    )
    expect(geodetDeepOpn.allowed).toBe(true)
  })

  it("disables GEODET-TEST godMode when PAYMENT_MODE=live", async () => {
    process.env.PAYMENT_MODE = "live"
    const geodetCookie = createEntitlementCookieValue(
      "GEODET-TEST",
      "all",
      ["1735:118"],
      3
    )
    const geodetDeepOpn = await assertEntitlement(
      {
        orderId: null,
        parcelKey: "1735:118",
        entitlementCookie: geodetCookie,
      },
      "deep_opn",
      "10010000000001"
    )
    expect(geodetDeepOpn.allowed).toBe(false)
    expect(geodetDeepOpn.status).toBe(403)
  })

  it("fails closed when PAYMENT_MODE=test is paired with sk_live_ key", () => {
    process.env.PAYMENT_MODE = "test"
    expect(() => assertStripeKeyMatchesPaymentMode("sk_live_51abc123")).toThrow(
      SandboxKeyMismatchError
    )

    expect(assertStripeKeyMatchesPaymentMode("sk_test_51abc123")).toEqual({
      paymentMode: "test",
      isTestMode: true,
    })
  })
})
