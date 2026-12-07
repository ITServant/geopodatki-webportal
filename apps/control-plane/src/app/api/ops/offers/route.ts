import { randomBytes } from "node:crypto"

import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const OfferCreateSchema = z.object({
  companyId: z.string().uuid().optional().nullable(),
  sku: z.string().min(1),
  quantity: z.number().int().positive().default(1),
  customNote: z.string().max(500).optional(),
  validDays: z.number().int().min(1).max(90).default(15),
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
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  const parsed = OfferCreateSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid offer payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"
  const token = randomBytes(16).toString("hex")

  const offerRes = await sql.query<{ id: string }>(
    `INSERT INTO ops.offer (token, company_id, status, valid_until, created_by)
     VALUES ($1, $2, 'sent', now() + ($3 || ' days')::interval, $4)
     RETURNING id`,
    [token, body.companyId ?? null, String(body.validDays), actorId]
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
      [offerId, body.quantity, body.customNote ?? null, body.sku]
    )
  }

  await executeModOpsCommand(sql, {
    commandName: "offer.create",
    idempotencyKey: `offer:${token}`,
    actorId,
    actorRole: "Operator",
    payload: { offerId, token, sku: body.sku, quantity: body.quantity },
  })

  const appPublicUrl = (
    process.env.APP_PUBLIC_URL ?? "https://geopodatki.si"
  ).replace(/\/$/, "")

  return NextResponse.json({
    offerId,
    token,
    offerUrl: `${appPublicUrl}/ponudba/${token}`,
  })
}
