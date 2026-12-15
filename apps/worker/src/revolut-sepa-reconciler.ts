import type { SqlExecutor } from "@itservant/core/worker"
import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"

export interface RevolutReconcileResult {
  skipped: boolean
  matched: number
  mismatched: number
}

interface PendingSepaOrderRow {
  order_id: string
  unit_amount_cents: number | string
  buyer_email: string | null
}

interface RevolutTxLeg {
  account_id?: string
  amount?: number
  currency?: string
  description?: string
}

interface RevolutTransaction {
  id?: string
  state?: string
  reference?: string
  legs?: RevolutTxLeg[]
}

const SI00_RE = /\bSI00[\s-]*([A-Z0-9]{8})\b/i

export async function reconcileRevolutSepaTransactions(input: {
  sql: SqlExecutor
  fetchFn?: typeof fetch
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<RevolutReconcileResult> {
  const token = process.env.REVOLUT_API_TOKEN?.trim()
  const accountId = process.env.REVOLUT_ACCOUNT_ID?.trim()
  if (!token || !accountId) {
    return { skipped: true, matched: 0, mismatched: 0 }
  }

  const baseUrl =
    process.env.REVOLUT_API_BASE_URL?.trim() ||
    "https://b2b.revolut.com/api/1.0"
  const fetchImpl = input.fetchFn ?? fetch
  const res = await fetchImpl(
    `${baseUrl}/transactions?type=transfer&count=100`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    }
  )
  if (!res.ok) {
    throw new Error(`Revolut API returned ${String(res.status)}`)
  }

  const txs = (await res.json()) as RevolutTransaction[]
  if (!Array.isArray(txs) || txs.length === 0) {
    return { skipped: false, matched: 0, mismatched: 0 }
  }

  const pendingOrders = await input.sql<PendingSepaOrderRow>(
    `SELECT o.order_id,
            COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
            o.acquisition->>'buyerEmail' AS buyer_email
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.payment_method = 'bank_transfer'
       AND o.payment_state = 'awaiting_bank_transfer'
       AND COALESCE(o.is_test_mode, false) = false`
  )

  const orderByPrefix = new Map<string, PendingSepaOrderRow>()
  for (const row of pendingOrders) {
    orderByPrefix.set(row.order_id.slice(0, 8).toUpperCase(), row)
  }

  const pgClient: MinimalPgQueryClient = {
    query: async (text, params) => ({
      rows: [...(await input.sql<Record<string, unknown>>(text, params))],
    }),
  }
  const appUrl = process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"

  let matched = 0
  let mismatched = 0

  for (const tx of txs) {
    if (tx.state !== "completed" || !tx.id) continue
    const leg = (tx.legs ?? []).find(
      (l) =>
        l.account_id === accountId &&
        l.currency === "EUR" &&
        Number(l.amount) > 0
    )
    if (!leg) continue

    const refSource = `${tx.reference ?? ""} ${leg.description ?? ""}`
    const refMatch = SI00_RE.exec(refSource)
    if (!refMatch?.[1]) continue

    const prefix = refMatch[1].toUpperCase()
    const order = orderByPrefix.get(prefix)
    if (!order) continue

    const txCents = Math.round(Number(leg.amount) * 100)
    const expectedCents = Number(order.unit_amount_cents)

    if (txCents !== expectedCents) {
      mismatched += 1
      input.logger?.warn("Revolut SEPA amount mismatch; order kept locked", {
        orderId: order.order_id,
        revolutTxId: tx.id,
        expectedCents,
        txCents,
      })
      continue
    }

    await input.sql(
      `UPDATE ops.order_ext
       SET payment_state = 'paid',
           revolut_tx_id = $2
       WHERE order_id = $1
         AND payment_state = 'awaiting_bank_transfer'`,
      [order.order_id, tx.id]
    )

    await input.sql(
      `INSERT INTO ops.accounting_outbox (
         order_id, idempotency_key, payment_method, tax_regime,
         amount_eur, revolut_tx_id, status
       )
       VALUES ($1, $2, 'bank_transfer', 'non_vat', $3, $4, 'pending')
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        order.order_id,
        `sepa:${order.order_id}`,
        (expectedCents / 100).toFixed(2),
        tx.id,
      ]
    )

    if (order.buyer_email) {
      await enqueueEmailJob(
        pgClient,
        {
          to: order.buyer_email,
          templatePayload: {
            template: "order_sepa_paid",
            orderId: order.order_id,
            amountEurCents: expectedCents,
            referenceSi00: `SI00 ${prefix}`,
            accountUrl: `${appUrl}/racun`,
          },
        },
        `sepa-paid:${order.order_id}`
      )
    }

    matched += 1
    orderByPrefix.delete(prefix)
  }

  input.logger?.info("Completed Revolut SEPA reconciliation", {
    matched,
    mismatched,
  })

  return { skipped: false, matched, mismatched }
}
