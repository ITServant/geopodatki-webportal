import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"
import type { ElaborateOpnRuleInput } from "../evaluator/build-elaborate-v1.js"

export const CITY_MUNICIPALITIES_SL = [
  "Ljubljana",
  "Maribor",
  "Celje",
  "Kranj",
  "Koper",
  "Novo mesto",
  "Velenje",
  "Nova Gorica",
  "Krško",
  "Ptuj",
  "Murska Sobota",
  "Slovenj Gradec",
] as const

function normalizeMuniName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^mestna občina\s+/i, "")
    .replace(/^občina\s+/i, "")
    .replace(/\s*-\s*capodistria$/i, "")
    .replaceAll("č", "c")
    .replaceAll("š", "s")
    .replaceAll("ž", "z")
    .trim()
}

const CITY_MUNI_NORMALIZED_SET = new Set(
  CITY_MUNICIPALITIES_SL.map(normalizeMuniName)
)

export function isCityMunicipalityName(
  municipality: string | null | undefined
): boolean {
  if (!municipality) return false

  return CITY_MUNI_NORMALIZED_SET.has(normalizeMuniName(municipality))
}

export type OpnConfidence = "verbatim" | "derived" | "curated" | "unverified"

export interface OpnDecreeArticleItem {
  id: string
  municipalityCode: string
  eupCode: string | null
  nrpCode: string | null
  articleNo: string
  paragraphNo: string | null
  topic: string
  titleSl: string
  verbatimText: string
  parameters: Record<string, unknown>
  citationLocator: string
  uradniListRef: string
  sourceUrl: string | null
  confidence: OpnConfidence
}

export interface DeepOpnResolution {
  isCityMunicipality: boolean
  hasDeepOpnCoverage: boolean
  municipalityCode: string | null
  eupCode: string | null
  eupName: string | null
  opnActRef: string | null
  uradniListRef: string | null
  opnRules: ElaborateOpnRuleInput[]
  decreeArticles: OpnDecreeArticleItem[]
}

export async function resolveDeepOpnForParcel(input: {
  geoSql?: GeoSqlClient | null
  municipality: string
  centroidD96TM: readonly [number, number]
  nrpCodes?: readonly string[]
}): Promise<DeepOpnResolution> {
  const isCityMuni = isCityMunicipalityName(input.municipality)

  if (!input.geoSql) {
    return {
      isCityMunicipality: isCityMuni,
      hasDeepOpnCoverage: false,
      municipalityCode: null,
      eupCode: null,
      eupName: null,
      opnActRef: null,
      uradniListRef: null,
      opnRules: [],
      decreeArticles: [],
    }
  }

  try {
    const zoneRes = await input.geoSql.query<{
      municipality_code: string
      municipality_name: string
      is_city_municipality: boolean
      eup_code: string
      eup_name: string | null
      nrp_code: string
      opn_act_ref: string
      uradni_list_ref: string | null
      source_url: string | null
    }>(
      `SELECT municipality_code, municipality_name, is_city_municipality,
              eup_code, eup_name, nrp_code, opn_act_ref, uradni_list_ref, source_url
       FROM cadastre.opn_eup_zones
       WHERE ST_Intersects(geom, ST_SetSRID(ST_Point($1, $2), 3794))
       LIMIT 3`,
      [input.centroidD96TM[0], input.centroidD96TM[1]]
    )

    const primaryZone = zoneRes.rows[0]
    if (!primaryZone) {
      return {
        isCityMunicipality: isCityMuni,
        hasDeepOpnCoverage: false,
        municipalityCode: null,
        eupCode: null,
        eupName: null,
        opnActRef: null,
        uradniListRef: null,
        opnRules: [],
        decreeArticles: [],
      }
    }

    const nrpCodes = [
      primaryZone.nrp_code,
      ...(input.nrpCodes ?? []).filter((c) => c !== primaryZone.nrp_code),
    ]

    const [articlesRes, rulesRes] = await Promise.all([
      input.geoSql.query<{
        id: string
        municipality_code: string
        eup_code: string | null
        nrp_code: string | null
        article_no: string
        paragraph_no: string | null
        topic: string
        title_sl: string
        verbatim_text: string
        parameters_json: Record<string, unknown> | null
        citation_locator: string
        uradni_list_ref: string
        source_url: string | null
        confidence: OpnConfidence
      }>(
        `SELECT id, municipality_code, eup_code, nrp_code, article_no, paragraph_no,
                topic, title_sl, verbatim_text, parameters_json, citation_locator,
                uradni_list_ref, source_url, confidence
         FROM cadastre.opn_decree_articles
         WHERE municipality_code = $1
           AND (eup_code IS NULL OR eup_code = $2)
           AND (nrp_code IS NULL OR nrp_code = ANY($3))
           AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
         ORDER BY eup_code NULLS LAST, article_no ASC
         LIMIT 30`,
        [primaryZone.municipality_code, primaryZone.eup_code, nrpCodes]
      ),
      input.geoSql.query<{
        rule_id: string
        eup_code: string | null
        nrp_code: string
        parameter: string
        value: string
        source_act: string
        citation_text: string
        citation_locator: string
        confidence: OpnConfidence
        source_url: string | null
      }>(
        `SELECT rule_id, eup_code, nrp_code, parameter, value, source_act,
                citation_text, citation_locator, confidence, source_url
         FROM cadastre_meta.opn_rule
         WHERE municipality_id = $1
           AND (eup_code IS NULL OR eup_code = $2)
           AND nrp_code = ANY($3)
         ORDER BY eup_code NULLS LAST, parameter ASC
         LIMIT 30`,
        [primaryZone.municipality_code, primaryZone.eup_code, nrpCodes]
      ),
    ])

    const decreeArticles: OpnDecreeArticleItem[] = articlesRes.rows.map(
      (a) => ({
        id: a.id,
        municipalityCode: a.municipality_code,
        eupCode: a.eup_code,
        nrpCode: a.nrp_code,
        articleNo: a.article_no,
        paragraphNo: a.paragraph_no,
        topic: a.topic,
        titleSl: a.title_sl,
        verbatimText: a.verbatim_text,
        parameters: a.parameters_json ?? {},
        citationLocator: a.citation_locator,
        uradniListRef: a.uradni_list_ref,
        sourceUrl: a.source_url,
        confidence: a.confidence,
      })
    )

    const opnRulesFromArticles: ElaborateOpnRuleInput[] = decreeArticles.map(
      (a) => ({
        ruleId: `decree-${a.id}`,
        eupCode: a.eupCode,
        nrpCode: a.nrpCode ?? primaryZone.nrp_code,
        parameter: a.topic,
        value: a.titleSl,
        sourceAct: primaryZone.opn_act_ref,
        citationText: a.verbatimText,
        citationLocator: a.citationLocator,
        confidence: a.confidence,
        sourceUrl: a.sourceUrl,
        validFrom: null,
        validTo: null,
      })
    )

    const opnRulesFromMeta: ElaborateOpnRuleInput[] = rulesRes.rows.map(
      (r) => ({
        ruleId: r.rule_id,
        eupCode: r.eup_code,
        nrpCode: r.nrp_code,
        parameter: r.parameter,
        value: r.value,
        sourceAct: r.source_act,
        citationText: r.citation_text,
        citationLocator: r.citation_locator,
        confidence: r.confidence,
        sourceUrl: r.source_url,
        validFrom: null,
        validTo: null,
      })
    )

    const hasDeepOpnCoverage =
      (isCityMuni || primaryZone.is_city_municipality) &&
      decreeArticles.length > 0

    return {
      isCityMunicipality: isCityMuni || primaryZone.is_city_municipality,
      hasDeepOpnCoverage,
      municipalityCode: primaryZone.municipality_code,
      eupCode: primaryZone.eup_code,
      eupName: primaryZone.eup_name,
      opnActRef: primaryZone.opn_act_ref,
      uradniListRef: primaryZone.uradni_list_ref,
      opnRules: [...opnRulesFromArticles, ...opnRulesFromMeta],
      decreeArticles,
    }
  } catch {
    return {
      isCityMunicipality: isCityMuni,
      hasDeepOpnCoverage: false,
      municipalityCode: null,
      eupCode: null,
      eupName: null,
      opnActRef: null,
      uradniListRef: null,
      opnRules: [],
      decreeArticles: [],
    }
  }
}
