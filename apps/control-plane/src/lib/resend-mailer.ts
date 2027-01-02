import { randomUUID } from "node:crypto"

import { resolveResendSenderAddress } from "@itservant/mod-ops"

import type { StoredEmailAttachment } from "@/lib/email-attachments"
import {
  DEFAULT_SIGNATURE_PRESET,
  resolveSenderIdentity,
  type MailboxAlias,
  type SenderIdentity,
  type SignaturePreset,
} from "@/lib/email-identities"
import type { getOpsSqlExecutor } from "@/lib/ops-db"
import type { ResendAttachmentPayload } from "@/lib/s3-attachments"

type SqlExecutor = NonNullable<ReturnType<typeof getOpsSqlExecutor>>

export const EMAIL_LOGO_URL = "https://geopodatki.si/images/geopodatki-logo.png"

const EMAIL_PALETTE = {
  primary: "#C8431A",
  paper: "#FAFAF9",
  card: "#FFFFFF",
  ink: "#0F172A",
  muted: "#5A6570",
  line: "#E5DEDA",
} as const

export interface DirectEmailResult {
  sent: boolean
  mode: "resend" | "skipped_no_key" | "error"
  messageId: string | null
  error: string | null
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function renderSignatureHtml(
  identity: SenderIdentity,
  signature: SignaturePreset
): string {
  if (signature === "none") return ""

  const departmentLine = identity.hoursNote
    ? `${escapeHtml(identity.departmentSubtitle)} &middot; ${escapeHtml(identity.hoursNote)}`
    : escapeHtml(identity.departmentSubtitle)

  const nameLine =
    signature === "andrej"
      ? `<div style="font-size:15px;font-weight:700;color:${EMAIL_PALETTE.ink};margin-top:2px;">Andrej Sluga</div>`
      : `<div style="font-size:15px;font-weight:700;color:${EMAIL_PALETTE.ink};margin-top:2px;">Ekipa Geopodatki.si</div>`

  const roleLine =
    signature === "andrej"
      ? `<div style="font-size:13px;color:${EMAIL_PALETTE.muted};margin-top:2px;">Geopodatki.si &middot; ${departmentLine}</div>`
      : `<div style="font-size:13px;color:${EMAIL_PALETTE.muted};margin-top:2px;">${departmentLine}</div>`

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-top:1px solid ${EMAIL_PALETTE.line};border-collapse:collapse;">
    <tr>
      <td style="padding-top:18px;font-size:14px;line-height:1.55;color:${EMAIL_PALETTE.ink};">
        <div style="color:${EMAIL_PALETTE.muted};">Lep pozdrav,</div>
        ${nameLine}
        ${roleLine}
        <div style="font-size:13px;color:${EMAIL_PALETTE.muted};margin-top:4px;">
          <a href="mailto:${escapeHtml(identity.email)}" style="color:${EMAIL_PALETTE.primary};text-decoration:none;">${escapeHtml(identity.email)}</a>
          &nbsp;&middot;&nbsp;
          <a href="https://geopodatki.si" style="color:${EMAIL_PALETTE.muted};text-decoration:none;">geopodatki.si</a>
        </div>
      </td>
    </tr>
  </table>`
}

export function renderDirectEmailText(params: {
  bodyText: string
  fromEmail?: MailboxAlias | string | null
  signature?: SignaturePreset
}): string {
  const identity = resolveSenderIdentity(params.fromEmail)
  const signature = params.signature ?? DEFAULT_SIGNATURE_PRESET
  const cleanBody = params.bodyText.trim()

  const parts: string[] = [cleanBody]

  if (signature !== "none") {
    const deptLine = identity.hoursNote
      ? `${identity.departmentSubtitle} · ${identity.hoursNote}`
      : identity.departmentSubtitle
    const sigLines =
      signature === "andrej"
        ? [
            "Lep pozdrav,",
            "Andrej Sluga",
            `Geopodatki.si · ${deptLine}`,
            `${identity.email} · https://geopodatki.si`,
          ]
        : [
            "Lep pozdrav,",
            "Ekipa Geopodatki.si",
            deptLine,
            `${identity.email} · https://geopodatki.si`,
          ]
    parts.push(sigLines.join("\n"))
  }

  parts.push(
    [
      "--",
      "Geopodatki.si · Upravljavec: ECO-VIVO d.o.o.",
      "https://geopodatki.si | Moj račun: https://geopodatki.si/racun | Zasebnost: https://geopodatki.si/pravno/zasebnost",
    ].join("\n")
  )

  return parts.join("\n\n")
}

export function renderDirectEmailHtml(params: {
  subject: string
  bodyText: string
  fromEmail?: MailboxAlias | string | null
  signature?: SignaturePreset
  ctaLabel?: string
  ctaUrl?: string
}): string {
  const identity = resolveSenderIdentity(params.fromEmail)
  const signature = params.signature ?? DEFAULT_SIGNATURE_PRESET
  const safeSubject = escapeHtml(params.subject)
  const paragraphs = params.bodyText
    .replaceAll("\r\n", "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${EMAIL_PALETTE.ink};">${escapeHtml(p).replaceAll("\n", "<br>")}</p>`
    )
    .join("")

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<p style="margin:22px 0 8px;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background-color:${EMAIL_PALETTE.primary};color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px;font-size:14px;line-height:1;">${escapeHtml(params.ctaLabel)}</a></p>`
      : ""

  const signatureHtml = renderSignatureHtml(identity, signature)

  return `<!DOCTYPE html>
<html lang="sl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:0;background-color:${EMAIL_PALETTE.paper};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${EMAIL_PALETTE.ink};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${EMAIL_PALETTE.paper};border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:24px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;background-color:${EMAIL_PALETTE.card};border:1px solid ${EMAIL_PALETTE.line};border-radius:12px;overflow:hidden;">
          <tr>
            <td style="height:4px;line-height:4px;font-size:0;background-color:${EMAIL_PALETTE.primary};">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:20px 28px;border-bottom:1px solid ${EMAIL_PALETTE.line};background-color:${EMAIL_PALETTE.card};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle">
                    <a href="https://geopodatki.si" style="text-decoration:none;display:inline-block;">
                      <img src="${EMAIL_LOGO_URL}" alt="Geopodatki.si" width="156" height="30" style="display:block;border:0;width:156px;height:30px;max-width:100%;">
                    </a>
                  </td>
                  <td align="right" valign="middle" style="font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${EMAIL_PALETTE.muted};white-space:nowrap;">
                    ${escapeHtml(identity.departmentLabel)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;background-color:${EMAIL_PALETTE.card};">
              ${paragraphs}
              ${ctaHtml}
              ${signatureHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid ${EMAIL_PALETTE.line};background-color:${EMAIL_PALETTE.paper};font-size:12px;line-height:1.6;color:${EMAIL_PALETTE.muted};">
              <div style="margin:0 0 4px;">Geopodatki.si &middot; Upravljavec: ECO-VIVO d.o.o.</div>
              <div>
                <a href="https://geopodatki.si" style="color:${EMAIL_PALETTE.muted};text-decoration:underline;">geopodatki.si</a>
                &nbsp;&middot;&nbsp;
                <a href="https://geopodatki.si/racun" style="color:${EMAIL_PALETTE.muted};text-decoration:underline;">Moj račun</a>
                &nbsp;&middot;&nbsp;
                <a href="https://geopodatki.si/pravno/zasebnost" style="color:${EMAIL_PALETTE.muted};text-decoration:underline;">Zasebnost</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendAndLogDirectEmail(
  sql: SqlExecutor,
  params: {
    to: string
    subject: string
    text: string
    html: string
    template: string
    dedupeScope: string
    fromOverride?: string
    replyTo?: string
    headers?: Record<string, string>
    attachments?: ResendAttachmentPayload[]
    attachmentMetadata?: StoredEmailAttachment[]
  }
): Promise<DirectEmailResult> {
  const from = params.fromOverride ?? resolveResendSenderAddress()
  const resendKey = process.env.RESEND_API_KEY?.trim()
  const dedupeKey = `${params.dedupeScope}:${randomUUID()}`

  let result: DirectEmailResult
  if (!resendKey) {
    result = {
      sent: false,
      mode: "skipped_no_key",
      messageId: null,
      error: "RESEND_API_KEY ni nastavljen.",
    }
  } else {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          ...(params.replyTo ? { reply_to: params.replyTo } : undefined),
          ...(params.headers && Object.keys(params.headers).length > 0
            ? { headers: params.headers }
            : undefined),
          ...(params.attachments && params.attachments.length > 0
            ? { attachments: params.attachments }
            : undefined),
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
      })

      if (res.ok) {
        let messageId: string | null = null
        try {
          const data = (await res.json()) as { id?: string }
          messageId = typeof data.id === "string" ? data.id : null
        } catch {
          messageId = null
        }
        result = { sent: true, mode: "resend", messageId, error: null }
      } else {
        let errText = ""
        try {
          errText = await res.text()
        } catch {
          errText = ""
        }
        result = {
          sent: false,
          mode: "error",
          messageId: null,
          error: `Resend HTTP ${String(res.status)}: ${errText.slice(0, 240)}`,
        }
      }
    } catch (err) {
      result = {
        sent: false,
        mode: "error",
        messageId: null,
        error:
          err instanceof Error ? err.message : "Neznana napaka pri pošiljanju.",
      }
    }
  }

  const deliveryStatus = result.sent ? "sent" : "failed"

  const storedAttachments = params.attachmentMetadata ?? []

  try {
    await sql.query(
      `INSERT INTO ops.email_delivery_log (
         dedupe_key, to_email, from_email, subject, template,
         provider_message_id, delivery_status, sent_at, error, attachments, dedupe_scope
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, $10::jsonb, $9)`,
      [
        dedupeKey,
        params.to,
        from,
        params.subject,
        params.template,
        result.messageId,
        deliveryStatus,
        result.error,
        params.dedupeScope,
        JSON.stringify(storedAttachments),
      ]
    )
  } catch (err) {
    console.error("[control-plane/email] failed to log email_delivery_log", err)
  }

  return result
}
