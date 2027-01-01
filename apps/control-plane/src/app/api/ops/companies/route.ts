import { executeModOpsCommand, normalizeSiTaxNumber } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const CompanyActionSchema = z.union([
  z.object({
    action: z.enum(["company.verify", "company.merge", "company.mark_stale"]),
    companyId: z.string().uuid(),
    taxNumber: z.string().optional(),
    countryCode: z.string().length(2).optional(),
    isVatPayer: z.boolean().optional(),
    targetCompanyId: z.string().uuid().optional(),
  }),
  z.object({
    action: z.literal("subscription.set_billing_company"),
    subscriptionId: z.string().uuid(),
    billingCompanyId: z.string().uuid().nullable(),
  }),
  z.object({
    action: z.literal("user_company.set_default"),
    userId: z.string().min(1),
    companyId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("company_member.set_role"),
    memberId: z.string().uuid(),
    role: z.enum(["admin", "moderator", "member"]),
  }),
  z.object({
    action: z.literal("company_member.revoke"),
    memberId: z.string().uuid(),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? ""
  const includeTest = req.nextUrl.searchParams.get("include_test") === "true"
  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      companies: [],
      subscriptions: [],
      userCompanies: [],
    })
  }

  const safeQuery = async (text: string, params?: unknown[]) => {
    try {
      return await sql.query(text, params)
    } catch {
      return { rows: [] }
    }
  }

  const normalizedDigits = q.replaceAll(/\s+/g, "").replace(/^SI/i, "")
  const normText = q
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .toLowerCase()
    .trim()
  const likePattern = `%${normText}%`
  const rawLikePattern = `%${q}%`

  const [companiesRes, fursRes, subscriptionsRes, userCompaniesRes] =
    await Promise.all([
      q
        ? safeQuery(
            `SELECT id::text AS id, legal_name, tax_number, is_vat_payer, country_code, status, city, 'ops_company' AS source
             FROM ops.company
             WHERE normalized_name ILIKE $1
                OR legal_name ILIKE $2
                OR tax_number = $3
             ORDER BY (tax_number = $3) DESC, similarity(normalized_name, $4) DESC, legal_name ASC
             LIMIT 15`,
            [likePattern, rawLikePattern, normalizedDigits, normText]
          )
        : safeQuery(
            `SELECT id::text AS id, legal_name, tax_number, is_vat_payer, country_code, status, city, 'ops_company' AS source
             FROM ops.company
             ORDER BY created_at DESC
             LIMIT 25`
          ),
      q
        ? safeQuery(
            `SELECT ('furs:' || tax_id) AS id,
                    name AS legal_name,
                    tax_id AS tax_number,
                    COALESCE(is_vat_payer, false) AS is_vat_payer,
                    'SI' AS country_code,
                    'furs_registry' AS status,
                    city,
                    'furs_registry' AS source
             FROM ops.furs_registry
             WHERE name_normalized ILIKE $1
                OR name ILIKE $2
                OR tax_id = $3
             ORDER BY (tax_id = $3) DESC, similarity(name_normalized, $4) DESC, name ASC
             LIMIT 15`,
            [likePattern, rawLikePattern, normalizedDigits, normText]
          )
        : Promise.resolve({ rows: [] }),
      safeQuery(
        `SELECT s.id, s.user_id, s.sku, s.status, s.current_period_end,
                s.cancel_at_period_end, s.billing_company_id,
                COALESCE(s.is_test_mode, false) AS is_test_mode,
                c.legal_name AS billing_company_name,
                c.tax_number AS billing_company_tax_number,
                COALESCE(
                  (
                    SELECT il.seats_cap
                    FROM ops.org_institutional_license il
                    WHERE il.company_id = s.billing_company_id
                      AND il.status = 'active'
                      AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
                    ORDER BY il.annual_period_end DESC
                    LIMIT 1
                  ),
                  (
                    SELECT fe.limit_int
                    FROM ops.feature_entitlement fe
                    WHERE fe.feature_key = 'seats'
                      AND fe.tier = CASE
                        WHEN s.sku LIKE '%institutional%' THEN 'institutional'
                        WHEN s.sku LIKE 'b2b_studio%' THEN 'studio'
                        WHEN s.sku LIKE 'b2b_pro_plus%' THEN 'pro_plus'
                        WHEN s.sku LIKE 'b2b_pro%' THEN 'pro'
                        ELSE 'free'
                      END
                    LIMIT 1
                  ),
                  1
                )::int AS seats_limit,
                COALESCE((
                  SELECT COUNT(*)::int
                  FROM ops.company_member cm
                  WHERE cm.company_id = s.billing_company_id
                    AND cm.status IN ('active', 'invited')
                ), 0) AS seats_used
         FROM ops.subscription s
         LEFT JOIN ops.company c ON c.id = s.billing_company_id
         WHERE ($1::boolean OR COALESCE(s.is_test_mode, false) = false)
         ORDER BY s.created_at DESC
         LIMIT 30`,
        [includeTest]
      ),
      safeQuery(
        `SELECT cm.id, cm.user_id, cm.company_id, (cm.role = 'owner') AS is_default, cm.role, cm.status,
                c.legal_name, c.tax_number, c.is_vat_payer
         FROM ops.company_member cm
         JOIN ops.company c ON c.id = cm.company_id
         WHERE cm.user_id IS NOT NULL
         ORDER BY (cm.role = 'owner') DESC, cm.invited_at DESC
         LIMIT 40`
      ),
    ])

  const mergedCompanies: Record<string, unknown>[] = []
  const seenTax = new Set<string>()
  for (const row of [...companiesRes.rows, ...fursRes.rows] as Record<
    string,
    unknown
  >[]) {
    const tax = String(row.tax_number ?? "").trim()
    if (tax && seenTax.has(tax)) continue
    if (tax) seenTax.add(tax)
    mergedCompanies.push(row)
  }

  return NextResponse.json({
    companies: mergedCompanies.slice(0, 25),
    subscriptions: subscriptionsRes.rows,
    userCompanies: userCompaniesRes.rows,
  })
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
      { error: "Neveljavni podatki podjetja", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"

  if (body.action === "subscription.set_billing_company") {
    await sql.query(
      `UPDATE ops.subscription
       SET billing_company_id = $2,
           updated_at = now()
       WHERE id = $1`,
      [body.subscriptionId, body.billingCompanyId]
    )

    const cmd = await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `sub-billing:${body.subscriptionId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "subscription.set_billing_company",
        subscriptionId: body.subscriptionId,
        billingCompanyId: body.billingCompanyId,
      },
    })

    return NextResponse.json({ ok: true, ...cmd })
  }

  if (body.action === "user_company.set_default") {
    await sql.query(
      `UPDATE ops.user_company
       SET is_default = (company_id = $2)
       WHERE user_id = $1`,
      [body.userId, body.companyId]
    )

    const cmd = await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `user-company-default:${body.userId}:${body.companyId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "user_company.set_default",
        userId: body.userId,
        companyId: body.companyId,
      },
    })

    return NextResponse.json({ ok: true, ...cmd })
  }

  if (body.action === "company_member.set_role") {
    const res = await sql.query<{ id: string; role: string }>(
      `UPDATE ops.company_member
       SET role = $2
       WHERE id = $1 AND role <> 'owner'
       RETURNING id, role`,
      [body.memberId, body.role]
    )
    if (res.rows.length === 0) {
      return NextResponse.json(
        {
          error:
            "Član ni najden ali pa gre za lastnika podjetja (lastništva ni mogoče spremeniti neposredno).",
        },
        { status: 409 }
      )
    }

    const cmd = await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `member-role:${body.memberId}:${body.role}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "company_member.set_role",
        memberId: body.memberId,
        role: body.role,
      },
    })

    return NextResponse.json({ ok: true, role: body.role, ...cmd })
  }

  if (body.action === "company_member.revoke") {
    const res = await sql.query<{ id: string }>(
      `UPDATE ops.company_member
       SET status = 'revoked', revoked_at = now()
       WHERE id = $1 AND role <> 'owner'
       RETURNING id`,
      [body.memberId]
    )
    if (res.rows.length === 0) {
      return NextResponse.json(
        {
          error:
            "Član ni najden ali pa gre za lastnika podjetja (lastnika ni mogoče odstraniti).",
        },
        { status: 409 }
      )
    }

    const cmd = await executeModOpsCommand(sql, {
      commandName: "company.verify",
      idempotencyKey: `member-revoke:${body.memberId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        action: "company_member.revoke",
        memberId: body.memberId,
      },
    })

    return NextResponse.json({ ok: true, ...cmd, memberStatus: "revoked" })
  }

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
