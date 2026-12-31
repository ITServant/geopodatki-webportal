import { describe, expect, it } from "vitest"

import {
  markOrderPaid,
  runInPaymentTransaction,
  type PaymentPoolLike,
  type PaymentSqlClient,
} from "../commands/mark-order-paid.js"

interface InMemoryOrder {
  order_id: string
  user_id: string | null
  company_id: string | null
  parcel_eid: string | null
  payment_method: string
  payment_state: string
  stripe_session_id: string | null
  email_sent_at: string | null
  is_test_mode: boolean
  amount_charged_cents: number
  unit_amount_cents: number
  buyer_email: string | null
  sku: string | null
}

function createInMemoryPaymentDb(initialOrders: InMemoryOrder[]) {
  const orders = new Map(initialOrders.map((o) => [o.order_id, { ...o }]))
  const paymentEvents = new Map<
    string,
    { order_id: string; external_id: string }
  >()
  const accountingOutbox = new Map<string, { order_id: string }>()
  const jobQueue = new Map<string, { queue: string; dedupe_key: string }>()
  let lockChain = Promise.resolve()

  const pool: PaymentPoolLike = {
    async connect() {
      let releaseLock: () => void = () => {}
      const prev = lockChain
      lockChain = new Promise<void>((resolve) => {
        releaseLock = resolve
      })
      await prev

      const client: PaymentSqlClient & { release: () => void } = {
        release: () => releaseLock(),
        async query<T = Record<string, unknown>>(
          text: string,
          params: readonly unknown[] = []
        ): Promise<{ rows: T[] }> {
          if (["BEGIN", "COMMIT", "ROLLBACK"].includes(text)) {
            return { rows: [] }
          }
          if (
            text.includes("FROM ops.order_ext o") &&
            text.includes("FOR UPDATE")
          ) {
            const o = orders.get(String(params[0]))

            return { rows: (o ? [{ ...o }] : []) as T[] }
          }
          if (text.includes("INSERT INTO ops.payment_event")) {
            const [orderId, , externalId] = params as [string, string, string]
            if (paymentEvents.has(externalId)) {
              return { rows: [] }
            }
            paymentEvents.set(externalId, {
              order_id: orderId,
              external_id: externalId,
            })

            return { rows: [{ id: paymentEvents.size } as unknown as T] }
          }
          if (
            text.includes("UPDATE ops.order_ext") &&
            text.includes("SET payment_state = 'paid'")
          ) {
            const orderId = String(params[0])
            const o = orders.get(orderId)
            if (
              !o ||
              !["pending", "awaiting_bank_transfer", "expired_unpaid"].includes(
                o.payment_state
              )
            ) {
              return { rows: [] }
            }
            o.payment_state = "paid"

            return { rows: [{ order_id: orderId } as unknown as T] }
          }
          if (text.includes("INSERT INTO ops.accounting_outbox")) {
            const [orderId, key] = params as [string, string]
            if (!accountingOutbox.has(key)) {
              accountingOutbox.set(key, { order_id: orderId })
            }

            return { rows: [] }
          }
          if (text.includes("INSERT INTO core.job_queue")) {
            const [queue, dedupeKey] = params as [string, string]
            const k = `${queue}:${dedupeKey}`
            if (!jobQueue.has(k)) {
              jobQueue.set(k, { queue, dedupe_key: dedupeKey })
            }

            return { rows: [] }
          }

          return { rows: [] }
        },
      }

      return client
    },
    query: async <T = Record<string, unknown>>(): Promise<{ rows: T[] }> => ({
      rows: [],
    }),
  }

  return { pool, orders, paymentEvents, accountingOutbox, jobQueue }
}

const ORDER_1 = "11111111-1111-4111-8111-111111111111"
const ORDER_2 = "22222222-2222-4222-8222-222222222222"

describe("markOrderPaid (Sprint A Track A1)", () => {
  it("allows only 1 transition, 1 payment_event, and 1 invoice job across 4 concurrent callers", async () => {
    const db = createInMemoryPaymentDb([
      {
        order_id: ORDER_1,
        user_id: null,
        company_id: null,
        parcel_eid: "1001",
        payment_method: "card",
        payment_state: "pending",
        stripe_session_id: "cs_live_1",
        email_sent_at: null,
        is_test_mode: false,
        amount_charged_cents: 1990,
        unit_amount_cents: 1990,
        buyer_email: "a@example.com",
        sku: "bundle_pdf_dxf",
      },
    ])

    const results = await Promise.all([
      runInPaymentTransaction(db.pool, (tx) =>
        markOrderPaid(tx, ORDER_1, {
          kind: "stripe_session",
          sessionId: "cs_live_1",
          paymentIntentId: "pi_1",
          amountCents: 1990,
          currency: "eur",
          livemode: true,
          metadataOrderId: ORDER_1,
        })
      ),
      runInPaymentTransaction(db.pool, (tx) =>
        markOrderPaid(tx, ORDER_1, {
          kind: "stripe_session",
          sessionId: "cs_live_1",
          paymentIntentId: "pi_1",
          amountCents: 1990,
          currency: "eur",
          livemode: true,
          metadataOrderId: ORDER_1,
        })
      ),
      runInPaymentTransaction(db.pool, (tx) =>
        markOrderPaid(tx, ORDER_1, {
          kind: "manual",
          operator: "ops@geopodatki.si",
          expectedAmountCents: 1990,
          bankReference: "REF-1",
        })
      ),
      runInPaymentTransaction(db.pool, (tx) =>
        markOrderPaid(tx, ORDER_1, {
          kind: "revolut_tx",
          txId: "rev_1",
          amountCents: 1990,
          reference: "RF18",
        })
      ),
    ])

    expect(results.filter((r) => r.transitioned)).toHaveLength(1)
    expect(db.paymentEvents.size).toBe(1)
    expect(db.accountingOutbox.size).toBe(1)
    expect(
      db.jobQueue.has(
        `accounting.issue_invoice:accounting.issue_invoice:${ORDER_1}`
      )
    ).toBe(true)
  })

  it("rejects reusing the same external_id across two orders and refuses to transition refunded orders", async () => {
    const db = createInMemoryPaymentDb([
      {
        order_id: ORDER_1,
        user_id: null,
        company_id: null,
        parcel_eid: "1001",
        payment_method: "card",
        payment_state: "pending",
        stripe_session_id: "cs_1",
        email_sent_at: null,
        is_test_mode: false,
        amount_charged_cents: 1990,
        unit_amount_cents: 1990,
        buyer_email: "a@example.com",
        sku: "bundle_pdf_dxf",
      },
      {
        order_id: ORDER_2,
        user_id: null,
        company_id: null,
        parcel_eid: "1002",
        payment_method: "card",
        payment_state: "pending",
        stripe_session_id: "cs_2",
        email_sent_at: null,
        is_test_mode: false,
        amount_charged_cents: 1990,
        unit_amount_cents: 1990,
        buyer_email: "b@example.com",
        sku: "bundle_pdf_dxf",
      },
    ])

    const r1 = await runInPaymentTransaction(db.pool, (tx) =>
      markOrderPaid(tx, ORDER_1, {
        kind: "stripe_session",
        sessionId: "cs_1",
        paymentIntentId: "pi_shared",
        amountCents: 1990,
        currency: "eur",
        livemode: true,
        metadataOrderId: ORDER_1,
      })
    )
    expect(r1.transitioned).toBe(true)

    const r2 = await runInPaymentTransaction(db.pool, (tx) =>
      markOrderPaid(tx, ORDER_2, {
        kind: "stripe_session",
        sessionId: "cs_2",
        paymentIntentId: "pi_shared",
        amountCents: 1990,
        currency: "eur",
        livemode: true,
        metadataOrderId: ORDER_2,
      })
    )
    expect(r2.transitioned).toBe(false)
    expect(r2.reason).toBe("DUPLICATE_EXTERNAL_PAYMENT")

    // Refunded order stays refunded on late webhook
    db.orders.get(ORDER_1)!.payment_state = "refunded"
    const lateRes = await runInPaymentTransaction(db.pool, (tx) =>
      markOrderPaid(tx, ORDER_1, {
        kind: "stripe_session",
        sessionId: "cs_1",
        paymentIntentId: "pi_late",
        amountCents: 1990,
        currency: "eur",
        livemode: true,
        metadataOrderId: ORDER_1,
      })
    )
    expect(lateRes.transitioned).toBe(false)
    expect(lateRes.reason).toBe("INVALID_STATE")
    expect(db.orders.get(ORDER_1)!.payment_state).toBe("refunded")
  })

  it("pins BEGIN/FOR UPDATE/SAVEPOINT/COMMIT via withConnection and fails closed without connect/withConnection", async () => {
    const connLog: string[] = []
    const pinnedClient = {
      query: async <T = Record<string, unknown>>(text: string) => {
        connLog.push(text.trim().split("\n", 1)[0] ?? "")

        return { rows: [] as T[] }
      },
    }
    const executorWithConnection = {
      query: async () => {
        throw new Error("unpinned pool.query MUST NOT be called")
      },
      withConnection: async <R>(fn: (c: typeof pinnedClient) => Promise<R>) =>
        fn(pinnedClient),
    }

    await runInPaymentTransaction(executorWithConnection, async (tx) => {
      await tx.query("SAVEPOINT job_queue_sp")
      await tx.query("RELEASE SAVEPOINT job_queue_sp")
    })

    expect(connLog).toEqual([
      "BEGIN",
      "SAVEPOINT job_queue_sp",
      "RELEASE SAVEPOINT job_queue_sp",
      "COMMIT",
    ])

    await expect(
      runInPaymentTransaction(
        {
          query: async () => ({ rows: [] }),
        },
        async () => "should-not-run"
      )
    ).rejects.toThrow(/withConnection|connect/)
  })

  it("activates ops.order_ext.subscription_status='active' for manual SEPA subscriptions", async () => {
    const SUB_ORDER_ID = "33333333-3333-4333-8333-333333333333"
    const executed: { sql: string; params?: readonly unknown[] }[] = []
    const db = createInMemoryPaymentDb([
      {
        order_id: SUB_ORDER_ID,
        user_id: "user-sub-1",
        company_id: "comp-sub-1",
        parcel_eid: null,
        payment_method: "bank_transfer",
        payment_state: "awaiting_bank_transfer",
        stripe_session_id: null,
        email_sent_at: null,
        is_test_mode: false,
        amount_charged_cents: 4900,
        unit_amount_cents: 4900,
        buyer_email: "sub@example.si",
        sku: "b2b_pro_monthly",
      },
    ])
    const wrappedPool: PaymentPoolLike = {
      ...db.pool,
      connect: async () => {
        const client = await db.pool.connect!()

        return {
          query: async <T = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[]
          ) => {
            executed.push({ sql: text, params })

            return client.query<T>(text, params)
          },
          release: () => client.release?.(),
        }
      },
    }

    const res = await runInPaymentTransaction(wrappedPool, (tx) =>
      markOrderPaid(tx, SUB_ORDER_ID, {
        kind: "manual",
        operator: "admin@geopodatki.si",
        expectedAmountCents: 4900,
        bankReference: "RF122026000001",
      })
    )

    expect(res.transitioned).toBe(true)
    const updateCall = executed.find((c) =>
      c.sql.includes("UPDATE ops.order_ext")
    )
    expect(updateCall?.sql).toContain("WHEN $10::boolean THEN 'active'")
    expect(updateCall?.params?.[9]).toBe(true)
  })
})
