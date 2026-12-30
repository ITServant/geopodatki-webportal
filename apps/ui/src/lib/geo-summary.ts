import { createHash } from "node:crypto"

import {
  computeCanonicalMergedFz,
  parseAddressLocality,
  PhotonFallbackClient,
  PRIMER_PRIKAZA_PARCELS,
  type InscribedRectResult,
  type SummaryPdfBonitetaRow,
  type SummaryPdfBuildingRow,
  type SummaryPdfDejanskaRabaRow,
  type SummaryPdfLinkedParcel,
  type SummaryPdfNrpRow,
  type SummaryPdfUtilityRow,
} from "@itservant/mod-cadastre"
import { getAppDb } from "@repo/db"
import { cache } from "react"

import { getGeoPool } from "./geo-db"
import {
  lookupParcelByKoSt,
  resolveAdministrativeMunicipality,
  searchGursWfsAddresses,
  type ParcelLookupResult,
  type ParcelRegimesInfo,
} from "./gurs-wfs"
import {
  fetchSubjectBundleSingleQuery,
  recordSubjectLookupMiss,
  resolveSubjectKeyPhase1,
} from "./subject-bundle"

export interface AddressSuggestion {
  source: "gurs" | "photon"
  kind?: "house" | "street" | "settlement" | "parcel"
  street?: string | null
  settlement?: string | null
  postalCode?: string | null
  housenumber?: string | null
  stavbaEid?: string | null
  stStavbe?: string | null
  eid: string | null
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
  centroid: [number, number] | null
}

export type FreeParcelSummaryResult =
  | { kind: "redirect"; newKoId: number; newParcelNumber: string }
  | {
      kind: "found"
      eid: string
      koId: number
      koName: string
      parcelNumber: string
      municipality: string
      areaOfficialM2: number
      areaGeomM2: number
      areaDeltaPct: number
      boundaryStatus: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
      centroidD96X: number
      centroidD96Y: number
      existingFz: number | null
      elevM: number | null
      slopeDeg: number | null
      aspect: string | null
      nrpSplit: SummaryPdfNrpRow[]
      utilities: SummaryPdfUtilityRow[]
      cacheTag: string
      dejanskaRaba?: SummaryPdfDejanskaRabaRow[]
      buildings?: SummaryPdfBuildingRow[]
      bonitete?: SummaryPdfBonitetaRow[]
      inscribedRect?: InscribedRectResult | null
      linkedParcels?: (SummaryPdfLinkedParcel & { eid?: string })[]
      parcelRingD96?: [number, number][]
      buildingRingsD96?: [number, number][][]
      regimes?: ParcelRegimesInfo
    }

const SUMMARY_CACHE_TTL_MS = 60 * 60 * 1000
const MAX_SUMMARY_CACHE_ENTRIES = 500
const summaryCache = new Map<
  string,
  { expiresAt: number; value: FreeParcelSummaryResult }
>()

function setSummaryCache(key: string, value: FreeParcelSummaryResult): void {
  if (summaryCache.has(key)) summaryCache.delete(key)
  summaryCache.set(key, {
    expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
    value,
  })
  if (summaryCache.size > MAX_SUMMARY_CACHE_ENTRIES) {
    const oldest = summaryCache.keys().next().value
    if (oldest !== undefined) summaryCache.delete(oldest)
  }
}

export function normalizeSlDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .trim()
}

const ROMAN_1_TO_25 = [
  "",
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
  "xvi",
  "xvii",
  "xviii",
  "xix",
  "xx",
  "xxi",
  "xxii",
  "xxiii",
  "xxiv",
  "xxv",
] as const

const ROMAN_TO_ARABIC = new Map<string, string>(
  ROMAN_1_TO_25.slice(1).map((r, idx) => [r, String(idx + 1)])
)

function normalizeAddressAbbreviations(input: string): string {
  return input
    .replaceAll(/\bsv\.(?=\s|$)/gi, "sveti")
    .replaceAll(/\bul\.(?=\s|$)/gi, "ulica")
    .replaceAll(/\bc\.(?=\s|$)/gi, "cesta")
    .replaceAll(/\s+/g, " ")
    .trim()
}

function expandOrdinalVariants(normalized: string): string[] {
  const variants = new Set<string>()
  const addVariant = (v: string) => {
    const clean = v.replaceAll(/\s+/g, " ").trim()
    if (!clean) return
    variants.add(clean)
    const noComma = clean.replaceAll(",", "").replaceAll(/\s+/g, " ").trim()
    if (noComma) variants.add(noComma)
  }

  addVariant(normalized)

  // Dotted ordinal: 2. <-> ii.
  const dottedToRoman = normalized.replaceAll(/\b(\d{1,2})\./g, (m, dStr) => {
    const n = Number(dStr)
    const roman = n >= 1 && n <= 25 ? ROMAN_1_TO_25[n] : undefined

    return roman ? `${roman}.` : m
  })
  addVariant(dottedToRoman)

  const dottedToArabic = normalized.replaceAll(
    /\b([ivx]+)\./g,
    (m, rStr: string) => {
      const arabic = ROMAN_TO_ARABIC.get(rStr)

      return arabic ? `${arabic}.` : m
    }
  )
  addVariant(dottedToArabic)

  // Street ordinal: cesta/trata 1..25 <-> cesta/trata i..xxv
  const streetToRoman = normalized.replaceAll(
    /\b(cesta|trata)\s+(\d{1,2})\b/g,
    (m, prefix: string, dStr: string) => {
      const n = Number(dStr)
      const roman = n >= 1 && n <= 25 ? ROMAN_1_TO_25[n] : undefined

      return roman ? `${prefix} ${roman}` : m
    }
  )
  addVariant(streetToRoman)

  const streetToArabic = normalized.replaceAll(
    /\b(cesta|trata)\s+([ivx]+)\b/g,
    (m, prefix: string, rStr: string) => {
      const arabic = ROMAN_TO_ARABIC.get(rStr)

      return arabic ? `${prefix} ${arabic}` : m
    }
  )
  addVariant(streetToArabic)

  return [...variants]
}

interface ParsedSmartAddress {
  streetNorm: string
  houseNorm: string | null
  postalCode: string | null
  localityNorm: string | null
  isTrailingStreetOrdinal: boolean
}

function parseSmartAddressQuery(raw: string): ParsedSmartAddress {
  const expanded = normalizeAddressAbbreviations(raw)
  const commaParts = expanded
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)

  let streetAndHouse = expanded
  let cityPart = ""

  if (commaParts.length >= 2) {
    const lastPart = commaParts.at(-1) ?? ""
    const isStreetOrdinalContinuation =
      commaParts.length === 2 &&
      /^(?:cesta|trata|pot|ulica)\s+[ivx\d]+(?:\s+\d+[a-z]?)?$/i.test(lastPart)
    if (!isStreetOrdinalContinuation) {
      cityPart = lastPart
      streetAndHouse = commaParts.slice(0, -1).join(", ")
    }
  }

  const { postalCode, locality } = parseAddressLocality(cityPart)
  const localityNorm = locality
    ? normalizeSlDiacritics(locality).toLowerCase().trim()
    : null

  const streetAndHouseNorm = normalizeSlDiacritics(streetAndHouse)
    .toLowerCase()
    .trim()
  const trailingMatch = /^(.*?)\s+(\d{1,4}(?:\s*[a-z])?)$/i.exec(
    streetAndHouseNorm
  )

  let streetNorm = streetAndHouseNorm
  let houseNorm: string | null = null
  let isTrailingStreetOrdinal = false

  if (trailingMatch) {
    const candidateStreet = (trailingMatch[1] ?? "").trim()
    const candidateHouseRaw = (trailingMatch[2] ?? "")
      .toLowerCase()
      .replaceAll(/\s+/g, "")
    const isPostalCode = /^[1-9]\d{3}$/.test(candidateHouseRaw)
    if (candidateStreet && !isPostalCode) {
      streetNorm = candidateStreet
      houseNorm = candidateHouseRaw
      const streetOrdinalMatch = /\b(?:cesta|trata)\s+(\d{1,2})$/i.exec(
        streetAndHouseNorm
      )
      if (streetOrdinalMatch) {
        const n = Number(streetOrdinalMatch[1])
        if (n >= 1 && n <= 25) {
          isTrailingStreetOrdinal = true
        }
      }
    }
  }

  return {
    streetNorm,
    houseNorm,
    postalCode,
    localityNorm,
    isTrailingStreetOrdinal,
  }
}

export interface StructuredHouseLookupParams {
  street?: string | null
  settlement?: string | null
  postalCode?: string | null
  housenumber: string
  limit?: number
}

export async function searchStructuredHouseSuggestions(
  params: StructuredHouseLookupParams
): Promise<AddressSuggestion[]> {
  const normHn = normalizeSlDiacritics(params.housenumber)
    .toLowerCase()
    .replaceAll(/\s+/g, "")
  const streetClean = params.street?.trim() ?? ""
  const settlementClean = params.settlement?.trim() ?? ""

  if (!normHn || (!streetClean && !settlementClean)) {
    return []
  }

  const postalClean = params.postalCode?.trim() ?? ""
  const maxItems = Math.min(Math.max(params.limit ?? 10, 1), 20)

  const pool = getGeoPool()
  if (!pool) return []

  try {
    const selectCols = `SELECT
         a.parcel_eid AS eid,
         a.ko_id,
         p.ko_name,
         a.parcel_number,
         a.stavba_eid,
         a.st_stavbe,
         a.street,
         a.settlement,
         a.postal_code,
         a.house_number,
         a.search_text,
         ST_X(a.centroid) AS centroid_x,
         ST_Y(a.centroid) AS centroid_y
       FROM cadastre.address_search a
       LEFT JOIN cadastre.parcels p ON p.eid = a.parcel_eid`

    type StructuredRow = {
      eid: string | null
      ko_id: number | null
      ko_name: string | null
      parcel_number: string | null
      stavba_eid: string | null
      st_stavbe: string | null
      street: string | null
      settlement: string | null
      postal_code: string | null
      house_number: string | null
      search_text: string
      centroid_x: number | null
      centroid_y: number | null
    }

    let res: { rows: StructuredRow[] }
    if (streetClean !== "") {
      res = await pool.query<StructuredRow>(
        `${selectCols}
         WHERE lower(a.street) = lower($1)
           AND ($2::text = '' OR lower(a.settlement) = lower($2))
           AND ($3::text = '' OR a.postal_code = $3)
           AND (
             lower(replace(a.house_number, ' ', '')) = $4
             OR lower(replace(a.house_number, ' ', '')) LIKE $4 || '%'
           )
         ORDER BY
           (lower(replace(a.house_number, ' ', '')) = $4) DESC,
           length(a.house_number) ASC,
           a.house_number ASC
         LIMIT $5`,
        [
          streetClean,
          settlementClean,
          postalClean,
          normHn,
          Math.max(maxItems * 2, 12),
        ]
      )
    } else {
      const settlementNorm = normalizeSlDiacritics(settlementClean)
        .toLowerCase()
        .trim()
      res = await pool.query<StructuredRow>(
        `${selectCols}
         WHERE a.street IS NULL
           AND a.search_normalized ILIKE '%' || $1 || '%'
           AND lower(a.settlement) = lower($2)
           AND ($3::text = '' OR a.postal_code = $3)
           AND (
             lower(replace(a.house_number, ' ', '')) = $4
             OR lower(replace(a.house_number, ' ', '')) LIKE $4 || '%'
           )
         ORDER BY
           (lower(replace(a.house_number, ' ', '')) = $4) DESC,
           length(a.house_number) ASC,
           a.house_number ASC
         LIMIT $5`,
        [
          settlementNorm,
          settlementClean,
          postalClean,
          normHn,
          Math.max(maxItems * 2, 12),
        ]
      )
    }

    return res.rows.slice(0, maxItems).map((r) => ({
      source: "gurs",
      kind: "house",
      street: r.street,
      settlement: r.settlement,
      postalCode: r.postal_code,
      housenumber: r.house_number,
      stavbaEid: r.stavba_eid,
      stStavbe: r.st_stavbe,
      eid: r.eid,
      koId: r.ko_id,
      koName: r.ko_name,
      parcelNumber: r.parcel_number,
      addressLabel: r.search_text,
      centroid:
        r.centroid_x !== null && r.centroid_y !== null
          ? [r.centroid_x, r.centroid_y]
          : null,
    }))
  } catch {
    return []
  }
}

export async function searchAddressSuggestions(
  query: string,
  limit = 8
): Promise<AddressSuggestion[]> {
  const clean = query.trim()
  if (!clean) return []
  const normalized = normalizeSlDiacritics(
    normalizeAddressAbbreviations(clean)
  ).toLowerCase()
  const parsedAddress = parseSmartAddressQuery(clean)
  const { streetNorm, houseNorm, postalCode, localityNorm } = parsedAddress
  const streetVariants = expandOrdinalVariants(streetNorm || normalized)
  const streetPatterns = streetVariants.map((v) => `%${v}%`)
  const streetPrefixPatterns = streetVariants.map((v) => `${v}%`)
  const rawVariants = expandOrdinalVariants(normalized)
  const rawPatterns = rawVariants.map((v) => `%${v}%`)
  const rawPrefixPatterns = rawVariants.map((v) => `${v}%`)

  const results: AddressSuggestion[] = []
  const seenLabels = new Set<string>()
  const pushUnique = (item: AddressSuggestion) => {
    const key = item.addressLabel.trim().toLowerCase()
    if (!key || seenLabels.has(key)) return
    seenLabels.add(key)
    results.push(item)
  }

  const pool = getGeoPool()
  if (pool) {
    try {
      if (parsedAddress.isTrailingStreetOrdinal) {
        const ordinalRes = await pool.query<{
          street: string | null
          settlement: string | null
          postal_code: string | null
          search_text: string
          centroid_x: number | null
          centroid_y: number | null
        }>(
          `SELECT
             NULLIF(a.street, '') AS street,
             MIN(a.settlement) AS settlement,
             a.postal_code,
             trim(both ', ' from concat_ws(', ',
               COALESCE(NULLIF(a.street, ''), MIN(a.settlement)),
               NULLIF(concat_ws(' ', a.postal_code, MIN(a.settlement)), '')
             )) AS search_text,
             AVG(ST_X(a.centroid)) AS centroid_x,
             AVG(ST_Y(a.centroid)) AS centroid_y
           FROM cadastre.address_search a
           WHERE a.search_normalized ILIKE ANY($1)
             AND ($2::text IS NULL OR a.postal_code = $2 OR a.search_normalized ILIKE '%' || $2 || '%')
             AND ($3::text IS NULL OR a.search_normalized ILIKE '%' || $3 || '%')
           GROUP BY
             a.street,
             lower(a.settlement),
             a.postal_code
           ORDER BY
             (public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) = ANY($4)) DESC,
             (public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) LIKE ANY($5)) DESC,
             length(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) ASC,
             similarity(public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))), $6) DESC,
             MIN(a.settlement) ASC
           LIMIT $7`,
          [
            rawPatterns,
            postalCode,
            localityNorm,
            rawVariants,
            rawPrefixPatterns,
            normalized,
            limit,
          ]
        )

        for (const r of ordinalRes.rows) {
          pushUnique({
            source: "gurs",
            kind: r.street ? "street" : "settlement",
            street: r.street,
            settlement: r.settlement,
            postalCode: r.postal_code,
            housenumber: null,
            stavbaEid: null,
            stStavbe: null,
            eid: null,
            koId: null,
            koName: null,
            parcelNumber: null,
            addressLabel: r.search_text,
            centroid:
              r.centroid_x !== null && r.centroid_y !== null
                ? [r.centroid_x, r.centroid_y]
                : null,
          })
        }
      }

      if (houseNorm) {
        const res = await pool.query<{
          eid: string | null
          ko_id: number | null
          ko_name: string | null
          parcel_number: string | null
          stavba_eid: string | null
          st_stavbe: string | null
          street: string | null
          settlement: string | null
          postal_code: string | null
          house_number: string | null
          search_text: string
          centroid_x: number | null
          centroid_y: number | null
        }>(
          `SELECT
             a.parcel_eid AS eid,
             a.ko_id,
             p.ko_name,
             a.parcel_number,
             a.stavba_eid,
             a.st_stavbe,
             a.street,
             a.settlement,
             a.postal_code,
             a.house_number,
             a.search_text,
             ST_X(a.centroid) AS centroid_x,
             ST_Y(a.centroid) AS centroid_y
           FROM cadastre.address_search a
           LEFT JOIN cadastre.parcels p ON p.eid = a.parcel_eid
           WHERE a.search_normalized ILIKE ANY($1)
             AND (
               lower(replace(a.house_number, ' ', '')) = $2
               OR lower(replace(a.house_number, ' ', '')) LIKE $2 || '%'
             )
             AND ($3::text IS NULL OR a.postal_code = $3 OR a.search_normalized ILIKE '%' || $3 || '%')
             AND ($4::text IS NULL OR a.search_normalized ILIKE '%' || $4 || '%')
           ORDER BY
             (lower(replace(a.house_number, ' ', '')) = $2) DESC,
             (a.street IS NOT NULL AND public.sl_unaccent(a.street) LIKE ANY($5)) DESC,
             ($3::text IS NOT NULL AND a.postal_code = $3) DESC,
             length(a.house_number) ASC,
             a.house_number ASC,
             length(COALESCE(a.street, a.settlement)) ASC,
             a.settlement ASC
           LIMIT $6`,
          [
            streetPatterns,
            houseNorm,
            postalCode,
            localityNorm,
            streetPrefixPatterns,
            Math.max(limit * 2, 12),
          ]
        )

        for (const r of res.rows) {
          pushUnique({
            source: "gurs",
            kind: r.house_number ? "house" : r.street ? "street" : "settlement",
            street: r.street,
            settlement: r.settlement,
            postalCode: r.postal_code,
            housenumber: r.house_number,
            stavbaEid: r.stavba_eid,
            stStavbe: r.st_stavbe,
            eid: r.eid,
            koId: r.ko_id,
            koName: r.ko_name,
            parcelNumber: r.parcel_number,
            addressLabel: r.search_text,
            centroid:
              r.centroid_x !== null && r.centroid_y !== null
                ? [r.centroid_x, r.centroid_y]
                : null,
          })
        }
      } else {
        const res = await pool.query<{
          street: string | null
          settlement: string | null
          postal_code: string | null
          search_text: string
          centroid_x: number | null
          centroid_y: number | null
        }>(
          `SELECT
             NULLIF(a.street, '') AS street,
             MIN(a.settlement) AS settlement,
             a.postal_code,
             trim(both ', ' from concat_ws(', ',
               COALESCE(NULLIF(a.street, ''), MIN(a.settlement)),
               NULLIF(concat_ws(' ', a.postal_code, MIN(a.settlement)), '')
             )) AS search_text,
             AVG(ST_X(a.centroid)) AS centroid_x,
             AVG(ST_Y(a.centroid)) AS centroid_y
           FROM cadastre.address_search a
           WHERE a.search_normalized ILIKE ANY($1)
             AND ($2::text IS NULL OR a.postal_code = $2 OR a.search_normalized ILIKE '%' || $2 || '%')
             AND ($3::text IS NULL OR a.search_normalized ILIKE '%' || $3 || '%')
           GROUP BY
             a.street,
             lower(a.settlement),
             a.postal_code
           ORDER BY
             (public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) = ANY($4)) DESC,
             (public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) LIKE ANY($5)) DESC,
             length(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) ASC,
             similarity(public.sl_unaccent(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))), $6) DESC,
             MIN(a.settlement) ASC
           LIMIT $7`,
          [
            streetPatterns,
            postalCode,
            localityNorm,
            streetVariants,
            streetPrefixPatterns,
            streetNorm || normalized,
            limit,
          ]
        )

        let rows = res.rows
        const fuzzyQuery = streetNorm || normalized
        if (rows.length === 0 && fuzzyQuery.length >= 4 && pool.connect) {
          const client = await pool.connect()
          try {
            await client.query("BEGIN")
            await client.query(
              "SET LOCAL pg_trgm.word_similarity_threshold = 0.4"
            )
            const trgmRes = await client.query<{
              street: string | null
              settlement: string | null
              postal_code: string | null
              search_text: string
              centroid_x: number | null
              centroid_y: number | null
            }>(
              `SELECT
                 NULLIF(a.street, '') AS street,
                 MIN(a.settlement) AS settlement,
                 a.postal_code,
                 trim(both ', ' from concat_ws(', ',
                   COALESCE(NULLIF(a.street, ''), MIN(a.settlement)),
                   NULLIF(concat_ws(' ', a.postal_code, MIN(a.settlement)), '')
                 )) AS search_text,
                 AVG(ST_X(a.centroid)) AS centroid_x,
                 AVG(ST_Y(a.centroid)) AS centroid_y
               FROM cadastre.address_search a
               WHERE $1 <% a.search_normalized
                 AND ($2::text IS NULL OR a.postal_code = $2 OR a.search_normalized ILIKE '%' || $2 || '%')
                 AND ($3::text IS NULL OR a.search_normalized ILIKE '%' || $3 || '%')
               GROUP BY
                 a.street,
                 lower(a.settlement),
                 a.postal_code
               ORDER BY
                 word_similarity($1, a.search_normalized) DESC,
                 length(COALESCE(NULLIF(a.street, ''), MIN(a.settlement))) ASC,
                 MIN(a.settlement) ASC
               LIMIT $4`,
              [fuzzyQuery, postalCode, localityNorm, limit]
            )
            await client.query("COMMIT")
            rows = trgmRes.rows
          } catch (trgmErr) {
            try {
              await client.query("ROLLBACK")
            } catch {
              // Ignore rollback failure so original query error propagates
            }
            throw trgmErr
          } finally {
            client.release()
          }
        }

        for (const r of rows) {
          pushUnique({
            source: "gurs",
            kind: r.street ? "street" : "settlement",
            street: r.street,
            settlement: r.settlement,
            postalCode: r.postal_code,
            housenumber: null,
            stavbaEid: null,
            stStavbe: null,
            eid: null,
            koId: null,
            koName: null,
            parcelNumber: null,
            addressLabel: r.search_text,
            centroid:
              r.centroid_x !== null && r.centroid_y !== null
                ? [r.centroid_x, r.centroid_y]
                : null,
          })
        }
      }
    } catch (error) {
      console.warn(
        "[geo-summary] cadastre.address_search query failed:",
        error instanceof Error ? error.message : String(error)
      )
    }

    if (results.length === 0) {
      try {
        const rpeRes = await pool.query<{
          label: string
          street: string | null
          centroid_x: number | null
          centroid_y: number | null
        }>(
          `SELECT
             u.ulica_ime || COALESCE(', ' || u.naselje_ime, '') AS label,
             u.ulica_ime AS street,
             ST_X(ST_Centroid(u.geom)) AS centroid_x,
             ST_Y(ST_Centroid(u.geom)) AS centroid_y
           FROM gurs_rpe.ulice u
           WHERE translate(lower(u.ulica_ime), 'čšžćđ', 'cszcd') ILIKE '%' || $1 || '%'
           ORDER BY
             translate(lower(u.ulica_ime), 'čšžćđ', 'cszcd') LIKE $1 || '%' DESC,
             length(u.ulica_ime) ASC
           LIMIT $2`,
          [streetNorm || normalized, limit]
        )
        for (const r of rpeRes.rows) {
          pushUnique({
            source: "gurs",
            kind: "street",
            street: r.street,
            housenumber: null,
            eid: null,
            koId: null,
            koName: null,
            parcelNumber: null,
            addressLabel: r.label,
            centroid:
              r.centroid_x !== null && r.centroid_y !== null
                ? [r.centroid_x, r.centroid_y]
                : null,
          })
        }
      } catch {
        // gurs_rpe.ulice table may not be present in all environments
      }
    }
  }

  if (results.length === 0) {
    try {
      const wfsHits = await searchGursWfsAddresses(clean, limit)
      for (const hit of wfsHits) {
        pushUnique({
          source: hit.source,
          kind: hit.kind,
          street: hit.street,
          housenumber: hit.housenumber,
          stavbaEid: hit.stavbaEid,
          stStavbe: hit.stStavbe,
          eid: null,
          koId: hit.koId,
          koName: null,
          parcelNumber: null,
          addressLabel: hit.addressLabel,
          centroid: hit.centroid,
        })
      }
    } catch {
      // Non-fatal GURS WFS fallback
    }
  }

  if (results.length === 0) {
    const photonUrl = process.env.PHOTON_URL?.trim()
    if (photonUrl) {
      try {
        const client = new PhotonFallbackClient({
          baseUrl: photonUrl,
          timeoutMs: 1500,
        })
        const photonHits = await client.search(clean, limit)
        for (const hit of photonHits) {
          const streetLine =
            hit.street && hit.housenumber
              ? `${hit.street} ${hit.housenumber}`
              : hit.name
          const line2 = [hit.postcode, hit.city]
            .filter(Boolean)
            .join(" ")
            .trim()
          const label = [streetLine, line2].filter(Boolean).join(", ")
          if (!label) continue
          const hasHouse = Boolean(hit.housenumber?.trim())
          pushUnique({
            source: "photon",
            kind: hasHouse ? "house" : hit.street ? "street" : "settlement",
            street: hit.street,
            housenumber: hit.housenumber ?? houseNorm,
            eid: null,
            koId: null,
            koName: null,
            parcelNumber: null,
            addressLabel: label,
            centroid: [hit.lon, hit.lat],
          })
        }
      } catch {
        // Non-fatal Photon fallback
      }
    }
  }

  if (results.length > 0) {
    if (!houseNorm || parsedAddress.isTrailingStreetOrdinal) {
      results.sort((a, b) => {
        const aIsLocality =
          a.kind === "street" || a.kind === "settlement" ? 0 : 1
        const bIsLocality =
          b.kind === "street" || b.kind === "settlement" ? 0 : 1

        return aIsLocality - bIsLocality
      })
    } else {
      const houseTier = (item: AddressSuggestion): number => {
        if (item.kind !== "house") return 3
        const cand = item.housenumber
          ? normalizeSlDiacritics(item.housenumber)
              .toLowerCase()
              .replaceAll(/\s+/g, "")
          : ""
        if (cand === houseNorm) return 0
        if (cand.startsWith(houseNorm)) return 1

        return 2
      }
      results.sort((a, b) => houseTier(a) - houseTier(b))
    }

    return results.slice(0, limit)
  }

  return PRIMER_PRIKAZA_PARCELS.filter(
    (p) =>
      normalizeSlDiacritics(p.koName).toLowerCase().includes(normalized) ||
      normalizeSlDiacritics(p.municipality)
        .toLowerCase()
        .includes(normalized) ||
      p.parcelNumber.toLowerCase().includes(normalized) ||
      String(p.koId).includes(normalized)
  )
    .slice(0, limit)
    .map((p) => ({
      source: "gurs" as const,
      eid: p.eid,
      koId: p.koId,
      koName: p.koName,
      parcelNumber: p.parcelNumber,
      addressLabel: `${p.parcelNumber}, k.o. ${p.koName} (${String(p.koId)}), ${p.municipality}`,
      centroid: p.centroidD96TM,
    }))
}

function deduplicateDejanskaRaba(
  rows: SummaryPdfDejanskaRabaRow[] | undefined,
  areaOfficialM2: number
): SummaryPdfDejanskaRabaRow[] | undefined {
  if (!rows || rows.length === 0) return rows
  const grouped = new Map<
    string,
    { label: string; pct: number; areaM2: number }
  >()
  for (const r of rows) {
    const label = r.label.trim()
    if (!label || r.pct <= 0) continue
    const prev = grouped.get(label)
    if (prev) {
      prev.pct += r.pct
      prev.areaM2 += r.areaM2
    } else {
      grouped.set(label, { label, pct: r.pct, areaM2: r.areaM2 })
    }
  }

  return Array.from(grouped.values(), (row) => ({
    label: row.label,
    pct: Math.round(row.pct * 10) / 10,
    areaM2:
      areaOfficialM2 > 0
        ? Math.round((areaOfficialM2 * row.pct) / 100)
        : Math.round(row.areaM2),
  })).sort((a, b) => b.pct - a.pct)
}

function computeRingAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    sum += x1 * y2 - x2 * y1
  }

  return Math.round(Math.abs(sum) / 2)
}

function mapLookupToSummary(live: ParcelLookupResult): FreeParcelSummaryResult {
  const ownGeomM2 =
    live.parcelRingD96 && live.parcelRingD96.length >= 3
      ? computeRingAreaM2(live.parcelRingD96)
      : 0
  const areaGeomM2 = ownGeomM2 > 0 ? ownGeomM2 : live.parcel.areaOfficialM2
  const areaDeltaPct =
    live.parcel.areaOfficialM2 > 0
      ? ((areaGeomM2 - live.parcel.areaOfficialM2) /
          live.parcel.areaOfficialM2) *
        100
      : 0

  return {
    kind: "found",
    eid: live.parcel.eid,
    koId: live.parcel.koId,
    koName: live.parcel.koName,
    parcelNumber: live.parcel.parcelNumber,
    municipality: live.parcel.municipality,
    areaOfficialM2: live.parcel.areaOfficialM2,
    areaGeomM2,
    areaDeltaPct,
    boundaryStatus: live.parcel.boundaryStatus,
    centroidD96X: live.parcel.centroidD96TM[0],
    centroidD96Y: live.parcel.centroidD96TM[1],
    existingFz: live.existingFzPct !== null ? live.existingFzPct / 100 : null,
    elevM: live.terrain.elevM,
    slopeDeg: live.terrain.slopeDeg,
    aspect: live.terrain.aspect,
    nrpSplit: live.parcel.nrpSplit,
    utilities: live.utilities,
    dejanskaRaba: deduplicateDejanskaRaba(
      live.dejanskaRaba,
      live.parcel.areaOfficialM2
    ),
    buildings: live.buildings,
    bonitete: live.bonitete,
    inscribedRect: live.inscribedRect,
    linkedParcels: live.linkedParcels.map((lp) => ({
      eid: lp.eid,
      parcelNumber: lp.parcelNumber,
      areaOfficialM2: lp.areaOfficialM2,
      ringD96: lp.ringD96,
    })),
    parcelRingD96: live.parcelRingD96,
    buildingRingsD96: live.buildingRingsD96,
    regimes: live.regimes,
    cacheTag: `parcel:${live.parcel.eid}`,
  }
}

async function fetchFreeParcelSummaryUncached(
  koId: number,
  parcelNumber: string
): Promise<FreeParcelSummaryResult | null> {
  const normalizedParcel = parcelNumber.includes("/")
    ? parcelNumber
    : parcelNumber.replaceAll("-", "/")

  const cacheKey = `${String(koId)}:${normalizedParcel}`
  const memHit = summaryCache.get(cacheKey)
  if (memHit && memHit.expiresAt > Date.now()) {
    return memHit.value
  }

  const pool = getGeoPool()
  if (pool) {
    try {
      // Phase 1: Resolve subject + parent EID (with redirect + negative cache check)
      const phase1 = await resolveSubjectKeyPhase1(pool, {
        type: "parcel",
        koId,
        parcelNumber: normalizedParcel,
      })
      if (phase1.kind === "redirect") {
        const redir: FreeParcelSummaryResult = {
          kind: "redirect",
          newKoId: phase1.newKoId,
          newParcelNumber: phase1.newParcelNumber,
        }
        summaryCache.set(cacheKey, {
          expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
          value: redir,
        })

        return redir
      }

      if (phase1.kind === "resolved") {
        // Phase 2: Single-roundtrip PostGIS JSONB bundle query (with advisory lock deduplication)
        const bundle = await fetchSubjectBundleSingleQuery(
          pool,
          phase1.subjectType,
          phase1.subjectEid
        )
        if (bundle?.found && bundle.parcel) {
          const p = bundle.parcel
          const gRow = bundle.terrain
          const inscribedRect: InscribedRectResult | null =
            gRow &&
            gRow.max_inscribed_rect_w_m !== null &&
            gRow.max_inscribed_rect_h_m !== null &&
            gRow.max_inscribed_rect_area_m2 !== null
              ? {
                  polygon4326: [],
                  polygonD96: [],
                  widthM: gRow.max_inscribed_rect_w_m,
                  heightM: gRow.max_inscribed_rect_h_m,
                  areaM2: gRow.max_inscribed_rect_area_m2,
                  rectFillPct: gRow.rect_fill_pct ?? 0,
                  elongation: gRow.elongation ?? 1,
                  orientationDeg: gRow.orientation_deg ?? 0,
                }
              : null

          const areaDeltaPct =
            p.area_official_m2 > 0
              ? ((p.area_geom_m2 - p.area_official_m2) / p.area_official_m2) *
                100
              : 0

          const resolvedMunicipality = await resolveAdministrativeMunicipality({
            koId: p.ko_id,
            koName: p.ko_name,
            centroidD96: [p.centroid_d96_x, p.centroid_d96_y],
            currentMunicipality: p.municipality,
          })

          const dbSummary: FreeParcelSummaryResult = {
            kind: "found",
            eid: p.eid,
            koId: p.ko_id,
            koName: p.ko_name,
            parcelNumber: p.parcel_number,
            municipality: resolvedMunicipality,
            areaOfficialM2: p.area_official_m2,
            areaGeomM2: p.area_geom_m2,
            areaDeltaPct,
            boundaryStatus:
              (p.boundary_status as
                | "UREJENA"
                | "NEUREJENA"
                | "DELNO_UREJENA"
                | "UNKNOWN"
                | null) ?? "UNKNOWN",
            centroidD96X: p.centroid_d96_x,
            centroidD96Y: p.centroid_d96_y,
            existingFz: p.existing_fz,
            elevM: p.elev_m,
            slopeDeg: p.slope_deg,
            aspect: null,
            nrpSplit: (bundle.nrp ?? []).map((r) => ({
              code: r.nrp_code,
              label: r.nrp_label,
              pct: r.share_pct,
            })),
            utilities: (bundle.utilities ?? []).map((u) => ({
              kind: u.kind,
              nearestDistanceM: u.nearest_distance_m,
              operator: u.operator,
            })),
            inscribedRect,
            buildings: (bundle.buildings ?? []).map((b, idx) => ({
              stavbaEid: b.stavba_eid,
              stStavbe: String(b.building_number ?? idx + 1),
              yearBuilt: b.year_built,
              floors: null,
              areaM2:
                b.footprint_area_m2 !== null
                  ? Math.round(b.footprint_area_m2)
                  : null,
              typeLabel: null,
              partsCount: b.parts_count,
            })),
            cacheTag: `parcel:${p.eid}`,
          }
          setSummaryCache(cacheKey, dbSummary)

          return dbSummary
        }
      } else if (phase1.kind === "miss") {
        await recordSubjectLookupMiss(pool, phase1.subjectKey)
      }
    } catch {
      // Fallback to offline sample fixtures / live WFS when Geo DB is unreachable or misses
    }
  }

  const fixture = PRIMER_PRIKAZA_PARCELS.find(
    (item) =>
      item.koId === koId &&
      (item.parcelNumber === parcelNumber ||
        item.parcelNumber === normalizedParcel)
  )
  if (fixture) {
    const fixtureResult: FreeParcelSummaryResult = {
      kind: "found",
      eid: fixture.eid,
      koId: fixture.koId,
      koName: fixture.koName,
      parcelNumber: normalizedParcel,
      municipality: fixture.municipality,
      areaOfficialM2: fixture.areaOfficialM2,
      areaGeomM2: fixture.areaOfficialM2,
      areaDeltaPct: 0,
      boundaryStatus: fixture.boundaryStatus,
      centroidD96X: fixture.centroidD96TM[0],
      centroidD96Y: fixture.centroidD96TM[1],
      existingFz: 0.24,
      elevM: 298,
      slopeDeg: 1.4,
      aspect: "J",
      nrpSplit: fixture.nrpSplit.map((n) => ({
        code: n.code,
        label: n.label,
        pct: n.pct,
      })),
      utilities: [
        { kind: "cesta", nearestDistanceM: 4, operator: "Občina" },
        { kind: "vodovod", nearestDistanceM: 6, operator: "Javni vodovod" },
      ],
      cacheTag: `parcel:${fixture.eid}`,
    }
    summaryCache.set(cacheKey, {
      expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
      value: fixtureResult,
    })

    return fixtureResult
  }

  const live = await lookupParcelByKoSt(koId, normalizedParcel)
  if (!live) return null

  const mapped = mapLookupToSummary(live)
  summaryCache.set(cacheKey, {
    expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
    value: mapped,
  })

  return mapped
}

export const getFreeParcelSummary = cache(fetchFreeParcelSummaryUncached)

function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function normalizeParcelSt(raw: string): string {
  const decoded = safeDecodeURIComponent(raw).trim()

  return decoded.includes("/") ? decoded : decoded.replaceAll("-", "/")
}

function ringsTouchOrNear(
  a: [number, number][] | undefined,
  b: [number, number][] | undefined,
  toleranceM = 0.5
): boolean {
  if (!a || !b || a.length < 3 || b.length < 3) return true
  for (const [ax, ay] of a) {
    for (const [bx, by] of b) {
      if (Math.hypot(ax - bx, ay - by) <= toleranceM) return true
    }
  }

  return false
}

export function computeUnionDiagonalM(
  rings: ([number, number][] | undefined)[]
): number {
  const pts = rings
    .filter((r): r is [number, number][] => Array.isArray(r))
    .flat()
  if (pts.length < 2) return 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of pts) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  return Number.isFinite(minX) ? Math.hypot(maxX - minX, maxY - minY) : 0
}

function findNextTouchingClusterIdx<
  T extends { parcelRingD96?: [number, number][] },
>(
  cluster: readonly T[],
  remaining: readonly T[],
  maxDiagonalM: number
): number {
  for (const [i, candidate] of remaining.entries()) {
    const touches = cluster.some((c) =>
      ringsTouchOrNear(c.parcelRingD96, candidate.parcelRingD96, 1.5)
    )
    if (!touches) continue
    const nextDiag = computeUnionDiagonalM([
      ...cluster.map((c) => c.parcelRingD96),
      candidate.parcelRingD96,
    ])
    if (nextDiag <= maxDiagonalM) return i
  }

  return -1
}

export function enforceClusterContiguity<
  T extends { parcelRingD96?: [number, number][] },
>(parcels: T[], maxDiagonalM = 2000): T[] {
  if (parcels.length <= 1) return parcels
  const cluster: T[] = [parcels[0]!]
  const remaining = parcels.slice(1)
  while (remaining.length > 0) {
    const nextIdx = findNextTouchingClusterIdx(cluster, remaining, maxDiagonalM)
    if (nextIdx === -1) break
    cluster.push(remaining[nextIdx]!)
    remaining.splice(nextIdx, 1)
  }

  return cluster
}

export function computeParcelBundleId(
  koId: number,
  parcelNumbers: readonly string[]
): string {
  const sorted = [...parcelNumbers]
    .map((p) => p.trim())
    .sort((a, b) => a.localeCompare(b))
  const digest = createHash("sha256")
    .update(`${String(koId)}:${sorted.join(",")}`)
    .digest("hex")
    .slice(0, 16)

  return `bnd_${String(koId)}_${digest}`
}

async function persistParcelBundleId(
  bundleId: string,
  koId: number,
  parcelNumbers: readonly string[],
  unionDiagonalM: number
): Promise<void> {
  const appDbUrl = process.env.DATABASE_URL_APP?.trim()
  if (!appDbUrl) return
  try {
    const db = getAppDb(appDbUrl) as unknown as {
      $client?: {
        query: (sql: string, params?: unknown[]) => Promise<unknown>
      }
    }
    const sorted = [...parcelNumbers]
      .map((p) => p.trim())
      .sort((a, b) => a.localeCompare(b))
    const hash = bundleId.split("_").pop() ?? bundleId
    await db.$client?.query(
      `INSERT INTO ops.parcel_bundle (bundle_id, ko_id, parcel_numbers, bundle_hash, union_diagonal_m)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (bundle_id) DO NOTHING`,
      [bundleId, koId, sorted, hash, unionDiagonalM]
    )
  } catch {
    // Non-fatal if ops.parcel_bundle is not migrated yet in a dev env
  }
}

export async function getMergedFreeParcelSummary(
  koId: number,
  primaryParcel: string,
  parcelsParam?: string | null
): Promise<FreeParcelSummaryResult | null> {
  if (!parcelsParam || !parcelsParam.trim()) {
    return getFreeParcelSummary(koId, primaryParcel)
  }

  const normalizedPrimary = normalizeParcelSt(primaryParcel)
  const requestedSet = new Set<string>([normalizedPrimary])
  for (const part of parcelsParam.split(",")) {
    const clean = normalizeParcelSt(part)
    if (clean) requestedSet.add(clean)
    if (requestedSet.size >= 5) break
  }

  if (requestedSet.size <= 1) {
    return getFreeParcelSummary(koId, primaryParcel)
  }

  const results = await Promise.all(
    Array.from(requestedSet, (st) => getFreeParcelSummary(koId, st))
  )
  const primaryRes = results[0]
  if (!primaryRes) return null
  if (primaryRes.kind === "redirect") return primaryRes

  let found = results.filter(
    (r): r is Extract<FreeParcelSummaryResult, { kind: "found" }> =>
      r !== null && r.kind === "found"
  )
  if (found.length <= 1) return primaryRes

  // S56 Multi-Parcel Cluster Stability: enforce ST_Touches / ring contiguity & <= 2 km union diagonal
  found = enforceClusterContiguity(found, 2000)
  if (found.length <= 1) return primaryRes

  const areaOfficialM2 = found.reduce((acc, s) => acc + s.areaOfficialM2, 0)
  const areaGeomM2 = found.reduce((acc, s) => acc + s.areaGeomM2, 0)
  const areaDeltaPct =
    areaOfficialM2 > 0
      ? ((areaGeomM2 - areaOfficialM2) / areaOfficialM2) * 100
      : 0

  const allUrejena = found.every((s) => s.boundaryStatus === "UREJENA")
  const anyUrejena = found.some(
    (s) =>
      s.boundaryStatus === "UREJENA" || s.boundaryStatus === "DELNO_UREJENA"
  )
  const boundaryStatus: Extract<
    FreeParcelSummaryResult,
    { kind: "found" }
  >["boundaryStatus"] = allUrejena
    ? "UREJENA"
    : anyUrejena
      ? "DELNO_UREJENA"
      : primaryRes.boundaryStatus

  const buildingMap = new Map<string, SummaryPdfBuildingRow>()
  for (const s of found) {
    for (const b of s.buildings ?? []) {
      const key = b.stavbaEid?.trim()
        ? `eid:${b.stavbaEid.trim()}`
        : `${b.stStavbe}:${String(b.areaM2 ?? 0)}`
      if (!buildingMap.has(key)) buildingMap.set(key, b)
    }
  }
  const buildings = Array.from(buildingMap.values())
  const buildingRingsD96: [number, number][][] = []
  const seenRings = new Set<string>()
  for (const s of found) {
    for (const ring of s.buildingRingsD96 ?? []) {
      const firstPt = ring[0]
      const key = firstPt
        ? `${String(Math.round(firstPt[0]))}:${String(Math.round(firstPt[1]))}:${String(ring.length)}`
        : String(buildingRingsD96.length)
      if (!seenRings.has(key)) {
        seenRings.add(key)
        buildingRingsD96.push(ring)
      }
    }
  }
  const canonicalFz = computeCanonicalMergedFz(found)
  const existingFz =
    canonicalFz.fzRatio !== null ? canonicalFz.fzRatio : primaryRes.existingFz

  const drWeighted = new Map<string, { label: string; areaM2: number }>()
  for (const s of found) {
    for (const r of s.dejanskaRaba ?? []) {
      const displayLabel = r.label.trim()
      if (displayLabel) {
        const key = displayLabel.toLowerCase()
        const prev = drWeighted.get(key)
        const partArea =
          r.areaM2 > 0 ? r.areaM2 : (s.areaOfficialM2 * r.pct) / 100
        if (prev) {
          prev.areaM2 += partArea
        } else {
          drWeighted.set(key, {
            label: displayLabel,
            areaM2: partArea,
          })
        }
      }
    }
  }
  const dejanskaRaba: SummaryPdfDejanskaRabaRow[] = Array.from(
    drWeighted.values(),
    (row) => ({
      label: row.label,
      pct:
        areaOfficialM2 > 0
          ? Math.round((row.areaM2 / areaOfficialM2) * 1000) / 10
          : 0,
      areaM2: Math.round(row.areaM2),
    })
  ).sort((a, b) => b.pct - a.pct)

  const nrpWeighted = new Map<
    string,
    { code: string; label: string; areaM2: number }
  >()
  for (const s of found) {
    for (const n of s.nrpSplit) {
      const key = `${n.code}::${n.label}`
      const partArea = (s.areaOfficialM2 * n.pct) / 100
      const prev = nrpWeighted.get(key)
      if (prev) {
        prev.areaM2 += partArea
      } else {
        nrpWeighted.set(key, {
          code: n.code,
          label: n.label,
          areaM2: partArea,
        })
      }
    }
  }
  const nrpSplit = Array.from(nrpWeighted.values(), (row) => ({
    code: row.code,
    label: row.label,
    pct:
      areaOfficialM2 > 0
        ? Math.round((row.areaM2 / areaOfficialM2) * 1000) / 10
        : 0,
  })).sort((a, b) => b.pct - a.pct)

  const utilMap = new Map<
    string,
    { kind: string; nearestDistanceM: number | null; operator: string | null }
  >()
  for (const s of found) {
    for (const u of s.utilities) {
      const prev = utilMap.get(u.kind)
      if (
        !prev ||
        (u.nearestDistanceM !== null &&
          (prev.nearestDistanceM === null ||
            u.nearestDistanceM < prev.nearestDistanceM))
      ) {
        utilMap.set(u.kind, u)
      }
    }
  }

  const bestInscribed = found.reduce<InscribedRectResult | null>((best, s) => {
    if (!s.inscribedRect) return best
    if (!best || s.inscribedRect.areaM2 > best.areaM2) return s.inscribedRect

    return best
  }, null)

  const evrdSet = new Set<string>()
  let roadCorridor: string | null = null
  let waterProtectionVvo: string | null = null
  let zgsForestZone: string | null = null
  let mkgpAgriClass: "K1" | "K2" | null = null
  let natura2000 = false
  let floodHazard: string | null = null
  for (const s of found) {
    const r = s.regimes
    if (!r) continue
    for (const h of r.evrdHeritage) evrdSet.add(h)
    if (!roadCorridor && r.roadCorridor) roadCorridor = r.roadCorridor
    if (!waterProtectionVvo && r.waterProtectionVvo) {
      waterProtectionVvo = r.waterProtectionVvo
    }
    if (!zgsForestZone && r.zgsForestZone) zgsForestZone = r.zgsForestZone
    if (r.mkgpAgriClass === "K1") mkgpAgriClass = "K1"
    else if (!mkgpAgriClass && r.mkgpAgriClass === "K2") mkgpAgriClass = "K2"
    if (r.natura2000) natura2000 = true
    if (!floodHazard && r.floodHazard) floodHazard = r.floodHazard
  }

  const bundleId = computeParcelBundleId(
    primaryRes.koId,
    found.map((s) => s.parcelNumber)
  )
  const unionDiag = computeUnionDiagonalM(found.map((s) => s.parcelRingD96))
  void persistParcelBundleId(
    bundleId,
    primaryRes.koId,
    found.map((s) => s.parcelNumber),
    unionDiag
  )

  return {
    ...primaryRes,
    parcelNumber: found.map((s) => s.parcelNumber).join(" + "),
    areaOfficialM2,
    areaGeomM2,
    areaDeltaPct,
    boundaryStatus,
    existingFz,
    nrpSplit,
    utilities: Array.from(utilMap.values()).sort(
      (a, b) => (a.nearestDistanceM ?? 9999) - (b.nearestDistanceM ?? 9999)
    ),
    dejanskaRaba,
    buildings,
    inscribedRect: bestInscribed,
    linkedParcels: found.map((s) => ({
      eid: s.eid,
      parcelNumber: s.parcelNumber,
      areaOfficialM2: s.areaOfficialM2,
      boundaryStatus: s.boundaryStatus,
      ringD96: s.parcelRingD96,
    })),
    parcelRingD96: primaryRes.parcelRingD96,
    buildingRingsD96,
    regimes: {
      evrdHeritage: [...evrdSet],
      roadCorridor,
      waterProtectionVvo,
      zgsForestZone,
      mkgpAgriClass,
      natura2000,
      floodHazard,
    },
  }
}
