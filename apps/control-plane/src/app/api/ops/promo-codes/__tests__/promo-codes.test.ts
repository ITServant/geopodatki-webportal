import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockSqlQuery = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: vi.fn().mockResolvedValue({
    authorized: true,
    status: 200,
    actor: "admin@geopodatki.si",
  }),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: vi.fn(() => ({ query: mockSqlQuery })),
}))

vi.mock("@/lib/ops-request", () => ({
  verifySameOrigin: vi.fn().mockReturnValue(null),
  authErrorResponse: vi.fn(),
}))

import { GET, POST, generatePromoCode } from "../route"

describe("Control Plane /api/ops/promo-codes", () => {
  beforeEach(() => {
    mockSqlQuery.mockReset()
  })

  it("generates non-ambiguous GP-XXXX-XXXX codes", () => {
    const code = generatePromoCode()
    expect(code).toMatch(
      /^GP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/
    )
  })

  it("creates a promo code with operator actorId and logs promo_code.create to ops.command", async () => {
    const queries: { sql: string; params?: unknown[] }[] = []
    mockSqlQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params })
      if (sql.includes("INSERT INTO ops.promo_code")) {
        return {
          rows: [
            {
              id: "55555555-5555-5555-5555-555555555555",
              code: params?.[0] ?? "GP-ABCD-EFGH",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: null,
              max_uses: 1,
              used_count: 0,
              expires_at: null,
              is_active: true,
              created_by: "admin@geopodatki.si",
              note: "Tester Janez",
              created_at: "2026-12-13T17:00:00Z",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.command WHERE idempotency_key")) {
        return { rows: [] }
      }
      if (sql.includes("INSERT INTO ops.command ")) {
        return { rows: [{ id: "cmd-1" }] }
      }

      return { rows: [] }
    })

    const res = await POST(
      new NextRequest("http://localhost:3003/api/ops/promo-codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          code: "",
          discountType: "free_100",
          discountValue: 100,
          maxUses: 1,
          note: "Tester Janez",
        }),
      })
    )

    expect(res.status).toBe(201)
    const json = (await res.json()) as {
      promoCode: { code: string; created_by: string; max_uses: number }
    }
    expect(json.promoCode.code).toMatch(/^GP-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
    expect(json.promoCode.created_by).toBe("admin@geopodatki.si")
    expect(json.promoCode.max_uses).toBe(1)

    const cmdInsert = queries.find((q) =>
      q.sql.includes("INSERT INTO ops.command ")
    )
    expect(cmdInsert).toBeDefined()
    expect(cmdInsert?.params?.[0]).toBe("promo_code.create")
    expect(cmdInsert?.params?.[2]).toBe("admin@geopodatki.si")
  })

  it("toggles is_active and logs promo_code.toggle to ops.command", async () => {
    const queries: { sql: string; params?: unknown[] }[] = []
    mockSqlQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params })
      if (sql.includes("UPDATE ops.promo_code")) {
        return {
          rows: [
            {
              id: "55555555-5555-5555-5555-555555555555",
              code: "GP-ABCD-EFGH",
              discount_type: "free_100",
              discount_value: 100,
              allowed_skus: null,
              max_uses: 1,
              used_count: 0,
              expires_at: null,
              is_active: false,
              created_by: "admin@geopodatki.si",
              note: "Tester Janez",
              created_at: "2026-12-13T17:00:00Z",
            },
          ],
        }
      }
      if (sql.includes("FROM ops.command WHERE idempotency_key")) {
        return { rows: [] }
      }
      if (sql.includes("INSERT INTO ops.command ")) {
        return { rows: [{ id: "cmd-2" }] }
      }

      return { rows: [] }
    })

    const res = await POST(
      new NextRequest("http://localhost:3003/api/ops/promo-codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "toggle",
          id: "55555555-5555-4555-8555-555555555555",
          isActive: false,
        }),
      })
    )

    expect(res.status).toBe(200)
    const json = (await res.json()) as { promoCode: { is_active: boolean } }
    expect(json.promoCode.is_active).toBe(false)

    const cmdInsert = queries.find((q) =>
      q.sql.includes("INSERT INTO ops.command ")
    )
    expect(cmdInsert?.params?.[0]).toBe("promo_code.toggle")
  })

  it("lists promo codes on GET", async () => {
    mockSqlQuery.mockResolvedValueOnce({
      rows: [{ id: "1", code: "PRIJATELJ100", is_active: true }],
    })
    const res = await GET(
      new NextRequest("http://localhost:3003/api/ops/promo-codes")
    )
    expect(res.status).toBe(200)
    const json = (await res.json()) as { promoCodes: { code: string }[] }
    expect(json.promoCodes).toHaveLength(1)
    expect(json.promoCodes[0]?.code).toBe("PRIJATELJ100")
  })
})
