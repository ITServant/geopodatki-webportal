import type { SqlExecutor } from "@itservant/core/worker"
import type * as ModOpsEmail from "@itservant/mod-ops/email"
import { describe, expect, it, vi } from "vitest"

import { createWorkerRunner } from "../index.js"

const sendTransactionalEmailMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    sent: true,
    mode: "resend",
    deadLetter: false,
    retryable: false,
  })
)

vi.mock("@itservant/mod-ops/email", async () => {
  const actual = await vi.importActual<typeof ModOpsEmail>(
    "@itservant/mod-ops/email"
  )

  return {
    ...actual,
    sendTransactionalEmail: sendTransactionalEmailMock,
  }
})

function getRunnerInternals(runner: unknown): {
  queues: string[]
  handlers: Map<
    string,
    (
      payload: Record<string, unknown>,
      ctx: Record<string, unknown>
    ) => Promise<void>
  >
} {
  const r = runner as {
    options?: { queues?: string[] }
    queues?: string[]
    handlers?: Map<
      string,
      (
        payload: Record<string, unknown>,
        ctx: Record<string, unknown>
      ) => Promise<void>
    >
  }

  return {
    queues: r.options?.queues ?? r.queues ?? [],
    handlers: r.handlers ?? new Map(),
  }
}

describe("Order-paid core.job_queue handlers", () => {
  it("registers email.order_paid, accounting.issue_invoice, and entitlement.grant in queues and handlers", () => {
    const sql = vi.fn().mockResolvedValue([])
    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const { queues, handlers } = getRunnerInternals(runner)

    for (const q of [
      "email.order_paid",
      "accounting.issue_invoice",
      "accounting.issue_credit_note",
      "entitlement.grant",
      "ops.paid_artifact_sla_check",
    ]) {
      expect(queues).toContain(q)
      expect(handlers.has(q)).toBe(true)
    }
  })

  it("email.order_paid sends Slovenian confirmation with /analiza/<ko>/<st>?order=<id> and skips if already sent", async () => {
    sendTransactionalEmailMock.mockClear()
    const queries: string[] = []
    const sql = vi.fn(async (text: string) => {
      queries.push(text)
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: "5519748b-0000-0000-0000-000000000001",
            payment_state: "paid",
            parcel_eid: "100100000278430787",
            email_sent_at: null,
            amount_charged_cents: 1990,
            unit_amount_cents: 1990,
            buyer_email: "kupec@example.si",
            ko_id: "1735",
            parcel_number: "117/1",
          },
        ]
      }
      if (text.includes("SET email_sent_at = now()")) {
        return [{ order_id: "5519748b-0000-0000-0000-000000000001" }]
      }

      return []
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const { handlers } = getRunnerInternals(runner)
    const handler = handlers.get("email.order_paid")!

    await handler(
      { orderId: "5519748b-0000-0000-0000-000000000001" },
      { job: { id: "job-1", attempts: 1 } }
    )

    expect(sendTransactionalEmailMock).toHaveBeenCalledTimes(1)
    const [emailArg, emailOpts] = sendTransactionalEmailMock.mock.calls[0]!
    expect(emailArg.to).toBe("kupec@example.si")
    expect(emailArg.templatePayload.template).toBe("order_confirmed_b2c")
    expect(emailArg.templatePayload.pdfUrl).toContain(
      "/analiza/1735/117-1?order=5519748b-0000-0000-0000-000000000001"
    )
    // email_sent_at is stamped strictly post-delivery (D13), never pre-send
    expect((emailOpts as { dedupeKey?: unknown }).dedupeKey).toBeNull()
    expect(
      queries.some(
        (q) =>
          q.includes("SET email_sent_at = now()") &&
          q.includes("email_sent_at IS NULL")
      )
    ).toBe(true)

    // Second invocation when email_sent_at is already set is an idempotent no-op
    sendTransactionalEmailMock.mockClear()
    const sqlAlreadySent = vi.fn(async (text: string) => {
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: "5519748b-0000-0000-0000-000000000001",
            payment_state: "paid",
            parcel_eid: "100100000278430787",
            email_sent_at: "2026-12-17T12:00:00Z",
            amount_charged_cents: 1990,
            unit_amount_cents: 1990,
            buyer_email: "kupec@example.si",
            ko_id: "1735",
            parcel_number: "117/1",
          },
        ]
      }

      return []
    })
    const runner2 = createWorkerRunner(sqlAlreadySent as unknown as SqlExecutor)
    const handler2 =
      getRunnerInternals(runner2).handlers.get("email.order_paid")!
    await handler2(
      { orderId: "5519748b-0000-0000-0000-000000000001" },
      { job: { id: "job-2", attempts: 1 } }
    )
    expect(sendTransactionalEmailMock).not.toHaveBeenCalled()
  })

  it("email.order_paid uses buyer_email_normalized and never stamps email_sent_at before delivery", async () => {
    const orderId = "5519748b-0000-0000-0000-000000000099"

    const makeSql = (queries: string[]) =>
      vi.fn(async (text: string) => {
        queries.push(text)
        if (text.includes("FROM ops.order_ext o")) {
          return [
            {
              order_id: orderId,
              payment_state: "paid",
              parcel_eid: null,
              email_sent_at: null,
              amount_charged_cents: 1990,
              unit_amount_cents: 1990,
              buyer_email_normalized: "normalized@example.si",
              buyer_email: null,
              ko_id: "1735",
              parcel_number: "117/1",
            },
          ]
        }
        if (text.includes("SET email_sent_at = now()")) {
          return [{ order_id: orderId }]
        }

        return []
      })

    // 1. Skipped / noop_unconfigured -> NOT stamped (no pre-send claim, no rollback)
    const skippedQueries: string[] = []
    sendTransactionalEmailMock.mockResolvedValueOnce({
      sent: false,
      mode: "noop_unconfigured",
    })
    const runnerSkipped = createWorkerRunner(
      makeSql(skippedQueries) as unknown as SqlExecutor
    )
    const skippedHandler =
      getRunnerInternals(runnerSkipped).handlers.get("email.order_paid")!
    await skippedHandler({ orderId }, { job: { id: "job-skip", attempts: 1 } })

    expect(sendTransactionalEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: "normalized@example.si" }),
      expect.any(Object)
    )
    expect(
      skippedQueries.some((q) => q.includes("SET email_sent_at = NULL"))
    ).toBe(false)

    // 2. Retryable failure -> rethrows without stamping (no pre-send claim)
    sendTransactionalEmailMock.mockClear()
    const failedQueries: string[] = []
    sendTransactionalEmailMock.mockResolvedValueOnce({
      sent: false,
      mode: "resend",
      statusCode: 502,
      retryable: true,
      error: "Resend 5xx error (502)",
    })
    const runnerFailed = createWorkerRunner(
      makeSql(failedQueries) as unknown as SqlExecutor
    )
    const failedHandler =
      getRunnerInternals(runnerFailed).handlers.get("email.order_paid")!
    await expect(
      failedHandler({ orderId }, { job: { id: "job-fail", attempts: 1 } })
    ).rejects.toThrow("Resend 5xx error (502)")

    expect(sendTransactionalEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: "normalized@example.si" }),
      expect.any(Object)
    )
    expect(
      failedQueries.some((q) => q.includes("SET email_sent_at = NULL"))
    ).toBe(false)
    expect(failedQueries.some((q) => q.includes("email_sent_at = now()"))).toBe(
      false
    )
  })

  it("accounting.issue_invoice upserts ops.accounting_outbox idempotently and entitlement.grant completes cleanly", async () => {
    const queries: string[] = []
    const sql = vi.fn(async (text: string) => {
      queries.push(text)
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: "5519748b-0000-0000-0000-000000000001",
            user_id: null,
            payment_method: "card",
            payment_state: "paid",
            paid_at: "2026-12-17T12:00:00Z",
            stripe_subscription_id: null,
            amount_charged_cents: 1990,
            unit_amount_cents: 1990,
            revolut_tx_id: null,
            is_test_mode: false,
            sku: "bundle_pdf_dxf",
          },
        ]
      }

      return []
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const { handlers } = getRunnerInternals(runner)

    await handlers.get("accounting.issue_invoice")!(
      { orderId: "5519748b-0000-0000-0000-000000000001" },
      { job: { id: "job-3", attempts: 1 } }
    )
    expect(
      queries.some(
        (q) =>
          q.includes("INSERT INTO ops.accounting_outbox") &&
          q.includes("ON CONFLICT (idempotency_key) DO NOTHING")
      )
    ).toBe(true)

    await expect(
      handlers.get("entitlement.grant")!(
        {
          orderId: "5519748b-0000-0000-0000-000000000001",
          sku: "bundle_pdf_dxf",
        },
        { job: { id: "job-4", attempts: 1 } }
      )
    ).resolves.toBeUndefined()
  })

  it("email.order_paid sends order_confirmed_b2b for company orders and never stamps email_sent_at on 403 retryable error", async () => {
    const orderId = "5519748b-0000-0000-0000-000000000777"
    const queries: string[] = []
    const sql = vi.fn(async (text: string) => {
      queries.push(text)
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: orderId,
            payment_state: "paid",
            parcel_eid: null,
            company_id: "comp-1",
            email_sent_at: null,
            amount_charged_cents: 4900,
            unit_amount_cents: 4900,
            buyer_email_normalized: "b2b@podjetje.si",
            buyer_email: null,
            ko_id: null,
            parcel_number: null,
            company_name: "Geopodatki d.o.o.",
            company_tax_number: "SI12345678",
          },
        ]
      }
      if (text.includes("SET email_sent_at = now()")) {
        return [{ order_id: orderId }]
      }

      return []
    })

    sendTransactionalEmailMock.mockClear()
    sendTransactionalEmailMock.mockResolvedValueOnce({
      sent: false,
      mode: "resend",
      statusCode: 403,
      retryable: true,
      deadLetter: false,
      suppressed: false,
      error: "Resend 403 config/auth error: domain not verified",
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const handler = getRunnerInternals(runner).handlers.get("email.order_paid")!

    await expect(
      handler({ orderId }, { job: { id: "job-b2b-403", attempts: 1 } })
    ).rejects.toThrow("Resend 403 config/auth error: domain not verified")

    expect(sendTransactionalEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "b2b@podjetje.si",
        templatePayload: expect.objectContaining({
          template: "order_confirmed_b2b",
          companyName: "Geopodatki d.o.o.",
          taxNumber: "SI12345678",
        }),
      }),
      expect.any(Object)
    )
    expect(queries.some((q) => q.includes("SET email_sent_at = NULL"))).toBe(
      false
    )
  })

  it("accounting.issue_credit_note records a durable idempotent credit-note marker", async () => {
    const orderId = "5519748b-0000-0000-0000-000000000888"
    const queries: string[] = []
    const sql = vi.fn(async (text: string) => {
      queries.push(text)
      if (text.includes("FROM ops.order_ext o")) {
        return [
          {
            order_id: orderId,
            payment_method: "card",
            is_test_mode: false,
          },
        ]
      }

      return []
    })

    const runner = createWorkerRunner(sql as unknown as SqlExecutor)
    const { handlers } = getRunnerInternals(runner)
    const handler = handlers.get("accounting.issue_credit_note")!

    await handler(
      {
        orderId,
        chargeId: "ch_1_refund",
        refundAmountCents: 990,
        isFullRefund: true,
      },
      { job: { id: "job-cn", attempts: 1 } }
    )

    expect(
      queries.some(
        (q) =>
          q.includes("INSERT INTO ops.accounting_outbox") &&
          q.includes("ON CONFLICT (idempotency_key) DO NOTHING")
      )
    ).toBe(true)
  })
})
