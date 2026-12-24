import { afterEach, describe, expect, it, vi } from "vitest"

import { processMinimaxAccountingOutbox } from "../minimax-outbox-worker.js"

const ORIGINAL_ENV = { ...process.env }

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!Object.hasOwn(ORIGINAL_ENV, key)) {
      delete process.env[key]
    }
  }
  Object.assign(process.env, ORIGINAL_ENV)
}

describe("Sprint F3 — Minimax sandbox_noop gate verification", () => {
  afterEach(() => {
    restoreEnv()
  })

  it("records the exact env flag reason when MINIMAX_ENABLED!==true triggers sandbox_noop", async () => {
    process.env.MINIMAX_ENABLED = "false"
    process.env.PAYMENT_MODE = "false"
    process.env.MINIMAX_ENV = "test"
    process.env.MINIMAX_ORG_ID = "246370"
    process.env.MINIMAX_DRAFT_ONLY = "true"
    process.env.MINIMAX_CLIENT_ID = "test-client-id"
    process.env.MINIMAX_SANDBOX_MODE = "false"

    const updates: { sql: string; params: readonly unknown[] }[] = []
    const warn = vi.fn()

    const sql = vi.fn(async (text: string, params: readonly unknown[] = []) => {
      if (text.includes("SELECT ab.id")) {
        return [
          {
            id: "outbox-1",
            order_id: "11111111-1111-4111-8111-111111111111",
            idempotency_key: "idem-1",
            invoice_number: null,
            payment_method: "bank_transfer",
            tax_regime: "non_vat",
            amount_eur: "49.00",
            eor_code: null,
            zois_code: null,
            attempts: 0,
            is_test_mode: false,
            external_ref: null,
            external_request_started_at: null,
            billing_snapshot_json: { legalName: "Test d.o.o." },
            buyer_email: "test@example.com",
          },
        ]
      }
      updates.push({ sql: text, params })

      return []
    })

    const result = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      logger: { info: vi.fn(), warn },
    })

    expect(result.synced).toBe(0)
    const noopUpdate = updates.find((u) =>
      u.sql.includes("document_stage = 'sandbox'")
    )
    expect(noopUpdate).toBeDefined()
    expect(String(noopUpdate?.params[1])).toContain("MINIMAX_ENABLED!==true")
    expect(warn).toHaveBeenCalledWith(
      "Minimax outbox skipped sandbox_noop (never marked synced)",
      expect.objectContaining({
        sandboxReason: expect.stringContaining("MINIMAX_ENABLED!==true"),
        minimaxEnabled: false,
      })
    )
  })
})
