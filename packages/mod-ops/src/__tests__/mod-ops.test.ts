import { describe, expect, it } from "vitest"

import {
  B2B_QUOTA_TIERS,
  BUSINESS_RATE_CARD,
  COMMAND_SET_V1,
  consumeDailyDxfQuota,
  consumeMonthlyReportQuota,
  CONSUMER_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  ENTITLEMENT_MATRIX,
  evaluateCommandApproval,
  executeModOpsCommand,
  executeReadOnlySql,
  hashApiKey,
  NON_VAT_PRICE_LABEL,
  normalizeSiTaxNumber,
  PREPAID_PRO_SEPA_OPTION,
  recordMonthlyDxfOverage,
  validateScopedApiKey,
} from "../index.js"

describe("mod-ops Phase 1.5 core", () => {
  it("normalizes SI tax_number consistently and enforces Mod11 checksum", () => {
    expect(normalizeSiTaxNumber("SI 41827295", "SI")).toBe("41827295")
    expect(normalizeSiTaxNumber("si41827295", "SI")).toBe("41827295")
    expect(normalizeSiTaxNumber("41827295", "SI")).toBe("41827295")
    expect(() => normalizeSiTaxNumber("12345678", "SI")).toThrow(/Mod11/)
    expect(() => normalizeSiTaxNumber("SI 12345678", "SI")).toThrow(/Mod11/)
    expect(() => normalizeSiTaxNumber("SI1234", "SI")).toThrow(/8-digit/)
  })

  it("enforces solo-safe and two-person approval modes", () => {
    expect(() =>
      evaluateCommandApproval({
        commandActorId: "op-1",
        approverId: "op-1",
        requireSecondApprover: true,
        reason: "needed",
      })
    ).toThrow(/must differ/)

    expect(() =>
      evaluateCommandApproval({
        commandActorId: "op-1",
        approverId: "op-1",
        requireSecondApprover: false,
        reason: " ".repeat(3),
      })
    ).toThrow(/non-empty reason/)

    const solo = evaluateCommandApproval({
      commandActorId: "op-1",
      approverId: "op-1",
      requireSecondApprover: false,
      reason: "Potrjena solo izdaja dobropisa",
    })
    expect(solo).toEqual({
      approved: true,
      selfApproved: true,
      reason: "Potrjena solo izdaja dobropisa",
    })
  })

  it("executes idempotent commands and writes append-only command_event", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("RETURNING id")) {
          return { rows: [{ id: "cmd-uuid-1" } as T] }
        }

        return { rows: [] }
      },
    }

    const res = await executeModOpsCommand(mockSql, {
      commandName: "company.verify",
      idempotencyKey: "verify-123",
      actorId: "op-1",
      actorRole: "Operator",
      payload: { companyId: "c-1" },
    })

    expect(res).toEqual({
      commandId: "cmd-uuid-1",
      status: "executed",
      deduplicated: false,
    })
    expect(COMMAND_SET_V1).toHaveLength(16)
    expect(
      queries.some((q) => q.includes("INSERT INTO ops.command_event"))
    ).toBe(true)
  })

  it("rejects non-SELECT SQL in read-only gateway and caps rows at 1000", async () => {
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        if (text.includes("LIMIT 1001")) {
          return {
            rows: Array.from({ length: 1001 }, (_, i) => ({ id: i }) as T),
          }
        }

        return { rows: [] }
      },
    }

    await expect(
      executeReadOnlySql(mockSql, "op-1", "DELETE FROM ops.policy")
    ).rejects.toThrow(/SELECT/)

    const out = await executeReadOnlySql(
      mockSql,
      "op-1",
      "SELECT * FROM ops.company"
    )
    expect(out.capped).toBe(true)
    expect(out.rows).toHaveLength(1000)
  })

  it("exposes single-source non-VAT rate cards and monotonic B2B quotas with zero rollover", () => {
    expect(NON_VAT_PRICE_LABEL).toBe(
      "Cene so končne. Nismo zavezanci za DDV (1. odst. 94. člena ZDDV-1)."
    )
    expect(CONSUMER_RATE_CARD.map((p) => p.amountEur)).toEqual([
      0, 9.9, 14.9, 19.9, 19.9, 39.9,
    ])
    expect(CREDIT_PACK_RATE_CARD.map((p) => p.amountEur)).toEqual([79, 139])
    expect(BUSINESS_RATE_CARD.map((p) => p.amountEur)).toEqual([49, 99, 199])
    expect(PREPAID_PRO_SEPA_OPTION.amountEur).toBe(249)
    expect(PREPAID_PRO_SEPA_OPTION.noteSl).toContain(
      "SEPA nakazila na račun podjetja"
    )
    expect(PREPAID_PRO_SEPA_OPTION.noteSl).not.toMatch(/revolut/i)
    expect(ENTITLEMENT_MATRIX.pro.monthlyReports).toBe(7)
    expect(ENTITLEMENT_MATRIX.pro_plus.monthlyReports).toBe(25)
    expect(ENTITLEMENT_MATRIX.studio.monthlyReports).toBe(70)
    expect(ENTITLEMENT_MATRIX.pro.monthlyDxfIncluded).toBe(60)
    expect(ENTITLEMENT_MATRIX.pro_plus.monthlyDxfIncluded).toBe(200)
    expect(ENTITLEMENT_MATRIX.studio.monthlyDxfIncluded).toBe(500)
    expect(ENTITLEMENT_MATRIX.pro.rollover).toBe(false)
  })

  it("enforces atomic B2B quotas (7/25/70, 60/200/500 DXF + 0.60 EUR overage) and scoped API key checks", async () => {
    expect(B2B_QUOTA_TIERS.b2b_pro_monthly.rolloverAllowed).toBe(false)
    const rawKey = "gp_live_demo_secret_key"
    const record = {
      keyId: "k-1",
      companyId: "comp-1",
      keySha256Hex: hashApiKey(rawKey),
      scopes: ["parcels:read", "reports:generate"] as const,
      sku: "b2b_pro_monthly" as const,
    }
    expect(
      validateScopedApiKey(rawKey, "reports:generate", [record])?.keyId
    ).toBe("k-1")
    expect(validateScopedApiKey(rawKey, "dxf:export", [record])).toBeNull()

    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        if (text.includes("dxf_overage_count")) {
          return {
            rows: [{ dxf_overage_count: 1, dxf_overage_unit_eur: "0.60" } as T],
          }
        }
        if (text.includes("ops.b2b_usage_monthly")) {
          return { rows: [{ reports_used: 5 } as T] }
        }

        return { rows: [] }
      },
    }
    const okQuota = await consumeMonthlyReportQuota(mockSql, {
      companyId: "comp-1",
      sku: "b2b_pro_monthly",
      periodKey: "2026-12",
    })
    expect(okQuota).toEqual({
      allowed: true,
      used: 5,
      limit: 7,
      periodKey: "2026-12",
    })

    const overage = await recordMonthlyDxfOverage(mockSql, {
      companyId: "comp-1",
      sku: "b2b_pro_monthly",
      periodKey: "2026-12",
    })
    expect(overage).toEqual({
      overageCount: 1,
      unitEur: 0.6,
      periodKey: "2026-12",
    })

    const blockedDxf = await consumeDailyDxfQuota(mockSql, {
      companyId: "comp-1",
      sku: "b2b_pro_monthly",
      dayKey: "2026-12-06",
    })
    expect(blockedDxf.allowed).toBe(false)
    expect(blockedDxf.limit).toBe(60)
  })
})
