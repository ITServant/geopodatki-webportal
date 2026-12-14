import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getGeoSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse } from "@/lib/ops-request"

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

  try {
    const [nrpRes, preRes, totalPreRes, opnRes, archRes] = await Promise.all([
      geoSql.query(
        `SELECT code, label_sl, group_code, is_buildable, is_agricultural, is_forest
         FROM cadastre.nrp_class
         ORDER BY code ASC
         LIMIT 100`
      ),
      geoSql.query(
        `SELECT obcina_sifra, obcina_name, has_decree, uradni_list_ref, response_days, exempts_etazna_lastnina
         FROM cadastre.municipality_preemption
         WHERE has_decree = true
         ORDER BY obcina_name ASC`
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
    console.error("[ops/codelists] query failed:", err)

    return NextResponse.json(
      { error: "Napaka pri branju šifrantov iz geoprostorske baze." },
      { status: 500 }
    )
  }
}
