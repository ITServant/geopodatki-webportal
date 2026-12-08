const NRP_CODE_RE =
  /\b(SSse|SSsv|SS|SK|SB|SC|CU|CD|IG|IP|IK|BT|BC|ZS|ZP|ZK|K1|K2|VC|PC|PO)\b/

const EUP_CODE_RE = /\b([A-ZČŠŽ]{2,4}[-_]\d{1,4}(?:\/\d+)?)\b/

function parseSlDecimal(raw) {
  const num = Number(String(raw).replace(",", "."))

  return Number.isFinite(num) ? num : null
}

/**
 * Classifies a Slovenian OPN paragraph into the exact schema enum from
 * packages/mod-cadastre/drizzle/0003_drsv_hazards_and_opn_decree.sql.
 */
export function classifyOpnTopic(text) {
  const lower = text.toLowerCase()
  if (/faktor\s+zazidanosti|faktor\s+izrabe|\bfz\b|\bfi\b/.test(lower)) {
    return "fz_fi"
  }
  if (/etažnost|višina\s+stavb|sleme|venec|\bp\s*\+\s*\d/.test(lower)) {
    return "visina_etaznost"
  }
  if (/odmik|regulacijsk[ao]\s+linij|gradben[ao]\s+linij/.test(lower)) {
    return "odmiki"
  }
  if (/parkirn[a-zčšž]*\s+mest|\bpm\b|garaž/.test(lower)) {
    return "parkiranje"
  }
  if (/zelen[aei]\s+površin|faktor\s+zelenih|fzp/.test(lower)) {
    return "zelene_povrsine"
  }
  if (/streh|naklon\s+streh|fasad|oblikovanj/.test(lower)) {
    return "oblikovanje"
  }
  if (/komunaln[ao]\s+oprem|vodovod|kanalizacij|elektro/.test(lower)) {
    return "komunalna_oprema"
  }
  if (/varstv|poplav|plaz|kulturn[ae]\s+dedišč|vodovarstven/.test(lower)) {
    return "varstvo"
  }
  if (/namensk[ao]\s+rab|dovoljen[ei]\s+dejavnost|vrste\s+objekt/.test(lower)) {
    return "namembnost"
  }

  return "splosno"
}

/**
 * Extracts structured urbanistic parameters from verbatim decree text.
 */
export function extractOpnParameters(text) {
  const params = {}

  const fzMatch =
    /(?:faktor\s+zazidanosti(?:\s*\(FZ\))?|FZ)\s*(?:je|znaša|pa|ne\s+sme\s+presegati|največ|maks\.?|do|<=|=)?\s*(\d+[,.]\d+)/i.exec(
      text
    )
  if (fzMatch?.[1]) {
    const val = parseSlDecimal(fzMatch[1])
    if (val !== null) params.max_fz = val
  }

  const fiMatch =
    /(?:faktor\s+izrabe(?:\s*\(FI\))?|FI)\s*(?:je|znaša|pa|ne\s+sme\s+presegati|največ|maks\.?|do|<=|=)?\s*(\d+[,.]\d+)/i.exec(
      text
    )
  if (fiMatch?.[1]) {
    const val = parseSlDecimal(fiMatch[1])
    if (val !== null) params.max_fi = val
  }

  const floorMatch =
    /\b((?:K\s*\+\s*)?P\s*\+\s*\d+(?:\s*\+\s*(?:M|Pk|T))?)\b/i.exec(text)
  if (floorMatch?.[1]) {
    params.max_floors = floorMatch[1].replaceAll(/\s+/g, "")
  }

  const setbackMatch =
    /odmik[^.\n]{0,50}?(\d+(?:[,.]\d+)?)\s*m\b/i.exec(text)
  if (setbackMatch?.[1]) {
    const val = parseSlDecimal(setbackMatch[1])
    if (val !== null) params.min_setback_m = val
  }

  const parkingMatch =
    /(\d+(?:[,.]\d+)?)\s*(?:PM|parkirn[a-zčšž]*\s+mest[a-zčšž]*)\s*(?:na\s+(?:stanovanje|enoto|\d+\s*m[²2])|\/\s*stanovanje)/i.exec(
      text
    )
  if (parkingMatch?.[0]) {
    params.parking_norm = parkingMatch[0].trim()
  }

  return params
}

export function detectNrpAndEupTags(text) {
  const nrpMatch = NRP_CODE_RE.exec(text)
  const eupMatch = EUP_CODE_RE.exec(text)

  return {
    nrpCode: nrpMatch?.[1] ?? null,
    eupCode: eupMatch?.[1] ?? null,
  }
}

function stripHtmlToPlainLines(raw) {
  const str = String(raw ?? "")
  if (!/<[a-z][\s\S]*>/i.test(str)) {
    return str.replaceAll("\r\n", "\n")
  }

  return str
    .replaceAll("\r\n", "\n")
    .replaceAll(/<\/?(?:p|div|h[1-6]|li|tr|br)\b[^>]*>/gi, "\n")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "in")
    .replaceAll(/[ \t]{2,}/g, " ")
}

/**
 * Deterministically splits a consolidated Slovenian OPN decree into
 * article + paragraph chunks while preserving 100 % intact verbatim_text.
 */
export function splitDecreeIntoArticles(rawText) {
  const normalized = stripHtmlToPlainLines(rawText)
  const articleHeaderRe =
    /(?:^|\n)\s*(?:(\d+[a-z]?)\.\s*člen|člen\s+(\d+[a-z]?))([^\n]*)/gi
  const matches = [...normalized.matchAll(articleHeaderRe)]
  const results = []

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i]
    const next = matches[i + 1]
    const articleNum = m[1] || m[2]
    const articleNo = `${articleNum}. člen`
    const headerSuffix = (m[3] ?? "").replace(/^\s*[-–—:()]*\s*/, "").trim()
    const bodyStart = m.index + m[0].length
    const bodyEnd = next ? next.index : normalized.length
    const articleBody = normalized.slice(bodyStart, bodyEnd).trim()
    if (!articleBody) continue

    const titleBase =
      headerSuffix.length >= 3 && headerSuffix.length <= 140
        ? headerSuffix
        : articleNo

    const paraRe = /(?:^|\n)\s*\((\d+)\)\s+/g
    const paraMatches = [...articleBody.matchAll(paraRe)]

    if (paraMatches.length === 0) {
      const tags = detectNrpAndEupTags(`${titleBase}\n${articleBody}`)
      results.push({
        articleNo,
        paragraphNo: null,
        titleSl: titleBase,
        verbatimText: articleBody,
        topic: classifyOpnTopic(articleBody),
        parameters: extractOpnParameters(articleBody),
        nrpCode: tags.nrpCode,
        eupCode: tags.eupCode,
        citationLocator: articleNo,
      })
      continue
    }

    for (let pIdx = 0; pIdx < paraMatches.length; pIdx += 1) {
      const pm = paraMatches[pIdx]
      const pNext = paraMatches[pIdx + 1]
      const pNum = pm[1]
      const pStart = pm.index + (pm[0].startsWith("\n") ? 1 : 0)
      const pEnd = pNext ? pNext.index : articleBody.length
      const verbatimText = articleBody.slice(pStart, pEnd).trim()
      if (!verbatimText) continue

      const tags = detectNrpAndEupTags(`${titleBase}\n${verbatimText}`)
      results.push({
        articleNo,
        paragraphNo: pNum,
        titleSl: titleBase,
        verbatimText,
        topic: classifyOpnTopic(verbatimText),
        parameters: extractOpnParameters(verbatimText),
        nrpCode: tags.nrpCode,
        eupCode: tags.eupCode,
        citationLocator: `${articleNo}, ${pNum}. odst.`,
      })
    }
  }

  return results
}
