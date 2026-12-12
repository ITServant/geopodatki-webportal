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

const RegimeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("restamp"),
    regimeId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal("upsert"),
    id: z.string().min(1).max(128),
    act: z.string().min(1).max(64),
    article: z.string().min(1).max(128),
    titleSl: z.string().min(1).max(500),
    effect: z.string().min(1).max(500),
    appliesTo: z.string().min(1).max(500),
    cutoffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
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
    status: z.enum(["enacted", "proposed", "repealed"]),
    legalBasisUrl: z.string().url().nullable().optional(),
    explanationTemplateSl: z.string().min(1).max(4000),
    restamp: z.boolean().optional(),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json({
      regimes: [],
      rulesSha256: null,
      shortHash: null,
      lastVerifiedAt: null,
      lastVerifiedBy: null,
      pisrsCheckedAt: null,
      pisrsDiffAlert: null,
      unreviewedCount: 0,
      verificationLog: [],
    })
  }

  try {
    const [regimesRes, logsRes] = await Promise.all([
      geoSql.query<LegalizationRegimeRow>(
        `SELECT id, act, article, title_sl, effect, applies_to,
                cutoff_date, filing_deadline_date, effective_from, repealed_at,
                status, conditions_json, evidence_priority_json,
                legal_basis_url, explanation_template_sl,
                reviewed_by, reviewed_at
         FROM cadastre_meta.legalization_regime
         ORDER BY status ASC, cutoff_date DESC, id ASC`
      ),
      geoSql.query<{
        id: string
        rules_sha256: string
        verified_by: string | null
        verified_at: string | Date | null
        pisrs_checked_at: string | Date | null
        pisrs_diff_summary: string | null
      }>(
        `SELECT id, rules_sha256, verified_by, verified_at,
                pisrs_checked_at, pisrs_diff_summary
         FROM cadastre_meta.legalization_verification_log
         ORDER BY COALESCE(verified_at, pisrs_checked_at) DESC NULLS LAST
         LIMIT 10`
      ),
    ])

    const regimes = regimesRes.rows.map(mapRegimeRowToDto)
    const { fullSha256, shortHash } = computeLegalRulesSha256(regimes)

    const verificationLog = logsRes.rows.map((l) => ({
      id: l.id,
      rulesSha256: l.rules_sha256,
      verifiedBy: l.verified_by,
      verifiedAt:
        l.verified_at instanceof Date
          ? l.verified_at.toISOString()
          : (l.verified_at ?? null),
      pisrsCheckedAt:
        l.pisrs_checked_at instanceof Date
          ? l.pisrs_checked_at.toISOString()
          : (l.pisrs_checked_at ?? null),
      pisrsDiffSummary: l.pisrs_diff_summary ?? null,
    }))

    const latestVerified = verificationLog.find((l) => l.verifiedAt !== null)
    const latestPisrs = verificationLog.find((l) => l.pisrsCheckedAt !== null)
    const unreviewedCount = regimes.filter(
      (r) => r.status !== "repealed" && !r.reviewedBy
    ).length

    return NextResponse.json({
      regimes,
      rulesSha256: fullSha256,
      shortHash,
      lastVerifiedAt: latestVerified?.verifiedAt ?? null,
      lastVerifiedBy: latestVerified?.verifiedBy ?? null,
      pisrsCheckedAt: latestPisrs?.pisrsCheckedAt ?? null,
      pisrsDiffAlert: latestPisrs?.pisrsDiffSummary ?? null,
      unreviewedCount,
      verificationLog,
    })
  } catch (err) {
    return NextResponse.json(
      {
        error: "Napaka pri branju režimov legalizacije",
        detail: err instanceof Error ? err.message : String(err),
      },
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

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = RegimeActionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki režima", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const actorId = auth.actor ?? "operator"
  const appSql = getOpsSqlExecutor()
  const geoSql = getGeoSqlExecutor()

  if (!geoSql) {
    return NextResponse.json(
      { error: "DATABASE_URL_GEO ni nastavljen" },
      { status: 503 }
    )
  }

  if (parsed.data.action === "restamp") {
    const targetId = parsed.data.regimeId ?? null
    if (targetId) {
      await geoSql.query(
        `UPDATE cadastre_meta.legalization_regime
         SET reviewed_by = $2, reviewed_at = now()
         WHERE id = $1`,
        [targetId, actorId]
      )
    } else {
      await geoSql.query(
        `UPDATE cadastre_meta.legalization_regime
         SET reviewed_by = $1, reviewed_at = now()
         WHERE status <> 'repealed'`,
        [actorId]
      )
    }

    const updatedRes = await geoSql.query<LegalizationRegimeRow>(
      `SELECT id, act, article, title_sl, effect, applies_to,
              cutoff_date, filing_deadline_date, effective_from, repealed_at,
              status, conditions_json, evidence_priority_json,
              legal_basis_url, explanation_template_sl,
              reviewed_by, reviewed_at
       FROM cadastre_meta.legalization_regime`
    )
    const regimes = updatedRes.rows.map(mapRegimeRowToDto)
    const { fullSha256, shortHash } = computeLegalRulesSha256(regimes)

    await geoSql.query(
      `INSERT INTO cadastre_meta.legalization_verification_log (
         rules_sha256, verified_by, verified_at
       ) VALUES ($1, $2, now())`,
      [fullSha256, actorId]
    )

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
      await executeModOpsCommand(appSql, {
        commandName: "cadastre.regime.set_status",
        idempotencyKey: `regime-restamp:${targetId ?? "all"}:${String(Date.now())}`,
        actorId,
        actorRole: "Operator",
        payload: {
          action: "restamp",
          regimeId: targetId,
          rulesSha256: fullSha256,
          purgedCacheRows: purgedCount,
        },
      })
    }

    return NextResponse.json({
      ok: true,
      rulesSha256: fullSha256,
      shortHash,
      purgedCacheRows: purgedCount,
    })
  }

  const d = parsed.data
  await geoSql.query(
    `INSERT INTO cadastre_meta.legalization_regime (
       id, act, article, title_sl, effect, applies_to,
       cutoff_date, filing_deadline_date, effective_from, repealed_at,
       status, legal_basis_url, explanation_template_sl,
       reviewed_by, reviewed_at
     )
     VALUES (
       $1, $2, $3, $4, $5, $6,
       $7::date, $8::date, $9::date, $10::date,
       $11, $12, $13,
       $14, CASE WHEN $14::text IS NOT NULL THEN now() ELSE NULL END
     )
     ON CONFLICT (id) DO UPDATE SET
       act = EXCLUDED.act,
       article = EXCLUDED.article,
       title_sl = EXCLUDED.title_sl,
       effect = EXCLUDED.effect,
       applies_to = EXCLUDED.applies_to,
       cutoff_date = EXCLUDED.cutoff_date,
       filing_deadline_date = EXCLUDED.filing_deadline_date,
       effective_from = EXCLUDED.effective_from,
       repealed_at = EXCLUDED.repealed_at,
       status = EXCLUDED.status,
       legal_basis_url = EXCLUDED.legal_basis_url,
       explanation_template_sl = EXCLUDED.explanation_template_sl,
       reviewed_by = COALESCE(EXCLUDED.reviewed_by, cadastre_meta.legalization_regime.reviewed_by),
       reviewed_at = CASE WHEN EXCLUDED.reviewed_by IS NOT NULL THEN now() ELSE cadastre_meta.legalization_regime.reviewed_at END`,
    [
      d.id,
      d.act,
      d.article,
      d.titleSl,
      d.effect,
      d.appliesTo,
      d.cutoffDate,
      d.filingDeadlineDate ?? null,
      d.effectiveFrom ?? null,
      d.repealedAt ?? null,
      d.status,
      d.legalBasisUrl ?? null,
      d.explanationTemplateSl,
      d.restamp ? actorId : null,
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
    await executeModOpsCommand(appSql, {
      commandName: "cadastre.regime.upsert",
      idempotencyKey: `regime-upsert:${d.id}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: { ...d, rulesSha256: fullSha256 },
    })
  }

  return NextResponse.json({
    ok: true,
    id: d.id,
    rulesSha256: fullSha256,
    shortHash,
    purgedCacheRows: purgedCount,
  })
}
