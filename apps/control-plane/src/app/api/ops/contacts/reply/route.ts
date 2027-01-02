import { randomUUID } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  DEFAULT_MAILBOX_ALIAS,
  MAILBOX_ALIASES,
  SIGNATURE_PRESETS,
  ensureTicketTag,
  resolveSenderIdentity,
} from "@/lib/email-identities"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  renderDirectEmailHtml,
  renderDirectEmailText,
  sendAndLogDirectEmail,
} from "@/lib/resend-mailer"
import { prepareOutboundAttachments } from "@/lib/s3-attachments"
import { formatDateTimeSl } from "@/lib/sl-formatters"

const OutboundAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(260),
  contentType: z.string().trim().max(120).optional().nullable(),
  contentBase64: z.string().min(1).max(16_000_000),
})

const ContactReplySchema = z.object({
  contactId: z.string().uuid(),
  fromEmail: z.enum(MAILBOX_ALIASES).optional(),
  signature: z.enum(SIGNATURE_PRESETS).default("team"),
  subject: z.string().trim().min(1).max(240),
  body: z.string().trim().min(1).max(8000),
  nextStatus: z
    .enum(["resolved", "in_progress"])
    .optional()
    .default("resolved"),
  attachments: z.array(OutboundAttachmentSchema).max(10).optional(),
})

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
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

  const parsed = ContactReplySchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki odgovora.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const { contactId, subject, body, nextStatus, signature } = parsed.data
  const actor = auth.actor ?? "operator"

  const contactRes = await sql.query<{
    id: string
    email: string
    full_name: string
    internal_notes: string | null
    status: string
    received_on?: string | null
    external_message_id?: string | null
  }>(
    `SELECT id, email, full_name, internal_notes, status, received_on, external_message_id
     FROM ops.contact_message
     WHERE id = $1
     LIMIT 1`,
    [contactId]
  )

  const contact = contactRes.rows[0]
  if (!contact) {
    return NextResponse.json(
      { error: "Sporočilo ne obstaja." },
      { status: 404 }
    )
  }

  const senderIdentity = resolveSenderIdentity(
    parsed.data.fromEmail ?? contact.received_on ?? DEFAULT_MAILBOX_ALIAS
  )
  const taggedSubject = ensureTicketTag(subject, contactId)
  const rfcMessageId = `<gp-${randomUUID()}@geopodatki.si>`

  // Look up latest inbound RFC Message-ID for clean email threading (best-effort)
  let inReplyTo: string | null = contact.external_message_id ?? null
  try {
    const latestInbound = await sql.query<{ rfc_message_id: string | null }>(
      `SELECT rfc_message_id
       FROM ops.contact_thread
       WHERE contact_id = $1
         AND direction = 'inbound'
         AND rfc_message_id IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [contactId]
    )
    if (latestInbound.rows[0]?.rfc_message_id) {
      inReplyTo = latestInbound.rows[0].rfc_message_id
    }
  } catch {
    // Non-fatal in case ops.contact_thread is not present yet
  }

  const headers: Record<string, string> = {
    "Message-ID": rfcMessageId,
    ...(inReplyTo
      ? { "In-Reply-To": inReplyTo, References: inReplyTo }
      : undefined),
  }

  const html = renderDirectEmailHtml({
    subject: taggedSubject,
    bodyText: body,
    fromEmail: senderIdentity.email,
    signature,
  })
  const text = renderDirectEmailText({
    bodyText: body,
    fromEmail: senderIdentity.email,
    signature,
  })

  const preparedAttachments = await prepareOutboundAttachments(
    parsed.data.attachments
  )
  if (!preparedAttachments.ok) {
    return NextResponse.json(
      { error: preparedAttachments.error },
      { status: 400 }
    )
  }

  const emailResult = await sendAndLogDirectEmail(sql, {
    to: contact.email,
    subject: taggedSubject,
    text,
    html,
    template: "contact_direct_reply",
    dedupeScope: `contact_reply:${contactId}`,
    fromOverride: senderIdentity.formatted,
    replyTo: senderIdentity.email,
    headers,
    attachments: preparedAttachments.resendAttachments,
    attachmentMetadata: preparedAttachments.metadata,
  })

  if (!emailResult.sent) {
    if (emailResult.mode === "error") {
      return NextResponse.json(
        {
          error: emailResult.error ?? "Pošiljanje e-pošte ni uspelo.",
          emailResult,
        },
        { status: 502 }
      )
    }

    return NextResponse.json(
      {
        error:
          "RESEND_API_KEY ni nastavljen — odgovora ni bilo mogoče poslati po e-pošti. Sporočilo ostaja nerešeno.",
        emailResult,
      },
      { status: 503 }
    )
  }

  const now = new Date()
  const ts = formatDateTimeSl(now)
  const preview = body.length > 260 ? `${body.slice(0, 260)}...` : body
  const noteEntry = `[${ts}] Odgovor (${actor} prek ${senderIdentity.email}, poslano) — Zadeva: ${taggedSubject}\n${preview}`
  const updatedNotes = contact.internal_notes
    ? `${contact.internal_notes}\n\n${noteEntry}`
    : noteEntry

  // Update status using explicit parameterized value while keeping backward-compat
  const updated = await sql.query(
    `UPDATE ops.contact_message
     SET status = '${nextStatus === "in_progress" ? "in_progress" : "resolved"}',
         replied_at = now(),
         last_message_at = now(),
         unread_count = 0,
         internal_notes = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING id, category, status, full_name, email, phone, company_name,
               subject, message, ko_id, parcel_number, source_path,
               assigned_to, internal_notes, replied_at,
               received_on, unread_count, last_message_at,
               created_at, updated_at`,
    [contactId, updatedNotes]
  )

  try {
    await sql.query(
      `INSERT INTO ops.contact_thread (
         contact_id, direction, from_email, to_email, subject,
         body_text, body_html, rfc_message_id, in_reply_to,
         provider_message_id, actor, attachments
       ) VALUES (
         $1, 'outbound', $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10, $11::jsonb
       )`,
      [
        contactId,
        senderIdentity.email,
        contact.email,
        taggedSubject,
        body,
        html,
        rfcMessageId,
        inReplyTo,
        emailResult.messageId,
        actor,
        JSON.stringify(preparedAttachments.metadata),
      ]
    )
  } catch (err) {
    console.error("[control-plane/reply] failed to append contact_thread", err)
  }

  return NextResponse.json({
    ok: true,
    emailSent: emailResult.sent,
    emailMode: emailResult.mode,
    messageId: emailResult.messageId,
    fromEmail: senderIdentity.email,
    rfcMessageId,
    contact: updated.rows[0] ?? null,
  })
}
