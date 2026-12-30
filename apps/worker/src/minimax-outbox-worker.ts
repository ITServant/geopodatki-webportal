import type { SqlExecutor } from "@itservant/core/worker"
import {
  assertMinimaxLiveConfig,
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

import {
  archiveInvoicePdfToS3,
  type InvoicePdfArchiveRequest,
  type InvoicePdfArchiveResult,
} from "./s3-invoice-archive.js"

export interface MinimaxOutboxBatchResult {
  synced: number
  draftCreated?: number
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
  minimax_external_id?: string | null
  minimax_org_id?: string | null
  billing_snapshot_json?: Record<string, unknown> | null
  buyer_email?: string | null
  sku?: string | null
  product_name_sl?: string | null
  list_amount_eur?: string | number | null
  promo_code?: string | null
  promo_discount_type?: string | null
  promo_discount_value?: string | number | null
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
  pacingDelayMs?: number
  archivePdf?: (
    req: InvoicePdfArchiveRequest
  ) => Promise<InvoicePdfArchiveResult>
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<MinimaxOutboxBatchResult> {
  const isLivePaymentMode =
    process.env.PAYMENT_MODE?.trim().toLowerCase() === "live"
  let invoiceLinkSecret =
    process.env.INVOICE_LINK_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    ""
  if (isLivePaymentMode) {
    // Hard fail-closed live-mode guard: throws if any required live ID
    // (NUMBERING_ID_FISCAL, NUMBERING_ID_SEPA, NUMBERING_ID_CREDIT_FISCAL,
    // NUMBERING_ID_CREDIT_SEPA, BUSINESS_PREMISE_ID, CASH_REGISTER_ID, EMPLOYEE_ID) is missing.
    assertMinimaxLiveConfig(process.env)
    if (!invoiceLinkSecret) {
      throw new Error(
        "Fail-closed: PAYMENT_MODE=live requires INVOICE_LINK_SECRET (or BETTER_AUTH_SECRET) to sign invoice download links."
      )
    }
  } else if (!invoiceLinkSecret) {
    invoiceLinkSecret = "geopodatki-invoice"
  }

  const minimaxEnabled =
    process.env.MINIMAX_ENABLED?.trim().toLowerCase() === "true"
  const draftOnly =
    process.env.MINIMAX_DRAFT_ONLY?.trim().toLowerCase() === "true"
  const orgId =
    process.env.MINIMAX_ORG_ID?.trim() ||
    process.env.MINIMAX_ORGANISATION_ID?.trim() ||
    ""
  const allowTestDrafts = minimaxEnabled && draftOnly && Boolean(orgId)

  const rows = await input.sql<OutboxRow>(
    `WITH claimed AS (
       UPDATE ops.accounting_outbox
       SET status = 'processing',
           last_attempt_at = now(),
           updated_at = now()
       WHERE id IN (
         SELECT id
         FROM ops.accounting_outbox
         WHERE (
           (status IN ('pending', 'failed') AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
           OR (status = 'processing' AND last_attempt_at < now() - interval '10 minutes')
         )
         AND ($1::boolean = true OR COALESCE(is_test_mode, false) = false)
         AND attempts < 8
         ORDER BY created_at ASC
         LIMIT 20
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *
     )
     SELECT ab.id, ab.order_id, ab.idempotency_key, ab.invoice_number,
            ab.payment_method, ab.tax_regime, ab.amount_eur,
            ab.eor_code, ab.zois_code, ab.attempts,
            COALESCE(ab.is_test_mode, false) AS is_test_mode,
            ab.external_ref,
            ab.external_request_started_at,
            ab.minimax_external_id,
            ab.minimax_org_id,
            oe.billing_snapshot_json,
            oe.buyer_email_normalized AS buyer_email,
            pv.sku,
            p.name_sl AS product_name_sl,
            pv.amount AS list_amount_eur,
            COALESCE(pc.code, oe.promo_code) AS promo_code,
            pc.discount_type AS promo_discount_type,
            pc.discount_value AS promo_discount_value
     FROM claimed ab
     LEFT JOIN ops.order_ext oe ON oe.order_id = ab.order_id
     LEFT JOIN pricing.price_version pv ON pv.id = oe.price_version_id
     LEFT JOIN pricing.product p ON p.sku = pv.sku
     LEFT JOIN ops.promo_code pc
       ON pc.id = oe.promo_code_id
       OR (oe.promo_code_id IS NULL AND oe.promo_code IS NOT NULL AND upper(pc.code) = upper(oe.promo_code))
     ORDER BY ab.created_at ASC`,
    [allowTestDrafts]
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
  let draftCreated = 0
  let awaitingEor = 0
  let failed = 0
  const pacingDelayMs = input.pacingDelayMs ?? 350

  for (const [rowIndex, row_] of rows.entries()) {
    const row = row_!
    if (rowIndex > 0 && pacingDelayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, pacingDelayMs)
      })
    }
    if (row.is_test_mode && !allowTestDrafts) {
      continue
    }
    try {
      if (
        !allowTestDrafts &&
        row.payment_method === "card" &&
        adapter.sandboxMode
      ) {
        try {
          assertZdavprEorGate({
            paymentMethod: "card",
            eorCode: row.eor_code,
          })
        } catch {
          await input.sql(
            `UPDATE ops.accounting_outbox
             SET status = 'awaiting_eor',
                 last_error = 'Manjka ZDavPR EOR koda za kartično plačilo.',
                 last_attempt_at = now()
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
      const existingMinimaxId = row.minimax_external_id?.trim() || null
      const existingMinimaxOrgId = row.minimax_org_id?.trim() || orgId || null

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

      // Guard (a): if minimax_external_id is already persisted on the outbox
      // row, skip creation and reuse it directly. In live mode, if invoice_number
      // (or EOR for card) is still missing, resume fiscalization on that existing
      // Minimax ID via GET /issuedinvoices/{id} (+ issueAndGeneratepdf if Status="O").
      // Guard (b): otherwise query Minimax for an existing [ref:<externalRef>]
      // invoice/draft before calling POST /issuedinvoices, and immediately
      // persist its ID if found.
      let existingIssued: Awaited<
        ReturnType<typeof adapter.issueInvoice>
      > | null = null
      const maybeResume = adapter.resumeExistingInvoice
      if (existingMinimaxId) {
        const isDraftMode = draftOnly || row.is_test_mode
        const hasInvoiceNumber = Boolean(row.invoice_number?.trim())
        const hasRequiredEor =
          row.payment_method !== "card" || Boolean(row.eor_code?.trim())
        const needsLiveResume =
          !isDraftMode &&
          !adapter.sandboxMode &&
          (!hasInvoiceNumber || !hasRequiredEor)

        if (needsLiveResume) {
          if (typeof maybeResume !== "function") {
            throw new TypeError(
              `Cannot resume live invoice ${existingMinimaxId}: adapter lacks resumeExistingInvoice`
            )
          }
          existingIssued = await maybeResume.call(adapter, {
            externalDocumentId: existingMinimaxId,
            paymentMethod: row.payment_method,
            fallbackDocumentNumber: row.invoice_number?.trim() || null,
          })
        } else {
          const mode = isDraftMode ? "draft" : "live"
          existingIssued = {
            providerId: adapter.providerId,
            mode,
            externalDocumentId: existingMinimaxId,
            documentNumber: row.invoice_number?.trim() || existingMinimaxId,
            zoi: row.zois_code ?? null,
            eor: row.eor_code ?? null,
            pdfBase64: null,
            issuedAt: currentDate.toISOString(),
            minimaxOrgId: existingMinimaxOrgId,
            documentStage: mode === "draft" ? "draft" : "issued",
          }
        }
      } else if (
        (row.attempts > 0 || Boolean(row.external_request_started_at)) &&
        !adapter.sandboxMode &&
        typeof maybeLookup === "function"
      ) {
        existingIssued = await maybeLookup.call(adapter, externalRef)
        if (existingIssued) {
          await input.sql(
            `UPDATE ops.accounting_outbox
             SET minimax_external_id = COALESCE(minimax_external_id, $2),
                 minimax_org_id = COALESCE(minimax_org_id, $3),
                 invoice_number = COALESCE(invoice_number, $4)
             WHERE id = $1`,
            [
              row.id,
              existingIssued.externalDocumentId,
              existingIssued.minimaxOrgId ?? orgId ?? null,
              existingIssued.documentNumber,
            ]
          )
          const isDraftMode = draftOnly || row.is_test_mode
          const needsLiveResumeAfterLookup =
            !isDraftMode &&
            (existingIssued.status === "O" ||
              (row.payment_method === "card" && !existingIssued.eor?.trim()))
          if (needsLiveResumeAfterLookup && typeof maybeResume === "function") {
            existingIssued = await maybeResume.call(adapter, {
              externalDocumentId: existingIssued.externalDocumentId,
              paymentMethod: row.payment_method,
              fallbackDocumentNumber: existingIssued.documentNumber,
            })
          }
        }
      }

      const issued =
        existingIssued ??
        (await adapter.issueInvoice({
          externalRef,
          paymentMethod: row.payment_method,
          requiresFursFiscalization: row.payment_method === "card",
          amountChargedCents: Math.round(amountNum * 100),
          onExternalDocumentCreated: async (created) => {
            await input.sql(
              `UPDATE ops.accounting_outbox
               SET minimax_external_id = COALESCE(minimax_external_id, $2),
                   minimax_org_id = COALESCE(minimax_org_id, $3),
                   invoice_number = COALESCE(invoice_number, $4)
               WHERE id = $1`,
              [
                row.id,
                created.externalDocumentId,
                created.minimaxOrgId ?? orgId ?? null,
                created.documentNumber,
              ]
            )
          },
          buyer: {
            legalName:
              typeof snapshot.legalName === "string"
                ? snapshot.legalName
                : null,
            taxNumber:
              typeof snapshot.taxNumber === "string"
                ? snapshot.taxNumber
                : null,
            subjectToVat:
              typeof snapshot.isVatPayer === "boolean"
                ? snapshot.isVatPayer
                : typeof snapshot.subjectToVat === "boolean"
                  ? snapshot.subjectToVat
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
          lines: (() => {
            const sku = row.sku?.trim() || "geopodatki_order"
            const description =
              row.product_name_sl?.trim() ||
              "geopodatki.si digitalna storitev — paketna enota"
            const listAmountNum =
              row.list_amount_eur != null ? Number(row.list_amount_eur) : NaN
            const discountEur =
              Number.isFinite(listAmountNum) &&
              listAmountNum > amountNum + 0.004
                ? Number((listAmountNum - amountNum).toFixed(2))
                : 0
            if (discountEur > 0 && row.promo_code?.trim()) {
              const codeUpper = row.promo_code.trim().toUpperCase()
              const discountLabel =
                row.promo_discount_type === "percent" &&
                row.promo_discount_value != null
                  ? `Popust (${codeUpper}, -${String(Number(row.promo_discount_value))} %)`
                  : `Popust (${codeUpper})`

              return [
                {
                  sku,
                  description,
                  quantity: 1,
                  unitPriceEur: Number(listAmountNum.toFixed(2)),
                },
                {
                  sku: `promo_${codeUpper}`,
                  description: discountLabel,
                  quantity: 1,
                  unitPriceEur: -discountEur,
                },
              ]
            }

            return [
              {
                sku,
                description,
                quantity: 1,
                unitPriceEur: amountNum,
              },
            ]
          })(),
          isTestMode: Boolean(row.is_test_mode),
        }))

      if (issued.mode === "draft") {
        await input.sql(
          `UPDATE ops.accounting_outbox
           SET status = 'draft_created',
               invoice_number = $2,
               sync_tier = $3,
               minimax_external_id = $4,
               minimax_org_id = $5,
               document_stage = 'draft',
               last_http_status = 200,
               last_attempt_at = now(),
               last_error = NULL
           WHERE id = $1`,
          [
            row.id,
            issued.documentNumber,
            issued.routing?.tier ?? "tier_a_direct",
            issued.externalDocumentId,
            issued.minimaxOrgId ?? orgId ?? null,
          ]
        )
        draftCreated += 1
        input.logger?.info("Created Minimax test draft invoice", {
          outboxId: row.id,
          orderId: row.order_id,
          minimaxInvoiceId: issued.externalDocumentId,
          minimaxOrgId: issued.minimaxOrgId ?? orgId ?? null,
          documentStage: "draft",
          attempt: row.attempts + 1,
        })
        continue
      }

      if (issued.mode === "sandbox_noop") {
        const reason =
          issued.sandboxReason?.trim() ||
          (!minimaxEnabled
            ? "MINIMAX_ENABLED!==true"
            : !orgId
              ? "MINIMAX_ORG_ID missing"
              : "sandbox_guard")
        const errorText = `sandbox_noop (${reason}): Minimax ni omogočen; račun ni bil poslan.`
        await input.sql(
          `UPDATE ops.accounting_outbox
           SET status = 'pending',
               document_stage = 'sandbox',
               last_attempt_at = now(),
               last_error = $2
           WHERE id = $1`,
          [row.id, errorText]
        )
        input.logger?.warn(
          "Minimax outbox skipped sandbox_noop (never marked synced)",
          {
            outboxId: row.id,
            orderId: row.order_id,
            attempt: row.attempts + 1,
            sandboxReason: reason,
            minimaxEnabled,
            draftOnly,
            hasOrgId: Boolean(orgId),
          }
        )
        continue
      }

      if (issued.mode === "live") {
        let pdfBase64 = issued.pdfBase64

        if (!pdfBase64 && existingIssued && issued.externalDocumentId) {
          const existingRows = (await input.sql(
            `SELECT pdf_object_key
             FROM accounting.issued_invoice
             WHERE invoice_number = $1
             LIMIT 1`,
            [issued.documentNumber]
          )) as { pdf_object_key?: string | null }[] | undefined
          const alreadyArchived = Boolean(existingRows?.[0]?.pdf_object_key)

          const maybeFetchPdf = (
            adapter as unknown as {
              fetchInvoicePdfBase64?: (id: string) => Promise<string | null>
            }
          ).fetchInvoicePdfBase64
          if (!alreadyArchived && typeof maybeFetchPdf === "function") {
            pdfBase64 = await maybeFetchPdf.call(
              adapter,
              issued.externalDocumentId
            )
          }
        }

        let archivedObjectKey: string | null = null
        if (pdfBase64) {
          const targetKey = `invoices/${String(currentYear)}/${issued.documentNumber}.pdf`
          const archiveFn =
            input.archivePdf ??
            ((req: InvoicePdfArchiveRequest) =>
              archiveInvoicePdfToS3(req, { fetchFn: input.fetchFn }))
          const archiveRes = await archiveFn({
            objectKey: targetKey,
            // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target lacks Uint8Array.fromBase64
            pdfBytes: Buffer.from(pdfBase64, "base64"),
            invoiceNumber: issued.documentNumber,
            orderId: row.order_id,
          })
          if (archiveRes.archived && archiveRes.objectKey) {
            archivedObjectKey = archiveRes.objectKey
          } else {
            input.logger?.warn(
              "Failed to durably archive Minimax invoice PDF to S3 (leaving pdf_object_key NULL)",
              {
                outboxId: row.id,
                orderId: row.order_id,
                invoiceNumber: issued.documentNumber,
                targetKey,
                reason: archiveRes.reason ?? "unknown",
                httpStatus: archiveRes.httpStatus ?? null,
              }
            )
          }
        }

        await input.sql(
          `INSERT INTO accounting.issued_invoice (
             order_id, invoice_number, invoice_series, zoi, eor,
             minimax_invoice_id, pdf_object_key, is_test_mode
           )
           VALUES ($1, $2, $3, $4, $5, NULLIF($6, '')::bigint, $7, false)
           ON CONFLICT (invoice_number) DO UPDATE SET
             pdf_object_key = COALESCE(accounting.issued_invoice.pdf_object_key, EXCLUDED.pdf_object_key)`,
          [
            row.order_id,
            issued.documentNumber,
            series,
            issued.zoi,
            issued.eor,
            issued.externalDocumentId,
            archivedObjectKey,
          ]
        )
      }

      await input.sql(
        `UPDATE ops.accounting_outbox
         SET status = 'synced',
             invoice_number = $2,
             sync_tier = $3,
             minimax_external_id = $4,
             document_stage = 'issued',
             last_http_status = 200,
             last_attempt_at = now(),
             last_error = NULL,
             synced_at = now()
         WHERE id = $1`,
        [
          row.id,
          issued.documentNumber,
          issued.routing?.tier ?? "tier_a_direct",
          issued.externalDocumentId,
        ]
      )
      synced += 1

      // Enqueue invoice_minimax_issued with signed expiring PDF link
      try {
        const buyerEmail = row.buyer_email?.trim()
        if (buyerEmail) {
          const token = signInvoiceLinkToken(row.order_id, invoiceLinkSecret)
          const baseUrl = (
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          ).replace(/\/$/, "")
          const invoiceUrl = `${baseUrl}/api/account/orders/${encodeURIComponent(row.order_id)}/proforma?token=${encodeURIComponent(token)}`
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
      const httpStatus =
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : null
      const nextAttemptNumber = row.attempts + 1
      const nextStatus = nextAttemptNumber >= 8 ? "dead_letter" : "failed"
      const backoffMinutes = Math.min(2 ** Math.min(row.attempts, 6), 60)
      await input.sql(
        `UPDATE ops.accounting_outbox
         SET status = $2,
             attempts = attempts + 1,
             last_error = $3,
             last_http_status = $4,
             last_attempt_at = now(),
             next_attempt_at = now() + ($5::int * interval '1 minute')
         WHERE id = $1`,
        [row.id, nextStatus, msg.slice(0, 500), httpStatus, backoffMinutes]
      )
      input.logger?.warn("Minimax accounting outbox attempt failed", {
        outboxId: row.id,
        orderId: row.order_id,
        externalRef: row.external_ref ?? row.order_id,
        attempt: nextAttemptNumber,
        maxAttempts: 8,
        nextStatus,
        httpStatus,
        backoffMinutes,
        error: msg.slice(0, 300),
      })
    }
  }

  input.logger?.info("Processed Minimax accounting outbox", {
    synced,
    draftCreated,
    awaitingEor,
    failed,
    sandboxNoop: adapter.sandboxMode,
    clause: NON_VAT_INVOICE_CLAUSE,
  })

  return {
    synced,
    draftCreated,
    awaitingEor,
    failed,
    sandboxNoop: adapter.sandboxMode,
  }
}
