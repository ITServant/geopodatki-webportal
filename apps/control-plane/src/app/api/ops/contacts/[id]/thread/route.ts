import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse } from "@/lib/ops-request"

import type { ContactThreadRow } from "../../route"

const UuidSchema = z.string().uuid()

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const { id } = await context.params
  const parsedId = UuidSchema.safeParse(id)
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Neveljaven ID sporočila." },
      { status: 400 }
    )
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ thread: [] })
  }

  const res = await sql.query<ContactThreadRow>(
    `SELECT id, contact_id, direction, from_email, to_email, subject,
            body_text, body_html, rfc_message_id, in_reply_to,
            provider_message_id, actor, attachments, created_at
     FROM ops.contact_thread
     WHERE contact_id = $1
     ORDER BY created_at ASC`,
    [parsedId.data]
  )

  return NextResponse.json({ thread: res.rows })
}
