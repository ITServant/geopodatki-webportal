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
] as const

const PatchContactSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(CONTACT_STATUSES).optional(),
  assignedTo: z.string().trim().max(160).nullable().optional(),
  internalNotes: z.string().trim().max(4000).nullable().optional(),
  markReplied: z.boolean().optional(),
})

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
  const statusFilter = url.searchParams.get("status")?.trim() ?? "all"
  const categoryFilter = url.searchParams.get("category")?.trim() ?? "all"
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
              assigned_to, internal_notes, replied_at, created_at, updated_at
       FROM ops.contact_message
       ${whereSql}
       ORDER BY
         CASE WHEN status = 'new' THEN 0 WHEN status = 'in_progress' THEN 1 ELSE 2 END,
         created_at DESC
       LIMIT 100`,
      params
    ),
    sql.query<{ unread_count: string | number }>(
      `SELECT COUNT(*)::int AS unread_count
       FROM ops.contact_message
       WHERE status = 'new'`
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

  const { id, status, assignedTo, internalNotes, markReplied } = parsed.data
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

  const updated = await sql.query<ContactInboxRow>(
    `UPDATE ops.contact_message
     SET ${sets.join(", ")}
     WHERE id = $1
     RETURNING id, category, status, full_name, email, phone, company_name,
               subject, message, ko_id, parcel_number, source_path,
               assigned_to, internal_notes, replied_at, created_at, updated_at`,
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
