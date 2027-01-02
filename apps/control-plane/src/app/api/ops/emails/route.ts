import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse } from "@/lib/ops-request"

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ emails: [] })
  }

  try {
    const res = await sql.query(
      `SELECT dedupe_key,
              to_email,
              from_email,
              subject,
              template,
              provider_message_id,
              delivery_status,
              delivered_at,
              bounced_at,
              last_event_at,
              sent_at,
              error,
              dedupe_scope,
              attachments
       FROM ops.email_delivery_log
       ORDER BY sent_at DESC
       LIMIT 150`
    )

    return NextResponse.json({ emails: res.rows })
  } catch {
    return NextResponse.json({ emails: [] })
  }
}
