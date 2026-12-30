import type { SqlExecutor } from "@itservant/core/worker"
import { afterEach, describe, expect, it, vi } from "vitest"

import { createWorkerRunner } from "../index.js"

const ORDER_ID = "12345678-1234-4234-8234-123456789012"

function getHandlers(
  runner: unknown
): Map<
  string,
  (
    payload: Record<string, unknown>,
    ctx: Record<string, unknown>
  ) => Promise<void>
> {
  const r = runner as { handlers?: Map<string, unknown> }
  if (!r.handlers) {
    throw new Error("runner has no handlers")
  }

  return r.handlers as Map<
    string,
    (
      payload: Record<string, unknown>,
      ctx: Record<string, unknown>
    ) => Promise<void>
  >
}

describe("B5 — Decoupled AccountingErpAdapter worker wiring", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("accounting.issue_credit_note issues a deterministic DOP ref and records erpRef on the order (idempotent)", async () => {
    vi.stubEnv("MINIMAX_SANDBOX_MODE", "true")
    const queries: { text: string; params?: readonly unknown[] }[] = []
    let idemSeen = false

    const sql = vi.fn(async (text: string, params?: readonly unknown[]) => {
      queries.push({ text, params })
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: ORDER_ID,
            payment_method: "bank_transfer",
            is_test_mode: false,
          },
        ]
      }
      if (text.includes("WHERE idempotency_key")) {
        if (idemSeen) {
          return [{ id: "cn-row-1" }]
        }
        idemSeen = true

        return []
      }
      if (text.includes("FROM accounting.issued_invoice")) {
        return [
          {
            id: "orig-issued-uuid",
            invoice_number: "SEPA-2026-000001",
            minimax_invoice_id: 99,
          },
        ]
      }

      return []
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const handler = getHandlers(runner).get("accounting.issue_credit_note")
    expect(handler).toBeTruthy()

    await handler!(
      {
        orderId: ORDER_ID,
        chargeId: "ch_abc",
        refundAmountCents: 990,
        isFullRefund: true,
      },
      {}
    )
    // Identical retry must be deduped by idempotency_key (no second ERP call).
    await handler!(
      {
        orderId: ORDER_ID,
        chargeId: "ch_abc",
        refundAmountCents: 990,
        isFullRefund: true,
      },
      {}
    )

    const inserts = queries.filter((q) =>
      q.text.includes("INSERT INTO ops.accounting_outbox")
    )
    expect(inserts).toHaveLength(1)

    const insert = inserts[0]!
    expect(insert.text).toContain("invoice_number")
    expect(insert.text).toContain("payload")

    const nowDate = new Date()
    const year = nowDate.getFullYear()
    const ref = `DOP-${year}-123456`
    expect(String(insert.params?.[5])).toBe(ref) // invoice_number = ERP ref
    const payload = JSON.parse(String(insert.params?.[6])) as Record<
      string,
      unknown
    >
    expect(payload.erpMode).toBe("sandbox_noop")
    expect(payload.erpRef).toBe(ref)
    expect(payload.erpProvider).toBe("minimax")
    expect(payload.erpExternalDocumentId).toBe(ref)
    expect(payload.orderId).toBe(ORDER_ID)
    expect(payload.isFullRefund).toBe(true)

    // Sandbox: no ledger-level issued_invoice insert.
    expect(
      queries.some((q) =>
        q.text.includes("INSERT INTO accounting.issued_invoice")
      )
    ).toBe(false)
  })

  it("accounting.issue_credit_note allows sequential partial refunds on the same charge with distinct cumulativeRefundCents", async () => {
    vi.stubEnv("MINIMAX_SANDBOX_MODE", "true")
    const seenKeys = new Set<string>()
    const inserts: { text: string; params?: readonly unknown[] }[] = []

    const sql = vi.fn(async (text: string, params?: readonly unknown[]) => {
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: ORDER_ID,
            payment_method: "card",
            is_test_mode: false,
          },
        ]
      }
      if (text.includes("WHERE idempotency_key")) {
        const key = String(params?.[0] ?? "")

        return seenKeys.has(key) ? [{ id: `cn-${key}` }] : []
      }
      if (text.includes("INSERT INTO ops.accounting_outbox")) {
        const key = String(params?.[1] ?? "")
        seenKeys.add(key)
        inserts.push({ text, params })

        return []
      }
      if (text.includes("FROM accounting.issued_invoice")) {
        return [
          {
            id: "orig-issued-uuid",
            invoice_number: "CARD-2026-000001",
            minimax_invoice_id: 99,
          },
        ]
      }

      return []
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const handler = getHandlers(runner).get("accounting.issue_credit_note")
    expect(handler).toBeTruthy()

    // First partial refund: 300 cents cumulative
    await handler!(
      {
        orderId: ORDER_ID,
        chargeId: "ch_partial",
        refundAmountCents: 300,
        cumulativeRefundCents: 300,
        isFullRefund: false,
      },
      {}
    )
    // Duplicate delivery of first partial refund -> deduped
    await handler!(
      {
        orderId: ORDER_ID,
        chargeId: "ch_partial",
        refundAmountCents: 300,
        cumulativeRefundCents: 300,
        isFullRefund: false,
      },
      {}
    )
    // Second partial refund on the same charge: 700 cents cumulative -> MUST insert
    await handler!(
      {
        orderId: ORDER_ID,
        chargeId: "ch_partial",
        refundAmountCents: 400,
        cumulativeRefundCents: 700,
        isFullRefund: false,
      },
      {}
    )

    expect(inserts).toHaveLength(2)
    expect(String(inserts[0]?.params?.[1])).toBe(
      `credit_note:${ORDER_ID}:ch_partial:300`
    )
    expect(String(inserts[1]?.params?.[1])).toBe(
      `credit_note:${ORDER_ID}:ch_partial:700`
    )
  })
})
