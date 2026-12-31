import type * as ModOps from "@itservant/mod-ops"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()
const mockValidatePromoCode = vi.fn()
const mockCreateCheckoutOrder = vi.fn()
const mockEnqueueEmailJob = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: mockQuery,
      connect: async () => ({
        query: mockQuery,
        release: () => {
          // noop in mock pool
        },
      }),
    },
  }),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn(async () => ({
    user: { id: "user-b2b-1", email: "kupec@studio.si" },
  })),
}))

vi.mock("@/lib/promo-entitlement", () => ({
  validatePromoCode: (...args: unknown[]) => mockValidatePromoCode(...args),
  computePromoDiscountedAmount: (
    baseEur: number,
    discountType: string,
    discountValue: number
  ) =>
    discountType === "free_100"
      ? 0
      : discountType === "percent"
        ? Math.max(0, Number((baseEur * (1 - discountValue / 100)).toFixed(2)))
        : Math.max(0, Number((baseEur - discountValue).toFixed(2))),
}))

vi.mock("@itservant/mod-ops", async (importOriginal) => {
  const actual = await importOriginal<typeof ModOps>()

  return {
    ...actual,
    createCheckoutOrder: (...args: unknown[]) =>
      mockCreateCheckoutOrder(...args),
    enqueueEmailJob: (...args: unknown[]) => mockEnqueueEmailJob(...args),
  }
})

import { POST } from "../route"

describe("POST /api/checkout/b2b promo code support", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
    delete process.env.STRIPE_SECRET_KEY
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM pricing.price_version")) {
        return { rows: [{ id: "pv-pack-5" }] }
      }
      if (sql.includes("INSERT INTO ops.company")) {
        return { rows: [{ id: "11111111-1111-4111-8111-111111111111" }] }
      }

      return { rows: [] }
    })
    mockCreateCheckoutOrder.mockResolvedValue({
      orderId: "ord-b2b-1",
      paymentState: "awaiting_bank_transfer",
      proformaStatus: "awaiting_payment",
      paymentReferenceRf: "RF122026000001",
      amountChargedCents: 6320,
    })
    mockEnqueueEmailJob.mockResolvedValue(true)
  })

  it("rejects promo code when allowed_skus does not match requested credit pack", async () => {
    mockValidatePromoCode.mockResolvedValueOnce({
      valid: false,
      discountPct: 0,
      errorMessage: "Promocijska koda ne velja za izbrani paket.",
    })

    const req = new NextRequest("http://localhost:3000/api/checkout/b2b", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: "pack_5",
        paymentMethod: "bank_transfer",
        workEmail: "kupec@studio.si",
        companyName: "Geo Studio d.o.o.",
        taxNumber: "41827295",
        promoCode: "ONLY-PDF",
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(mockValidatePromoCode).toHaveBeenCalledWith("ONLY-PDF", {
      sku: "pack_5",
      consume: false,
    })
    expect(mockCreateCheckoutOrder).not.toHaveBeenCalled()
  })

  it("applies partial percentage promo to the cent on SEPA pack_5 checkout", async () => {
    mockValidatePromoCode.mockResolvedValueOnce({
      valid: true,
      code: "B2B20",
      promoCodeId: "promo-b2b-20",
      discountType: "percent",
      discountValue: 20,
      discountPct: 20,
    })

    const req = new NextRequest("http://localhost:3000/api/checkout/b2b", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: "pack_5",
        paymentMethod: "bank_transfer",
        workEmail: "kupec@studio.si",
        companyName: "Geo Studio d.o.o.",
        taxNumber: "41827295",
        promoCode: "B2B20",
      }),
    })

    const res = await POST(req)
    const data = (await res.json()) as {
      amountEur?: number
      paymentMethod?: string
    }
    expect(res.status).toBe(200)
    expect(data.paymentMethod).toBe("bank_transfer")
    expect(data.amountEur).toBe(63.2)
    expect(mockCreateCheckoutOrder).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        effectiveSku: "pack_5",
        amountChargedCents: 6320,
        promoCode: "B2B20",
        promoCodeId: "promo-b2b-20",
      }),
      expect.anything()
    )
  })

  it("settles 100% promo as promo_100 at 0 EUR without SEPA/Stripe", async () => {
    mockValidatePromoCode
      .mockResolvedValueOnce({
        valid: true,
        code: "FREE100",
        promoCodeId: "promo-free-100",
        discountType: "free_100",
        discountValue: 100,
        discountPct: 100,
      })
      .mockResolvedValueOnce({
        valid: true,
        code: "FREE100",
        promoCodeId: "promo-free-100",
        discountType: "free_100",
        discountValue: 100,
        discountPct: 100,
      })

    const req = new NextRequest("http://localhost:3000/api/checkout/b2b", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: "pack_5",
        paymentMethod: "card",
        workEmail: "kupec@studio.si",
        companyName: "Geo Studio d.o.o.",
        taxNumber: "41827295",
        promoCode: "FREE100",
      }),
    })

    const res = await POST(req)
    const data = (await res.json()) as {
      amountEur?: number
      paymentMethod?: string
      paymentState?: string
    }
    expect(res.status).toBe(200)
    expect(data.paymentMethod).toBe("promo_100")
    expect(data.paymentState).toBe("paid")
    expect(data.amountEur).toBe(0)
  })
})
