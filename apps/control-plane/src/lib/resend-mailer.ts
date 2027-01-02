import { randomUUID } from "node:crypto"

import { resolveResendSenderAddress } from "@itservant/mod-ops"

import type { getOpsSqlExecutor } from "@/lib/ops-db"

type SqlExecutor = NonNullable<ReturnType<typeof getOpsSqlExecutor>>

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

export function renderDirectEmailHtml(params: {
  subject: string
  bodyText: string
  ctaLabel?: string
  ctaUrl?: string
}): string {
  const safeSubject = escapeHtml(params.subject)
  const paragraphs = params.bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1F2933;">${escapeHtml(p).replaceAll("\n", "<br/>")}</p>`
    )
    .join("")

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<p style="margin:22px 0 6px;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#B4532A;color:#FFFFFF;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px;font-size:14px;">${escapeHtml(params.ctaLabel)}</a></p>`
      : ""

  return `<!DOCTYPE html>
<html lang="sl">
<head><meta charset="utf-8"/><title>${safeSubject}</title></head>
<body style="margin:0;padding:24px;background:#F7F5F2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E6E1DA;border-radius:12px;overflow:hidden;">
    <div style="padding:18px 24px;border-bottom:1px solid #E6E1DA;background:#FCFAF7;">
      <span style="font-size:16px;font-weight:700;color:#1F2933;">Geopodatki.si</span>
    </div>
    <div style="padding:24px;">
      ${paragraphs}
      ${ctaHtml}
    </div>
    <div style="padding:14px 24px;border-top:1px solid #E6E1DA;background:#FCFAF7;font-size:12px;color:#6B7280;">
      Ekipa Geopodatki.si &middot; podpora@geopodatki.si
    </div>
  </div>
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

  try {
    await sql.query(
      `INSERT INTO ops.email_delivery_log (
         dedupe_key, to_email, from_email, subject, template,
         provider_message_id, delivery_status, sent_at, error, attachments, dedupe_scope
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, '[]'::jsonb, $9)`,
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
      ]
    )
  } catch (err) {
    console.error("[control-plane/email] failed to log email_delivery_log", err)
  }

  return result
}
