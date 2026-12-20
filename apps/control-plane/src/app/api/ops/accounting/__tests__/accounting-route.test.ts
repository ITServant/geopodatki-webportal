import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuthorize = vi.fn()
const mockVerifySameOrigin = vi.fn()
const mockQuery = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuthorize(...args),
}))

vi.mock("@/lib/ops-request", () => ({
  verifySameOrigin: (...args: unknown[]) => mockVerifySameOrigin(...args),
  authErrorResponse: (auth: { status?: number; error?: string }) =>
    Response.json(
      { error: auth.error ?? "Unauthorized" },
      {
        status: auth.status ?? 401,
        headers: { "content-type": "application/json" },
      }
    ),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: () => ({
    query: (...args: unknown[]) => mockQuery(...args),
  }),
}))

import { GET, POST } from "../route"

describe("/api/ops/accounting (S34)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthorize.mockResolvedValue({
      authorized: true,
      email: "ops@geopodatki.si",
    })
    mockVerifySameOrigin.mockReturnValue(true)
    mockQuery.mockResolvedValue({ rows: [] })
  })

  it("returns 401 when operator is not authorized", async () => {
    mockAuthorize.mockResolvedValueOnce({ authorized: false, status: 401 })
    const req = new NextRequest("http://localhost:3003/api/ops/accounting")
    const res = await GET(req)
    expect(res.status).toBe(401)
  })

  it("returns outbox items and non_vat clause on GET", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: "outbox-1", status: "awaiting_eor" }],
      })
      .mockResolvedValueOnce({
        rows: [{ status: "awaiting_eor", count: 1 }],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest("http://localhost:3003/api/ops/accounting")
    const res = await GET(req)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      items: unknown[]
      nonVatClause: string
    }
    expect(body.items).toHaveLength(1)
    expect(body.nonVatClause).toBe(
      "DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1."
    )
  })

  it("updates EOR code and resets status to pending on POST", async () => {
    const req = new NextRequest("http://localhost:3003/api/ops/accounting", {
      method: "POST",
      body: JSON.stringify({
        action: "set_eor",
        outboxId: "00000000-0000-4000-8000-000000000001",
        eorCode: "EOR-TEST-1234",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("SET eor_code = $2"),
      ["00000000-0000-4000-8000-000000000001", "EOR-TEST-1234"]
    )
  })
})
