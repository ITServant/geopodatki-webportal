import nodemailer from "nodemailer"

import type { EmailSendJobPayload } from "./enqueue.js"
import { renderEmailTemplate } from "./templates.js"

export type { EmailSendJobPayload, MinimalPgQueryClient } from "./enqueue.js"
export { enqueueEmailJob } from "./enqueue.js"

export interface SmtpSendResult {
  sent: boolean
  mode: "smtp" | "noop_unconfigured"
  messageId?: string
}

export async function sendTransactionalEmail(
  job: EmailSendJobPayload
): Promise<SmtpSendResult> {
  const host = process.env.SMTP_HOST?.trim()
  const rendered = renderEmailTemplate(job.templatePayload)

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
  const from = process.env.SMTP_FROM?.trim() || "podpora@geopodatki.si"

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
