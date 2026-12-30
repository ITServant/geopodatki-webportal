import type * as ModOps from "@itservant/mod-ops"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuthorize = vi.fn()
const mockQuery = vi.fn()
const mockExecuteModOpsCommand = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuthorize(...args),
}))

vi.mock("@/lib/ops-request", () => ({
  verifySameOrigin: () => null,
  authErrorResponse: (auth: { status?: number; reason?: string }) =>
    Response.json(
      { error: auth.reason ?? "Unauthorized" },
      { status: auth.status ?? 401 }
    ),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: () => ({
    query: (...args: unknown[]) => mockQuery(...args),
  }),
}))

vi.mock("@itservant/mod-ops", async () => {
  const actual = await vi.importActual<typeof ModOps>("@itservant/mod-ops")

  return {
    ...actual,
    executeModOpsCommand: (...args: unknown[]) =>
      mockExecuteModOpsCommand(...args),
  }
})

import { GET, PATCH, POST } from "../route"

const ORDER_ID = "11111111-1111-4111-8111-111111111111"

describe("S69 Phase 0 hotfix: control-plane mark_bank_paid guards (F7)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthorize.mockResolvedValue({
      authorized: true,
      status: 200,
      actor: "ops@geopodatki.si",
    })
    mockExecuteModOpsCommand.mockResolvedValue({ ok: true })
  })

  it("returns 409 for card orders on PATCH and POST", async () => {
    mockQuery.mockResolvedValue({
      rows: [
        {
          order_id: ORDER_ID,
          payment_method: "card",
          payment_state: "pending",
          unit_amount_cents: 1990,
        },
      ],
    })

    const patchRes = await PATCH(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "PATCH",
        body: JSON.stringify({
          orderId: ORDER_ID,
          expectedAmountCents: 1990,
          bankReference: "RF180001",
        }),
      })
    )
    expect(patchRes.status).toBe(409)

    const postRes = await POST(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "POST",
        body: JSON.stringify({
          action: "mark_bank_paid",
          orderId: ORDER_ID,
          expectedAmountCents: 1990,
          bankReference: "RF180001",
        }),
      })
    )
    expect(postRes.status).toBe(409)
    expect(mockExecuteModOpsCommand).not.toHaveBeenCalled()
  })

  it("returns 409 for refunded bank_transfer orders", async () => {
    mockQuery.mockResolvedValue({
      rows: [
        {
          order_id: ORDER_ID,
          payment_method: "bank_transfer",
          payment_state: "refunded",
          unit_amount_cents: 1990,
        },
      ],
    })

    const res = await POST(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "POST",
        body: JSON.stringify({
          action: "mark_bank_paid",
          orderId: ORDER_ID,
          expectedAmountCents: 1990,
          bankReference: "RF180001",
        }),
      })
    )
    expect(res.status).toBe(409)
  })

  it("returns 409 when expectedAmountCents does not match order amount", async () => {
    mockQuery.mockResolvedValue({
      rows: [
        {
          order_id: ORDER_ID,
          payment_method: "bank_transfer",
          payment_state: "awaiting_bank_transfer",
          unit_amount_cents: 3990,
        },
      ],
    })

    const res = await PATCH(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "PATCH",
        body: JSON.stringify({
          orderId: ORDER_ID,
          expectedAmountCents: 1990,
          bankReference: "RF180001",
        }),
      })
    )
    expect(res.status).toBe(409)
    expect(mockExecuteModOpsCommand).not.toHaveBeenCalled()
  })

  it("STAR-131: GET summary uses unfiltered SQL counts even when filtered/paginated", async () => {
    mockQuery.mockImplementation(async (sqlText: string) => {
      if (sqlText.includes("COUNT(*) FILTER")) {
        return {
          rows: [
            {
              paid_prod_count: 14,
              pending_sepa_count: 3,
              refunded_count: 2,
              active_subs_count: 5,
              past_due_subs_count: 1,
            },
          ],
        }
      }
      if (sqlText.includes("SELECT COUNT(*)::int AS total")) {
        return { rows: [{ total: 1 }] }
      }
      if (sqlText.includes("FROM ops.revenue_ytd")) {
        return { rows: [{ ytd_eur: 1234.5 }] }
      }
      if (sqlText.includes("FROM ops.policy")) {
        return { rows: [] }
      }

      return {
        rows: [
          {
            order_id: ORDER_ID,
            payment_method: "card",
            payment_state: "paid",
            is_test_mode: true,
          },
        ],
      }
    })

    const res = await GET(
      new NextRequest(
        "http://localhost:3003/api/ops/orders?mode=test&status=paid&limit=10&offset=0"
      )
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      orders: unknown[]
      summary: {
        paidProdCount: number
        pendingSepaCount: number
        refundedCount: number
        activeSubsCount: number
        pastDueSubsCount: number
      }
    }
    expect(body.orders).toHaveLength(1)
    expect(body.summary).toEqual({
      paidProdCount: 14,
      pendingSepaCount: 3,
      refundedCount: 2,
      activeSubsCount: 5,
      pastDueSubsCount: 1,
    })
  })
})
