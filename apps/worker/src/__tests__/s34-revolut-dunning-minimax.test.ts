import type { SqlExecutor } from "@itservant/core/worker"
import { afterEach, describe, expect, it, vi } from "vitest"

import { runBillingDunningTick } from "../billing-dunning.js"
import { processMinimaxAccountingOutbox } from "../minimax-outbox-worker.js"
import { reconcileRevolutSepaTransactions } from "../revolut-sepa-reconciler.js"

describe("Sprint S34 worker pipelines", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("reconciles exact SEPA amount match and rejects amount mismatch without unlocking", async () => {
    vi.stubEnv("REVOLUT_API_TOKEN", "rev_test_token")
    vi.stubEnv("REVOLUT_ACCOUNT_ID", "acc_eur_1")

    const queries: { text: string; params?: readonly unknown[] }[] = []
    const sql: SqlExecutor = async <T = unknown>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: "aaaaaaaa-0000-4000-8000-000000000001",
            unit_amount_cents: 24900,
            buyer_email: "kupec1@example.si",
          },
          {
            order_id: "bbbbbbbb-0000-4000-8000-000000000002",
            unit_amount_cents: 24900,
            buyer_email: "kupec2@example.si",
          },
        ] as T[]
      }

      return [] as T[]
    }

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: "tx_exact",
          state: "completed",
          reference: "SI00 AAAAAAAA",
          legs: [{ account_id: "acc_eur_1", amount: 249, currency: "EUR" }],
        },
        {
          id: "tx_mismatch",
          state: "completed",
          reference: "SI00 BBBBBBBB",
          legs: [{ account_id: "acc_eur_1", amount: 200, currency: "EUR" }],
        },
      ],
    }) as unknown as typeof fetch

    const res = await reconcileRevolutSepaTransactions({
      sql,
      fetchFn: fetchMock,
    })

    expect(res).toEqual({ skipped: false, matched: 1, mismatched: 1 })
    const paidUpdates = queries.filter((q) =>
      q.text.includes("SET payment_state = 'paid'")
    )
    expect(paidUpdates).toHaveLength(1)
    expect(paidUpdates[0]?.params?.[0]).toBe(
      "aaaaaaaa-0000-4000-8000-000000000001"
    )
  })

  it("sends staged billing dunning reminders (day 0, 3, 7) and suspends at day 10", async () => {
    const queries: { text: string; params?: readonly unknown[] }[] = []
    const now = new Date("2026-12-10T12:00:00Z")

    const sql: SqlExecutor = async <T = unknown>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })
      if (text.includes("WHERE o.subscription_status = 'past_due'")) {
        return [
          {
            order_id: "sub-stage-0",
            stripe_invoice_id: "in_0",
            dunning_stage: 0,
            dunning_last_sent_at: null,
            created_at: "2026-12-10T10:00:00Z",
            unit_amount_cents: 19900,
            buyer_email: "s0@example.si",
          },
          {
            order_id: "sub-stage-3-suspend",
            stripe_invoice_id: "in_3",
            dunning_stage: 3,
            dunning_last_sent_at: "2026-12-06T10:00:00Z",
            created_at: "2026-11-30T10:00:00Z",
            unit_amount_cents: 19900,
            buyer_email: "s3@example.si",
          },
        ] as T[]
      }

      return [] as T[]
    }

    const res = await runBillingDunningTick({ sql, now })
    expect(res).toEqual({ reminded: 1, suspended: 1 })
    expect(
      queries.some(
        (q) =>
          q.text.includes("SET subscription_status = 'canceled'") &&
          q.params?.[0] === "sub-stage-3-suspend"
      )
    ).toBe(true)
  })

  it("enforces ZDavPR EOR gate on card orders and syncs SEPA non-VAT in sandbox mode", async () => {
    vi.stubEnv("MINIMAX_SANDBOX_MODE", "true")
    const queries: { text: string; params?: readonly unknown[] }[] = []

    const sql: SqlExecutor = async <T = unknown>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })
      if (text.includes("FROM ops.accounting_outbox")) {
        return [
          {
            id: "outbox-card-no-eor",
            order_id: "11111111-1111-4111-8111-111111111111",
            idempotency_key: "card:1",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "19.90",
            eor_code: null,
            zois_code: null,
            attempts: 0,
          },
          {
            id: "outbox-sepa-ok",
            order_id: "22222222-2222-4222-8222-222222222222",
            idempotency_key: "sepa:2",
            invoice_number: null,
            payment_method: "bank_transfer",
            tax_regime: "non_vat",
            amount_eur: "249.00",
            eor_code: null,
            zois_code: null,
            attempts: 0,
          },
        ] as T[]
      }

      return [] as T[]
    }

    const res = await processMinimaxAccountingOutbox({ sql })
    expect(res).toEqual({
      synced: 1,
      awaitingEor: 1,
      failed: 0,
      sandboxNoop: true,
    })
    expect(
      queries.some(
        (q) =>
          q.text.includes("SET status = 'awaiting_eor'") &&
          q.params?.[0] === "outbox-card-no-eor"
      )
    ).toBe(true)
    expect(
      queries.some(
        (q) =>
          q.text.includes("SET status = 'synced'") &&
          q.params?.[0] === "outbox-sepa-ok"
      )
    ).toBe(true)
  })
})
