import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockValidatePromoCode = vi.fn()

vi.mock("@/lib/promo-entitlement", () => ({
  BETA_ENTITLEMENT_COOKIE: "gp_beta_entitlement",
  createEntitlementCookieValue: vi.fn(() => "mock-token"),
  validatePromoCode: (...args: unknown[]) => mockValidatePromoCode(...args),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn(async () => null),
}))

import { POST } from "../route"

describe("POST /api/checkout/promo allowed_skus enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.DATABASE_URL_APP
  })

  it("passes requested sku into validatePromoCode and rejects disallowed SKU", async () => {
    mockValidatePromoCode.mockResolvedValueOnce({
      valid: false,
      reason: "SKU_NOT_ALLOWED",
      discountPct: 0,
      errorMessage: "Promocijska koda ne velja za izbrani paket.",
    })

    const req = new NextRequest("http://localhost:3000/api/checkout/promo", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        code: "ONLY-PDF",
        sku: "bundle_deep_opn",
      }),
    })

    const res = await POST(req)
    const data = (await res.json()) as { error?: string }

    expect(res.status).toBe(400)
    expect(data.error).toContain("ne velja za izbrani paket")
    expect(mockValidatePromoCode).toHaveBeenCalledWith("ONLY-PDF", {
      sku: "bundle_deep_opn",
      consume: false,
    })
  })

  it("defaults sku to bundle_pdf_dxf when omitted and passes it on both preview and consume", async () => {
    mockValidatePromoCode
      .mockResolvedValueOnce({
        valid: true,
        code: "TEST100",
        discountPct: 100,
      })
      .mockResolvedValueOnce({
        valid: true,
        code: "TEST100",
        discountPct: 100,
      })

    const req = new NextRequest("http://localhost:3000/api/checkout/promo", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        code: "TEST100",
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(mockValidatePromoCode).toHaveBeenNthCalledWith(1, "TEST100", {
      sku: "bundle_pdf_dxf",
      consume: false,
    })
    expect(mockValidatePromoCode).toHaveBeenNthCalledWith(2, "TEST100", {
      sku: "bundle_pdf_dxf",
      consume: true,
    })
  })
})
