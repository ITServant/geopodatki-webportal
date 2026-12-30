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

const CITY_MUNI_CODE_BY_NAME: Record<string, string> = {
  ljubljana: "061",
  maribor: "070",
  celje: "011",
  kranj: "052",
  koper: "050",
  "novo mesto": "085",
  velenje: "133",
  "nova gorica": "084",
  krsko: "054",
  ptuj: "096",
  "murska sobota": "080",
  "slovenj gradec": "112",
}

const NUMERIC_NRP_PREFIX_MAP: [string, string[]][] = [
  ["101", ["SS", "SSse", "SSs", "SSsv"]],
  ["102", ["SK", "SKs", "SKj"]],
  ["103", ["SB", "SP", "SS"]],
  ["20", ["CU", "CD", "C"]],
  ["30", ["IG", "IK", "IP", "I"]],
  ["40", ["BC", "BD", "BT", "B"]],
  ["50", ["ZS", "ZP", "ZK", "ZD", "Z"]],
  ["60", ["PC", "PO", "PZ", "P"]],
  ["70", ["K1", "K2", "K"]],
  ["80", ["G"]],
  ["90", ["VC", "VI", "V"]],
]

function expandNrpCodes(rawCodes: readonly string[]): string[] {
  const out = new Set<string>()
  for (const raw of rawCodes) {
    const c = raw.trim()
    if (!c) continue
    out.add(c)
    if (c.length >= 2 && /^[A-Za-z]{2}/.test(c)) {
      out.add(c.slice(0, 2).toUpperCase())
    }
    for (const [prefix, mapped] of NUMERIC_NRP_PREFIX_MAP) {
      if (c.startsWith(prefix)) {
        for (const m of mapped) out.add(m)
      }
    }
  }

  return Array.from(out)
}

export function isCityMunicipalityName(
  municipality: string | null | undefined
): boolean {
  if (!municipality) return false
  const norm = normalizeMuniName(municipality)
  if (CITY_MUNI_NORMALIZED_SET.has(norm)) return true

  return Object.keys(CITY_MUNI_CODE_BY_NAME).some((k) => norm.includes(k))
}

function resolveCityMuniCode(municipality: string): string | null {
  const norm = normalizeMuniName(municipality)
  const exact = CITY_MUNI_CODE_BY_NAME[norm]
  if (exact) return exact
  for (const [key, code] of Object.entries(CITY_MUNI_CODE_BY_NAME)) {
    if (norm.includes(key)) return code
  }

  return null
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
  coveredParcelNumbers?: string[]
  uncoveredParcelNumbers?: string[]
}

/**
 * Strips trailing next-section header bleed and broken fragments sometimes
 * captured by OPN decree scrapers.
 */
export function stripTrailingOpnHeaderBleed(text: string): string {
  return text
    .replace(
      /\s+[a-zčšž]{1,3}\s+in\s+Prilogi\s+\d+\s+tega\s+odloka\.?\s*$/i,
      ""
    )
    .replace(/\s+(?:\d{1,3}\.\s*člen\.?(?:\s*\([^)]{1,80}\))?)\s*$/i, "")
    .replace(/\s+(?:[A-ZČŠŽ0-9][^\n]{0,70}\s*:\s*)$/, "")
    .replace(/\n{2,}(?:\d+(?:\.\d+)*\.?\s+[A-ZČŠŽ][^\n]{0,90})\s*$/, "")
    .trim()
}

const NON_SUBSTANTIVE_OPN_TERMS = [
  "družbeni plan",
  "prehodne in končne",
  "končne določbe",
  "prenehanje veljavnosti",
  "vpogled v odlok",
  "vpogled v ta odlok",
  "hramba odloka",
  "kraj vpogleda",
  "začne veljati",
  "oglaševanj",
  "reklamn",
  "plakatn",
  "nagrobn",
  "pokopališč",
  "jeprca-stanežiče-brod",
  "jeprca - stanežiče - brod",
  "s tem odlokom prenehajo veljati",
] as const

/**
 * Returns false for transitional, repeal, administrative, advertising,
 * cemetery, or stray cross-decree OPN articles so only substantive PIP/usage
 * provisions reach paid reports.
 */
export function isSubstantiveOpnArticle(article: {
  articleNo?: string | null
  titleSl?: string | null
  verbatimText?: string | null
}): boolean {
  const numMatch = /(\d{1,3})/.exec(article.articleNo ?? "")
  const articleNum = numMatch ? Number(numMatch[1]) : null
  if (articleNum !== null && articleNum >= 100 && articleNum <= 115) {
    return false
  }
  const combined =
    `${article.titleSl ?? ""}\n${article.verbatimText ?? ""}`.toLowerCase()

  return NON_SUBSTANTIVE_OPN_TERMS.every((term) => !combined.includes(term))
}

/**
 * Shared OPN article heading formatter used identically by /analiza and PDF v4.
 * Deduplicates repeated leading prefixes like "13. člen, 6. odst. — 13. člen (6) ...".
 */
export function formatOpnArticleHeading(art: {
  articleNo?: string | null
  paragraphNo?: string | null
  topic?: string | null
  titleSl?: string | null
}): string {
  const rawNo = (art.articleNo ?? "").trim()
  const numMatch = /(\d{1,3}[a-z]?)/i.exec(rawNo)
  const articlePart = numMatch ? `${numMatch[1]}. člen` : (art.topic ?? "")
  const rawPar = (art.paragraphNo ?? "")
    .replaceAll(/[()]/g, "")
    .replace(/odst\.?/i, "")
    .trim()
  const parPart = rawPar ? `${rawPar}. odst.` : ""
  let cleanTitle = (art.titleSl ?? "").trim()
  cleanTitle = cleanTitle
    .replace(/^(?:\d{1,3}[a-z]?\.?\s*(?:člen\.?\s*)+)+/i, "")
    .replace(/^\(\s*\d{1,2}\s*\)\s*/i, "")
    .replace(/^(?:\d{1,3}[a-z]?\.?\s*člen\.?\s*)+/i, "")
    .replace(/^[-–—:\s]+/, "")
    .trim()
  const prefix = [articlePart, parPart].filter(Boolean).join(", ")
  if (prefix && cleanTitle) return `${prefix} — ${cleanTitle}`

  return prefix || cleanTitle || "Člen OPN"
}

/**
 * Cleans verbatim OPN article body text and truncates safely at a word boundary.
 * Strips trailing stray page numbers (e.g. " 16") and duplicate trailing article headers.
 */
export function cleanOpnArticleBody(rawText: string, maxLen = 900): string {
  const cleaned = rawText
    .replaceAll(/\$\s*([^$]*?)\s*\$/g, (_m, inner: string) =>
      inner
        .replaceAll(/;+\s*$/g, "")
        .replaceAll(/\s*=\s*/g, " = ")
        .trim()
    )
    .replaceAll("$", "")
    .replaceAll(/(?:&lt;|<){2,}|(?:&gt;|>){2,}|<\/>/gi, "")
    .replaceAll(/[‹›]{2,}/g, "")
    .replaceAll(/»\s*$/g, "")
    .replaceAll(/^\s*«/g, "")
    .replaceAll(/[<>]+$/g, "")
    .replaceAll(/^[<>]+/g, "")
    .replaceAll(/\s*(?:Tabela\s+\d+\s*:?\s*)+$/gi, "")
    .replaceAll(/\bTabela\s+\d+\s*(?=[.,;:]|\s|$)/gi, "")
    .replaceAll(/\b(odst\.)\s+a\s+odloka\.?/gi, "$1")
    .replace(/\s+a\s+odloka\.?\s*$/i, ".")
    .replace(
      /\s+[a-zčšž]{1,3}\s+in\s+Prilogi\s+\d+\s+tega\s+odloka\.?\s*$/i,
      ""
    )
    .replace(/\s+(?:\d{1,3}\.\s*člen\.?(?:\s*\([^)]{1,80}\))?)\s*$/i, "")
    .replace(/\s+\d{1,3}\s*$/, "")
    .replaceAll(/\s*(Preglednica\s+(?:6|10)\s*[:–—-]?)/gi, "\n$1 ")
    .replaceAll(/[ \t]+/g, " ")
    .replaceAll(/\n\s+/g, "\n")
    .trim()

  if (cleaned.length <= maxLen) return cleaned

  const slice = cleaned.slice(0, maxLen)
  const lastSpace = slice.lastIndexOf(" ")
  const cut =
    lastSpace > Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : slice

  return `${cut.replace(/[,;:\-–—\s]+$/, "")}…`
}

export async function resolveDeepOpnForParcel(input: {
  geoSql?: GeoSqlClient | null
  municipality: string
  centroidD96TM: readonly [number, number]
  nrpCodes?: readonly string[]
  koId?: number | null
  parcelEids?: readonly string[]
  parcelNumbers?: readonly string[]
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
    const cleanEids = (input.parcelEids ?? [])
      .map((e) => e.trim())
      .filter(Boolean)
    const cleanParcelNums = (input.parcelNumbers ?? [])
      .map((n) => n.trim())
      .filter(Boolean)
    const hasParcelScope =
      cleanEids.length > 0 ||
      (typeof input.koId === "number" && cleanParcelNums.length > 0)
    const zoneRes = hasParcelScope
      ? await input.geoSql.query<{
          municipality_code: string
          municipality_name: string
          is_city_municipality: boolean
          eup_code: string
          eup_name: string | null
          nrp_code: string
          opn_act_ref: string
          uradni_list_ref: string | null
          source_url: string | null
          parcel_number: string | null
        }>(
          `SELECT z.municipality_code, z.municipality_name, z.is_city_municipality,
                  z.eup_code, z.eup_name, z.nrp_code, z.opn_act_ref, z.uradni_list_ref, z.source_url,
                  p.parcel_number
           FROM cadastre.parcels p
           JOIN cadastre.opn_eup_zones z
             ON ST_Intersects(z.geom, p.geom)
            AND COALESCE(z.nrp_code, '') <> '10520'
           WHERE (COALESCE(array_length($1::text[], 1), 0) > 0 AND p.eid = ANY($1::text[]))
              OR ($2::int IS NOT NULL AND COALESCE(array_length($3::text[], 1), 0) > 0 AND p.ko_id = $2 AND p.parcel_number = ANY($3::text[]))
           ORDER BY ST_Area(ST_Intersection(z.geom, p.geom)) DESC
           LIMIT 10`,
          [cleanEids, input.koId ?? null, cleanParcelNums]
        )
      : await input.geoSql.query<{
          municipality_code: string
          municipality_name: string
          is_city_municipality: boolean
          eup_code: string
          eup_name: string | null
          nrp_code: string
          opn_act_ref: string
          uradni_list_ref: string | null
          source_url: string | null
          parcel_number: string | null
        }>(
          `SELECT municipality_code, municipality_name, is_city_municipality,
                    eup_code, eup_name, nrp_code, opn_act_ref, uradni_list_ref, source_url,
                    NULL::text AS parcel_number
             FROM cadastre.opn_eup_zones
             WHERE COALESCE(nrp_code, '') <> '10520'
               AND ST_Intersects(
                 geom,
                 CASE
                   WHEN $1 < 1000 AND $2 < 1000
                     THEN ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), 4326), 3794)
                   ELSE ST_SetSRID(ST_Point($1, $2), 3794)
                 END
               )
             LIMIT 3`,
          [input.centroidD96TM[0], input.centroidD96TM[1]]
        )

    const primaryZone = zoneRes.rows[0]
    const fallbackMuniCode = resolveCityMuniCode(input.municipality)
    const resolvedMuniCode = primaryZone?.municipality_code ?? fallbackMuniCode
    if (!resolvedMuniCode) {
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

    const nrpCodes = expandNrpCodes([
      ...(primaryZone ? [primaryZone.nrp_code] : []),
      ...(input.nrpCodes ?? []),
    ])
    const eupCodeParam = primaryZone?.eup_code ?? "__NONE__"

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
         WHERE (municipality_code = $1 OR ltrim(municipality_code, '0') = ltrim($1, '0'))
           AND (eup_code IS NULL OR eup_code = $2)
           AND (nrp_code IS NULL OR nrp_code = ANY($3))
           AND confidence = 'verbatim'
           AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
         ORDER BY eup_code NULLS LAST, nrp_code NULLS LAST, article_no ASC
         LIMIT 30`,
        [resolvedMuniCode, eupCodeParam, nrpCodes]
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
         WHERE (municipality_id = $1 OR ltrim(municipality_id, '0') = ltrim($1, '0'))
           AND (eup_code IS NULL OR eup_code = $2)
           AND nrp_code = ANY($3)
         ORDER BY eup_code NULLS LAST, parameter ASC
         LIMIT 30`,
        [resolvedMuniCode, eupCodeParam, nrpCodes]
      ),
    ])

    let articleRows = articlesRes.rows
    if (articleRows.length === 0) {
      const generalRes = await input.geoSql.query<(typeof articleRows)[number]>(
        `SELECT id, municipality_code, eup_code, nrp_code, article_no, paragraph_no,
                topic, title_sl, verbatim_text, parameters_json, citation_locator,
                uradni_list_ref, source_url, confidence
         FROM cadastre.opn_decree_articles
         WHERE (municipality_code = $1 OR ltrim(municipality_code, '0') = ltrim($1, '0'))
           AND eup_code IS NULL
           AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
         ORDER BY nrp_code NULLS LAST, article_no ASC
         LIMIT 20`,
        [resolvedMuniCode]
      )
      articleRows = generalRes.rows
    }

    const decreeArticles: OpnDecreeArticleItem[] = articleRows
      .map((a) => ({
        id: a.id,
        municipalityCode: a.municipality_code,
        eupCode: a.eup_code,
        nrpCode: a.nrp_code,
        articleNo: a.article_no,
        paragraphNo: a.paragraph_no,
        topic: a.topic,
        titleSl: stripTrailingOpnHeaderBleed(a.title_sl),
        verbatimText: stripTrailingOpnHeaderBleed(a.verbatim_text),
        parameters: a.parameters_json ?? {},
        citationLocator: a.citation_locator,
        uradniListRef: a.uradni_list_ref,
        sourceUrl: a.source_url,
        confidence: a.confidence,
      }))
      .filter((a) => isSubstantiveOpnArticle(a))
      .slice(0, 10)

    const opnRulesFromArticles: ElaborateOpnRuleInput[] = decreeArticles.map(
      (a) => ({
        ruleId: `decree-${a.id}`,
        eupCode: a.eupCode,
        nrpCode: a.nrpCode ?? primaryZone?.nrp_code ?? "SS",
        parameter: a.topic,
        value: a.titleSl,
        sourceAct:
          primaryZone?.opn_act_ref ?? decreeArticles[0]?.uradniListRef ?? "",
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

    const hasVerbatimArticle = decreeArticles.some(
      (a) => a.confidence === "verbatim"
    )
    const hasDeepOpnCoverage =
      Boolean(primaryZone) &&
      (isCityMuni || (primaryZone?.is_city_municipality ?? false)) &&
      hasVerbatimArticle

    const matchedParcelNums = new Set(
      zoneRes.rows
        .map((r) => r.parcel_number)
        .filter((pn): pn is string => Boolean(pn))
    )
    const inputParcelNums = input.parcelNumbers ?? []
    const coveredParcelNumbers = hasDeepOpnCoverage
      ? inputParcelNums.filter((pn) => matchedParcelNums.has(pn))
      : []
    const uncoveredParcelNumbers = hasDeepOpnCoverage
      ? inputParcelNums.filter((pn) => !matchedParcelNums.has(pn))
      : [...inputParcelNums]

    return {
      isCityMunicipality:
        isCityMuni || (primaryZone?.is_city_municipality ?? false),
      hasDeepOpnCoverage,
      municipalityCode: resolvedMuniCode,
      eupCode: primaryZone?.eup_code ?? null,
      eupName: primaryZone?.eup_name ?? null,
      opnActRef:
        primaryZone?.opn_act_ref ?? decreeArticles[0]?.uradniListRef ?? null,
      uradniListRef:
        primaryZone?.uradni_list_ref ??
        decreeArticles[0]?.uradniListRef ??
        null,
      opnRules: [...opnRulesFromArticles, ...opnRulesFromMeta],
      decreeArticles,
      coveredParcelNumbers,
      uncoveredParcelNumbers,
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
