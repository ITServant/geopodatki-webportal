import PostalMime from "postal-mime"

export interface Env {
  ADMIN_INGEST_URL: string
  INBOUND_EMAIL_WEBHOOK_SECRET?: string
  BACKUP_FORWARD_TO?: string
}

interface ForwardableEmailMessage {
  readonly from: string
  readonly to: string
  readonly raw: ReadableStream<Uint8Array>
  readonly headers: Headers
  forward: (rcptTo: string, headers?: Headers) => Promise<void>
}

interface ExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void
}

async function readStreamToArrayBuffer(
  stream: ReadableStream<Uint8Array>
): Promise<ArrayBuffer> {
  const response = new Response(stream)

  return response.arrayBuffer()
}

function getHeader(
  headers: { key: string; value: string }[],
  name: string
): string | null {
  const lower = name.toLowerCase()
  const found = headers.find((h) => h.key.toLowerCase() === lower)

  return found?.value?.trim() || null
}

async function forwardToAdminWebhook(
  message: ForwardableEmailMessage,
  env: Env
): Promise<void> {
  const secret = env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim()
  const url = env.ADMIN_INGEST_URL?.trim()
  if (!secret || !url) {
    console.warn(
      "[email-router] Missing INBOUND_EMAIL_WEBHOOK_SECRET or ADMIN_INGEST_URL; skipping webhook"
    )

    return
  }

  try {
    const rawBuffer = await readStreamToArrayBuffer(message.raw)
    const parsed = await PostalMime.parse(rawBuffer)

    const messageId =
      parsed.messageId?.trim() ||
      getHeader(parsed.headers, "message-id") ||
      message.headers.get("message-id") ||
      null
    const inReplyTo =
      parsed.inReplyTo?.trim() ||
      getHeader(parsed.headers, "in-reply-to") ||
      message.headers.get("in-reply-to") ||
      null
    const references =
      parsed.references?.trim() ||
      getHeader(parsed.headers, "references") ||
      message.headers.get("references") ||
      null

    const attachments = (parsed.attachments ?? []).map((att) => ({
      filename: att.filename || "priloga",
      contentType: att.mimeType || "application/octet-stream",
      size:
        typeof att.content === "string"
          ? att.content.length
          : att.content?.byteLength,
    }))

    const payload = {
      messageId,
      inReplyTo,
      references,
      fromEmail: parsed.from?.address || message.from,
      fromName: parsed.from?.name || null,
      toEmail: message.to,
      subject: parsed.subject || "(brez zadeve)",
      text: parsed.text || "",
      html: parsed.html || null,
      attachments,
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })

    if (!res.ok) {
      console.error(`[email-router] Ingest webhook returned HTTP ${res.status}`)
    }
  } catch (err) {
    console.error("[email-router] Failed to ingest email into admin", err)
  }
}

const worker = {
  async email(
    message: ForwardableEmailMessage,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    // Run webhook ingestion in waitUntil so a webhook hiccup never blocks backup forwarding
    ctx.waitUntil(forwardToAdminWebhook(message, env))

    const backupTo = env.BACKUP_FORWARD_TO?.trim()
    if (backupTo) {
      await message.forward(backupTo)
    }
  },
}

export default worker
