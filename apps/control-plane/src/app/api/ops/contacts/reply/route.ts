import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  renderDirectEmailHtml,
  sendAndLogDirectEmail,
} from "@/lib/resend-mailer"

const ContactReplySchema = z.object({
  contactId: z.string().uuid(),
  subject: z.string().trim().min(1).max(240),
  body: z.string().trim().min(1).max(8000),
})

const SUPPORT_SENDER = "Geopodatki.si <podpora@geopodatki.si>"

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

  const { contactId, subject, body } = parsed.data
  const actor = auth.actor ?? "operator"

  const contactRes = await sql.query<{
    id: string
    email: string
    full_name: string
    internal_notes: string | null
    status: string
  }>(
    `SELECT id, email, full_name, internal_notes, status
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

  const emailResult = await sendAndLogDirectEmail(sql, {
    to: contact.email,
    subject,
    text: body,
    html: renderDirectEmailHtml({ subject, bodyText: body }),
    template: "contact_direct_reply",
    dedupeScope: `contact_reply:${contactId}`,
    fromOverride: SUPPORT_SENDER,
    replyTo: "podpora@geopodatki.si",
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
  const ts = now.toISOString()
  const preview = body.length > 260 ? `${body.slice(0, 260)}...` : body
  const noteEntry = `[${ts}] Odgovor (${actor}, poslano) — Zadeva: ${subject}\n${preview}`
  const updatedNotes = contact.internal_notes
    ? `${contact.internal_notes}\n\n${noteEntry}`
    : noteEntry

  // Note: ops.contact_message.status CHECK constraint allows ('new', 'in_progress', 'resolved', 'archived').
  const updated = await sql.query(
    `UPDATE ops.contact_message
     SET status = 'resolved',
         replied_at = now(),
         internal_notes = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING id, category, status, full_name, email, phone, company_name,
               subject, message, ko_id, parcel_number, source_path,
               assigned_to, internal_notes, replied_at, created_at, updated_at`,
    [contactId, updatedNotes]
  )

  return NextResponse.json({
    ok: true,
    emailSent: emailResult.sent,
    emailMode: emailResult.mode,
    messageId: emailResult.messageId,
    contact: updated.rows[0] ?? null,
  })
}
