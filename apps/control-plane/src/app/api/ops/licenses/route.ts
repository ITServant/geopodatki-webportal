import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  getCurrentLjubljanaPeriodYm,
  UpsertLicenseSchema,
} from "@/lib/cockpit-helpers"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

export const LicenseMemberActionSchema = z.object({
  action: z.enum(["add_member", "remove_member"]),
  companyId: z.string().uuid(),
  email: z.string().trim().email().max(200).optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  role: z.enum(["owner", "admin", "moderator", "member"]).default("member"),
})

export interface LicenseMemberRow {
  id: string
  company_id: string
  user_id: string | null
  invited_email: string
  role: string
  status: string
  accepted_at: string | null
}

export interface LicenseListRow {
  id: string
  company_id: string
  legal_name: string
  tax_number: string | null
  status: "draft" | "active" | "expired" | "revoked"
  annual_period_start: string
  annual_period_end: string
  ujp_eracun_ref: string | null
  purchase_order_ref: string | null
  zjn3_threshold_cap_eur: number
  tax_regime: "non_vat" | "vat"
  seats_cap: number
  monthly_reports_cap: number
  monthly_api_req_cap: number
  notes: string | null
  active_members_count: number
  api_requests_used: number
  created_at: string
  updated_at: string
  members?: LicenseMemberRow[]
}

function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .toLowerCase()
    .trim()
}

function cleanSiTax(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = raw.replaceAll(/\s+/g, "").replace(/^SI/i, "")

  return /^\d{8}$/.test(cleaned) ? cleaned : null
}

async function resolveOrCreateCompany(
  sql: NonNullable<ReturnType<typeof getOpsSqlExecutor>>,
  input: {
    companyId?: string | null
    fursTaxId?: string | null
    companyName?: string | null
    companyTaxNumber?: string | null
  }
): Promise<string | null> {
  if (input.companyId) {
    const check = await sql.query<{ id: string }>(
      `SELECT id FROM ops.company WHERE id = $1 LIMIT 1`,
      [input.companyId]
    )

    return check.rows[0]?.id ?? null
  }

  const tax = cleanSiTax(input.fursTaxId ?? input.companyTaxNumber)
  if (tax) {
    const existing = await sql.query<{ id: string }>(
      `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
      [tax]
    )
    if (existing.rows[0]?.id) return existing.rows[0].id

    try {
      const fursRes = await sql.query<{
        tax_id: string
        registration_no: string | null
        name: string
        name_normalized: string
        address: string | null
        postal_code: string | null
        city: string | null
        legal_form: string | null
        is_vat_payer: boolean
      }>(
        `SELECT tax_id, registration_no, name, name_normalized, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.furs_registry
         WHERE tax_id = $1
         LIMIT 1`,
        [tax]
      )
      const furs = fursRes.rows[0]
      if (furs) {
        const ins = await sql.query<{ id: string }>(
          `INSERT INTO ops.company (
             legal_name, normalized_name, tax_number, is_vat_payer,
             registration_number, legal_form, address, postal_code, city,
             country_code, status, source
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'SI', 'verified', 'prs_public')
           ON CONFLICT (country_code, tax_number) WHERE tax_number IS NOT NULL DO NOTHING
           RETURNING id`,
          [
            furs.name,
            furs.name_normalized,
            furs.tax_id,
            furs.is_vat_payer,
            furs.registration_no,
            furs.legal_form,
            furs.address,
            furs.postal_code,
            furs.city,
          ]
        )
        if (ins.rows[0]?.id) return ins.rows[0].id

        const recheck = await sql.query<{ id: string }>(
          `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
          [tax]
        )
        if (recheck.rows[0]?.id) return recheck.rows[0].id
      }
    } catch {
      // Fallback to manual creation if FURS registry lookup fails
    }
  }

  if (input.companyName && input.companyName.trim().length >= 2) {
    const legalName = input.companyName.trim()
    const ins = await sql.query<{ id: string }>(
      `INSERT INTO ops.company (
         legal_name, normalized_name, tax_number, country_code, status, source
       ) VALUES ($1, $2, $3, 'SI', 'pending', 'manual')
       RETURNING id`,
      [legalName, normalizeName(legalName), tax]
    )

    return ins.rows[0]?.id ?? null
  }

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
    return NextResponse.json({ licenses: [], periodYm })
  }

  try {
    const [licensesRes, membersRes] = await Promise.all([
      sql.query<LicenseListRow>(
        `SELECT l.id,
                l.company_id,
                c.legal_name,
                c.tax_number,
                l.status,
                l.annual_period_start::text AS annual_period_start,
                l.annual_period_end::text AS annual_period_end,
                l.ujp_eracun_ref,
                l.purchase_order_ref,
                l.zjn3_threshold_cap_eur,
                l.tax_regime,
                l.seats_cap,
                l.monthly_reports_cap,
                l.monthly_api_req_cap,
                l.notes,
                l.created_at,
                l.updated_at,
                COALESCE((
                  SELECT COUNT(*)::int
                  FROM ops.company_member cm
                  WHERE cm.company_id = l.company_id
                    AND cm.status = 'active'
                ), 0) AS active_members_count,
                COALESCE(u.requests_used, 0)::int AS api_requests_used
         FROM ops.org_institutional_license l
         JOIN ops.company c ON c.id = l.company_id
         LEFT JOIN ops.api_key_usage_monthly u
           ON u.scope_key = ('company:' || l.company_id::text)
          AND u.period_ym = $1
         ORDER BY
           CASE l.status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
           l.annual_period_end DESC,
           l.updated_at DESC
         LIMIT 200`,
        [periodYm]
      ),
      sql.query<LicenseMemberRow>(
        `SELECT id, company_id, user_id, invited_email, role, status, accepted_at
         FROM ops.company_member
         WHERE status = 'active'
           AND company_id IN (SELECT company_id FROM ops.org_institutional_license)
         ORDER BY (role = 'owner') DESC, invited_email ASC`
      ),
    ])

    const membersByCompany = new Map<string, LicenseMemberRow[]>()
    for (const m of membersRes.rows) {
      const list = membersByCompany.get(m.company_id) ?? []
      list.push(m)
      membersByCompany.set(m.company_id, list)
    }

    const licenses = licensesRes.rows.map((row) => ({
      ...row,
      active_members_count: Number(row.active_members_count ?? 0),
      api_requests_used: Number(row.api_requests_used ?? 0),
      members: membersByCompany.get(row.company_id) ?? [],
    }))

    return NextResponse.json({ licenses, periodYm })
  } catch (err) {
    console.error("[ops/licenses] GET failed", err)

    return NextResponse.json(
      { error: "Napaka pri nalaganju licenc." },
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

  const action =
    typeof rawBody === "object" && rawBody !== null && "action" in rawBody
      ? String((rawBody as { action?: unknown }).action ?? "")
      : ""

  if (action === "add_member" || action === "remove_member") {
    const parsedMember = LicenseMemberActionSchema.safeParse(rawBody)
    if (!parsedMember.success) {
      return NextResponse.json(
        {
          error: "Neveljavni podatki člana.",
          issues: parsedMember.error.issues,
        },
        { status: 400 }
      )
    }

    const { companyId, email, userId, role } = parsedMember.data
    const actorId = auth.actor ?? "operator"

    if (action === "add_member") {
      if (!email && !userId) {
        return NextResponse.json(
          { error: "Vnesite e-naslov ali ID uporabnika." },
          { status: 400 }
        )
      }

      const userRes = userId
        ? await sql.query<{ id: string; email: string }>(
            `SELECT id, email FROM "user" WHERE id = $1 LIMIT 1`,
            [userId]
          )
        : await sql.query<{ id: string; email: string }>(
            `SELECT id, email FROM "user" WHERE lower(email) = lower($1) LIMIT 1`,
            [email]
          )

      const targetUser = userRes.rows[0]
      if (!targetUser) {
        return NextResponse.json(
          { error: "Uporabnik s tem e-naslovom ne obstaja." },
          { status: 404 }
        )
      }

      const normalizedEmail = targetUser.email.toLowerCase().trim()
      await sql.query(
        `INSERT INTO ops.company_member (
           company_id, user_id, invited_email, role, status, invited_by, accepted_at, revoked_at
         ) VALUES ($1, $2, $3, $4, 'active', $5, now(), NULL)
         ON CONFLICT (company_id, invited_email) DO UPDATE
           SET user_id = EXCLUDED.user_id,
               status = 'active',
               role = CASE
                 WHEN ops.company_member.role = 'owner' THEN 'owner'
                 ELSE EXCLUDED.role
               END,
               accepted_at = COALESCE(ops.company_member.accepted_at, now()),
               revoked_at = NULL`,
        [companyId, targetUser.id, normalizedEmail, role, actorId]
      )

      return NextResponse.json({
        ok: true,
        action: "add_member",
        companyId,
        userId: targetUser.id,
        email: normalizedEmail,
      })
    }

    // remove_member
    if (!email && !userId) {
      return NextResponse.json(
        { error: "Vnesite e-naslov ali ID uporabnika za odstranitev." },
        { status: 400 }
      )
    }

    const removed = await sql.query<{ id: string }>(
      `UPDATE ops.company_member
       SET status = 'revoked', revoked_at = now()
       WHERE company_id = $1
         AND (
           ($2::text IS NOT NULL AND user_id = $2)
           OR ($3::text IS NOT NULL AND lower(invited_email) = lower($3))
         )
         AND status <> 'revoked'
       RETURNING id`,
      [companyId, userId ?? null, email ?? null]
    )

    if (removed.rows.length === 0) {
      return NextResponse.json(
        { error: "Aktivni član ni bil najden." },
        { status: 404 }
      )
    }

    return NextResponse.json({
      ok: true,
      action: "remove_member",
      companyId,
      removedCount: removed.rows.length,
    })
  }

  const parsed = UpsertLicenseSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki licence.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const data = parsed.data

  if (data.id) {
    const updated = await sql.query(
      `UPDATE ops.org_institutional_license
       SET status = $2,
           annual_period_start = $3::date,
           annual_period_end = $4::date,
           seats_cap = $5,
           monthly_reports_cap = $6,
           monthly_api_req_cap = $7,
           purchase_order_ref = $8,
           ujp_eracun_ref = $9,
           zjn3_threshold_cap_eur = $10,
           tax_regime = $11,
           notes = $12,
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        data.id,
        data.status,
        data.annual_period_start,
        data.annual_period_end,
        data.seats_cap,
        data.monthly_reports_cap,
        data.monthly_api_req_cap,
        data.purchase_order_ref ?? null,
        data.ujp_eracun_ref ?? null,
        data.zjn3_threshold_cap_eur,
        data.tax_regime,
        data.notes ?? null,
      ]
    )

    if (updated.rows.length === 0) {
      return NextResponse.json(
        { error: "Licenca ne obstaja." },
        { status: 404 }
      )
    }

    return NextResponse.json({ ok: true, license: updated.rows[0] })
  }

  const resolvedCompanyId = await resolveOrCreateCompany(sql, {
    companyId: data.companyId,
    fursTaxId: data.fursTaxId,
    companyName: data.companyName,
    companyTaxNumber: data.companyTaxNumber,
  })

  if (!resolvedCompanyId) {
    return NextResponse.json(
      {
        error:
          "Izberite obstoječe podjetje, vnesite veljavno 8-mestno davčno številko (FURS) ali ime podjetja.",
      },
      { status: 400 }
    )
  }

  const inserted = await sql.query(
    `INSERT INTO ops.org_institutional_license (
       company_id, status, annual_period_start, annual_period_end,
       ujp_eracun_ref, purchase_order_ref, zjn3_threshold_cap_eur,
       tax_regime, seats_cap, monthly_reports_cap, monthly_api_req_cap, notes
     ) VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING *`,
    [
      resolvedCompanyId,
      data.status,
      data.annual_period_start,
      data.annual_period_end,
      data.ujp_eracun_ref ?? null,
      data.purchase_order_ref ?? null,
      data.zjn3_threshold_cap_eur,
      data.tax_regime,
      data.seats_cap,
      data.monthly_reports_cap,
      data.monthly_api_req_cap,
      data.notes ?? null,
    ]
  )

  return NextResponse.json({ ok: true, license: inserted.rows[0] })
}
