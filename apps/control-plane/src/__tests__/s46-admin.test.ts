import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockAuthorize = vi.fn()
const mockVerifySameOrigin = vi.fn()
const mockAppQuery = vi.fn()
const mockGeoQuery = vi.fn()
const mockExecuteModOpsCommand = vi.fn()
const mockEvaluateApproval = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuthorize(...args),
}))

vi.mock("@/lib/ops-request", () => ({
  verifySameOrigin: (...args: unknown[]) => mockVerifySameOrigin(...args),
  authErrorResponse: (auth: { status?: number; reason?: string }) =>
    Response.json(
      { error: auth.reason ?? "Unauthorized" },
      { status: auth.status ?? 401 }
    ),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: () => ({
    query: (...args: unknown[]) => mockAppQuery(...args),
  }),
  getGeoSqlExecutor: () => ({
    query: (...args: unknown[]) => mockGeoQuery(...args),
  }),
}))

vi.mock("@itservant/mod-ops", async () => {
  const actual =
    await vi.importActual<Record<string, unknown>>("@itservant/mod-ops")

  return {
    ...actual,
    executeModOpsCommand: (...args: unknown[]) =>
      mockExecuteModOpsCommand(...args),
    evaluateCommandApproval: (...args: unknown[]) =>
      mockEvaluateApproval(...args),
  }
})

import {
  GET as getOrders,
  POST as postOrders,
} from "../app/api/ops/orders/route"
import { PATCH as patchRegime } from "../app/api/ops/regimes/[id]/route"
import {
  GET as getRegimes,
  POST as postRegimes,
} from "../app/api/ops/regimes/route"
import { computeLegalRulesSha256 } from "../lib/legalization-regimes"

describe("Sprint S46: Legalization Regimes & 3-Level Billing", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthorize.mockResolvedValue({
      authorized: true,
      actor: "andrej@geopodatki.si",
    })
    mockVerifySameOrigin.mockReturnValue(null)
    mockAppQuery.mockResolvedValue({ rows: [] })
    mockGeoQuery.mockResolvedValue({ rows: [] })
    mockExecuteModOpsCommand.mockResolvedValue({
      commandId: "cmd-1",
      status: "executed",
    })
    mockEvaluateApproval.mockReturnValue({
      selfApproved: true,
      reason: "Test reason",
    })
  })

  it("computes deterministic rules_sha256 excluding repealed regimes", () => {
    const base = {
      id: "gz1-art-150",
      act: "GZ-1",
      article: "150. člen",
      titleSl: "Test",
      effect: "Test",
      appliesTo: "Stavbe",
      cutoffDate: "2005-01-01",
      filingDeadlineDate: null,
      effectiveFrom: "2022-06-01",
      repealedAt: null,
      status: "enacted" as const,
      conditionsJson: {},
      evidencePriorityJson: [],
      legalBasisUrl: null,
      explanationTemplateSl: "Obrazložitev",
      reviewedBy: null,
      reviewedAt: null,
    }

    const r1 = computeLegalRulesSha256([base])
    const r2 = computeLegalRulesSha256([
      base,
      { ...base, id: "old-repealed", status: "repealed" },
    ])

    expect(r1.fullSha256).toBe(r2.fullSha256)
    expect(r1.shortHash).toHaveLength(8)
  })

  it("returns regimes, shortHash, and unreviewedCount on GET /api/ops/regimes", async () => {
    mockGeoQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: "gz1-art-150",
            act: "GZ-1",
            article: "150. člen",
            title_sl: "GZ-1",
            effect: "Dovoljenje",
            applies_to: "Pred 2005",
            cutoff_date: "2005-01-01",
            filing_deadline_date: null,
            effective_from: "2022-06-01",
            repealed_at: null,
            status: "enacted",
            conditions_json: {},
            evidence_priority_json: [],
            legal_basis_url: "https://pisrs.si",
            explanation_template_sl: "Obrazložitev",
            reviewed_by: null,
            reviewed_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const res = await getRegimes(
      new NextRequest("http://localhost:3003/api/ops/regimes")
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      regimes: unknown[]
      shortHash: string
      unreviewedCount: number
    }
    expect(body.regimes).toHaveLength(1)
    expect(body.shortHash).toHaveLength(8)
    expect(body.unreviewedCount).toBe(1)
  })

  it("restamps regimes, writes verification log, purges cache, and logs ops.command", async () => {
    mockGeoQuery
      .mockResolvedValueOnce({ rows: [] }) // UPDATE reviewed_by
      .mockResolvedValueOnce({
        rows: [
          {
            id: "gz1-art-150",
            act: "GZ-1",
            article: "150. člen",
            title_sl: "GZ-1",
            effect: "Dovoljenje",
            applies_to: "Pred 2005",
            cutoff_date: "2005-01-01",
            filing_deadline_date: null,
            effective_from: "2022-06-01",
            repealed_at: null,
            status: "enacted",
            conditions_json: {},
            evidence_priority_json: [],
            legal_basis_url: "https://pisrs.si",
            explanation_template_sl: "Obrazložitev",
            reviewed_by: "andrej@geopodatki.si",
            reviewed_at: "2026-12-12T10:00:00Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // INSERT verification_log
      .mockResolvedValueOnce({ rows: [{ id: "parcel-1" }] }) // DELETE parcel_report_cache

    const res = await postRegimes(
      new NextRequest("http://localhost:3003/api/ops/regimes", {
        method: "POST",
        body: JSON.stringify({ action: "restamp" }),
      })
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok: boolean
      purgedCacheRows: number
    }
    expect(body.ok).toBe(true)
    expect(body.purgedCacheRows).toBe(1)
    expect(mockExecuteModOpsCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        commandName: "cadastre.regime.set_status",
        actorId: "andrej@geopodatki.si",
      })
    )
  })

  it("updates a regime via PATCH /api/ops/regimes/[id] and logs cadastre.regime.upsert", async () => {
    const existingRow = {
      id: "gz1c-predlog-2026-12-03",
      act: "GZ-1C",
      article: "146.a člen",
      title_sl: "Predlog GZ-1C",
      effect: "Predlagani postopek",
      applies_to: "Pred 1995",
      cutoff_date: "1995-01-01",
      filing_deadline_date: null,
      effective_from: null,
      repealed_at: null,
      status: "proposed",
      conditions_json: {},
      evidence_priority_json: [],
      legal_basis_url: "https://pisrs.si",
      explanation_template_sl: "Opozorilo",
      reviewed_by: null,
      reviewed_at: null,
    }

    mockGeoQuery
      .mockResolvedValueOnce({ rows: [existingRow] }) // SELECT existing
      .mockResolvedValueOnce({
        rows: [{ ...existingRow, cutoff_date: "1996-01-01" }],
      }) // UPDATE RETURNING
      .mockResolvedValueOnce({
        rows: [{ ...existingRow, cutoff_date: "1996-01-01" }],
      }) // SELECT all
      .mockResolvedValueOnce({ rows: [] }) // DELETE cache

    const res = await patchRegime(
      new NextRequest(
        "http://localhost:3003/api/ops/regimes/gz1c-predlog-2026-12-03",
        {
          method: "PATCH",
          body: JSON.stringify({ cutoffDate: "1996-01-01" }),
        }
      ),
      { params: Promise.resolve({ id: "gz1c-predlog-2026-12-03" }) }
    )
    expect(res.status).toBe(200)
    expect(mockExecuteModOpsCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        commandName: "cadastre.regime.upsert",
      })
    )
  })

  it("excludes is_test_mode orders by default on GET /api/ops/orders", async () => {
    mockAppQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ytd_eur: 1234.5 }] })
      .mockResolvedValueOnce({ rows: [] })

    const res = await getOrders(
      new NextRequest("http://localhost:3003/api/ops/orders")
    )
    expect(res.status).toBe(200)
    expect(mockAppQuery).toHaveBeenCalledWith(
      expect.stringContaining("COALESCE(o.is_test_mode, false) = false"),
      [false]
    )
  })

  it("blocks attach_billing on paid orders with 409 Conflict", async () => {
    mockAppQuery.mockResolvedValueOnce({
      rows: [
        {
          order_id: "00000000-0000-4000-8000-000000000001",
          paid_at: "2026-12-01T10:00:00Z",
          proforma_status: "paid",
          acquisition: {},
        },
      ],
    })

    const res = await postOrders(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "POST",
        body: JSON.stringify({
          action: "attach_billing",
          orderId: "00000000-0000-4000-8000-000000000001",
          billingCompanyId: "00000000-0000-4000-8000-000000000002",
        }),
      })
    )
    expect(res.status).toBe(409)
  })

  it("records invoice.void_and_credit on void_and_reissue for paid orders", async () => {
    mockAppQuery
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "00000000-0000-4000-8000-000000000001",
            paid_at: "2026-12-01T10:00:00Z",
            payment_state: "paid",
            is_test_mode: false,
            billing_company_id: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ value: false }] }) // policy
      .mockResolvedValueOnce({ rows: [] }) // INSERT command_approval
      .mockResolvedValueOnce({ rows: [] }) // UPDATE order_ext

    const res = await postOrders(
      new NextRequest("http://localhost:3003/api/ops/orders", {
        method: "POST",
        body: JSON.stringify({
          action: "void_and_reissue",
          orderId: "00000000-0000-4000-8000-000000000001",
          reason: "Napačna davčna številka na računu",
          newBillingCompanyId: "00000000-0000-4000-8000-000000000002",
        }),
      })
    )
    expect(res.status).toBe(200)
    expect(mockExecuteModOpsCommand).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        commandName: "invoice.void_and_credit",
      })
    )
  })
})
