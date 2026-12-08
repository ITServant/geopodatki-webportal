import type { SqlExecutor } from "@itservant/core/worker"
import {
  allocateNextInvoiceNumber,
  assertZdavprEorGate,
  buildMinimaxOrderCallPlan,
  NON_VAT_INVOICE_CLAUSE,
  NonVatInvoiceRenderer,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"

export interface MinimaxOutboxBatchResult {
  synced: number
  awaitingEor: number
  failed: number
  sandboxNoop: boolean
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
}

export async function processMinimaxAccountingOutbox(input: {
  sql: SqlExecutor
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<MinimaxOutboxBatchResult> {
  const sandboxNoop =
    process.env.MINIMAX_SANDBOX_MODE === "true" ||
    !process.env.MINIMAX_CLIENT_ID?.trim()

  const rows = await input.sql<OutboxRow>(
    `SELECT id, order_id, idempotency_key, invoice_number,
            payment_method, tax_regime, amount_eur,
            eor_code, zois_code, attempts
     FROM ops.accounting_outbox
     WHERE status IN ('pending', 'failed')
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

  let synced = 0
  let awaitingEor = 0
  let failed = 0

  for (const row of rows) {
    try {
      if (row.payment_method === "card") {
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
      let invoiceNo = row.invoice_number
      if (!invoiceNo) {
        try {
          invoiceNo = await allocateNextInvoiceNumber(
            accountingSql,
            "GP",
            currentYear
          )
        } catch {
          invoiceNo = `GP-${String(currentYear)}-${row.order_id.slice(0, 6).toUpperCase()}`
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

      const plan = buildMinimaxOrderCallPlan(renderedInvoice, {
        paymentMethod: row.payment_method,
        callsLast24h: rows.length,
      })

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
