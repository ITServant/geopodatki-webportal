import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  computeLegalRulesSha256,
  mapRegimeRowToDto,
  type LegalizationRegimeRow,
} from "@/lib/legalization-regimes"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getGeoSqlExecutor, getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const RegimePatchSchema = z.object({
  cutoffDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  filingDeadlineDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  effectiveFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  repealedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  status: z.enum(["enacted", "proposed", "repealed"]).optional(),
  explanationTemplateSl: z.string().min(1).max(4000).optional(),
  titleSl: z.string().min(1).max(500).optional(),
  effect: z.string().min(1).max(500).optional(),
  appliesTo: z.string().min(1).max(500).optional(),
  legalBasisUrl: z.string().url().nullable().optional(),
  restamp: z.boolean().optional(),
})

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const { id } = await context.params
  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json({ regime: null, history: [] })
  }

  const [regimeRes, historyRes] = await Promise.all([
    geoSql.query<LegalizationRegimeRow>(
      `SELECT id, act, article, title_sl, effect, applies_to,
              cutoff_date, filing_deadline_date, effective_from, repealed_at,
              status, conditions_json, evidence_priority_json,
              legal_basis_url, explanation_template_sl,
              reviewed_by, reviewed_at
       FROM cadastre_meta.legalization_regime
       WHERE id = $1
       LIMIT 1`,
      [id]
    ),
    geoSql.query(
      `SELECT history_id, operation, status, cutoff_date,
              filing_deadline_date, effective_from, repealed_at,
              reviewed_by, reviewed_at, recorded_at
       FROM cadastre_meta.legalization_regime_history
       WHERE regime_id = $1
       ORDER BY recorded_at DESC
       LIMIT 20`,
      [id]
    ),
  ])

  const row = regimeRes.rows[0]
  if (!row) {
    return NextResponse.json(
      { error: "Režim legalizacije ni najden" },
      { status: 404 }
    )
  }

  return NextResponse.json({
    regime: mapRegimeRowToDto(row),
    history: historyRes.rows,
  })
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const { id } = await context.params
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = RegimePatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki za posodobitev",
        issues: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json(
      { error: "DATABASE_URL_GEO ni nastavljen" },
      { status: 503 }
    )
  }

  const existingRes = await geoSql.query<LegalizationRegimeRow>(
    `SELECT id, act, article, title_sl, effect, applies_to,
            cutoff_date, filing_deadline_date, effective_from, repealed_at,
            status, conditions_json, evidence_priority_json,
            legal_basis_url, explanation_template_sl,
            reviewed_by, reviewed_at
     FROM cadastre_meta.legalization_regime
     WHERE id = $1
     LIMIT 1`,
    [id]
  )

  const existing = existingRes.rows[0]
  if (!existing) {
    return NextResponse.json(
      { error: "Režim legalizacije ni najden" },
      { status: 404 }
    )
  }

  const d = parsed.data
  const actorId = auth.actor ?? "operator"
  const appSql = getOpsSqlExecutor()

  const currentDto = mapRegimeRowToDto(existing)
  const nextCutoff = d.cutoffDate ?? currentDto.cutoffDate
  const nextFiling =
    "filingDeadlineDate" in d
      ? (d.filingDeadlineDate ?? null)
      : currentDto.filingDeadlineDate
  const nextEffective =
    "effectiveFrom" in d ? (d.effectiveFrom ?? null) : currentDto.effectiveFrom
  const nextRepealed =
    "repealedAt" in d ? (d.repealedAt ?? null) : currentDto.repealedAt
  const nextStatus = d.status ?? currentDto.status
  const nextExplanation =
    d.explanationTemplateSl ?? currentDto.explanationTemplateSl
  const nextTitle = d.titleSl ?? currentDto.titleSl
  const nextEffect = d.effect ?? currentDto.effect
  const nextAppliesTo = d.appliesTo ?? currentDto.appliesTo
  const nextBasisUrl =
    "legalBasisUrl" in d ? (d.legalBasisUrl ?? null) : currentDto.legalBasisUrl

  const updatedRowRes = await geoSql.query<LegalizationRegimeRow>(
    `UPDATE cadastre_meta.legalization_regime
     SET cutoff_date = $2::date,
         filing_deadline_date = $3::date,
         effective_from = $4::date,
         repealed_at = $5::date,
         status = $6,
         explanation_template_sl = $7,
         title_sl = $8,
         effect = $9,
         applies_to = $10,
         legal_basis_url = $11,
         reviewed_by = CASE WHEN $12::boolean THEN $13 ELSE reviewed_by END,
         reviewed_at = CASE WHEN $12::boolean THEN now() ELSE reviewed_at END
     WHERE id = $1
     RETURNING id, act, article, title_sl, effect, applies_to,
               cutoff_date, filing_deadline_date, effective_from, repealed_at,
               status, conditions_json, evidence_priority_json,
               legal_basis_url, explanation_template_sl,
               reviewed_by, reviewed_at`,
    [
      id,
      nextCutoff,
      nextFiling,
      nextEffective,
      nextRepealed,
      nextStatus,
      nextExplanation,
      nextTitle,
      nextEffect,
      nextAppliesTo,
      nextBasisUrl,
      Boolean(d.restamp),
      actorId,
    ]
  )

  const allRes = await geoSql.query<LegalizationRegimeRow>(
    `SELECT id, act, article, title_sl, effect, applies_to,
            cutoff_date, filing_deadline_date, effective_from, repealed_at,
            status, conditions_json, evidence_priority_json,
            legal_basis_url, explanation_template_sl,
            reviewed_by, reviewed_at
     FROM cadastre_meta.legalization_regime`
  )
  const regimes = allRes.rows.map(mapRegimeRowToDto)
  const { fullSha256, shortHash } = computeLegalRulesSha256(regimes)

  if (d.restamp) {
    await geoSql.query(
      `INSERT INTO cadastre_meta.legalization_verification_log (
         rules_sha256, verified_by, verified_at
       ) VALUES ($1, $2, now())`,
      [fullSha256, actorId]
    )
  }

  let purgedCount = 0
  try {
    const purgedRes = await geoSql.query<{ id: string }>(
      `DELETE FROM cadastre.parcel_report_cache
       WHERE legal_rules_sha256 <> $1
       RETURNING parcel_eid AS id`,
      [fullSha256]
    )
    purgedCount = purgedRes.rows.length
  } catch {
    // parcel_report_cache is optional in isolated test environments
  }

  if (appSql) {
    const commandName =
      d.status && d.status !== currentDto.status
        ? "cadastre.regime.set_status"
        : "cadastre.regime.upsert"

    await executeModOpsCommand(appSql, {
      commandName,
      idempotencyKey: `regime-patch:${id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        regimeId: id,
        changes: d,
        rulesSha256: fullSha256,
        purgedCacheRows: purgedCount,
      },
    })
  }

  return NextResponse.json({
    ok: true,
    regime: mapRegimeRowToDto(updatedRowRes.rows[0]!),
    rulesSha256: fullSha256,
    shortHash,
    purgedCacheRows: purgedCount,
  })
}
