import { timingSafeEqual } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { normalizeStoredAttachment } from "@/lib/email-attachments"
import {
  extractEmailAddress,
  normalizeReceivedOn,
} from "@/lib/email-identities"
import { getOpsSqlExecutor } from "@/lib/ops-db"

const InboundAttachmentSchema = z.object({
  filename: z.string().max(260),
  contentType: z.string().max(120).optional(),
  size: z.number().int().nonnegative().optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  bucket: z.string().max(120).optional().nullable(),
  objectKey: z.string().max(400).optional().nullable(),
  sha256: z.string().max(128).optional().nullable(),
})

const ReferencesSchema = z.union([
  z.string().max(4000),
  z.array(z.string().max(500)).max(50),
])

const InboundEmailSchema = z.object({
  messageId: z.string().trim().min(1).max(500).optional().nullable(),
  inReplyTo: z.string().trim().max(500).optional().nullable(),
  references: ReferencesSchema.optional().nullable(),
  fromEmail: z.string().trim().min(3).max(320),
  fromName: z.string().trim().max(200).optional().nullable(),
  toEmail: z.string().trim().min(3).max(320),
  subject: z.string().trim().max(500).optional().default("(brez zadeve)"),
  text: z.string().max(200_000).optional().default(""),
  html: z.string().max(400_000).optional().nullable(),
  returnPath: z.string().trim().max(500).optional().nullable(),
  autoSubmitted: z.string().trim().max(200).optional().nullable(),
  xAutoResponseSuppress: z.string().trim().max(200).optional().nullable(),
  precedence: z.string().trim().max(200).optional().nullable(),
  attachments: z.array(InboundAttachmentSchema).max(50).optional().default([]),
})

const IGNORED_PRECEDENCE = new Set(["auto_reply", "bulk", "junk", "list"])

export function getInboundIgnoreReason(params: {
  fromEmail: string
  returnPath?: string | null
  autoSubmitted?: string | null
  xAutoResponseSuppress?: string | null
  precedence?: string | null
}): string | null {
  const rp = params.returnPath?.trim()
  if (
    params.returnPath !== undefined &&
    params.returnPath !== null &&
    (!rp || rp === "<>")
  ) {
    return "null_return_path"
  }

  const normalizedFrom = extractEmailAddress(params.fromEmail)
  if (!normalizedFrom || normalizedFrom === "<>") {
    return "null_return_path"
  }

  const atIdx = normalizedFrom.lastIndexOf("@")
  if (atIdx !== -1) {
    const localPart = normalizedFrom.slice(0, atIdx)
    if (localPart === "mailer-daemon" || localPart === "postmaster") {
      return `bounce_sender:${localPart}`
    }
    const domain = normalizedFrom.slice(atIdx + 1)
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
  if (prec && IGNORED_PRECEDENCE.has(prec)) {
    return `precedence:${prec}`
  }

  return null
}

function verifyBearerSecret(
  authHeader: string | null
): "ok" | "unset" | "invalid" {
  const expected = process.env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim()
  if (!expected) return "unset"
  if (!authHeader || !authHeader.startsWith("Bearer ")) return "invalid"

  const token = authHeader.slice(7).trim()
  const a = Buffer.from(token)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return "invalid"

  return timingSafeEqual(a, b) ? "ok" : "invalid"
}

export function collectReferenceIds(
  inReplyTo: string | null | undefined,
  references: string | string[] | null | undefined
): string[] {
  const out = new Set<string>()
  const addVariants = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    const bare = trimmed.replace(/^<+/, "").replace(/>+$/, "").trim()
    if (!bare) return
    out.add(`<${bare}>`)
    out.add(bare)
  }
  const pushTokens = (value: string) => {
    const matches = value.match(/<[^>]+>/g)
    if (matches && matches.length > 0) {
      for (const m of matches) addVariants(m)
    }
    const remainder = value.replaceAll(/<[^>]+>/g, " ")
    for (const part of remainder.split(/\s+/)) {
      addVariants(part)
    }
  }

  if (inReplyTo) pushTokens(inReplyTo)
  if (Array.isArray(references)) {
    for (const r of references) {
      if (r) pushTokens(r)
    }
  } else if (typeof references === "string") {
    pushTokens(references)
  }

  return [...out]
}

export async function POST(req: NextRequest) {
  const authStatus = verifyBearerSecret(req.headers.get("authorization"))
  if (authStatus === "unset") {
    return NextResponse.json(
      { error: "INBOUND_EMAIL_WEBHOOK_SECRET ni nastavljen." },
      { status: 503 }
    )
  }
  if (authStatus !== "ok") {
    return NextResponse.json({ error: "Neveljaven žeton." }, { status: 401 })
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = InboundEmailSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki e-pošte.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const data = parsed.data
  const ignoreReason = getInboundIgnoreReason({
    fromEmail: data.fromEmail,
    returnPath: data.returnPath,
    autoSubmitted: data.autoSubmitted,
    xAutoResponseSuppress: data.xAutoResponseSuppress,
    precedence: data.precedence,
  })
  if (ignoreReason) {
    return NextResponse.json({
      ok: true,
      ignored: true,
      reason: ignoreReason,
    })
  }

  const normalizeAngleId = (raw: string | null | undefined): string | null => {
    const trimmed = raw?.trim()
    if (!trimmed) return null
    const bare = trimmed.replace(/^<+/, "").replace(/>+$/, "").trim()

    return bare ? `<${bare}>` : null
  }

  const rfcMessageId = normalizeAngleId(data.messageId)
  // Idempotency check on rfc_message_id (match both <id> and stripped id)
  if (rfcMessageId) {
    const bareMsgId = rfcMessageId.slice(1, -1)
    const existing = await sql.query<{ id: string; contact_id: string }>(
      `SELECT id, contact_id
       FROM ops.contact_thread
       WHERE rfc_message_id = ANY($1::text[])
       LIMIT 1`,
      [[rfcMessageId, bareMsgId]]
    )
    if (existing.rows.length > 0) {
      return NextResponse.json({
        ok: true,
        deduplicated: true,
        contactId: existing.rows[0]?.contact_id ?? null,
      })
    }
  }

  const fromEmail = extractEmailAddress(data.fromEmail)
  const fromName = data.fromName?.trim() || fromEmail
  const receivedOn = normalizeReceivedOn(data.toEmail)
  const inReplyTo = normalizeAngleId(data.inReplyTo)
  const subject = data.subject.trim() || "(brez zadeve)"

  const bodyText =
    data.text.trim() ||
    (data.html
      ? data.html.replaceAll(/<[^>]+>/g, " ").trim()
      : "(prazno sporočilo)")

  // Thread matching:
  // (a) In-Reply-To / References against ops.contact_thread.rfc_message_id or ops.contact_message.external_message_id
  const refIds = collectReferenceIds(inReplyTo, data.references)
  let matchedContactId: string | null = null

  if (refIds.length > 0) {
    const threadMatch = await sql.query<{ contact_id: string }>(
      `SELECT contact_id
       FROM ops.contact_thread
       WHERE rfc_message_id = ANY($1::text[])
       ORDER BY created_at DESC
       LIMIT 1`,
      [refIds]
    )
    matchedContactId = threadMatch.rows[0]?.contact_id ?? null

    if (!matchedContactId) {
      const msgMatch = await sql.query<{ id: string }>(
        `SELECT id
         FROM ops.contact_message
         WHERE external_message_id = ANY($1::text[])
         ORDER BY created_at DESC
         LIMIT 1`,
        [refIds]
      )
      matchedContactId = msgMatch.rows[0]?.id ?? null
    }
  }

  // (b) Fallback: match [#GP-([0-9a-f]{8})] in subject
  if (!matchedContactId) {
    const tagMatch = /\[#GP-([0-9a-f]{8})\]/i.exec(subject)
    if (tagMatch?.[1]) {
      const prefix = tagMatch[1].toLowerCase()
      const byTag = await sql.query<{ id: string }>(
        `SELECT id
         FROM ops.contact_message
         WHERE lower(id::text) LIKE $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [`${prefix}%`]
      )
      matchedContactId = byTag.rows[0]?.id ?? null
    }
  }

  let createdNew = false
  if (matchedContactId) {
    // Reopen resolved/archived tickets, increment unread_count, update last_message_at
    await sql.query(
      `UPDATE ops.contact_message
       SET status = CASE WHEN status IN ('resolved', 'archived') THEN 'new' ELSE status END,
           unread_count = unread_count + 1,
           last_message_at = now(),
           updated_at = now()
       WHERE id = $1::uuid`,
      [matchedContactId]
    )
  } else {
    // (c) Create a new direct_email contact_message
    const inserted = await sql.query<{ id: string }>(
      `INSERT INTO ops.contact_message (
         category, status, full_name, email, subject, message,
         source_path, received_on, external_message_id,
         last_message_at, unread_count
       ) VALUES (
         'direct_email', 'new', $1, $2, $3, $4,
         'inbound_email', $5, $6,
         now(), 1
       )
       RETURNING id`,
      [fromName, fromEmail, subject, bodyText, receivedOn, rfcMessageId]
    )
    matchedContactId = inserted.rows[0]?.id ?? null
    createdNew = true
  }

  if (!matchedContactId) {
    return NextResponse.json(
      { error: "Napaka pri ustvarjanju sporočila." },
      { status: 500 }
    )
  }

  const normalizedAttachments = data.attachments
    .map((att) => normalizeStoredAttachment(att as Record<string, unknown>))
    .filter((att): att is NonNullable<typeof att> => att !== null)

  await sql.query(
    `INSERT INTO ops.contact_thread (
       contact_id, direction, from_email, to_email, subject,
       body_text, body_html, rfc_message_id, in_reply_to,
       attachments
     ) VALUES (
       $1::uuid, 'inbound', $2, $3, $4,
       $5, $6, $7, $8,
       $9::jsonb
     )
     ON CONFLICT (rfc_message_id) WHERE rfc_message_id IS NOT NULL DO NOTHING`,
    [
      matchedContactId,
      fromEmail,
      receivedOn,
      subject,
      bodyText,
      data.html ?? null,
      rfcMessageId,
      inReplyTo,
      JSON.stringify(normalizedAttachments),
    ]
  )

  return NextResponse.json(
    {
      ok: true,
      contactId: matchedContactId,
      createdNew,
      receivedOn,
    },
    { status: createdNew ? 201 : 200 }
  )
}
