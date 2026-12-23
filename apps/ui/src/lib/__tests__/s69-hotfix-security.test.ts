import type * as ModOps from "@itservant/mod-ops"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: mockQuery,
    },
  }),
}))

vi.mock("@itservant/mod-ops", async () => {
  const actual = await vi.importActual<typeof ModOps>("@itservant/mod-ops")

  return {
    ...actual,
    enqueueEmailJob: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => null,
}))

import {
  assertEntitlement,
  checkAnalizaEntitlement,
} from "../analiza-export-gate"
import { assertLiveProductionSecrets } from "../live-secrets-guard"
import { signOrderAccessToken } from "../order-access-token"
import { reconcileOrderOnReturn } from "../reconcile-stripe-order"

const ORDER_A = "11111111-1111-4111-8111-111111111111"
const ORDER_B = "22222222-2222-4222-8222-222222222222"

describe("S69 Phase 0 hotfix: reconcileOrderOnReturn (F1)", () => {
  const origEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://local/test"
    process.env.STRIPE_SECRET_KEY = "sk_test_mock_123"
  })

  afterEach(() => {
    process.env = { ...origEnv }
    vi.unstubAllGlobals()
  })

  it("ignores caller-supplied sessionId and returns paid=false when stored stripe_session_id is null", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)

    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          order_id: ORDER_A,
          user_id: null,
          company_id: null,
          parcel_eid: "1001",
          payment_state: "pending",
          stripe_session_id: null,
          email_sent_at: null,
          buyer_email: "buyer@example.com",
          sku: "bundle_deep_opn",
          unit_amount_cents: 3990,
          is_test_mode: true,
        },
      ],
    })

    const res = await reconcileOrderOnReturn(ORDER_A, {
      sessionId: "cs_test_attacker_paid_990",
    })

    expect(res).toEqual({ paid: false, sku: null })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("rejects Stripe session when metadata.order_id does not match orderId", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          order_id: ORDER_B,
          user_id: null,
          company_id: null,
          parcel_eid: "1001",
          payment_state: "pending",
          stripe_session_id: "cs_test_stored_b",
          email_sent_at: null,
          buyer_email: "buyer@example.com",
          sku: "bundle_deep_opn",
          unit_amount_cents: 3990,
          is_test_mode: true,
        },
      ],
    })

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          payment_status: "paid",
          currency: "eur",
          amount_total: 3990,
          livemode: false,
          metadata: { order_id: ORDER_A },
        }),
      })
    )

    const res = await reconcileOrderOnReturn(ORDER_B, {
      sessionId: "cs_test_ignored",
    })

    expect(res).toEqual({
      paid: false,
      sku: "bundle_deep_opn",
      buyerEmail: null,
    })
    expect(mockQuery).not.toHaveBeenCalledWith(
      expect.stringContaining("UPDATE ops.order_ext"),
      expect.anything()
    )
  })

  it("rejects Stripe session when amount_total does not match expected order amount", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          order_id: ORDER_A,
          user_id: null,
          company_id: null,
          parcel_eid: "1001",
          payment_state: "pending",
          stripe_session_id: "cs_test_stored_a",
          email_sent_at: null,
          buyer_email: "buyer@example.com",
          sku: "bundle_deep_opn",
          unit_amount_cents: 3990,
          is_test_mode: true,
        },
      ],
    })

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          payment_status: "paid",
          currency: "eur",
          amount_total: 990,
          livemode: false,
          metadata: { order_id: ORDER_A },
        }),
      })
    )

    const res = await reconcileOrderOnReturn(ORDER_A)

    expect(res).toEqual({
      paid: false,
      sku: "bundle_deep_opn",
      buyerEmail: null,
    })
    expect(mockQuery).not.toHaveBeenCalledWith(
      expect.stringContaining("UPDATE ops.order_ext"),
      expect.anything()
    )
  })
})

describe("S69 Phase 0 hotfix: assertEntitlement orderToken & parcel binding (F2)", () => {
  const origEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://local/test"
  })

  afterEach(() => {
    process.env = { ...origEnv }
  })

  it("rejects orderId when orderToken is missing", async () => {
    const res = await assertEntitlement(
      { orderId: ORDER_A, orderToken: null },
      "pdf_report",
      "100123456"
    )

    expect(res.allowed).toBe(false)
    expect(res.status).toBe(403)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it("rejects orderId when orderToken is invalid or bound to a different parcelEid", async () => {
    const tokenForOtherParcel = signOrderAccessToken(ORDER_A, "999999999", 3600)

    const invalidRes = await assertEntitlement(
      { orderId: ORDER_A, orderToken: "invalid.token" },
      "pdf_report",
      "100123456"
    )
    expect(invalidRes.allowed).toBe(false)
    expect(invalidRes.status).toBe(403)

    const wrongParcelRes = await assertEntitlement(
      { orderId: ORDER_A, orderToken: tokenForOtherParcel },
      "pdf_report",
      "100123456"
    )
    expect(wrongParcelRes.allowed).toBe(false)
    expect(wrongParcelRes.status).toBe(403)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it("allows orderId only when orderToken is valid and DB confirms paid order for that parcel", async () => {
    const validToken = signOrderAccessToken(ORDER_A, "100123456", 3600)
    mockQuery.mockResolvedValueOnce({ rows: [{ order_id: ORDER_A }] })

    const res = await assertEntitlement(
      { orderId: ORDER_A, orderToken: validToken },
      "pdf_report",
      "100123456"
    )

    expect(res.allowed).toBe(true)
    expect(res.status).toBe(200)
  })

  it("queries ops.parcel_unlock with (NOT $4::boolean OR tier_includes_deep_opn) so deep_opn is not granted on standard unlocks", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // company_member
      .mockResolvedValueOnce({ rows: [] }) // parcel_unlock
      .mockResolvedValueOnce({ rows: [] }) // b2c
      .mockResolvedValueOnce({ rows: [] }) // sub

    const res = await checkAnalizaEntitlement({
      orderId: null,
      parcelEid: "100123456",
      allowedSkus: ["bundle_deep_opn"],
      sessionUserId: "user-1",
      needsDeepOpn: true,
    })

    expect(res.unlocked).toBe(false)
    const unlockCall = mockQuery.mock.calls.find(([sql]) =>
      String(sql).includes("FROM ops.parcel_unlock")
    )
    expect(unlockCall).toBeDefined()
    expect(String(unlockCall![0])).toContain(
      "(NOT $4::boolean OR tier_includes_deep_opn)"
    )
    expect(unlockCall![1]?.[3]).toBe(true)
  })
})

describe("S69 Phase 0 hotfix: assertLiveProductionSecrets", () => {
  it("throws in production live mode if secrets or IBAN are missing or placeholder", () => {
    expect(() =>
      assertLiveProductionSecrets({
        NODE_ENV: "production",
        PAYMENT_MODE: "live",
        BETTER_AUTH_SECRET: "a".repeat(32),
        STRIPE_WEBHOOK_SECRET: "whsec_" + "b".repeat(24),
        SEPA_RECIPIENT_IBAN: "LT00 3250 0000 0000 0000",
      })
    ).toThrow(/SEPA_RECIPIENT_IBAN/)

    expect(() =>
      assertLiveProductionSecrets({
        NODE_ENV: "production",
        PAYMENT_MODE: "live",
        BETTER_AUTH_SECRET: "a".repeat(32),
        STRIPE_WEBHOOK_SECRET: "whsec_" + "b".repeat(24),
        SEPA_RECIPIENT_IBAN: "LT063250086207963485",
      })
    ).not.toThrow()
  })
})
