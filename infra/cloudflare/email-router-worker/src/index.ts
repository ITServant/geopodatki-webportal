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

function extractBareEmail(raw: string | null | undefined): string {
  if (!raw) return ""
  const match = /<([^>]+)>/.exec(raw)

  return (match?.[1] ?? raw).trim().toLowerCase()
}

function getSkipReason(params: {
  messageFrom: string
  fromEmail: string
  returnPath: string | null
  autoSubmitted: string | null
  xAutoResponseSuppress: string | null
  precedence: string | null
}): string | null {
  const envelopeFrom = params.messageFrom.trim()
  const rp = params.returnPath?.trim() ?? ""
  if (!envelopeFrom || envelopeFrom === "<>" || rp === "<>") {
    return "null_return_path"
  }

  const addr = extractBareEmail(params.fromEmail || envelopeFrom)
  const atIdx = addr.lastIndexOf("@")
  if (atIdx !== -1) {
    const localPart = addr.slice(0, atIdx)
    if (localPart === "mailer-daemon" || localPart === "postmaster") {
      return `bounce_sender:${localPart}`
    }
    const domain = addr.slice(atIdx + 1)
    if (domain === "geopodatki.si") {
      return "internal_self_sender"
    }
  }

  const autoSub = params.autoSubmitted?.trim().toLowerCase()
  if (autoSub && autoSub !== "no") {
    return `auto_submitted:${autoSub}`
  }

  if (params.xAutoResponseSuppress?.trim()) {
    return "x_auto_response_suppress"
  }

  const prec = params.precedence?.trim().toLowerCase()
  if (prec && ["auto_reply", "bulk", "junk", "list"].includes(prec)) {
    return `precedence:${prec}`
  }

  return null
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
    const autoSubmitted =
      getHeader(parsed.headers, "auto-submitted") ||
      message.headers.get("auto-submitted") ||
      null
    const xAutoResponseSuppress =
      getHeader(parsed.headers, "x-auto-response-suppress") ||
      message.headers.get("x-auto-response-suppress") ||
      null
    const precedence =
      getHeader(parsed.headers, "precedence") ||
      message.headers.get("precedence") ||
      null
    const returnPath =
      getHeader(parsed.headers, "return-path") ||
      message.headers.get("return-path") ||
      message.from ||
      null

    const fromEmail = parsed.from?.address || message.from
    const skipReason = getSkipReason({
      messageFrom: message.from,
      fromEmail,
      returnPath,
      autoSubmitted,
      xAutoResponseSuppress,
      precedence,
    })

    if (skipReason) {
      console.info(
        JSON.stringify({
          event: "email_router.ingest.skipped",
          reason: skipReason,
          to: message.to,
        })
      )

      return
    }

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
      fromEmail,
      fromName: parsed.from?.name || null,
      toEmail: message.to,
      subject: parsed.subject || "(brez zadeve)",
      text: parsed.text || "",
      html: parsed.html || null,
      returnPath,
      autoSubmitted,
      xAutoResponseSuppress,
      precedence,
      attachments,
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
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
    // Always forward backup mail FIRST so delivery is guaranteed and never double-buffers with PostalMime
    const backupTo = env.BACKUP_FORWARD_TO?.trim()
    if (backupTo) {
      await message.forward(backupTo)
    }

    ctx.waitUntil(forwardToAdminWebhook(message, env))
  },
}

export default worker
