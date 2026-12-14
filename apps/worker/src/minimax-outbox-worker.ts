import type { SqlExecutor } from "@itservant/core/worker"
import {
  allocateNextInvoiceNumber,
  assertMinimaxLiveConfig,
  assertZdavprEorGate,
  buildMinimaxOrderCallPlan,
  MinimaxClient,
  NON_VAT_INVOICE_CLAUSE,
  NonVatInvoiceRenderer,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"
import {
  enqueueEmailJob,
  signInvoiceLinkToken,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"

export interface MinimaxOutboxBatchResult {
  synced: number
  awaitingEor: number
  failed: number
  sandboxNoop: boolean
}

export interface MissingEorOutageStatus {
  outageAlert: boolean
  missingEorCount: number
}

interface OutboxRow {
  id: string
  order_id: string
  idempotency_key: string
  invoice_number: string | null
  payment_method: "card" | "bank_transfer"
  tax_regime: "non_vat" | "vat"
  amount_eur: string | number
  eor_code: string | null
  zois_code: string | null
  attempts: number
  is_test_mode?: boolean
}

export async function detectMissingEorOutage(input: {
  sql: SqlExecutor
  now?: Date
}): Promise<MissingEorOutageStatus> {
  const refDate = input.now ?? new Date()
  const cutoffDate = new Date(refDate.getTime() - 48 * 60 * 60 * 1000)
  const cutoff = cutoffDate.toISOString()

  const rows = await input.sql<{ cnt: number | string }>(
    `SELECT COUNT(*)::integer AS cnt
     FROM (
       SELECT id FROM ops.accounting_outbox
       WHERE payment_method = 'card'
         AND COALESCE(is_test_mode, false) = false
         AND status = 'awaiting_eor'
         AND created_at <= $1::timestamptz
       UNION ALL
       SELECT id FROM accounting.fiscal_retry_queue
       WHERE status IN ('pending', 'failed')
         AND created_at <= $1::timestamptz
     ) q`,
    [cutoff]
  )

  const missingEorCount = Number(rows[0]?.cnt ?? 0)

  return {
    outageAlert: missingEorCount > 0,
    missingEorCount,
  }
}

export async function processMinimaxAccountingOutbox(input: {
  sql: SqlExecutor
  fetchFn?: typeof fetch
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<MinimaxOutboxBatchResult> {
  const cfg = assertMinimaxLiveConfig(process.env)
  const sandboxNoop =
    process.env.MINIMAX_SANDBOX_MODE === "true" || !cfg.enabled || !cfg.clientId

  const rows = await input.sql<OutboxRow>(
    `SELECT id, order_id, idempotency_key, invoice_number,
            payment_method, tax_regime, amount_eur,
            eor_code, zois_code, attempts,
            COALESCE(is_test_mode, false) AS is_test_mode
     FROM ops.accounting_outbox
     WHERE status IN ('pending', 'failed')
       AND COALESCE(is_test_mode, false) = false
       AND attempts < 8
     ORDER BY created_at ASC
     LIMIT 25`
  )

  const accountingSql: AccountingSqlExecutor = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ) => ({
      rows: [...(await input.sql<T>(text, params))],
    }),
  }
  const renderer = new NonVatInvoiceRenderer()
  const minimaxClient = new MinimaxClient({
    enabled: !sandboxNoop,
    config: cfg,
    fetchFn: input.fetchFn,
    sql: accountingSql,
  })

  let synced = 0
  let awaitingEor = 0
  let failed = 0

  for (const row of rows) {
    if (row.is_test_mode) {
      continue
    }
    try {
      if (row.payment_method === "card" && sandboxNoop) {
        try {
          assertZdavprEorGate({
            paymentMethod: "card",
            eorCode: row.eor_code,
          })
        } catch {
          await input.sql(
            `UPDATE ops.accounting_outbox
             SET status = 'awaiting_eor',
                 last_error = 'Manjka ZDavPR EOR koda za kartično plačilo.'
             WHERE id = $1`,
            [row.id]
          )
          awaitingEor += 1
          continue
        }
      }

      const nowDate = new Date()
      const currentYear = nowDate.getFullYear()
      const series = row.payment_method === "card" ? "WEB1" : "SEPA"
      let invoiceNo = row.invoice_number
      if (!invoiceNo) {
        try {
          invoiceNo = await allocateNextInvoiceNumber(
            accountingSql,
            series,
            currentYear
          )
        } catch {
          invoiceNo = `${series}-${String(currentYear)}-${row.order_id.slice(0, 6).toUpperCase()}`
        }
      }

      const amountNum = Number(row.amount_eur)
      const renderedInvoice = renderer.render({
        invoiceNumber: invoiceNo,
        issuedAt: nowDate.toISOString(),
        customerName: "Končni kupec",
        eorCode: row.eor_code,
        lines: [
          {
            sku: "geopodatki_order",
            description: "geopodatki.si digitalna storitev",
            quantity: 1,
            unitPriceEur: amountNum,
          },
        ],
      })

      if (!sandboxNoop) {
        const liveResult = await minimaxClient.addIssuedInvoiceAndFiscalize({
          payload: renderedInvoice,
          paymentMethod: row.payment_method,
          isTestMode: false,
        })
        await input.sql(
          `INSERT INTO accounting.issued_invoice (
             order_id, invoice_number, invoice_series, zoi, eor,
             minimax_invoice_id, pdf_object_key, is_test_mode
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, false)
           ON CONFLICT (invoice_number) DO NOTHING`,
          [
            row.order_id,
            liveResult.invoiceNumber,
            series,
            liveResult.zoi,
            liveResult.eor,
            liveResult.invoiceId,
            liveResult.pdfBase64
              ? `invoices/${String(currentYear)}/${liveResult.invoiceNumber}.pdf`
              : null,
          ]
        )
      }

      const plan = buildMinimaxOrderCallPlan(
        {
          ...renderedInvoice,
          eorCode:
            row.payment_method === "card"
              ? (renderedInvoice.eorCode ?? "MINIMAX_LIVE_EOR")
              : renderedInvoice.eorCode,
        },
        {
          paymentMethod: row.payment_method,
          callsLast24h: rows.length,
        }
      )

      await input.sql(
        `UPDATE ops.accounting_outbox
         SET status = 'synced',
             invoice_number = $2,
             sync_tier = $3,
             last_error = NULL,
             synced_at = now()
         WHERE id = $1`,
        [row.id, renderedInvoice.invoiceNumber, plan.tier]
      )
      synced += 1

      // Enqueue invoice_minimax_issued with signed expiring link (/racun/{order}?t=...)
      try {
        const buyerRows = await input.sql<{ buyer_email: string | null }>(
          `SELECT buyer_email FROM core.orders WHERE id = $1 LIMIT 1`,
          [row.order_id]
        )
        const buyerEmail = buyerRows[0]?.buyer_email?.trim()
        if (buyerEmail) {
          const signingSecret =
            process.env.BETTER_AUTH_SECRET?.trim() || "geopodatki-invoice"
          const token = signInvoiceLinkToken(row.order_id, signingSecret)
          const baseUrl = (
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          ).replace(/\/$/, "")
          const invoiceUrl = `${baseUrl}/racun/${encodeURIComponent(row.order_id)}?t=${encodeURIComponent(token)}`
          const pgClient: MinimalPgQueryClient = {
            query: async (text: string, params?: unknown[]) => ({
              rows: [...(await input.sql(text, params))],
            }),
          }
          await enqueueEmailJob(
            pgClient,
            {
              to: buyerEmail,
              replyTo: "podpora@geopodatki.si",
              templatePayload: {
                template: "invoice_minimax_issued",
                orderId: row.order_id,
                invoiceNumber: renderedInvoice.invoiceNumber,
                eorCode: renderedInvoice.eorCode ?? null,
                amountEurCents: Math.round(amountNum * 100),
                invoiceUrl,
              },
            },
            `invoice-issued:${row.order_id}`
          )
        }
      } catch {
        // Non-fatal: invoice sync itself succeeded
      }
    } catch (error) {
      failed += 1
      const msg = error instanceof Error ? error.message : String(error)
      const nextStatus = row.attempts + 1 >= 8 ? "dead_letter" : "failed"
      await input.sql(
        `UPDATE ops.accounting_outbox
         SET status = $2,
             attempts = attempts + 1,
             last_error = $3
         WHERE id = $1`,
        [row.id, nextStatus, msg.slice(0, 500)]
      )
    }
  }

  input.logger?.info("Processed Minimax accounting outbox", {
    synced,
    awaitingEor,
    failed,
    sandboxNoop,
    clause: NON_VAT_INVOICE_CLAUSE,
  })

  return { synced, awaitingEor, failed, sandboxNoop }
}
