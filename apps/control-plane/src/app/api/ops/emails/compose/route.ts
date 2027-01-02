import { randomUUID } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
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

const OutboundAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(260),
  contentType: z.string().trim().max(120).optional().nullable(),
  contentBase64: z.string().min(1).max(16_000_000),
})

const ComposeEmailSchema = z.object({
  fromEmail: z.enum(MAILBOX_ALIASES),
  signature: z.enum(SIGNATURE_PRESETS).default("team"),
  toEmail: z.string().trim().email().max(240),
  toName: z.string().trim().max(160).optional(),
  subject: z.string().trim().min(1).max(240),
  body: z.string().trim().min(1).max(8000),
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

  const parsed = ComposeEmailSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki sporočila.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const senderIdentity = resolveSenderIdentity(parsed.data.fromEmail)
  const recipientEmail = parsed.data.toEmail.trim().toLowerCase()
  const recipientName = parsed.data.toName?.trim() || recipientEmail
  const actor = auth.actor ?? "operator"
  const contactId = randomUUID()
  const taggedSubject = ensureTicketTag(parsed.data.subject, contactId)
  const rfcMessageId = `<gp-${randomUUID()}@geopodatki.si>`
  const html = renderDirectEmailHtml({
    subject: taggedSubject,
    bodyText: parsed.data.body,
    fromEmail: senderIdentity.email,
    signature: parsed.data.signature,
  })
  const text = renderDirectEmailText({
    bodyText: parsed.data.body,
    fromEmail: senderIdentity.email,
    signature: parsed.data.signature,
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
    to: recipientEmail,
    subject: taggedSubject,
    text,
    html,
    template: "contact_direct_compose",
    dedupeScope: `contact_compose:${contactId}`,
    fromOverride: senderIdentity.formatted,
    replyTo: senderIdentity.email,
    headers: {
      "Message-ID": rfcMessageId,
    },
    attachments: preparedAttachments.resendAttachments,
    attachmentMetadata: preparedAttachments.metadata,
  })

  if (!emailResult.sent) {
    return NextResponse.json(
      {
        error:
          emailResult.mode === "skipped_no_key"
            ? "RESEND_API_KEY ni nastavljen — sporočila ni bilo mogoče poslati."
            : (emailResult.error ?? "Pošiljanje e-pošte ni uspelo."),
        emailResult,
      },
      { status: emailResult.mode === "skipped_no_key" ? 503 : 502 }
    )
  }

  const createdContact = await sql.query(
    `INSERT INTO ops.contact_message (
       id, category, status, full_name, email, subject, message,
       source_path, assigned_to, replied_at, received_on,
       external_message_id, last_message_at, unread_count
     ) VALUES (
       $1::uuid, 'direct_email', 'in_progress', $2, $3, $4, $5,
       '/admin/compose', $6, now(), $7,
       $8, now(), 0
     )
     RETURNING id, category, status, full_name, email, phone, company_name,
               subject, message, ko_id, parcel_number, source_path,
               assigned_to, internal_notes, replied_at,
               received_on, unread_count, last_message_at,
               created_at, updated_at`,
    [
      contactId,
      recipientName,
      recipientEmail,
      taggedSubject,
      parsed.data.body,
      actor,
      senderIdentity.email,
      rfcMessageId,
    ]
  )

  try {
    await sql.query(
      `INSERT INTO ops.contact_thread (
         contact_id, direction, from_email, to_email, subject,
         body_text, body_html, rfc_message_id, provider_message_id,
         actor, attachments
       ) VALUES (
         $1::uuid, 'outbound', $2, $3, $4,
         $5, $6, $7, $8,
         $9, $10::jsonb
       )`,
      [
        contactId,
        senderIdentity.email,
        recipientEmail,
        taggedSubject,
        parsed.data.body,
        html,
        rfcMessageId,
        emailResult.messageId,
        actor,
        JSON.stringify(preparedAttachments.metadata),
      ]
    )
  } catch (err) {
    console.error(
      "[control-plane/compose] failed to insert contact_thread",
      err
    )
  }

  return NextResponse.json(
    {
      ok: true,
      emailSent: true,
      messageId: emailResult.messageId,
      contact: createdContact.rows[0] ?? null,
    },
    { status: 201 }
  )
}
