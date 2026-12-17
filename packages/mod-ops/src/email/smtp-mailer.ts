import { createHash } from "node:crypto"

import nodemailer from "nodemailer"

import {
  recordEmailSuppression,
  resolveResendSenderAddress,
  type EmailSendJobPayload,
  type MinimalPgQueryClient,
} from "./enqueue.js"
import { renderEmailTemplate } from "./templates.js"

export type { EmailSendJobPayload, MinimalPgQueryClient } from "./enqueue.js"
export {
  enqueueEmailJob,
  isEmailSuppressed,
  recordEmailSuppression,
  resolveResendSenderAddress,
} from "./enqueue.js"

export interface SmtpSendResult {
  sent: boolean
  mode: "resend" | "smtp" | "noop_unconfigured"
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
}

const RESEND_ENDPOINT = "https://api.resend.com/emails"

export async function sendTransactionalEmail(
  job: EmailSendJobPayload,
  options?: SendTransactionalEmailOptions
): Promise<SmtpSendResult> {
  const rendered = renderEmailTemplate(job.templatePayload)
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
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        }),
      })

      if (res.ok) {
        let data: { id?: string } = {}
        try {
          data = (await res.json()) as { id?: string }
        } catch {
          data = {}
        }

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
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  })

  return {
    sent: true,
    mode: "smtp",
    messageId: info.messageId,
  }
}
