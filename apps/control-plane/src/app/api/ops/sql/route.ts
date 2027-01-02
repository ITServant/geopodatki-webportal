import { executeReadOnlySql } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  filterAndGroupSchemaRows,
  type RawSchemaColumnRow,
} from "@/lib/sql-schema"

const SqlPostSchema = z.object({
  sql: z.string().min(1).max(4000),
})

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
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

  try {
    const res = await sql.query<RawSchemaColumnRow>(
      `SELECT t.table_schema,
              t.table_name,
              t.table_type,
              c.column_name,
              c.data_type,
              c.is_nullable,
              c.ordinal_position
       FROM information_schema.tables t
       INNER JOIN information_schema.columns c
         ON c.table_schema = t.table_schema
        AND c.table_name = t.table_name
       WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
         AND t.table_schema NOT LIKE 'pg_temp_%'
         AND t.table_schema NOT LIKE 'pg_toast_temp_%'
       ORDER BY t.table_schema, t.table_name, c.ordinal_position`
    )
    const schemas = filterAndGroupSchemaRows(res.rows)

    return NextResponse.json(
      { schemas },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    )
  } catch (err) {
    console.error("[control-plane/sql] failed to inspect schema metadata", err)

    return NextResponse.json(
      { error: "Nalaganje sheme podatkovne baze ni uspelo." },
      { status: 500 }
    )
  }
}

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
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  const parsed = SqlPostSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid SQL payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const result = await executeReadOnlySql(
    sql,
    auth.actor ?? "operator",
    parsed.data.sql
  )

  return NextResponse.json(result)
}
