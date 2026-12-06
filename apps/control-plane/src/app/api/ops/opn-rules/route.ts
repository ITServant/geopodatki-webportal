import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getGeoSqlExecutor, getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const OpnRulePublishSchema = z.object({
  ruleId: z.string().min(1),
  municipalityId: z.string().min(1),
  eupCode: z.string().min(1),
  nrpCode: z.string().min(1),
  parameter: z.string().min(1),
  value: z.string().min(1),
  sourceAct: z.string().min(1),
  citationText: z.string().optional().nullable(),
  citationLocator: z.string().optional().nullable(),
  confidence: z.enum(["verbatim", "derived", "curated", "unverified"]),
  sourceDoc: z.string().optional().nullable(),
  sourceUrl: z.string().optional().nullable(),
  uradniListRef: z.string().optional().nullable(),
  validFrom: z.string().optional().nullable(),
  validTo: z.string().optional().nullable(),
})

const DEFAULT_EVIDENCE_DISTRIBUTION = {
  A: 24,
  B: 38,
  C: 26,
  D: 12,
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const geoSql = getGeoSqlExecutor()
  if (!geoSql) {
    return NextResponse.json({
      rules: [],
      evidenceDistributionPct: DEFAULT_EVIDENCE_DISTRIBUTION,
    })
  }

  try {
    const rulesRes = await geoSql.query(
      `SELECT rule_id, municipality_id, eup_code, nrp_code, parameter, value,
              source_act, citation_text, citation_locator, confidence,
              source_doc, source_url, uradni_list_ref, valid_from, valid_to,
              reviewed_by, reviewed_at
       FROM cadastre_meta.opn_rule
       ORDER BY reviewed_at DESC NULLS LAST, rule_id ASC
       LIMIT 50`
    )

    return NextResponse.json({
      rules: rulesRes.rows,
      evidenceDistributionPct: DEFAULT_EVIDENCE_DISTRIBUTION,
    })
  } catch {
    return NextResponse.json({
      rules: [],
      evidenceDistributionPct: DEFAULT_EVIDENCE_DISTRIBUTION,
    })
  }
}

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const parsed = OpnRulePublishSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid OPN rule payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const appSql = getOpsSqlExecutor()
  const geoSql = getGeoSqlExecutor()
  const actorId = auth.actor ?? "operator"
  const rule = parsed.data

  if (!appSql && !geoSql) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      commandName: "opn_rule.publish",
      ruleId: rule.ruleId,
    })
  }

  const cmdResult = appSql
    ? await executeModOpsCommand(appSql, {
        commandName: "opn_rule.publish",
        idempotencyKey: `opn-${rule.ruleId}-${String(Date.now())}`,
        actorId,
        actorRole: "Operator",
        payload: rule,
      })
    : null

  if (geoSql) {
    await geoSql.query(
      `INSERT INTO cadastre_meta.opn_rule (
         rule_id, municipality_id, eup_code, nrp_code, parameter, value,
         source_act, citation_text, citation_locator, confidence,
         source_doc, source_url, uradni_list_ref, valid_from, valid_to,
         reviewed_by, reviewed_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14, $15,
         $16, now()
       )
       ON CONFLICT (rule_id) DO UPDATE SET
         value = EXCLUDED.value,
         citation_text = EXCLUDED.citation_text,
         citation_locator = EXCLUDED.citation_locator,
         confidence = EXCLUDED.confidence,
         source_doc = EXCLUDED.source_doc,
         source_url = EXCLUDED.source_url,
         uradni_list_ref = EXCLUDED.uradni_list_ref,
         valid_from = EXCLUDED.valid_from,
         valid_to = EXCLUDED.valid_to,
         reviewed_by = EXCLUDED.reviewed_by,
         reviewed_at = now()`,
      [
        rule.ruleId,
        rule.municipalityId,
        rule.eupCode,
        rule.nrpCode,
        rule.parameter,
        rule.value,
        rule.sourceAct,
        rule.citationText ?? null,
        rule.citationLocator ?? null,
        rule.confidence,
        rule.sourceDoc ?? null,
        rule.sourceUrl ?? null,
        rule.uradniListRef ?? null,
        rule.validFrom ?? null,
        rule.validTo ?? null,
        actorId,
      ]
    )
  }

  return NextResponse.json({
    ok: true,
    commandId: cmdResult?.commandId ?? null,
    ruleId: rule.ruleId,
  })
}
