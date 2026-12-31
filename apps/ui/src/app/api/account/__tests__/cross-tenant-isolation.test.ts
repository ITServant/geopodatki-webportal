import type * as RepoDb from "@repo/db"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockQuery = vi.fn()
const mockExecute = vi.fn()
const mockTransaction = vi.fn()

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@repo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof RepoDb>()

  return {
    ...actual,
    getAppDb: () => ({
      $client: {
        query: mockQuery,
        connect: async () => ({ query: mockQuery, release: () => {} }),
      },
      execute: mockExecute,
      transaction: mockTransaction,
    }),
  }
})

import {
  DELETE as deleteMember,
  PATCH as patchMember,
  POST as postMember,
} from "../company/members/route"
import { POST as deleteAccount } from "../delete/route"
import { PATCH as patchOrderBilling } from "../orders/[orderId]/billing/route"

function makeJsonReq(url: string, method: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("Phase 3 cross-tenant isolation & sole-owner guards", () => {
  beforeEach(() => {
    process.env.DATABASE_URL_APP = "postgres://mock/app"
    mockGetSessionSSR.mockReset()
    mockQuery.mockReset()
    mockExecute.mockReset()
    mockTransaction.mockReset()
    mockGetSessionSSR.mockResolvedValue({
      user: { id: "user-tenant-a", email: "a@example.si" },
    })
  })

  it("blocks POST /api/account/company/members for foreign company_id (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.company_member")) return { rows: [] }

      return { rows: [] }
    })

    const res = await postMember(
      makeJsonReq("http://localhost/api/account/company/members", "POST", {
        companyId: "company-foreign-b",
        email: "new@example.si",
        role: "member",
      })
    )
    expect(res.status).toBe(403)
  })

  it("blocks PATCH /api/account/company/members role change for foreign company_id (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.company_member")) return { rows: [] }

      return { rows: [] }
    })

    const res = await patchMember(
      makeJsonReq("http://localhost/api/account/company/members", "PATCH", {
        action: "set_role",
        companyId: "company-foreign-b",
        memberId: "member-b-1",
        role: "manager",
      })
    )
    expect(res.status).toBe(403)
  })

  it("blocks PATCH transfer_ownership for non-owner / foreign company_id (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.company_member")) {
        return {
          rows: [
            {
              id: "m-a",
              company_id: "company-a",
              user_id: "user-tenant-a",
              role: "manager",
            },
          ],
        }
      }

      return { rows: [] }
    })

    const res = await patchMember(
      makeJsonReq("http://localhost/api/account/company/members", "PATCH", {
        action: "transfer_ownership",
        companyId: "company-a",
        memberId: "m-other",
      })
    )
    expect(res.status).toBe(403)
  })

  it("blocks DELETE /api/account/company/members for foreign company_id (403)", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM ops.company_member")) return { rows: [] }

      return { rows: [] }
    })

    const res = await deleteMember(
      makeJsonReq("http://localhost/api/account/company/members", "DELETE", {
        companyId: "company-foreign-b",
        memberId: "member-b-1",
      })
    )
    expect(res.status).toBe(403)
  })

  it("blocks PATCH /api/account/orders/[orderId]/billing for foreign order_id (404)", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          order_id: "ord-foreign-b",
          user_id: "user-tenant-b",
          payment_state: "awaiting_bank_transfer",
        },
      ],
    })

    const res = await patchOrderBilling(
      makeJsonReq(
        "http://localhost/api/account/orders/ord-foreign-b/billing",
        "PATCH",
        { billingMode: "personal" }
      ),
      { params: Promise.resolve({ orderId: "ord-foreign-b" }) }
    )
    expect(res.status).toBe(404)
  })

  it("blocks sole-owner deletion when other active/invited members exist (409)", async () => {
    mockTransaction.mockImplementationOnce(
      async (fn: (tx: { execute: typeof mockExecute }) => Promise<void>) => {
        await fn({
          execute: mockExecute.mockResolvedValueOnce({
            rows: [
              {
                company_id: "company-a",
                legal_name: "Geodetski Biro d.o.o.",
                other_members: 2,
              },
            ],
          }),
        })
      }
    )

    const res = await deleteAccount(
      makeJsonReq("http://localhost/api/account/delete", "POST", {
        confirmText: "IZBRIŠI MOJ RAČUN",
      })
    )
    expect(res.status).toBe(409)
    const data = (await res.json()) as { code?: string }
    expect(data.code).toBe("SOLE_OWNER_TRANSFER_REQUIRED")
  })
})
