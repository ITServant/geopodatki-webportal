import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: vi.fn(() => ({
    $client: {
      query: mockQuery,
      connect: async () => ({ query: mockQuery, release: () => {} }),
    },
  })),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: vi.fn().mockResolvedValue(null),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: vi.fn().mockReturnValue(null),
}))

import { POST as checkoutPost } from "@/app/api/checkout/route"
import { POST as validatePost } from "@/app/api/promo/validate/route"
import { validatePromoCode } from "@/lib/promo-entitlement"

describe("DB-backed Promo Codes & 0 EUR Checkout", () => {
  const origDbUrl = process.env.DATABASE_URL_APP
  const origNodeEnv = process.env.NODE_ENV
  const origStripeKey = process.env.STRIPE_SECRET_KEY

  beforeEach(() => {
    mockQuery.mockReset()
    process.env.DATABASE_URL_APP = "postgresql://test:test@localhost:5432/app"
    vi.stubEnv("NODE_ENV", "test")
    delete process.env.STRIPE_SECRET_KEY
  })

  afterEach(() => {
    if (origDbUrl !== undefined) {
      process.env.DATABASE_URL_APP = origDbUrl
    } else {
      delete process.env.DATABASE_URL_APP
    }
    vi.stubEnv("NODE_ENV", origNodeEnv ?? "test")
    if (origStripeKey !== undefined) {
      process.env.STRIPE_SECRET_KEY = origStripeKey
    } else {
      delete process.env.STRIPE_SECRET_KEY
    }
  })

  it("rejects single-use (max_uses = 1) code after exhaustion", async () => {
    let usedCount = 0
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.promo_code")) {
        return {
          rows: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              code: "ONCE-100",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: null,
              max_uses: 1,
              used_count: usedCount,
              max_unlocks: 3,
              expires_at: null,
              is_active: true,
            },
          ],
        }
      }
      if (sql.includes("UPDATE ops.promo_code")) {
        if (usedCount >= 1) return { rows: [] }
        usedCount += 1

        return {
          rows: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              code: "ONCE-100",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: null,
              max_unlocks: 3,
            },
          ],
        }
      }

      return { rows: [] }
    })

    const first = await validatePromoCode("ONCE-100", { consume: true })
    expect(first.valid).toBe(true)
    expect(first.code).toBe("ONCE-100")

    const second = await validatePromoCode("ONCE-100", { consume: true })
    expect(second.valid).toBe(false)
    expect(second.reason).toBe("EXHAUSTED")
  })

  it("rejects expired promo code in /api/promo/validate", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "22222222-2222-2222-2222-222222222222",
          code: "OLD-CODE",
          discount_type: "percent",
          discount_value: 50,
          allowed_skus: null,
          max_uses: null,
          used_count: 0,
          max_unlocks: 3,
          expires_at: "2020-01-01T00:00:00Z",
          is_active: true,
        },
      ],
    })

    const res = await validatePost(
      new NextRequest("http://localhost/api/promo/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "OLD-CODE", sku: "pdf_report" }),
      })
    )
    expect(res.status).toBe(400)
    const json = (await res.json()) as { valid: boolean; reason?: string }
    expect(json.valid).toBe(false)
    expect(json.reason).toBe("EXPIRED")
    expect(mockQuery).toHaveBeenCalledTimes(1)
  })

  it("bypasses Stripe & Minimax accounting_outbox for 100% free_100 checkout and marks order paid", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const executedSqls: { sql: string; params?: unknown[] }[] = []

    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      executedSqls.push({ sql, params })
      if (sql.includes("FROM pricing.price_version")) {
        return {
          rows: [
            {
              id: "33333333-3333-3333-3333-333333333333",
              amount_eur: 14.9,
              tax_regime: "non_vat",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.promo_code")) {
        return {
          rows: [
            {
              id: "44444444-4444-4444-4444-444444444444",
              code: "GP-TEST-FREE",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: ["pdf_report"],
              max_uses: 5,
              used_count: 0,
              max_unlocks: 3,
              expires_at: null,
              is_active: true,
            },
          ],
        }
      }
      if (sql.includes("UPDATE ops.promo_code")) {
        return {
          rows: [
            {
              id: "44444444-4444-4444-4444-444444444444",
              code: "GP-TEST-FREE",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: ["pdf_report"],
              max_unlocks: 3,
            },
          ],
        }
      }

      return { rows: [] }
    })

    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: "pdf_report",
          paymentMethod: "card",
          parcelEid: "1001001001",
          buyerEmail: "tester@example.si",
          zvpot1WaiverAccepted: true,
          promoCode: "GP-TEST-FREE",
        }),
      })
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      orderId: string
      paymentMethod: string
      paymentState: string
      amountEur: number
      unlocked: boolean
      promoCode: string
    }
    expect(body.paymentMethod).toBe("promo_100")
    expect(body.paymentState).toBe("paid")
    expect(body.amountEur).toBe(0)
    expect(body.unlocked).toBe(true)
    expect(body.promoCode).toBe("GP-TEST-FREE")

    // Verify Stripe was never called and accounting_outbox was never touched
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(executedSqls.some((q) => q.sql.includes("accounting_outbox"))).toBe(
      false
    )

    // Verify ops.order_ext insert recorded promo_100, paid, and promo_code_id
    const orderInsert = executedSqls.find((q) =>
      q.sql.includes("INSERT INTO ops.order_ext")
    )
    expect(orderInsert).toBeDefined()
    expect(orderInsert?.params).toContain("promo_100")
    expect(orderInsert?.params).toContain("paid")
    expect(orderInsert?.params).toContain(
      "44444444-4444-4444-4444-444444444444"
    )
    expect(orderInsert?.params).toContain("GP-TEST-FREE")

    fetchSpy.mockRestore()
  })

  it("does not increment used_count when checkout fails with 409 duplicate active subscription", async () => {
    const executedSqls: string[] = []

    mockQuery.mockImplementation(async (sql: string) => {
      executedSqls.push(sql)
      if (sql.includes("FROM pricing.price_version")) {
        return {
          rows: [
            {
              id: "55555555-5555-5555-5555-555555555555",
              amount_eur: 49,
              tax_regime: "non_vat",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.promo_code")) {
        return {
          rows: [
            {
              id: "66666666-6666-6666-6666-666666666666",
              code: "SAVE20",
              discount_type: "percent",
              discount_value: 20,
              allowed_skus: null,
              max_uses: 1,
              used_count: 0,
              max_unlocks: 3,
              expires_at: null,
              is_active: true,
            },
          ],
        }
      }
      if (sql.includes("FROM ops.company")) {
        return { rows: [{ id: "77777777-7777-7777-7777-777777777777" }] }
      }
      if (sql.includes("FROM ops.subscription")) {
        return { rows: [{ id: "88888888-8888-8888-8888-888888888888" }] }
      }

      return { rows: [] }
    })

    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: "b2b_pro_annual",
          billingCycle: "annual",
          paymentMethod: "card",
          billingMode: "company",
          companyName: "Test d.o.o.",
          taxNumber: "SI41827295",
          buyerEmail: "buyer@example.si",
          zvpot1WaiverAccepted: true,
          promoCode: "SAVE20",
        }),
      })
    )

    expect(res.status).toBe(409)
    expect(
      executedSqls.some((sql) => sql.includes("UPDATE ops.promo_code"))
    ).toBe(false)
  })

  it("rejects legacy hardcoded beta codes by default and allows explicit env override when DATABASE_URL_APP is unconfigured", async () => {
    delete process.env.DATABASE_URL_APP
    const prevBetaCodes = process.env.BETA_PROMO_CODES
    try {
      delete process.env.BETA_PROMO_CODES
      for (const legacyCode of ["PRIJATELJ100", "ANZE-DEMO", "GEODET-TEST"]) {
        const res = await validatePromoCode(legacyCode)
        expect(res.valid).toBe(false)
      }

      process.env.BETA_PROMO_CODES = "PRIJATELJ100"
      const ok = await validatePromoCode("PRIJATELJ100")
      expect(ok.valid).toBe(true)
      expect(ok.discountPct).toBe(100)
    } finally {
      if (prevBetaCodes !== undefined) {
        process.env.BETA_PROMO_CODES = prevBetaCodes
      } else {
        delete process.env.BETA_PROMO_CODES
      }
    }
  })
})
