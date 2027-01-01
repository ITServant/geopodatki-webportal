import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: vi.fn(async () => ({
    authorized: true,
    actor: "admin@geopodatki.si",
  })),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: vi.fn(() => ({ query: mockQuery })),
}))

vi.mock("@/lib/ops-request", () => ({
  authErrorResponse: (auth: { status?: number; error?: string }) =>
    Response.json(
      { error: auth.error ?? "Unauthorized" },
      { status: auth.status ?? 401 }
    ),
  verifySameOrigin: () => null,
}))

import { CreditPackActionSchema } from "../app/api/ops/credit-packs/route"
import { SubscriptionActionSchema } from "../app/api/ops/subscriptions/route"
import { DELETE as deleteUser } from "../app/api/ops/users/route"

describe("Control Plane: safe GDPR user deletion, subscriptions & credit-pack schemas", () => {
  beforeEach(() => {
    mockQuery.mockReset()
  })

  it("blocks DELETE /api/ops/users with 409 when user has active live subscription", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "u-1", email: "kupec@podjetje.si" }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "sub-1", sku: "b2b_pro_monthly", status: "active" }],
      })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/ops/users?userId=u-1",
      { method: "DELETE" }
    )
    const res = await deleteUser(req)
    expect(res.status).toBe(409)
    const body = (await res.json()) as { code?: string; error?: string }
    expect(body.code).toBe("ACTIVE_SUBSCRIPTION_EXISTS")
    expect(body.error).toContain("b2b_pro_monthly")
    expect(mockQuery).toHaveBeenCalledTimes(2)
  })

  it("blocks DELETE /api/ops/users with 409 when user is sole owner with other members", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "u-2", email: "lastnik@podjetje.si" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            company_id: "c-1",
            legal_name: "Geodetska pisarna d.o.o.",
            other_members: 2,
          },
        ],
      })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/ops/users?userId=u-2",
      { method: "DELETE" }
    )
    const res = await deleteUser(req)
    expect(res.status).toBe(409)
    const body = (await res.json()) as { code?: string; error?: string }
    expect(body.code).toBe("SOLE_OWNER_TRANSFER_REQUIRED")
    expect(body.error).toContain("Geodetska pisarna d.o.o.")
  })

  it("runs transactional GDPR erasure while leaving ops.accounting_outbox untouched", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "u-3", email: "izbris@podjetje.si" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValue({ rows: [] })

    const req = new NextRequest(
      "https://admin.geopodatki.si/api/ops/users?userId=u-3",
      { method: "DELETE" }
    )
    const res = await deleteUser(req)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok?: boolean
      gdprAnonymized?: boolean
    }
    expect(body.ok).toBe(true)
    expect(body.gdprAnonymized).toBe(true)

    const sqlCalls = mockQuery.mock.calls.map((c) => String(c[0]))
    expect(sqlCalls).toContain("BEGIN")
    expect(sqlCalls).toContain("COMMIT")
    expect(sqlCalls.some((s) => s.includes("UPDATE ops.api_key"))).toBe(true)
    expect(
      sqlCalls.some((s) => s.includes("DELETE FROM ops.saved_parcel"))
    ).toBe(true)
    expect(
      sqlCalls.some((s) => s.includes("DELETE FROM ops.partner_brand"))
    ).toBe(true)
    expect(
      sqlCalls.some((s) => s.includes("DELETE FROM ops.company_member"))
    ).toBe(true)
    expect(
      sqlCalls.some(
        (s) => s.includes("UPDATE ops.order_ext") && s.includes("gdprErasedAt")
      )
    ).toBe(true)
    expect(sqlCalls.some((s) => s.includes("accounting_outbox"))).toBe(false)
  })

  it("validates SubscriptionActionSchema", () => {
    expect(
      SubscriptionActionSchema.safeParse({
        action: "suspend",
        subscriptionId: "11111111-1111-4111-8111-111111111111",
        reason: "Zamuda pri plačilu",
      }).success
    ).toBe(true)

    expect(
      SubscriptionActionSchema.safeParse({
        action: "suspend",
        subscriptionId: "11111111-1111-4111-8111-111111111111",
        reason: "",
      }).success
    ).toBe(false)

    expect(
      SubscriptionActionSchema.safeParse({
        action: "extend_period",
        subscriptionId: "11111111-1111-4111-8111-111111111111",
        days: 14,
        reason: "Goodwill SEPA odlog",
      }).success
    ).toBe(true)
  })

  it("validates CreditPackActionSchema", () => {
    expect(
      CreditPackActionSchema.safeParse({
        action: "grant",
        userEmail: "kupec@podjetje.si",
        sku: "pack_5",
        credits: 5,
        expiresDays: 365,
        reason: "Goodwill paket",
      }).success
    ).toBe(true)

    expect(
      CreditPackActionSchema.safeParse({
        action: "adjust",
        packId: "11111111-1111-4111-8111-111111111111",
        delta: 0,
        reason: "Ni spremembe",
      }).success
    ).toBe(false)

    expect(
      CreditPackActionSchema.safeParse({
        action: "extend_expiry",
        packId: "11111111-1111-4111-8111-111111111111",
        days: 90,
        reason: "Podaljšanje na prošnjo stranke",
      }).success
    ).toBe(true)
  })
})
