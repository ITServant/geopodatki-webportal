import { randomUUID } from "node:crypto"

import { ENTITLEMENT_MATRIX } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  generateOpsApiKey,
  getCurrentLjubljanaPeriodYm,
} from "@/lib/cockpit-helpers"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const CreateKeyActionSchema = z.object({
  action: z.literal("create"),
  email: z.string().trim().email().max(200).optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  label: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .default("Admin API ključ"),
})

const RevokeKeyActionSchema = z.object({
  action: z.literal("revoke"),
  keyId: z.string().uuid(),
})

const ResetUsageActionSchema = z.object({
  action: z.literal("reset_usage"),
  scopeKey: z.string().trim().min(3).max(200),
  periodYm: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  requestsUsed: z.coerce.number().int().min(0).max(100_000_000).default(0),
})

const ApiKeyPostSchema = z.discriminatedUnion("action", [
  CreateKeyActionSchema,
  RevokeKeyActionSchema,
  ResetUsageActionSchema,
])

interface ApiKeyQueryRow {
  id: string
  user_id: string
  user_email: string | null
  name: string
  key_prefix: string
  request_count: number
  revoked_at: string | null
  created_at: string
  active_sku: string | null
  institutional_company_id: string | null
  institutional_company_name: string | null
  institutional_api_cap: number | null
  member_company_name: string | null
  has_prepaid_6m: boolean
  prepaid_company_id: string | null
  user_requests_used: number
  company_requests_used: number
  prepaid_requests_used: number
}

function resolveTierFromSku(
  sku: string | null | undefined
): "pro" | "pro_plus" | "studio" | "institutional" | null {
  const s = (sku ?? "").toLowerCase().trim()
  if (!s) return null
  if (s.includes("institutional")) return "institutional"
  if (s.includes("studio")) return "studio"
  if (s.includes("pro_plus")) return "pro_plus"
  if (s.includes("b2b_pro")) return "pro"

  return null
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  const periodYm = getCurrentLjubljanaPeriodYm()
  if (!sql) {
    return NextResponse.json({ keys: [], periodYm })
  }

  try {
    const res = await sql.query<ApiKeyQueryRow>(
      `WITH key_base AS (
         SELECT
           k.id::text AS id,
           k.user_id,
           u.email AS user_email,
           k.name,
           k.key_prefix,
           k.request_count,
           k.revoked_at,
           k.created_at,
           (
             SELECT s.sku FROM ops.subscription s
             WHERE s.status IN ('active', 'trialing')
               AND COALESCE(s.is_test_mode, false) = false
               AND (
                 s.user_id = k.user_id
                 OR s.company_id IN (
                   SELECT cm.company_id FROM ops.company_member cm
                   WHERE cm.user_id = k.user_id AND cm.status = 'active'
                 )
               )
             ORDER BY s.created_at DESC
             LIMIT 1
           ) AS active_sku,
           (
             SELECT il.company_id::text FROM ops.org_institutional_license il
             WHERE il.status = 'active'
               AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
               AND il.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id AND cm.status = 'active'
               )
             ORDER BY il.annual_period_end DESC
             LIMIT 1
           ) AS institutional_company_id,
           (
             SELECT c.legal_name FROM ops.org_institutional_license il
             JOIN ops.company c ON c.id = il.company_id
             WHERE il.status = 'active'
               AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
               AND il.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id AND cm.status = 'active'
               )
             ORDER BY il.annual_period_end DESC
             LIMIT 1
           ) AS institutional_company_name,
           (
             SELECT il.monthly_api_req_cap FROM ops.org_institutional_license il
             WHERE il.status = 'active'
               AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
               AND il.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id AND cm.status = 'active'
               )
             ORDER BY il.annual_period_end DESC
             LIMIT 1
           ) AS institutional_api_cap,
           (
             SELECT c.legal_name FROM ops.company_member cm
             JOIN ops.company c ON c.id = cm.company_id
             WHERE cm.user_id = k.user_id AND cm.status = 'active'
             ORDER BY (cm.role = 'owner') DESC, cm.accepted_at DESC NULLS LAST
             LIMIT 1
           ) AS member_company_name,
           (
             SELECT o.company_id::text FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE pv.sku = 'b2b_pro_prepaid_6m'
               AND o.payment_state = 'paid'
               AND COALESCE(o.is_test_mode, false) = false
               AND COALESCE(o.paid_at, o.created_at) >= now() - interval '183 days'
               AND (
                 o.user_id = k.user_id
                 OR o.company_id IN (
                   SELECT cm.company_id FROM ops.company_member cm
                   WHERE cm.user_id = k.user_id AND cm.status = 'active'
                 )
               )
             ORDER BY COALESCE(o.paid_at, o.created_at) DESC
             LIMIT 1
           ) AS prepaid_company_id,
           EXISTS (
             SELECT 1 FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE pv.sku = 'b2b_pro_prepaid_6m'
               AND o.payment_state = 'paid'
               AND COALESCE(o.is_test_mode, false) = false
               AND COALESCE(o.paid_at, o.created_at) >= now() - interval '183 days'
               AND (
                 o.user_id = k.user_id
                 OR o.company_id IN (
                   SELECT cm.company_id FROM ops.company_member cm
                   WHERE cm.user_id = k.user_id AND cm.status = 'active'
                 )
               )
           ) AS has_prepaid_6m
         FROM ops.api_key k
         LEFT JOIN "user" u ON u.id = k.user_id
         ORDER BY k.created_at DESC
         LIMIT 200
       )
       SELECT kb.*,
              COALESCE(uu.requests_used, 0)::int AS user_requests_used,
              COALESCE(uc.requests_used, 0)::int AS company_requests_used,
              COALESCE(up.requests_used, 0)::int AS prepaid_requests_used
       FROM key_base kb
       LEFT JOIN ops.api_key_usage_monthly uu
         ON uu.scope_key = ('user:' || kb.user_id) AND uu.period_ym = $1
       LEFT JOIN ops.api_key_usage_monthly uc
         ON uc.scope_key = ('company:' || kb.institutional_company_id) AND uc.period_ym = $1
       LEFT JOIN ops.api_key_usage_monthly up
         ON up.scope_key = ('company:' || kb.prepaid_company_id) AND up.period_ym = $1`,
      [periodYm]
    )

    const keys = res.rows.map((row) => {
      let tier: "pro" | "pro_plus" | "studio" | "institutional" | "none" =
        resolveTierFromSku(row.active_sku) ?? "none"
      let monthlyCap = 0
      let scopeKey = `user:${row.user_id}`
      let requestsUsed = Number(row.user_requests_used ?? 0)

      switch (tier) {
        case "pro":
          monthlyCap = ENTITLEMENT_MATRIX.pro.apiReqPerMonth
          break
        case "pro_plus":
          monthlyCap = ENTITLEMENT_MATRIX.pro_plus.apiReqPerMonth
          break
        case "studio":
          monthlyCap = ENTITLEMENT_MATRIX.studio.apiReqPerMonth
          break
        case "institutional":
          monthlyCap = 50_000
          // No default
          break
      }

      if (row.institutional_company_id) {
        tier = "institutional"
        monthlyCap =
          Number(row.institutional_api_cap) > 0
            ? Number(row.institutional_api_cap)
            : 50_000
        scopeKey = `company:${row.institutional_company_id}`
        requestsUsed = Number(row.company_requests_used ?? 0)
      } else if (tier === "none" && row.has_prepaid_6m) {
        tier = "pro"
        monthlyCap = ENTITLEMENT_MATRIX.pro.apiReqPerMonth
        if (row.prepaid_company_id) {
          scopeKey = `company:${row.prepaid_company_id}`
          requestsUsed = Number(row.prepaid_requests_used ?? 0)
        }
      }

      return {
        id: row.id,
        user_id: row.user_id,
        user_email: row.user_email,
        name: row.name,
        key_prefix: row.key_prefix,
        request_count: Number(row.request_count ?? 0),
        revoked_at: row.revoked_at,
        created_at: row.created_at,
        company_name:
          row.institutional_company_name ?? row.member_company_name ?? null,
        effective_tier: tier,
        monthly_cap: monthlyCap,
        scope_key: scopeKey,
        requests_used: requestsUsed,
      }
    })

    return NextResponse.json({ keys, periodYm })
  } catch (err) {
    console.error("[ops/api-keys] GET failed", err)

    return NextResponse.json(
      { error: "Napaka pri nalaganju API ključev." },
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

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = ApiKeyPostSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const data = parsed.data

  if (data.action === "create") {
    if (!data.email && !data.userId) {
      return NextResponse.json(
        { error: "Vnesite e-naslov ali ID uporabnika." },
        { status: 400 }
      )
    }

    const userRes = data.userId
      ? await sql.query<{ id: string; email: string }>(
          `SELECT id, email FROM "user" WHERE id = $1 LIMIT 1`,
          [data.userId]
        )
      : await sql.query<{ id: string; email: string }>(
          `SELECT id, email FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
          [data.email]
        )

    const targetUser = userRes.rows[0]
    if (!targetUser) {
      return NextResponse.json(
        { error: "Uporabnik ne obstaja." },
        { status: 404 }
      )
    }

    const { rawKey, prefix, keyHash } = generateOpsApiKey()
    const keyId = randomUUID()

    await sql.query(
      `INSERT INTO ops.api_key (id, user_id, name, key_prefix, key_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [keyId, targetUser.id, data.label, prefix, keyHash]
    )

    // Return rawKey strictly ONCE; never persist or log it.
    return NextResponse.json({
      ok: true,
      action: "create",
      key: {
        id: keyId,
        user_id: targetUser.id,
        user_email: targetUser.email,
        name: data.label,
        key_prefix: prefix,
      },
      rawKey,
    })
  }

  if (data.action === "revoke") {
    const revoked = await sql.query<{ id: string }>(
      `UPDATE ops.api_key
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE id = $1
       RETURNING id`,
      [data.keyId]
    )

    if (revoked.rows.length === 0) {
      return NextResponse.json(
        { error: "API ključ ne obstaja." },
        { status: 404 }
      )
    }

    return NextResponse.json({ ok: true, action: "revoke", keyId: data.keyId })
  }

  // reset_usage
  const periodYm = data.periodYm ?? getCurrentLjubljanaPeriodYm()
  const updated = await sql.query<{
    scope_key: string
    period_ym: string
    requests_used: number
  }>(
    `INSERT INTO ops.api_key_usage_monthly (scope_key, period_ym, requests_used, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (scope_key, period_ym) DO UPDATE
       SET requests_used = EXCLUDED.requests_used,
           updated_at = now()
     RETURNING scope_key, period_ym, requests_used`,
    [data.scopeKey, periodYm, data.requestsUsed]
  )

  return NextResponse.json({
    ok: true,
    action: "reset_usage",
    usage: updated.rows[0] ?? {
      scope_key: data.scopeKey,
      period_ym: periodYm,
      requests_used: data.requestsUsed,
    },
  })
}
