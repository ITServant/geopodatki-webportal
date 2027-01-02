import { createHash } from "node:crypto"

import nodemailer from "nodemailer"

import {
  recordEmailSuppression,
  resolveResendSenderAddress,
  type EmailAttachment,
  type EmailSendJobPayload,
  type MinimalPgQueryClient,
} from "./enqueue.js"
import { renderEmailTemplate } from "./templates.js"

export type { EmailTemplatePayload } from "./templates.js"
export {
  ECO_VIVO_BENEFICIARY,
  ECO_VIVO_SEPA_BIC,
  ECO_VIVO_SEPA_IBAN,
  buildEpcQrPayload,
  buildEpcQrPng,
  type EpcQrInput,
  type EpcQrResult,
} from "./epc-qr.js"
export { EPC_QR_CID, attachSepaProformaArtifacts } from "./sepa-artifacts.js"
export {
  buildInvoicePdf,
  buildProformaPdf,
  lookupSkuLabelSl,
  proformaNumberFromReference,
  type BillingDocumentInput,
  type BillingDocumentLineItem,
} from "./proforma-pdf.js"
export {
  formatLjubljanaDateSl,
  formatParcelCountSI,
  formatShortOrderId,
  formatVpogledCountSI,
  signInvoiceLinkToken,
  verifyInvoiceLinkToken,
  vpogledPluralSl,
} from "./templates.js"

export type {
  EmailAttachment,
  EmailSendJobPayload,
  MinimalPgQueryClient,
} from "./enqueue.js"
export {
  clearEmailSuppressionForReason,
  enqueueEmailJob,
  isEmailSuppressed,
  recordEmailSuppression,
  resolveResendSenderAddress,
} from "./enqueue.js"
export {
  UNSUBSCRIBE_REASON_GZ1C,
  UNSUBSCRIBE_SCOPE_GZ1C,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
  type UnsubscribeScope,
  type UnsubscribeTokenPayload,
} from "./unsubscribe.js"

export interface SmtpSendResult {
  sent: boolean
  mode: "resend" | "smtp" | "noop_unconfigured" | "deduped"
  messageId?: string
  statusCode?: number
  retryable?: boolean
  retryAfterSeconds?: number
  deadLetter?: boolean
  suppressed?: boolean
  error?: string
}

export interface SendTransactionalEmailOptions {
  jobId?: string | number
  db?: MinimalPgQueryClient | null
  fetchFn?: typeof fetch
  /**
   * Idempotency key mirrored onto `ops.email_delivery_log(dedupe_key PK)`.
   * When a delivery for this key was already recorded, the send is skipped
   * (`mode: "deduped"`) so queue retries never double-email (blueprint §1.1).
   */
  dedupeKey?: string | null
}

const RESEND_ENDPOINT = "https://api.resend.com/emails"

function emailAttachmentsMetadata(job: EmailSendJobPayload): string {
  return JSON.stringify(
    (job.attachments ?? []).map((a: EmailAttachment) => ({
      filename: a.filename,
      contentType: a.contentType ?? "application/octet-stream",
    }))
  )
}

/** Normalizes attachment payloads for nodemailer (`string | Buffer`). */
function toMailerContent(content: EmailAttachment["content"]): string | Buffer {
  if (typeof content === "string") return content
  if (content instanceof Uint8Array) return Buffer.from(content)

  return Buffer.from(new Uint8Array(content))
}

/** Base64 variant used for the Resend JSON body. */
function toBase64Content(content: EmailAttachment["content"]): string {
  if (typeof content === "string") return content
  const bytes = new Uint8Array(content)

  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node < 24 lib target
  return Buffer.from(bytes).toString("base64")
}

/** Looks up a previously recorded delivery; skips the send when one exists. */
async function findRecordedDelivery(
  options: SendTransactionalEmailOptions | undefined
): Promise<null | { messageId?: string }> {
  const dedupeKey = options?.dedupeKey?.trim() || null
  if (!dedupeKey || !options?.db) return null
  try {
    const res = await options.db.query(
      `SELECT provider_message_id
       FROM ops.email_delivery_log
       WHERE dedupe_key = $1
       LIMIT 1`,
      [dedupeKey]
    )
    if (res.rows.length === 0) return null
    const row = res.rows[0] as
      | undefined
      | { provider_message_id?: string | null }

    return { messageId: row?.provider_message_id ?? undefined }
  } catch {
    return null
  }
}

/** Post-delivery attestation + attachment metadata (blueprint §1.1, B3). */
async function recordEmailDelivery(
  options: SendTransactionalEmailOptions | undefined,
  job: EmailSendJobPayload,
  meta: {
    fromEmail: string
    subject: string
    messageId: string | undefined
    deliveryStatus: "sent" | "failed"
    error?: string
  }
): Promise<void> {
  const dedupeKey = options?.dedupeKey?.trim() || null
  if (!dedupeKey || !options?.db) return
  try {
    await options.db.query(
      `INSERT INTO ops.email_delivery_log (
         dedupe_key, dedupe_scope, to_email, from_email, subject, template,
         provider_message_id, delivery_status, attachments, error
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        dedupeKey,
        `email:${job.templatePayload.template}`,
        job.to,
        meta.fromEmail,
        meta.subject,
        job.templatePayload.template,
        meta.messageId ?? null,
        meta.deliveryStatus,
        emailAttachmentsMetadata(job),
        meta.error ?? null,
      ]
    )
  } catch {
    // Non-fatal: the provider has already confirmed delivery
  }
}

export async function sendTransactionalEmail(
  job: EmailSendJobPayload,
  options?: SendTransactionalEmailOptions
): Promise<SmtpSendResult> {
  const rendered = renderEmailTemplate(job.templatePayload)

  // Idempotency (blueprint §1.1 / D13): if this dedupe key was already
  // delivered, never email again — queue retries become no-ops.
  const deduped = await findRecordedDelivery(options)
  if (deduped) {
    return {
      sent: true,
      mode: "deduped",
      messageId: deduped.messageId,
      statusCode: 200,
    }
  }

  const resendKey = process.env.RESEND_API_KEY?.trim()
  const from = resolveResendSenderAddress()

  if (resendKey) {
    const idempotencyKey = options?.jobId
      ? `job-${String(options.jobId)}`
      : createHash("sha256")
          .update(
            `${job.to}:${job.templatePayload.template}:${rendered.subject}`
          )
          .digest("hex")
          .slice(0, 32)
    const fetchImpl = options?.fetchFn ?? fetch

    try {
      const res = await fetchImpl(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          from,
          to: [job.to],
          ...(job.replyTo ? { reply_to: job.replyTo } : undefined),
          ...(job.headers && Object.keys(job.headers).length > 0
            ? { headers: job.headers }
            : undefined),
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          ...(job.attachments && job.attachments.length > 0
            ? {
                attachments: job.attachments.map((a) => ({
                  filename: a.filename,
                  content: toBase64Content(a.content),
                  ...(a.contentType
                    ? { content_type: a.contentType }
                    : undefined),
                  ...(a.cid ? { content_id: a.cid } : undefined),
                })),
              }
            : undefined),
        }),
      })

      if (res.ok) {
        let data: { id?: string } = {}
        try {
          data = (await res.json()) as { id?: string }
        } catch {
          data = {}
        }
        await recordEmailDelivery(options, job, {
          fromEmail: from,
          subject: rendered.subject,
          messageId: data.id,
          deliveryStatus: "sent",
        })

        return {
          sent: true,
          mode: "resend",
          statusCode: res.status,
          messageId: data.id,
        }
      }

      let errText = ""
      try {
        errText = await res.text()
      } catch {
        errText = ""
      }
      if (res.status === 429) {
        const rawRetry = res.headers.get("retry-after")
        const parsedRetry = rawRetry ? Number(rawRetry) : NaN
        const retryAfterSeconds =
          Number.isFinite(parsedRetry) && parsedRetry > 0
            ? Math.ceil(parsedRetry)
            : 60

        return {
          sent: false,
          mode: "resend",
          statusCode: 429,
          retryable: true,
          retryAfterSeconds,
          error: `Resend 429 rate limited (${errText.slice(0, 120)})`,
        }
      }

      if (res.status === 401 || res.status === 403) {
        return {
          sent: false,
          mode: "resend",
          statusCode: res.status,
          retryable: true,
          deadLetter: false,
          suppressed: false,
          error: `Resend ${String(res.status)} config/auth error: ${errText.slice(0, 300)}`,
        }
      }

      if (res.status >= 400 && res.status < 500) {
        await recordEmailSuppression(
          options?.db,
          job.to,
          `resend_http_${String(res.status)}:${errText.slice(0, 180)}`,
          "resend_4xx",
          options?.jobId ? String(options.jobId) : null
        )
        await recordEmailDelivery(options, job, {
          fromEmail: from,
          subject: rendered.subject,
          messageId: undefined,
          deliveryStatus: "failed",
          error: `Resend 4xx permanent failure (${String(res.status)}): ${errText.slice(0, 300)}`,
        })

        return {
          sent: false,
          mode: "resend",
          statusCode: res.status,
          retryable: false,
          deadLetter: true,
          suppressed: true,
          error: `Resend 4xx permanent failure (${String(res.status)}): ${errText.slice(0, 300)}`,
        }
      }

      return {
        sent: false,
        mode: "resend",
        statusCode: res.status,
        retryable: true,
        error: `Resend 5xx error (${String(res.status)}): ${errText.slice(0, 300)}`,
      }
    } catch (err) {
      return {
        sent: false,
        mode: "resend",
        retryable: true,
        error: err instanceof Error ? err.message : "Resend network error",
      }
    }
  }

  const host = process.env.SMTP_HOST?.trim()
  if (!host) {
    console.info(
      JSON.stringify({
        event: "email.send.noop_unconfigured",
        to: job.to,
        template: job.templatePayload.template,
        subject: rendered.subject,
      })
    )

    return { sent: false, mode: "noop_unconfigured" }
  }

  const port = Number(process.env.SMTP_PORT ?? 587)
  const secure = process.env.SMTP_SECURE === "true" || port === 465
  const user = process.env.SMTP_USER?.trim()
  const pass = process.env.SMTP_PASS?.trim()

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && pass && { auth: { user, pass } }),
  })

  const info = await transporter.sendMail({
    from,
    to: job.to,
    ...(job.replyTo && { replyTo: job.replyTo }),
    ...(job.headers && Object.keys(job.headers).length > 0
      ? { headers: job.headers }
      : undefined),
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    ...(job.attachments && job.attachments.length > 0
      ? {
          attachments: job.attachments.map((a) => ({
            filename: a.filename,
            content: toMailerContent(a.content),
            ...(a.contentType ? { contentType: a.contentType } : undefined),
            ...(a.cid ? { cid: a.cid } : undefined),
          })),
        }
      : undefined),
  })
  await recordEmailDelivery(options, job, {
    fromEmail: from,
    subject: rendered.subject,
    messageId: info.messageId,
    deliveryStatus: "sent",
  })

  return {
    sent: true,
    mode: "smtp",
    messageId: info.messageId,
  }
}
