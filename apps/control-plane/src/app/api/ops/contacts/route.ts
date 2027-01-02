import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const CONTACT_STATUSES = ["new", "in_progress", "resolved", "archived"] as const

const CONTACT_CATEGORIES = [
  "splosno",
  "narocilo",
  "b2b_ponudba",
  "custom_offer",
  "podatki_opn",
  "pravno_gdpr",
  "tehnicno",
  "predlog",
  "direct_email",
] as const

const PatchContactSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(CONTACT_STATUSES).optional(),
  assignedTo: z.string().trim().max(160).nullable().optional(),
  internalNotes: z.string().trim().max(4000).nullable().optional(),
  markReplied: z.boolean().optional(),
  markRead: z.boolean().optional(),
})

export interface ContactThreadRow {
  id: string
  contact_id: string
  direction: "inbound" | "outbound"
  from_email: string
  to_email: string
  subject: string
  body_text: string
  body_html: string | null
  rfc_message_id: string | null
  in_reply_to: string | null
  provider_message_id: string | null
  actor: string | null
  attachments: unknown
  created_at: string
}

export interface ContactInboxRow {
  id: string
  category: string
  status: "new" | "in_progress" | "resolved" | "archived"
  full_name: string
  email: string
  phone: string | null
  company_name: string | null
  subject: string
  message: string
  ko_id: number | null
  parcel_number: string | null
  source_path: string | null
  assigned_to: string | null
  internal_notes: string | null
  replied_at: string | null
  received_on: string
  unread_count: number
  last_message_at: string
  created_at: string
  updated_at: string
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      contacts: [],
      unreadCount: 0,
    })
  }

  const url = new URL(req.url)
  const contactIdParam = url.searchParams.get("contactId")?.trim() ?? ""
  if (contactIdParam) {
    const idParsed = z.string().uuid().safeParse(contactIdParam)
    if (!idParsed.success) {
      return NextResponse.json(
        { error: "Neveljaven ID sporočila." },
        { status: 400 }
      )
    }

    const [contactRes, threadRes] = await Promise.all([
      sql.query<ContactInboxRow>(
        `SELECT id, category, status, full_name, email, phone, company_name,
                subject, message, ko_id, parcel_number, source_path,
                assigned_to, internal_notes, replied_at,
                received_on, unread_count, last_message_at,
                created_at, updated_at
         FROM ops.contact_message
         WHERE id = $1
         LIMIT 1`,
        [idParsed.data]
      ),
      sql.query<ContactThreadRow>(
        `SELECT id, contact_id, direction, from_email, to_email, subject,
                body_text, body_html, rfc_message_id, in_reply_to,
                provider_message_id, actor, attachments, created_at
         FROM ops.contact_thread
         WHERE contact_id = $1
         ORDER BY created_at ASC`,
        [idParsed.data]
      ),
    ])

    const contact = contactRes.rows[0] ?? null
    if (!contact) {
      return NextResponse.json(
        { error: "Sporočilo ne obstaja." },
        { status: 404 }
      )
    }

    return NextResponse.json({
      contact,
      thread: threadRes.rows,
    })
  }

  const statusFilter = url.searchParams.get("status")?.trim() ?? "all"
  const categoryFilter = url.searchParams.get("category")?.trim() ?? "all"
  const mailboxFilter =
    url.searchParams.get("mailbox")?.trim().toLowerCase() ?? "all"
  const q = url.searchParams.get("q")?.trim() ?? ""

  const params: unknown[] = []
  const whereClauses: string[] = []

  if (
    statusFilter !== "all" &&
    (CONTACT_STATUSES as readonly string[]).includes(statusFilter)
  ) {
    params.push(statusFilter)
    whereClauses.push(`status = $${params.length}`)
  }

  if (
    categoryFilter !== "all" &&
    (CONTACT_CATEGORIES as readonly string[]).includes(categoryFilter)
  ) {
    params.push(categoryFilter)
    whereClauses.push(`category = $${params.length}`)
  }

  if (mailboxFilter && mailboxFilter !== "all") {
    params.push(mailboxFilter)
    whereClauses.push(`lower(received_on) = $${params.length}`)
  }

  if (q.length > 0) {
    params.push(`%${q}%`)
    const idx = params.length
    whereClauses.push(
      `(full_name ILIKE $${idx} OR email ILIKE $${idx} OR subject ILIKE $${idx} OR message ILIKE $${idx} OR COALESCE(company_name, '') ILIKE $${idx})`
    )
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : ""

  const [listRes, unreadRes] = await Promise.all([
    sql.query<ContactInboxRow>(
      `SELECT id, category, status, full_name, email, phone, company_name,
              subject, message, ko_id, parcel_number, source_path,
              assigned_to, internal_notes, replied_at,
              received_on, unread_count, last_message_at,
              created_at, updated_at
       FROM ops.contact_message
       ${whereSql}
       ORDER BY COALESCE(last_message_at, created_at) DESC
       LIMIT 100`,
      params
    ),
    sql.query<{ unread_count: string | number }>(
      `SELECT COUNT(*)::int AS unread_count
       FROM ops.contact_message
       WHERE status <> 'archived'
         AND (status = 'new' OR unread_count > 0)`
    ),
  ])

  return NextResponse.json({
    contacts: listRes.rows,
    unreadCount: Number(unreadRes.rows[0]?.unread_count ?? 0),
  })
}

export async function PATCH(req: NextRequest) {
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

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = PatchContactSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const { id, status, assignedTo, internalNotes, markReplied, markRead } =
    parsed.data
  const sets: string[] = ["updated_at = now()"]
  const params: unknown[] = [id]

  if (status !== undefined) {
    params.push(status)
    sets.push(`status = $${params.length}`)
  }
  if (assignedTo !== undefined) {
    params.push(assignedTo)
    sets.push(`assigned_to = $${params.length}`)
  }
  if (internalNotes !== undefined) {
    params.push(internalNotes)
    sets.push(`internal_notes = $${params.length}`)
  }
  if (markReplied) {
    sets.push(`replied_at = COALESCE(replied_at, now())`)
  }
  if (markRead || status === "archived") {
    sets.push(`unread_count = 0`)
  }

  const updated = await sql.query<ContactInboxRow>(
    `UPDATE ops.contact_message
     SET ${sets.join(", ")}
     WHERE id = $1
     RETURNING id, category, status, full_name, email, phone, company_name,
               subject, message, ko_id, parcel_number, source_path,
               assigned_to, internal_notes, replied_at,
               received_on, unread_count, last_message_at,
               created_at, updated_at`,
    params
  )

  if (updated.rows.length === 0) {
    return NextResponse.json(
      { error: "Sporočilo ne obstaja." },
      { status: 404 }
    )
  }

  return NextResponse.json({ ok: true, contact: updated.rows[0] })
}
