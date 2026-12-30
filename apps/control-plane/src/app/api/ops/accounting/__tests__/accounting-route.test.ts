import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuthorize = vi.fn()
const mockVerifySameOrigin = vi.fn()
const mockQuery = vi.fn()
const mockExecuteModOpsCommand = vi.fn()

vi.mock("@itservant/mod-ops", () => ({
  executeModOpsCommand: (...args: unknown[]) =>
    mockExecuteModOpsCommand(...args),
}))

vi.mock("@itservant/mod-accounting-minimax", () => ({
  NON_VAT_INVOICE_CLAUSE:
    "DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1.",
  runNightlySequenceReconciliation: vi.fn().mockResolvedValue(null),
}))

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

describe("/api/ops/accounting (S34 + Sprint G1)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthorize.mockResolvedValue({
      authorized: true,
      actor: "ops@geopodatki.si",
    })
    // Real verifySameOrigin returns null on valid same-origin, or NextResponse(403) on CSRF error.
    mockVerifySameOrigin.mockReturnValue(null)
    mockQuery.mockResolvedValue({ rows: [] })
    mockExecuteModOpsCommand.mockResolvedValue({
      commandId: "cmd-1",
      status: "ok",
    })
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

  it("rejects POST when verifySameOrigin returns a CSRF error response", async () => {
    mockVerifySameOrigin.mockReturnValueOnce(
      Response.json({ error: "Cross-origin forbidden" }, { status: 403 })
    )
    const req = new NextRequest("http://localhost:3003/api/ops/accounting", {
      method: "POST",
      body: JSON.stringify({
        action: "retry",
        outboxId: "00000000-0000-4000-8000-000000000001",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(403)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it("updates EOR code and resets status to pending on POST when CSRF passes", async () => {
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

  it("dismisses a stale sandbox_noop row and writes audit command", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: "00000000-0000-4000-8000-000000000002" }],
    })
    const req = new NextRequest("http://localhost:3003/api/ops/accounting", {
      method: "POST",
      body: JSON.stringify({
        action: "dismiss",
        outboxId: "00000000-0000-4000-8000-000000000002",
        note: "Stale sandbox_noop test row cleanup",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; status: string }
    expect(body).toEqual({ ok: true, status: "dismissed" })
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'dismissed'"),
      [
        "00000000-0000-4000-8000-000000000002",
        "Dismissed by operator: Stale sandbox_noop test row cleanup",
      ]
    )
    expect(mockExecuteModOpsCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        commandName: "accounting.dismiss",
        actorId: "ops@geopodatki.si",
      })
    )
  })

  it("returns 409 when dismissing a protected synced/awaiting_eor or missing row", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] })
    const req = new NextRequest("http://localhost:3003/api/ops/accounting", {
      method: "POST",
      body: JSON.stringify({
        action: "dismiss",
        outboxId: "00000000-0000-4000-8000-000000000003",
        note: "Should fail on protected row",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(409)
    expect(mockExecuteModOpsCommand).not.toHaveBeenCalled()
  })

  it("STAR-131: retry preserves external_request_started_at and records accounting.retry audit command", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: "00000000-0000-4000-8000-000000000004" }],
    })
    const req = new NextRequest("http://localhost:3003/api/ops/accounting", {
      method: "POST",
      body: JSON.stringify({
        action: "retry",
        outboxId: "00000000-0000-4000-8000-000000000004",
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const updateCall = mockQuery.mock.calls[0]?.[0] as string
    expect(updateCall).toContain("SET status = 'pending'")
    expect(updateCall).not.toContain("external_request_started_at")
    const auditCall = mockQuery.mock.calls[1]
    expect(auditCall?.[0]).toContain("INSERT INTO ops.command")
    expect(auditCall?.[0]).toContain("'accounting.retry'")
    expect(auditCall?.[1]?.[1]).toBe("ops@geopodatki.si")
    expect(auditCall?.[1]?.[2]).toBe(
      JSON.stringify({ outboxId: "00000000-0000-4000-8000-000000000004" })
    )
  })
})
