import { NextResponse, type NextRequest } from "next/server"

import { MunicipalityPreemptionPatchSchema } from "@/lib/codelists-schema"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getGeoSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

function buildStatusClause(status: string | null): string | null {
  switch (status) {
    case "verified":
      return `reviewed_by LIKE 'verified_%'`
    case "pending":
      return `reviewed_by = 'pending_verification'`
    case "unverified":
      return `(reviewed_by IS NULL OR reviewed_by = 'unverified_seed' OR (reviewed_by NOT LIKE 'verified_%' AND reviewed_by <> 'pending_verification'))`

    default:
      return null
  }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json({
      nrpClasses: [],
      preemptionDecrees: [],
      totalMunicipalities: 212,
      opnNeedsReview: [],
      archetypeBreakdown: [],
    })
  }

  const statusParam = req.nextUrl.searchParams.get("status")
  const qParam = req.nextUrl.searchParams.get("q")?.trim() ?? ""

  const whereParts: string[] = []
  const preParams: unknown[] = []

  const statusClause = buildStatusClause(statusParam)
  if (statusClause) {
    whereParts.push(statusClause)
  }
  if (qParam.length > 0) {
    preParams.push(`%${qParam}%`)
    const idx = String(preParams.length)
    whereParts.push(
      `(obcina_name ILIKE $${idx} OR obcina_sifra ILIKE $${idx} OR COALESCE(uradni_list_ref, '') ILIKE $${idx})`
    )
  }

  const whereSql =
    whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : ""

  try {
    const [nrpRes, preRes, totalPreRes, opnRes, archRes] = await Promise.all([
      geoSql.query(
        `SELECT code, label_sl, group_code, is_buildable, is_agricultural, is_forest
         FROM cadastre.nrp_class
         ORDER BY code ASC
         LIMIT 100`
      ),
      geoSql.query(
        `SELECT
           obcina_sifra,
           obcina_name,
           has_decree,
           decree_title,
           uradni_list_ref,
           response_days,
           scope_summary_sl,
           exempts_etazna_lastnina,
           reviewed_by,
           as_of::text AS as_of
         FROM cadastre.municipality_preemption
         ${whereSql}
         ORDER BY obcina_name ASC`,
        preParams
      ),
      geoSql.query(
        `SELECT count(*)::int AS cnt FROM cadastre.municipality_preemption`
      ),
      geoSql.query(
        `SELECT municipality_code, municipality_name, eup_code, nrp_code, status, last_hash_checked_at::text
         FROM cadastre.opn_eup_zones
         WHERE status = 'needs_review'
         ORDER BY municipality_code, eup_code
         LIMIT 50`
      ),
      geoSql.query(
        `SELECT archetype, count(*)::int AS cnt
         FROM cadastre.report_cache
         GROUP BY archetype
         ORDER BY cnt DESC`
      ),
    ])

    return NextResponse.json({
      nrpClasses: nrpRes.rows,
      preemptionDecrees: preRes.rows,
      totalMunicipalities: Number(totalPreRes.rows[0]?.cnt ?? 212),
      opnNeedsReview: opnRes.rows,
      archetypeBreakdown: archRes.rows,
    })
  } catch (err) {
    console.error("[ops/codelists] GET failed:", err)

    return NextResponse.json(
      { error: "Napaka pri branju šifrantov iz geoprostorske baze." },
      { status: 500 }
    )
  }
}

export async function PATCH(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = MunicipalityPreemptionPatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki za posodobitev odloka občine.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json(
      { error: "DATABASE_URL_GEO ni nastavljen." },
      { status: 503 }
    )
  }

  const d = parsed.data
  const normalizedDecreeTitle =
    d.decree_title && d.decree_title.length > 0 ? d.decree_title : null
  const normalizedRef =
    d.uradni_list_ref && d.uradni_list_ref.length > 0 ? d.uradni_list_ref : null

  try {
    const updatedRes = await geoSql.query(
      `UPDATE cadastre.municipality_preemption
       SET
         has_decree = $2,
         decree_title = $3,
         uradni_list_ref = $4,
         response_days = $5,
         scope_summary_sl = $6,
         exempts_etazna_lastnina = $7,
         reviewed_by = $8,
         as_of = CURRENT_DATE
       WHERE obcina_sifra = $1
       RETURNING
         obcina_sifra,
         obcina_name,
         has_decree,
         decree_title,
         uradni_list_ref,
         response_days,
         scope_summary_sl,
         exempts_etazna_lastnina,
         reviewed_by,
         as_of::text AS as_of`,
      [
        d.obcina_sifra,
        d.has_decree,
        normalizedDecreeTitle,
        normalizedRef,
        d.response_days,
        d.scope_summary_sl,
        d.exempts_etazna_lastnina,
        d.reviewed_by,
      ]
    )

    const updated = updatedRes.rows[0]
    if (!updated) {
      return NextResponse.json(
        { error: `Občina s šifro ${d.obcina_sifra} ni najdena.` },
        { status: 404 }
      )
    }

    return NextResponse.json({
      ok: true,
      municipality: updated,
    })
  } catch (err) {
    console.error("[ops/codelists] PATCH failed:", err)

    return NextResponse.json(
      { error: "Napaka pri posodabljanju odloka občine." },
      { status: 500 }
    )
  }
}
