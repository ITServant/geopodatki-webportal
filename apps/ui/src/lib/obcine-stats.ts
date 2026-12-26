import type { Municipality212Record } from "@itservant/mod-cadastre"

import type { GeoQueryClient } from "@/lib/geo-db"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"

export const ETN_MIN_SAMPLE_COUNT = 5
export const ETN_MIN_NATIONAL_ROWS = 500
export const ETN_INSUFFICIENT_DATA_LABEL = "Premalo primerljivih poslov (n < 5)"

const GEO_QUERY_TIMEOUT_MS = 5000

export interface RelatedVodnikLink {
  href: string
  slug: string
  title: string
  description: string
}

export const RELATED_VODNIK_LINKS: readonly RelatedVodnikLink[] = [
  {
    slug: "gradnja-prenova-in-predkupna-pravica-zvkd-evrd",
    href: "/vodnik/gradnja-prenova-in-predkupna-pravica-zvkd-evrd",
    title: "Predkupna pravica in varstveni režimi (ZVKD, ZUreP-3)",
    description:
      "Kdaj občina ali država uveljavlja zakonito predkupno pravico in kateri mnenjedajalci so obvezni.",
  },
  {
    slug: "poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    href: "/vodnik/poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
    title: "Poplavna nevarnost, plazovitost in občinski OPN",
    description:
      "Kako preveriti sloje DRSV (Q10/Q100/Q500, VVO), plazove GeoZS in določila OPN pred nakupom.",
  },
  {
    slug: "preverjanje-pred-legalizacijo-gz-1c",
    href: "/vodnik/preverjanje-pred-legalizacijo-gz-1c",
    title: "Preverjanje nepremičnine pred legalizacijo",
    description:
      "Kontrolni seznam za kataster, občinski prostorski načrt (OPN) in mnenjedajalce po Gradbenem zakonu.",
  },
] as const

export interface MunicipalityKoStat {
  koId: number
  koName: string
  parcelCount: number
}

export interface MunicipalitySampleParcel {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  areaOfficialM2: number
}

export interface MunicipalityNrpShares {
  buildablePct: number
  agroForestPct: number
}

export interface EtnYearlyTrendPoint {
  year: number
  medianEurM2: number
  sampleCount: number
}

export type LandUseCategory = "stavbno" | "kmetijsko" | "gozdno" | "drugo"

export interface MunicipalityLandBenchmark {
  category: LandUseCategory
  labelSl: string
  medianEurM2: number
  p25EurM2: number | null
  p75EurM2: number | null
  sampleCount: number
}

export interface MunicipalityCadastreStats {
  dbAvailable: boolean
  eupCount: number
  etnMedianEurM2: number | null
  etnP25EurM2: number | null
  etnP75EurM2: number | null
  etnSampleCount: number
  etnNationalPricedCount: number
  etnDatasetAsOf: string | null
  etnWindowStart: string | null
  etnWindowEnd: string | null
  etnYearlyTrend: EtnYearlyTrendPoint[]
  etnRentalMedianEurM2Month: number | null
  etnRentalSampleCount: number
  etnRentalWindowStart: string | null
  etnRentalWindowEnd: string | null
  etnGrossYieldPct: number | null
  etnPaybackYears: number | null
  etnLandBenchmarks: MunicipalityLandBenchmark[]
  etnLandWindowStart: string | null
  etnLandWindowEnd: string | null
  parcelCount: number
  avgAreaM2: number | null
  medianAreaM2: number | null
  nrpShares: MunicipalityNrpShares | null
  koList: MunicipalityKoStat[]
  sampleParcels: MunicipalitySampleParcel[]
}

export interface MunicipalityFaqItem {
  question: string
  answer: string
}

const SL_MONTHS_SHORT = [
  "jan.",
  "feb.",
  "mar.",
  "apr.",
  "maj",
  "jun.",
  "jul.",
  "avg.",
  "sep.",
  "okt.",
  "nov.",
  "dec.",
] as const

const LAND_CATEGORY_LABELS_SL: Record<LandUseCategory, string> = {
  stavbno: "Stavbna zemljišča",
  kmetijsko: "Kmetijska zemljišča",
  gozdno: "Gozdna zemljišča",
  drugo: "Ostala zemljišča",
}

export function formatIsoMonthYearSl(
  isoDate: string | null | undefined
): string | null {
  if (!isoDate) return null
  const m = /^(\d{4})-(\d{2})/.exec(isoDate.trim())
  if (!m) return null
  const year = m[1]
  const monthIdx = Number(m[2]) - 1
  const monthLabel = SL_MONTHS_SHORT[monthIdx]
  if (!year || !monthLabel) return null

  return `${monthLabel} ${year}`
}

export function formatVerifiedPeriodSl(
  windowStart: string | null | undefined,
  windowEnd: string | null | undefined
): string | null {
  const start = formatIsoMonthYearSl(windowStart)
  const end = formatIsoMonthYearSl(windowEnd)
  if (!start || !end) return null

  return `${start}–${end}`
}

export function shiftIsoDateMonths(
  isoDate: string,
  monthsDelta: number
): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!m) return isoDate
  const year = Number(m[1])
  const monthIndex = Number(m[2]) - 1
  const day = Number(m[3])
  const target = new Date(Date.UTC(year, monthIndex + monthsDelta, 1))
  const lastDayOfMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  )
  const maxDay = lastDayOfMonth.getUTCDate()
  target.setUTCDate(Math.min(day, maxDay))

  return target.toISOString().slice(0, 10)
}

export function createEmptyMunicipalityStats(
  dbAvailable = false
): MunicipalityCadastreStats {
  return {
    dbAvailable,
    eupCount: 0,
    etnMedianEurM2: null,
    etnP25EurM2: null,
    etnP75EurM2: null,
    etnSampleCount: 0,
    etnNationalPricedCount: 0,
    etnDatasetAsOf: null,
    etnWindowStart: null,
    etnWindowEnd: null,
    etnYearlyTrend: [],
    etnRentalMedianEurM2Month: null,
    etnRentalSampleCount: 0,
    etnRentalWindowStart: null,
    etnRentalWindowEnd: null,
    etnGrossYieldPct: null,
    etnPaybackYears: null,
    etnLandBenchmarks: [],
    etnLandWindowStart: null,
    etnLandWindowEnd: null,
    parcelCount: 0,
    avgAreaM2: null,
    medianAreaM2: null,
    nrpShares: null,
    koList: [],
    sampleParcels: [],
  }
}

export function buildMunicipalityMatchKeys(obcinaName: string): string[] {
  const lower = obcinaName.trim().toLowerCase()

  return [lower, `občina ${lower}`, `mestna občina ${lower}`]
}

const SL_INT_FORMATTER = new Intl.NumberFormat("sl-SI", {
  maximumFractionDigits: 0,
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions)

export function formatIntSI(value: number): string {
  return SL_INT_FORMATTER.format(value)
}

export function formatEtnDisplay(stats: {
  dbAvailable?: boolean
  etnMedianEurM2: number | null
  etnSampleCount: number
  etnNationalPricedCount?: number
  etnDatasetAsOf?: string | null
  etnWindowStart?: string | null
  etnWindowEnd?: string | null
}): { primary: string; detail: string } {
  const dbAvailable = stats.dbAvailable ?? true
  // 1. Transient DB outage
  if (!dbAvailable) {
    return {
      primary: "Tržna evidenca (GURS ETN)",
      detail:
        "Podatki se trenutno osvežujejo — preverite cene na ravni posamezne parcele.",
    }
  }

  // 2. Statistical privacy suppression & low sample (n < 5)
  if (
    stats.etnSampleCount < ETN_MIN_SAMPLE_COUNT ||
    stats.etnMedianEurM2 === null ||
    (stats.etnNationalPricedCount !== undefined &&
      stats.etnNationalPricedCount < ETN_MIN_NATIONAL_ROWS)
  ) {
    return {
      primary: ETN_INSUFFICIENT_DATA_LABEL,
      detail:
        "Za zanesljiv prikaz mediane je potrebnih vsaj 5 primerljivih tržnih poslov. Preverite sosednje občine ali posamezne parcele.",
    }
  }

  const period = formatVerifiedPeriodSl(
    stats.etnWindowStart,
    stats.etnWindowEnd
  )
  const asOf = stats.etnDatasetAsOf ?? null

  // 3. Full ETN dataset + sufficient local sample
  return {
    primary: `${formatIntSI(stats.etnMedianEurM2)} €/m²`,
    detail: period
      ? `n = ${formatIntSI(stats.etnSampleCount)} primerljivih poslov (zadnjih 24 mesecev preverjenih poslov: ${period} · GURS ETN)`
      : `n = ${formatIntSI(stats.etnSampleCount)} primerljivih poslov (zadnjih 24 mesecev · tržni posli · GURS ETN${asOf ? `, stanje ${asOf}` : ""})`,
  }
}

async function withQueryTimeout<T>(
  promise: Promise<T>,
  timeoutMs = GEO_QUERY_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Geo DB query timeout")),
          timeoutMs
        )
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Loads municipality cadastre, OPN EUP, NRP share, and ko_id-scoped ETN stats.
 * Never falls back to an unfiltered/nationwide ETN query.
 */
export async function loadMunicipalityCadastreStats(
  pool: GeoQueryClient | null,
  muni: Pick<Municipality212Record, "obcinaSifra" | "obcinaName">
): Promise<MunicipalityCadastreStats> {
  const stats = createEmptyMunicipalityStats(false)
  if (!pool) {
    console.error("[obcine-stats] geo pool unavailable", {
      obcinaSifra: muni.obcinaSifra,
    })

    return stats
  }

  const muniKeys = buildMunicipalityMatchKeys(muni.obcinaName)

  try {
    const [
      eupRes,
      parcelAggRes,
      koRes,
      nrpRes,
      sampleRes,
      etnMetaRes,
      etnNationalRes,
    ] = await Promise.allSettled([
      withQueryTimeout(
        pool.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt
           FROM cadastre.opn_eup_zones
           WHERE municipality_code = $1`,
          [muni.obcinaSifra]
        )
      ),
      withQueryTimeout(
        pool.query<{
          parcel_count: number
          avg_area_m2: number | null
          median_area_m2: number | null
        }>(
          `SELECT
             count(*)::int AS parcel_count,
             avg(area_official_m2)::float8 AS avg_area_m2,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY area_official_m2)::float8 AS median_area_m2
           FROM cadastre.parcel_public_view
           WHERE lower(municipality) = ANY($1::text[])`,
          [muniKeys]
        )
      ),
      withQueryTimeout(
        pool.query<{
          ko_id: number
          ko_name: string
          parcel_count: number
        }>(
          `SELECT
             ko_id,
             MIN(ko_name) AS ko_name,
             count(*)::int AS parcel_count
           FROM cadastre.parcel_public_view
           WHERE lower(municipality) = ANY($1::text[])
           GROUP BY ko_id
           ORDER BY parcel_count DESC, ko_id ASC
           LIMIT 100`,
          [muniKeys]
        )
      ),
      withQueryTimeout(
        pool.query<{
          buildable_weight: number | null
          agro_forest_weight: number | null
          total_weight: number | null
        }>(
          `SELECT
             SUM(CASE WHEN z.nrp_code ~ '^(S|C|I|B|Z|T|A|P)' THEN z.share_pct ELSE 0 END)::float8 AS buildable_weight,
             SUM(CASE WHEN z.nrp_code ~ '^(K|G)' THEN z.share_pct ELSE 0 END)::float8 AS agro_forest_weight,
             SUM(z.share_pct)::float8 AS total_weight
           FROM cadastre.zoning_nrp z
           INNER JOIN cadastre.parcel_public_view p ON p.eid = z.parcel_eid
           WHERE lower(p.municipality) = ANY($1::text[])
             AND z.share_pct > 0`,
          [muniKeys]
        )
      ),
      withQueryTimeout(
        pool.query<{
          eid: string
          ko_id: number
          ko_name: string
          parcel_number: string
          area_official_m2: number
        }>(
          `SELECT eid, ko_id, ko_name, parcel_number, area_official_m2
           FROM (
             SELECT
               eid,
               ko_id,
               ko_name,
               parcel_number,
               area_official_m2,
               ROW_NUMBER() OVER (PARTITION BY ko_id ORDER BY area_official_m2 DESC) AS rn
             FROM cadastre.parcel_public_view
             WHERE lower(municipality) = ANY($1::text[])
           ) ranked
           ORDER BY rn ASC, area_official_m2 DESC
           LIMIT 8`,
          [muniKeys]
        )
      ),
      withQueryTimeout(
        pool.query<{ as_of: string | null }>(
          `SELECT as_of::text AS as_of
           FROM cadastre.dataset_snapshot
           WHERE dataset_key = 'etn_sales'
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`
        )
      ),
      withQueryTimeout(
        pool.query<{ cnt: number; max_date?: string | null }>(
          `WITH bounds AS (
             SELECT max(contract_date) AS max_date
             FROM cadastre.etn_sales
             WHERE is_market = true
               AND is_single_unit = true
               AND is_non_related_party = true
               AND price_eur_m2 IS NOT NULL
               AND price_eur_m2 > 0
           )
           SELECT
             count(*)::int AS cnt,
             bounds.max_date::text AS max_date
           FROM cadastre.etn_sales, bounds
           WHERE is_market = true
             AND is_single_unit = true
             AND is_non_related_party = true
             AND price_eur_m2 IS NOT NULL
             AND price_eur_m2 > 0
             AND contract_date >= (bounds.max_date - INTERVAL '24 months')
           GROUP BY bounds.max_date`
        )
      ),
    ])

    const rejectedQueries = [
      ["opn_eup_zones", eupRes],
      ["parcel_agg", parcelAggRes],
      ["ko_list", koRes],
      ["zoning_nrp", nrpRes],
      ["sample_parcels", sampleRes],
      ["etn_dataset_snapshot", etnMetaRes],
      ["etn_national_count", etnNationalRes],
    ] as const

    for (const [label, res] of rejectedQueries) {
      if (res.status === "rejected") {
        console.error("[obcine-stats] query failed", {
          query: label,
          obcinaSifra: muni.obcinaSifra,
          reason:
            res.reason instanceof Error
              ? res.reason.message
              : String(res.reason),
        })
      }
    }

    const coreFulfilled =
      eupRes.status === "fulfilled" ||
      parcelAggRes.status === "fulfilled" ||
      koRes.status === "fulfilled"
    stats.dbAvailable = coreFulfilled

    if (eupRes.status === "fulfilled") {
      stats.eupCount = eupRes.value.rows[0]?.cnt ?? 0
    }

    if (parcelAggRes.status === "fulfilled") {
      const row = parcelAggRes.value.rows[0]
      stats.parcelCount = row?.parcel_count ?? 0
      stats.avgAreaM2 =
        typeof row?.avg_area_m2 === "number" && Number.isFinite(row.avg_area_m2)
          ? Math.round(row.avg_area_m2)
          : null
      stats.medianAreaM2 =
        typeof row?.median_area_m2 === "number" &&
        Number.isFinite(row.median_area_m2)
          ? Math.round(row.median_area_m2)
          : null
    }

    if (koRes.status === "fulfilled") {
      stats.koList = koRes.value.rows.map((r) => ({
        koId: r.ko_id,
        koName: r.ko_name,
        parcelCount: r.parcel_count,
      }))
    }

    if (nrpRes.status === "fulfilled") {
      const row = nrpRes.value.rows[0]
      const total = row?.total_weight ?? 0
      if (total > 0) {
        const buildable = row?.buildable_weight ?? 0
        const agroForest = row?.agro_forest_weight ?? 0
        const buildablePct = Math.round((buildable / total) * 100)
        const agroForestPct = Math.round((agroForest / total) * 100)
        if (buildablePct > 0 || agroForestPct > 0) {
          stats.nrpShares = { buildablePct, agroForestPct }
        }
      }
    }

    if (sampleRes.status === "fulfilled") {
      stats.sampleParcels = sampleRes.value.rows.map((r) => ({
        eid: r.eid,
        koId: r.ko_id,
        koName: r.ko_name,
        parcelNumber: r.parcel_number,
        areaOfficialM2: r.area_official_m2,
      }))
    }

    if (etnMetaRes.status === "fulfilled") {
      stats.etnDatasetAsOf = etnMetaRes.value.rows[0]?.as_of ?? null
    }

    if (etnNationalRes.status === "fulfilled") {
      const natRow = etnNationalRes.value.rows[0]
      stats.etnNationalPricedCount = natRow?.cnt ?? 0
      if (natRow?.max_date) {
        stats.etnWindowEnd = natRow.max_date
        stats.etnWindowStart = shiftIsoDateMonths(natRow.max_date, -24)
      }
    }

    // Municipality-scoped ETN query: matches ALL municipality rows via
    // statistical_district (municipality name) OR any known ko_id from
    // parcel_public_view, anchored to MAX(contract_date) so GURS lag never
    // starves the 24-month verified window.
    // Never falls back to an unfiltered/nationwide ETN query.
    const koIds = stats.koList.map((k) => k.koId)
    const etnRes = await withQueryTimeout(
      pool.query<{
        cnt: number
        med: string | null
        p25?: string | null
        p75?: string | null
        max_date?: string | null
      }>(
        `WITH bounds AS (
           SELECT max(contract_date) AS max_date
           FROM cadastre.etn_sales
           WHERE is_market = true
             AND is_single_unit = true
             AND is_non_related_party = true
             AND price_eur_m2 IS NOT NULL
             AND price_eur_m2 > 0
         )
         SELECT
           count(*)::int AS cnt,
           percentile_cont(0.25) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0)::text AS p25,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0)::text AS med,
           percentile_cont(0.75) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0)::text AS p75,
           (SELECT max_date::text FROM bounds) AS max_date
         FROM cadastre.etn_sales, bounds
         WHERE is_market = true
           AND is_single_unit = true
           AND is_non_related_party = true
           AND price_eur_m2 IS NOT NULL
           AND price_eur_m2 > 0
           AND contract_date >= (bounds.max_date - INTERVAL '24 months')
           AND (
             lower(trim(statistical_district)) = ANY($1::text[])
             OR (cardinality($2::int[]) > 0 AND ko_id = ANY($2::int[]))
           )`,
        [muniKeys, koIds]
      )
    )
    const etnRow = etnRes.rows[0]
    const cnt = etnRow?.cnt ?? 0
    const medRaw = etnRow?.med
    const p25Raw = etnRow?.p25
    const p75Raw = etnRow?.p75
    if (etnRow?.max_date && !stats.etnWindowEnd) {
      stats.etnWindowEnd = etnRow.max_date
      stats.etnWindowStart = shiftIsoDateMonths(etnRow.max_date, -24)
    }
    stats.etnSampleCount = cnt
    stats.etnMedianEurM2 =
      cnt >= ETN_MIN_SAMPLE_COUNT && medRaw !== null && medRaw !== undefined
        ? Number(medRaw)
        : null
    stats.etnP25EurM2 =
      cnt >= ETN_MIN_SAMPLE_COUNT && p25Raw !== null && p25Raw !== undefined
        ? Number(p25Raw)
        : null
    stats.etnP75EurM2 =
      cnt >= ETN_MIN_SAMPLE_COUNT && p75Raw !== null && p75Raw !== undefined
        ? Number(p75Raw)
        : null

    // Optional J1 queries: 60m yearly trend, rental median/gross yield, and land €/m² benchmarks.
    // All anchored to MAX(contract_date) and gated on n >= ETN_MIN_SAMPLE_COUNT.
    const [trendSettled, rentalSettled, landSettled] = await Promise.allSettled(
      [
        withQueryTimeout(
          pool.query<{ yr: number; cnt: number; med: string | null }>(
            `WITH bounds AS (
             SELECT max(contract_date) AS max_date
             FROM cadastre.etn_sales
             WHERE is_market = true
               AND is_single_unit = true
               AND is_non_related_party = true
               AND price_eur_m2 IS NOT NULL
               AND price_eur_m2 > 0
           )
           SELECT
             EXTRACT(YEAR FROM contract_date)::int AS yr,
             count(*)::int AS cnt,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0)::text AS med
           FROM cadastre.etn_sales, bounds
           WHERE is_market = true
             AND is_single_unit = true
             AND is_non_related_party = true
             AND price_eur_m2 IS NOT NULL
             AND price_eur_m2 > 0
             AND contract_date >= (bounds.max_date - INTERVAL '60 months')
             AND (
               lower(trim(statistical_district)) = ANY($1::text[])
               OR (cardinality($2::int[]) > 0 AND ko_id = ANY($2::int[]))
             )
           GROUP BY 1
           HAVING count(*) >= $3
           ORDER BY 1 ASC`,
            [muniKeys, koIds, ETN_MIN_SAMPLE_COUNT]
          )
        ),
        withQueryTimeout(
          pool.query<{
            cnt: number
            med: string | null
            max_date?: string | null
          }>(
            `WITH bounds AS (
             SELECT max(contract_date) AS max_date
             FROM cadastre.etn_rentals
             WHERE rent_eur_m2_month IS NOT NULL
               AND rent_eur_m2_month > 0
           )
           SELECT
             count(*)::int AS cnt,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY rent_eur_m2_month)::numeric(10,2)::text AS med,
             (SELECT max_date::text FROM bounds) AS max_date
           FROM cadastre.etn_rentals, bounds
           WHERE rent_eur_m2_month IS NOT NULL
             AND rent_eur_m2_month > 0
             AND contract_date >= (bounds.max_date - INTERVAL '24 months')
             AND (
               lower(trim(statistical_district)) = ANY($1::text[])
               OR (cardinality($2::int[]) > 0 AND ko_id = ANY($2::int[]))
             )`,
            [muniKeys, koIds]
          )
        ),
        withQueryTimeout(
          pool.query<{
            land_use_category: string
            cnt: number
            p25: string | null
            med: string | null
            p75: string | null
            max_date?: string | null
          }>(
            `WITH bounds AS (
             SELECT max(contract_date) AS max_date
             FROM cadastre.etn_land_sales
             WHERE is_market = true
               AND price_eur_m2 IS NOT NULL
               AND price_eur_m2 > 0
           )
           SELECT
             land_use_category,
             count(*)::int AS cnt,
             percentile_cont(0.25) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,1)::text AS p25,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,1)::text AS med,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,1)::text AS p75,
             (SELECT max_date::text FROM bounds) AS max_date
           FROM cadastre.etn_land_sales, bounds
           WHERE is_market = true
             AND price_eur_m2 IS NOT NULL
             AND price_eur_m2 > 0
             AND contract_date >= (bounds.max_date - INTERVAL '24 months')
             AND (
               lower(trim(statistical_district)) = ANY($1::text[])
               OR (cardinality($2::int[]) > 0 AND ko_id = ANY($2::int[]))
             )
           GROUP BY land_use_category
           HAVING count(*) >= $3
           ORDER BY
             CASE land_use_category
               WHEN 'stavbno' THEN 1
               WHEN 'kmetijsko' THEN 2
               WHEN 'gozdno' THEN 3
               ELSE 4
             END`,
            [muniKeys, koIds, ETN_MIN_SAMPLE_COUNT]
          )
        ),
      ]
    )

    if (trendSettled.status === "fulfilled") {
      stats.etnYearlyTrend = trendSettled.value.rows
        .filter(
          (r) =>
            typeof r.yr === "number" &&
            r.med !== null &&
            r.cnt >= ETN_MIN_SAMPLE_COUNT
        )
        .map((r) => ({
          year: r.yr,
          sampleCount: r.cnt,
          medianEurM2: Number(r.med),
        }))
    }

    if (rentalSettled.status === "fulfilled") {
      const rRow = rentalSettled.value.rows[0]
      const rCnt = rRow?.cnt ?? 0
      const rMed =
        rCnt >= ETN_MIN_SAMPLE_COUNT &&
        rRow?.med !== null &&
        rRow?.med !== undefined
          ? Number(rRow.med)
          : null
      stats.etnRentalSampleCount = rCnt
      stats.etnRentalMedianEurM2Month = rMed
      if (rRow?.max_date) {
        stats.etnRentalWindowEnd = rRow.max_date
        stats.etnRentalWindowStart = shiftIsoDateMonths(rRow.max_date, -24)
      }
      if (
        rMed !== null &&
        rMed > 0 &&
        stats.etnMedianEurM2 !== null &&
        stats.etnMedianEurM2 > 0
      ) {
        stats.etnGrossYieldPct = Number(
          (((rMed * 12) / stats.etnMedianEurM2) * 100).toFixed(1)
        )
        stats.etnPaybackYears = Number(
          (stats.etnMedianEurM2 / (rMed * 12)).toFixed(1)
        )
      }
    }

    if (landSettled.status === "fulfilled") {
      const landRows = landSettled.value.rows
      const firstMaxDate = landRows[0]?.max_date
      if (firstMaxDate) {
        stats.etnLandWindowEnd = firstMaxDate
        stats.etnLandWindowStart = shiftIsoDateMonths(firstMaxDate, -24)
      }
      stats.etnLandBenchmarks = landRows
        .filter((r) => r.med !== null && r.cnt >= ETN_MIN_SAMPLE_COUNT)
        .map((r) => {
          const category: LandUseCategory = [
            "stavbno",
            "kmetijsko",
            "gozdno",
          ].includes(r.land_use_category)
            ? (r.land_use_category as LandUseCategory)
            : "drugo"

          return {
            category,
            labelSl: LAND_CATEGORY_LABELS_SL[category],
            medianEurM2: Number(r.med),
            p25EurM2: r.p25 !== null ? Number(r.p25) : null,
            p75EurM2: r.p75 !== null ? Number(r.p75) : null,
            sampleCount: r.cnt,
          }
        })
    }
  } catch (err) {
    console.error("[obcine-stats] unexpected failure loading stats", {
      obcinaSifra: muni.obcinaSifra,
      reason: err instanceof Error ? err.message : String(err),
    })
  }

  return stats
}

export const UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL =
  "Preverba veljavnosti na občini ali v PISRS · zakonski rok odgovora: 30 dni (ZUreP-3C)."

export const KRSKO_PENDING_VERIFICATION_NOTICE_SL =
  "Preverba veljavnosti na občini (krsko.si) ali v PISRS · zakonski rok odgovora: 30 dni (ZUreP-3C)."

export function buildMunicipalityFaqItems(
  muni: Pick<
    Municipality212Record,
    "obcinaName" | "isMestna" | "hasDecree" | "uradniListRef" | "responseDays"
  > & { reviewedBy?: string | null },
  stats: Pick<
    MunicipalityCadastreStats,
    "etnMedianEurM2" | "etnSampleCount"
  > & {
    dbAvailable?: boolean
    etnNationalPricedCount?: number
    etnDatasetAsOf?: string | null
    etnWindowStart?: string | null
    etnWindowEnd?: string | null
  }
): MunicipalityFaqItem[] {
  const titlePrefix = muni.isMestna ? "mestno občino" : "občino"
  const etnDisplay = formatEtnDisplay(stats)
  const dbAvailable = stats.dbAvailable ?? true
  const nationalCount = stats.etnNationalPricedCount ?? ETN_MIN_NATIONAL_ROWS

  const etnAnswer = !dbAvailable
    ? `Podatki tržne evidence (GURS ETN) za občino ${muni.obcinaName} se trenutno osvežujejo. Informativne cene preverite na ravni posamezne parcele ali v javnem vpogledu GURS.`
    : nationalCount >= ETN_MIN_NATIONAL_ROWS &&
        stats.etnSampleCount >= ETN_MIN_SAMPLE_COUNT &&
        stats.etnMedianEurM2 !== null
      ? `Po evidenci trga nepremičnin (GURS ETN) za katastrske občine v občini ${muni.obcinaName} znaša mediana ${etnDisplay.primary} (${etnDisplay.detail}). Podatek je informativni statistični kazalnik in ne nadomešča cenitve.`
      : `Za občino ${muni.obcinaName} velja: ${ETN_INSUFFICIENT_DATA_LABEL}. ${etnDisplay.detail}`

  const preemptionAnswer =
    muni.reviewedBy === "pending_verification"
      ? KRSKO_PENDING_VERIFICATION_NOTICE_SL
      : muni.hasDecree
        ? `Za ${titlePrefix} ${muni.obcinaName} je v evidenci zabeležen odlok (${muni.uradniListRef ?? "ZUreP-3"}). Odzivni rok je ${String(muni.responseDays)} dni. Za pravno zavezujoče potrdilo se obrnite na občino.`
        : UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL

  return [
    {
      question: `Ali velja zakonita predkupna pravica v občini ${muni.obcinaName}?`,
      answer: preemptionAnswer,
    },
    {
      question: `Kakšna je mediana cen nepremičnin (ETN) v občini ${muni.obcinaName}?`,
      answer: etnAnswer,
    },
    {
      question: `Kakšno je trenutno stanje legalizacije objektov v občini ${muni.obcinaName}?`,
      answer: GZ1C_LEGISLATIVE_STATUS_NOTICE_SL,
    },
    {
      question: "Iz katerih virov prihajajo podatki na strani?",
      answer:
        "geopodatki.si je neodvisni agregator nespremenjenih javnih prostorskih registrov (GURS, MNVP eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) in ni uradni državni portal.",
    },
  ]
}
