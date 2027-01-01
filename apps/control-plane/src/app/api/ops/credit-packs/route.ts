import { randomUUID } from "node:crypto"

import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const ModeSchema = z.enum(["live", "test", "all"]).default("live")

export const CreditPackActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("grant"),
    packId: z.string().uuid().optional().nullable(),
    userEmail: z.string().trim().email().max(200).optional(),
    companyId: z.string().uuid().optional().nullable(),
    sku: z.string().trim().min(1).max(80).default("pack_5"),
    credits: z.number().int().min(1).max(500),
    expiresDays: z.number().int().min(1).max(730).default(365),
    isTestMode: z.boolean().default(false),
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("adjust"),
    packId: z.string().uuid(),
    delta: z
      .number()
      .int()
      .min(-500)
      .max(500)
      .refine((v) => v !== 0, { message: "Razlika kreditov ne sme biti 0." }),
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal("extend_expiry"),
    packId: z.string().uuid(),
    days: z.number().int().min(1).max(730).optional(),
    expiresAt: z.string().datetime().optional(),
    reason: z.string().trim().min(3).max(500),
  }),
])

export interface AdminCreditPackRow {
  id: string
  user_id: string
  user_email: string | null
  user_name: string | null
  company_id: string | null
  company_name: string | null
  sku: string
  credits_total: number
  credits_remaining: number
  order_id: string | null
  is_test_mode: boolean
  expires_at: string | null
  created_at: string
  status: "active" | "exhausted" | "expired"
}

function slugReason(raw: string): string {
  return raw
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 40)
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({ packs: [], mode: "live" })
  }

  const modeParsed = ModeSchema.safeParse(
    req.nextUrl.searchParams.get("mode") ?? "live"
  )
  const mode = modeParsed.success ? modeParsed.data : "live"
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
  const like = q ? `%${q}%` : null

  try {
    const res = await sql.query<AdminCreditPackRow>(
      `SELECT b.id,
              b.user_id,
              u.email AS user_email,
              u.name AS user_name,
              b.company_id,
              c.legal_name AS company_name,
              b.sku,
              b.credits_total,
              b.credits_remaining,
              b.order_id,
              COALESCE(b.is_test_mode, false) AS is_test_mode,
              b.expires_at::text AS expires_at,
              b.created_at::text AS created_at,
              CASE
                WHEN b.expires_at IS NOT NULL AND b.expires_at <= now() THEN 'expired'
                WHEN b.credits_remaining <= 0 THEN 'exhausted'
                ELSE 'active'
              END AS status
       FROM ops.credit_pack_balance b
       LEFT JOIN "user" u ON u.id = b.user_id
       LEFT JOIN ops.company c ON c.id = b.company_id
       WHERE (
         $1::text = 'all'
         OR ($1::text = 'live' AND COALESCE(b.is_test_mode, false) = false)
         OR ($1::text = 'test' AND COALESCE(b.is_test_mode, false) = true)
       )
       AND (
         $2::text IS NULL
         OR COALESCE(u.email, '') ILIKE $2
         OR COALESCE(c.legal_name, '') ILIKE $2
         OR b.sku ILIKE $2
       )
       ORDER BY b.created_at DESC
       LIMIT 100`,
      [mode, like]
    )

    return NextResponse.json({ packs: res.rows, mode })
  } catch (err) {
    console.error("[ops/credit-packs] GET failed", err)

    return NextResponse.json(
      { error: "Napaka pri nalaganju paketov kreditov." },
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

  const parsed = CreditPackActionSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki za upravljanje kreditov.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"

  if (body.action === "grant") {
    // Mode A: top up an existing pack (+credits to both total & remaining)
    if (body.packId) {
      const updRes = await sql.query<{
        id: string
        credits_total: number
        credits_remaining: number
      }>(
        `UPDATE ops.credit_pack_balance
         SET credits_total = credits_total + $2,
             credits_remaining = credits_remaining + $2
         WHERE id = $1
         RETURNING id, credits_total, credits_remaining`,
        [body.packId, body.credits]
      )
      const updated = updRes.rows[0]
      if (!updated) {
        return NextResponse.json(
          { error: "Paket kreditov ne obstaja." },
          { status: 404 }
        )
      }

      const ledgerRef = `admin:grant:${Date.now()}:${slugReason(body.reason) || "bonus"}`
      await sql.query(
        `INSERT INTO ops.credit_pack_ledger (pack_id, parcel_eid, delta, actor_user_id)
         VALUES ($1, $2, $3, $4)`,
        [updated.id, ledgerRef, body.credits, actorId]
      )

      await executeModOpsCommand(sql, {
        commandName: "company.verify",
        idempotencyKey: `credit-grant-topup:${updated.id}:${String(Date.now())}`,
        actorId,
        actorRole: "Operator",
        payload: {
          action: "credit_pack.grant_topup",
          packId: updated.id,
          credits: body.credits,
          reason: body.reason,
        },
      })

      return NextResponse.json({ ok: true, pack: updated })
    }

    // Mode B: create a brand-new goodwill credit pack for a user
    if (!body.userEmail) {
      return NextResponse.json(
        { error: "Za nov paket kreditov vnesite e-naslov uporabnika." },
        { status: 400 }
      )
    }

    const userRes = await sql.query<{ id: string }>(
      `SELECT id FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
      [body.userEmail]
    )
    const userId = userRes.rows[0]?.id
    if (!userId) {
      return NextResponse.json(
        { error: "Uporabnik s tem e-naslovom ne obstaja." },
        { status: 404 }
      )
    }

    const pvRes = await sql.query<{ id: string; sku: string }>(
      `SELECT id, sku
       FROM pricing.price_version
       WHERE sku = $1
       ORDER BY effective_from DESC
       LIMIT 1`,
      [body.sku]
    )
    const fallbackPvRes = pvRes.rows[0]
      ? pvRes
      : await sql.query<{ id: string; sku: string }>(
          `SELECT id, sku
           FROM pricing.price_version
           WHERE sku IN ('pack_5', 'pack_10')
           ORDER BY effective_from DESC
           LIMIT 1`
        )
    const pv = fallbackPvRes.rows[0]
    if (!pv) {
      return NextResponse.json(
        { error: "Cena (price_version) za izbrani SKU ni bila najdena." },
        { status: 404 }
      )
    }

    const newPackId = randomUUID()
    const insRes = await sql.query<{
      id: string
      credits_total: number
      credits_remaining: number
      expires_at: string | null
    }>(
      `INSERT INTO ops.credit_pack_balance (
         id, user_id, company_id, price_version_id, sku,
         credits_total, credits_remaining, order_id, is_test_mode, expires_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $6, NULL, $7, now() + make_interval(days => $8)
       )
       RETURNING id, credits_total, credits_remaining, expires_at::text AS expires_at`,
      [
        newPackId,
        userId,
        body.companyId ?? null,
        pv.id,
        body.sku,
        body.credits,
        body.isTestMode,
        body.expiresDays,
      ]
    )

    const ledgerRef = `admin:grant:${Date.now()}:${slugReason(body.reason) || "goodwill"}`
    await sql.query(
      `INSERT INTO ops.credit_pack_ledger (pack_id, parcel_eid, delta, actor_user_id)
       VALUES ($1, $2, $3, $4)`,
      [newPackId, ledgerRef, body.credits, actorId]
    )

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `credit-grant-new:${newPackId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "credit_pack.grant_new",
        packId: newPackId,
        userId,
        userEmail: body.userEmail,
        sku: body.sku,
        credits: body.credits,
        expiresDays: body.expiresDays,
        isTestMode: body.isTestMode,
        reason: body.reason,
      },
    })

    return NextResponse.json({ ok: true, pack: insRes.rows[0] })
  }

  if (body.action === "adjust") {
    const curRes = await sql.query<{
      id: string
      credits_total: number
      credits_remaining: number
    }>(
      `SELECT id, credits_total, credits_remaining
       FROM ops.credit_pack_balance
       WHERE id = $1
       LIMIT 1`,
      [body.packId]
    )
    const cur = curRes.rows[0]
    if (!cur) {
      return NextResponse.json(
        { error: "Paket kreditov ne obstaja." },
        { status: 404 }
      )
    }

    const nextRemaining = Math.max(
      0,
      Math.min(cur.credits_total, cur.credits_remaining + body.delta)
    )
    const appliedDelta = nextRemaining - cur.credits_remaining
    if (appliedDelta === 0) {
      return NextResponse.json(
        {
          error:
            body.delta < 0
              ? "Paket ima že 0 preostalih kreditov."
              : "Preostali krediti ne morejo preseči skupnega števila kreditov v paketu.",
        },
        { status: 409 }
      )
    }

    const updRes = await sql.query<{
      id: string
      credits_total: number
      credits_remaining: number
    }>(
      `UPDATE ops.credit_pack_balance
       SET credits_remaining = $2
       WHERE id = $1
       RETURNING id, credits_total, credits_remaining`,
      [cur.id, nextRemaining]
    )

    const ledgerRef = `admin:adjust:${Date.now()}:${slugReason(body.reason) || "adjust"}`
    await sql.query(
      `INSERT INTO ops.credit_pack_ledger (pack_id, parcel_eid, delta, actor_user_id)
       VALUES ($1, $2, $3, $4)`,
      [cur.id, ledgerRef, appliedDelta, actorId]
    )

    await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `credit-adjust:${cur.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "credit_pack.adjust",
        packId: cur.id,
        requestedDelta: body.delta,
        appliedDelta,
        nextRemaining,
        reason: body.reason,
      },
    })

    return NextResponse.json({
      ok: true,
      pack: updRes.rows[0],
      appliedDelta,
    })
  }

  // extend_expiry
  if (!body.days && !body.expiresAt) {
    return NextResponse.json(
      { error: "Podajte število dni podaljšanja ali nov datum veljavnosti." },
      { status: 400 }
    )
  }

  const updRes = body.expiresAt
    ? await sql.query<{ id: string; expires_at: string | null }>(
        `UPDATE ops.credit_pack_balance
         SET expires_at = $2::timestamptz
         WHERE id = $1
         RETURNING id, expires_at::text AS expires_at`,
        [body.packId, body.expiresAt]
      )
    : await sql.query<{ id: string; expires_at: string | null }>(
        `UPDATE ops.credit_pack_balance
         SET expires_at = GREATEST(COALESCE(expires_at, now()), now()) + make_interval(days => $2)
         WHERE id = $1
         RETURNING id, expires_at::text AS expires_at`,
        [body.packId, body.days]
      )

  const updated = updRes.rows[0]
  if (!updated) {
    return NextResponse.json(
      { error: "Paket kreditov ne obstaja." },
      { status: 404 }
    )
  }

  await executeModOpsCommand(sql, {
    commandName: "company.verify",
    idempotencyKey: `credit-expiry:${updated.id}:${String(Date.now())}`,
    actorId,
    actorRole: "Operator",
    payload: {
      action: "credit_pack.extend_expiry",
      packId: updated.id,
      days: body.days ?? null,
      expiresAt: updated.expires_at,
      reason: body.reason,
    },
  })

  return NextResponse.json({ ok: true, pack: updated })
}
