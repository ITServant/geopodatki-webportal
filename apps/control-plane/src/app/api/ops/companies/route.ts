import { executeModOpsCommand, normalizeSiTaxNumber } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const CompanyActionSchema = z.object({
  action: z.enum(["company.verify", "company.merge", "company.mark_stale"]),
  companyId: z.string().uuid(),
  taxNumber: z.string().optional(),
  countryCode: z.string().length(2).optional(),
  isVatPayer: z.boolean().optional(),
  targetCompanyId: z.string().uuid().optional(),
})

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ companies: [] })
  }

  const res = q
    ? await sql.query(
        `SELECT id, legal_name, tax_number, is_vat_payer, country_code, status, city
         FROM ops.company
         WHERE normalized_name % lower($1) OR tax_number = $2
         ORDER BY similarity(normalized_name, lower($1)) DESC
         LIMIT 25`,
        [q, q.replaceAll(/\s+/g, "").replace(/^SI/i, "")]
      )
    : await sql.query(
        `SELECT id, legal_name, tax_number, is_vat_payer, country_code, status, city
         FROM ops.company
         ORDER BY created_at DESC
         LIMIT 25`
      )

  return NextResponse.json({ companies: res.rows })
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

  const parsed = CompanyActionSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid company payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"
  const normalizedTax = body.taxNumber
    ? normalizeSiTaxNumber(body.taxNumber, body.countryCode ?? "SI")
    : null

  if (body.action === "company.verify") {
    await sql.query(
      `UPDATE ops.company
       SET status = 'verified',
           tax_number = COALESCE($2, tax_number),
           is_vat_payer = COALESCE($3, is_vat_payer),
           verified_by = $4,
           verified_at = now()
       WHERE id = $1`,
      [body.companyId, normalizedTax, body.isVatPayer ?? null, actorId]
    )
  } else if (body.action === "company.mark_stale") {
    await sql.query(`UPDATE ops.company SET status = 'stale' WHERE id = $1`, [
      body.companyId,
    ])
  } else if (body.action === "company.merge" && body.targetCompanyId) {
    await sql.query(
      `UPDATE ops.company SET status = 'merged', merged_into_id = $2 WHERE id = $1`,
      [body.companyId, body.targetCompanyId]
    )
  }

  const cmd = await executeModOpsCommand(sql, {
    commandName: body.action,
    idempotencyKey: `${body.action}:${body.companyId}:${String(Date.now())}`,
    actorId,
    actorRole: "Operator",
    payload: { ...body, normalizedTax },
  })

  return NextResponse.json(cmd)
}
