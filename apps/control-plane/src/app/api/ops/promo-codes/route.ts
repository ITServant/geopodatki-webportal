import { randomInt } from "node:crypto"

import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const NON_AMBIGUOUS_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"

export function generatePromoCode(): string {
  const segment = (len: number) =>
    Array.from(
      { length: len },
      () => NON_AMBIGUOUS_ALPHABET[randomInt(0, NON_AMBIGUOUS_ALPHABET.length)]
    ).join("")

  return `GP-${segment(4)}-${segment(4)}`
}

const CreatePromoSchema = z.object({
  action: z.literal("create").optional(),
  code: z.string().trim().max(64).optional().nullable(),
  discountType: z
    .enum(["free_100", "percent", "fixed_eur"])
    .default("free_100"),
  discountValue: z.number().min(0).max(100_000).default(100),
  allowedSkus: z.array(z.string().min(1).max(64)).nullable().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  expiresAt: z.string().trim().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
})

const TogglePromoSchema = z.object({
  action: z.literal("toggle"),
  id: z.string().uuid(),
  isActive: z.boolean(),
})

const PromoPostSchema = z.union([TogglePromoSchema, CreatePromoSchema])

export interface PromoCodeRow {
  id: string
  code: string
  discount_type: "free_100" | "percent" | "fixed_eur"
  discount_value: number
  allowed_skus: string[] | null
  max_uses: number | null
  used_count: number
  expires_at: string | null
  is_active: boolean
  created_by: string
  note: string | null
  created_at: string
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ promoCodes: [] })
  }

  const res = await sql.query<PromoCodeRow>(
    `SELECT id,
            code,
            discount_type,
            discount_value::float8 AS discount_value,
            allowed_skus,
            max_uses,
            used_count,
            expires_at,
            is_active,
            created_by,
            note,
            created_at
     FROM ops.promo_code
     ORDER BY created_at DESC
     LIMIT 200`
  )

  return NextResponse.json({ promoCodes: res.rows })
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

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  const parsed = PromoPostSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki za promocijsko kodo",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const actorId = auth.actor ?? "operator"
  const body = parsed.data

  if (body.action === "toggle") {
    const updRes = await sql.query<PromoCodeRow>(
      `UPDATE ops.promo_code
       SET is_active = $2
       WHERE id = $1
       RETURNING id, code, discount_type, discount_value::float8 AS discount_value,
                 allowed_skus, max_uses, used_count, expires_at, is_active,
                 created_by, note, created_at`,
      [body.id, body.isActive]
    )
    const updated = updRes.rows[0]
    if (!updated) {
      return NextResponse.json(
        { error: "Promocijska koda ni najdena" },
        { status: 404 }
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "promo_code.toggle",
      idempotencyKey: `promo-toggle:${updated.id}:${String(updated.is_active)}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        promoCodeId: updated.id,
        code: updated.code,
        isActive: updated.is_active,
      },
    })

    return NextResponse.json({ promoCode: updated })
  }

  const rawCode = body.code?.trim().toUpperCase() || ""
  const finalCode = rawCode || generatePromoCode()
  if (!/^[A-Z0-9_-]{3,64}$/.test(finalCode)) {
    return NextResponse.json(
      {
        error:
          "Koda sme vsebovati samo velike črke, številke, vezaj in podčrtaj (3–64 znakov).",
      },
      { status: 400 }
    )
  }

  const discountType = body.discountType
  const discountValue =
    discountType === "free_100" ? 100 : Number(body.discountValue)

  if (
    discountType === "percent" &&
    (discountValue <= 0 || discountValue > 100)
  ) {
    return NextResponse.json(
      { error: "Odstotek popusta mora biti med 1 in 100." },
      { status: 400 }
    )
  }
  if (discountType === "fixed_eur" && discountValue <= 0) {
    return NextResponse.json(
      { error: "Fiksni popust v EUR mora biti večji od 0." },
      { status: 400 }
    )
  }

  let expiresAtIso: string | null = null
  if (body.expiresAt && body.expiresAt.trim()) {
    const d = new Date(body.expiresAt.trim())
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json(
        { error: "Neveljaven datum veljavnosti." },
        { status: 400 }
      )
    }
    expiresAtIso = d.toISOString()
  }

  const allowedSkus =
    body.allowedSkus && body.allowedSkus.length > 0 ? body.allowedSkus : null

  try {
    const insRes = await sql.query<PromoCodeRow>(
      `INSERT INTO ops.promo_code (
         code, discount_type, discount_value, allowed_skus,
         max_uses, expires_at, is_active, created_by, note
       ) VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8)
       RETURNING id, code, discount_type, discount_value::float8 AS discount_value,
                 allowed_skus, max_uses, used_count, expires_at, is_active,
                 created_by, note, created_at`,
      [
        finalCode,
        discountType,
        discountValue,
        allowedSkus,
        body.maxUses ?? null,
        expiresAtIso,
        actorId,
        body.note?.trim() || null,
      ]
    )

    const created = insRes.rows[0]
    if (!created) {
      return NextResponse.json(
        { error: "Promocijske kode ni bilo mogoče shraniti." },
        { status: 500 }
      )
    }

    await executeModOpsCommand(sql, {
      commandName: "promo_code.create",
      idempotencyKey: `promo-create:${created.id}`,
      actorId,
      actorRole: "Operator",
      payload: {
        promoCodeId: created.id,
        code: created.code,
        discountType: created.discount_type,
        discountValue: created.discount_value,
        maxUses: created.max_uses,
        expiresAt: created.expires_at,
        note: created.note,
      },
    })

    return NextResponse.json({ promoCode: created }, { status: 201 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : ""
    if (msg.toLowerCase().includes("unique") || msg.includes("23505")) {
      return NextResponse.json(
        { error: `Promocijska koda '${finalCode}' že obstaja.` },
        { status: 409 }
      )
    }

    return NextResponse.json(
      { error: "Napaka pri ustvarjanju promocijske kode." },
      { status: 500 }
    )
  }
}
