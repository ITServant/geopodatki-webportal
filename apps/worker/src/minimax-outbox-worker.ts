import type { SqlExecutor } from "@itservant/core/worker"
import {
  assertZdavprEorGate,
  createAccountingErpAdapter,
  NON_VAT_INVOICE_CLAUSE,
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
  external_ref?: string | null
  external_request_started_at?: string | null
  billing_snapshot_json?: Record<string, unknown> | null
  buyer_email?: string | null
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
  const rows = await input.sql<OutboxRow>(
    `SELECT ab.id, ab.order_id, ab.idempotency_key, ab.invoice_number,
            ab.payment_method, ab.tax_regime, ab.amount_eur,
            ab.eor_code, ab.zois_code, ab.attempts,
            COALESCE(ab.is_test_mode, false) AS is_test_mode,
            ab.external_ref,
            ab.external_request_started_at,
            oe.billing_snapshot_json,
            oe.buyer_email_normalized AS buyer_email
     FROM ops.accounting_outbox ab
     LEFT JOIN ops.order_ext oe ON oe.order_id = ab.order_id
     WHERE ab.status IN ('pending', 'failed')
       AND COALESCE(ab.is_test_mode, false) = false
       AND ab.attempts < 8
     ORDER BY ab.created_at ASC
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
  // ERP boundary (blueprint §6): all invoice/credit-note issuance flows through
  // AccountingErpAdapter — no direct MinimaxClient / renderer calls here.
  const adapter = createAccountingErpAdapter({
    sql: accountingSql,
    fetchFn: input.fetchFn,
    env: process.env,
  })

  let synced = 0
  let awaitingEor = 0
  let failed = 0

  for (const row of rows) {
    if (row.is_test_mode) {
      continue
    }
    try {
      if (row.payment_method === "card" && adapter.sandboxMode) {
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

      const currentDate = new Date()
      const currentYear = currentDate.getFullYear()
      const series = row.payment_method === "card" ? "WEB1" : "SEPA"
      const amountNum = Number(row.amount_eur)
      const snapshot = (row.billing_snapshot_json ?? {}) as Record<
        string,
        unknown
      >

      const externalRef = row.external_ref?.trim() || row.order_id
      const isRetry =
        Boolean(row.external_request_started_at) || row.attempts > 0

      // Persist deterministic external_ref + request-started timestamp before
      // calling the external ERP so retries can safely lookup-before-create.
      await input.sql(
        `UPDATE ops.accounting_outbox
         SET external_ref = COALESCE(external_ref, $2),
             external_request_started_at = COALESCE(external_request_started_at, now())
         WHERE id = $1`,
        [row.id, externalRef]
      )

      const maybeLookup = (
        adapter as unknown as {
          lookupByExternalRef?: (
            ref: string
          ) => Promise<Awaited<ReturnType<typeof adapter.issueInvoice>> | null>
        }
      ).lookupByExternalRef
      const existingIssued =
        isRetry && typeof maybeLookup === "function"
          ? await maybeLookup.call(adapter, externalRef)
          : null

      const issued =
        existingIssued ??
        (await adapter.issueInvoice({
          externalRef,
          paymentMethod: row.payment_method,
          requiresFursFiscalization: row.payment_method === "card",
          amountChargedCents: Math.round(amountNum * 100),
          buyer: {
            legalName:
              typeof snapshot.legalName === "string"
                ? snapshot.legalName
                : null,
            taxNumber:
              typeof snapshot.taxNumber === "string"
                ? snapshot.taxNumber
                : null,
            address:
              typeof snapshot.address === "string" ? snapshot.address : null,
            postalCode:
              typeof snapshot.postalCode === "string"
                ? snapshot.postalCode
                : null,
            city: typeof snapshot.city === "string" ? snapshot.city : null,
            countryCode:
              typeof snapshot.countryCode === "string"
                ? snapshot.countryCode
                : null,
          },
          lines: [
            {
              sku: "geopodatki_order",
              description: "geopodatki.si digitalna storitev — paketna enota",
              quantity: 1,
              unitPriceEur: amountNum,
            },
          ],
        }))

      if (issued.mode === "live") {
        await input.sql(
          `INSERT INTO accounting.issued_invoice (
             order_id, invoice_number, invoice_series, zoi, eor,
             minimax_invoice_id, pdf_object_key, is_test_mode
           )
           VALUES ($1, $2, $3, $4, $5, NULLIF($6, '')::bigint, $7, false)
           ON CONFLICT (invoice_number) DO NOTHING`,
          [
            row.order_id,
            issued.documentNumber,
            series,
            issued.zoi,
            issued.eor,
            issued.externalDocumentId,
            issued.pdfBase64
              ? `invoices/${String(currentYear)}/${issued.documentNumber}.pdf`
              : null,
          ]
        )
      }

      await input.sql(
        `UPDATE ops.accounting_outbox
         SET status = 'synced',
             invoice_number = $2,
             sync_tier = $3,
             last_error = NULL,
             synced_at = now()
         WHERE id = $1`,
        [row.id, issued.documentNumber, issued.routing?.tier ?? "tier_a_direct"]
      )
      synced += 1

      // Enqueue invoice_minimax_issued with signed expiring link (/racun?order=...)
      try {
        const buyerEmail = row.buyer_email?.trim()
        if (buyerEmail) {
          const signingSecret =
            process.env.BETTER_AUTH_SECRET?.trim() || "geopodatki-invoice"
          const token = signInvoiceLinkToken(row.order_id, signingSecret)
          const baseUrl = (
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          ).replace(/\/$/, "")
          const invoiceUrl = `${baseUrl}/racun?order=${encodeURIComponent(row.order_id)}&t=${encodeURIComponent(token)}`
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
                invoiceNumber: issued.documentNumber,
                eorCode: issued.eor ?? null,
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
      if (nextStatus === "dead_letter") {
        input.logger?.warn(
          "Minimax accounting outbox moved row to dead_letter",
          {
            outboxId: row.id,
            orderId: row.order_id,
            externalRef: row.external_ref ?? row.order_id,
            error: msg.slice(0, 300),
          }
        )
      }
    }
  }

  input.logger?.info("Processed Minimax accounting outbox", {
    synced,
    awaitingEor,
    failed,
    sandboxNoop: adapter.sandboxMode,
    clause: NON_VAT_INVOICE_CLAUSE,
  })

  return { synced, awaitingEor, failed, sandboxNoop: adapter.sandboxMode }
}
