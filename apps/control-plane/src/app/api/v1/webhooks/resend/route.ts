import { createHmac, timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"

import { getOpsSqlExecutor } from "@/lib/ops-db"

const MAX_TIMESTAMP_SKEW_SECONDS = 5 * 60

interface ResendWebhookPayload {
  type?: string
  created_at?: string
  data?: {
    email_id?: string
    to?: string[]
    from?: string
    subject?: string
    bounce?: { message?: string }
  }
}

export function verifySvixSignature(params: {
  rawBody: string
  svixId: string | null
  svixTimestamp: string | null
  svixSignature: string | null
  secret: string
  nowSeconds?: number
}): { ok: true } | { ok: false; reason: string } {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params
  if (!svixId || !svixTimestamp || !svixSignature) {
    return { ok: false, reason: "missing_headers" }
  }

  const ts = Number(svixTimestamp)
  if (!Number.isFinite(ts)) {
    return { ok: false, reason: "invalid_timestamp" }
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (Math.abs(now - ts) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: "stale_timestamp" }
  }

  const cleanSecret = secret.startsWith("whsec_") ? secret.slice(6) : secret
  let keyBytes: Uint8Array
  try {
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node 22/24 compat
    keyBytes = Buffer.from(cleanSecret, "base64")
  } catch {
    return { ok: false, reason: "invalid_secret" }
  }
  if (keyBytes.length === 0) {
    return { ok: false, reason: "invalid_secret" }
  }

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`
  const expectedSig = createHmac("sha256", keyBytes)
    .update(signedContent)
    .digest("base64")
  const expectedBuf = Buffer.from(expectedSig)

  const candidates = svixSignature
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [version, value] = part.split(",", 2)

      return version === "v1" && value ? value : null
    })
    .filter((v): v is string => v !== null)

  for (const sig of candidates) {
    const actualBuf = Buffer.from(sig)
    if (
      actualBuf.length === expectedBuf.length &&
      timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return { ok: true }
    }
  }

  return { ok: false, reason: "signature_mismatch" }
}

const EVENT_STATUS_MAP: Record<string, string> = {
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.delivery_delayed": "delayed",
}

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  if (!secret) {
    return NextResponse.json(
      { error: "RESEND_WEBHOOK_SECRET ni nastavljen." },
      { status: 503 }
    )
  }

  const rawBody = await req.text()
  const verification = verifySvixSignature({
    rawBody,
    svixId: req.headers.get("svix-id"),
    svixTimestamp: req.headers.get("svix-timestamp"),
    svixSignature: req.headers.get("svix-signature"),
    secret,
  })

  if (!verification.ok) {
    return NextResponse.json(
      { error: "Neveljaven podpis webhooka.", reason: verification.reason },
      { status: 401 }
    )
  }

  let payload: ResendWebhookPayload
  try {
    payload = JSON.parse(rawBody) as ResendWebhookPayload
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const eventType = payload.type ?? ""
  const deliveryStatus = EVENT_STATUS_MAP[eventType]
  const emailId = payload.data?.email_id?.trim()

  if (!deliveryStatus || !emailId) {
    return NextResponse.json({ ok: true, ignored: true })
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  const nowDate = new Date()
  const nowIso = nowDate.toISOString()
  const eventAt = payload.created_at ?? nowIso
  const bounceMsg = payload.data?.bounce?.message ?? null

  if (deliveryStatus === "delivered") {
    await sql.query(
      `UPDATE ops.email_delivery_log
       SET delivery_status = 'delivered',
           delivered_at = COALESCE(delivered_at, $2::timestamptz),
           last_event_at = $2::timestamptz
       WHERE provider_message_id = $1`,
      [emailId, eventAt]
    )
  } else if (deliveryStatus === "bounced" || deliveryStatus === "complained") {
    await sql.query(
      `UPDATE ops.email_delivery_log
       SET delivery_status = $2,
           bounced_at = COALESCE(bounced_at, $3::timestamptz),
           last_event_at = $3::timestamptz,
           error = COALESCE($4, error)
       WHERE provider_message_id = $1`,
      [
        emailId,
        deliveryStatus,
        eventAt,
        bounceMsg ??
          (deliveryStatus === "complained" ? "Spam complaint" : "Bounced"),
      ]
    )
  } else {
    await sql.query(
      `UPDATE ops.email_delivery_log
       SET delivery_status = 'delayed',
           last_event_at = $2::timestamptz
       WHERE provider_message_id = $1
         AND delivery_status NOT IN ('delivered', 'bounced', 'complained')`,
      [emailId, eventAt]
    )
  }

  return NextResponse.json({ ok: true, eventType, deliveryStatus, emailId })
}
