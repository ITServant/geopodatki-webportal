import { randomUUID } from "node:crypto"

import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"

export async function POST(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  const body = (await req.json()) as {
    companyId?: string | null
    sku: string
    quantity: number
    customNote?: string
    validDays?: number
  }

  const token = randomUUID().replaceAll("-", "").slice(0, 16)
  const validDays = body.validDays ?? 15

  const offerRes = await sql.query<{ id: string }>(
    `INSERT INTO ops.offer (token, company_id, status, valid_until, created_by)
     VALUES ($1, $2, 'sent', now() + ($3 || ' days')::interval, 'operator')
     RETURNING id`,
    [token, body.companyId ?? null, String(validDays)]
  )

  const offerId = offerRes.rows[0]?.id
  if (offerId) {
    await sql.query(
      `INSERT INTO ops.offer_line (offer_id, price_version_id, quantity, custom_note)
       SELECT $1, pv.id, $2, $3
       FROM pricing.price_version pv
       WHERE pv.sku = $4
       ORDER BY pv.effective_from DESC
       LIMIT 1`,
      [offerId, body.quantity || 1, body.customNote ?? null, body.sku]
    )
  }

  await executeModOpsCommand(sql, {
    commandName: "offer.create",
    idempotencyKey: `offer:${token}`,
    actorId: "operator",
    actorRole: "Operator",
    payload: { offerId, token, sku: body.sku, quantity: body.quantity },
  })

  return NextResponse.json({
    offerId,
    token,
    offerUrl: `/ponudba/${token}`,
  })
}
