import { isCityMunicipalityName } from "./deep-opn-resolver.js"
import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"

export type DeepOpnOverallStatus =
  | "eligible"
  | "partial"
  | "ineligible"
  | "unknown"

export type DeepOpnParcelStatus = "eligible" | "ineligible" | "unknown"

/**
 * Per-parcel spatial basis for Deep-OPN coverage matrix (Sprint C D3).
 */
export type DeepOpnCoverageBasis =
  | "direct"
  | "superseding_act"
  | "no_eup"
  | "ambiguous"

export interface ParcelDeepOpnEligibility {
  parcelEid: string
  status: DeepOpnParcelStatus
  basis?: DeepOpnCoverageBasis
  reasonCodes: string[]
  primaryEupCode: string | null
  eupCodes: string[]
  coverageShare: number | null
  parcelAreaM2?: number | null
  verbatimArticles: number
}

export interface CoverageMatrixInputParcel {
  parcelEid: string
  areaM2: number
  basis: DeepOpnCoverageBasis
  coverageShare?: number | null
}

export interface DeepOpnCoverageMatrixResult {
  sellable: boolean
  requiresUncoveredAck: boolean
  lowCoverageNudge: boolean
  directAreaM2: number
  totalAreaM2: number
  directAreaShare: number
  coveredParcelEids: string[]
  uncoveredParcelEids: string[]
  recommendedFallbackSku: "full_report" | null
  reason: "ok" | "no_covered_parcel" | "empty"
}

/**
 * Formats the single canonical partial-coverage disclosure used across
 * pre-checkout /analiza, unlocked /analiza, and PDF v4.
 */
export function formatDeepOpnPartialDisclosureSl(opts: {
  coveredCount: number
  totalCount: number
  coveredAreaShare?: number | null
  uncoveredParcelNumbers?: readonly string[]
}): string {
  const pctText =
    typeof opts.coveredAreaShare === "number" &&
    Number.isFinite(opts.coveredAreaShare)
      ? ` (${Math.round(Math.max(0, Math.min(1, opts.coveredAreaShare)) * 100)} % površine)`
      : ""
  const uncovText =
    opts.uncoveredParcelNumbers && opts.uncoveredParcelNumbers.length > 0
      ? ` Nepokrite parcele: ${opts.uncoveredParcelNumbers.join(", ")}.`
      : ""

  return `Delna pokritost OPN/EUP: ${String(opts.coveredCount)}/${String(opts.totalCount)} parcel${pctText}.${uncovText}`
}

/**
 * Evaluates flat 39,90 € multi-parcel Deep-OPN sellability (unified rule):
 * - Sellable iff >= 1 parcel is `direct`-covered.
 * - Does NOT hard-block on area < 50%; instead sets `lowCoverageNudge: true`
 *   when `directAreaShare < 0.20` so UI can suggest Full report (19,90 €).
 */
export function evaluateDeepOpnCoverageMatrix(
  parcels: readonly CoverageMatrixInputParcel[],
  _options?: { uncoveredAcknowledged?: boolean }
): DeepOpnCoverageMatrixResult {
  if (parcels.length === 0) {
    return {
      sellable: false,
      requiresUncoveredAck: false,
      lowCoverageNudge: false,
      directAreaM2: 0,
      totalAreaM2: 0,
      directAreaShare: 0,
      coveredParcelEids: [],
      uncoveredParcelEids: [],
      recommendedFallbackSku: "full_report",
      reason: "empty",
    }
  }

  let totalAreaM2 = 0
  let directAreaM2 = 0
  const coveredParcelEids: string[] = []
  const uncoveredParcelEids: string[] = []

  for (const p of parcels) {
    const area = Number.isFinite(p.areaM2) && p.areaM2 > 0 ? p.areaM2 : 0
    totalAreaM2 += area
    if (p.basis === "direct") {
      directAreaM2 += area
      coveredParcelEids.push(p.parcelEid)
    } else {
      uncoveredParcelEids.push(p.parcelEid)
    }
  }

  const directAreaShare = totalAreaM2 > 0 ? directAreaM2 / totalAreaM2 : 0
  if (coveredParcelEids.length === 0) {
    return {
      sellable: false,
      requiresUncoveredAck: false,
      lowCoverageNudge: false,
      directAreaM2,
      totalAreaM2,
      directAreaShare: Number(directAreaShare.toFixed(4)),
      coveredParcelEids,
      uncoveredParcelEids,
      recommendedFallbackSku: "full_report",
      reason: "no_covered_parcel",
    }
  }

  const lowCoverageNudge =
    uncoveredParcelEids.length > 0 && directAreaShare < 0.2

  return {
    sellable: true,
    requiresUncoveredAck: uncoveredParcelEids.length > 0,
    lowCoverageNudge,
    directAreaM2,
    totalAreaM2,
    directAreaShare: Number(directAreaShare.toFixed(4)),
    coveredParcelEids,
    uncoveredParcelEids,
    recommendedFallbackSku: lowCoverageNudge ? "full_report" : null,
    reason: "ok",
  }
}

export interface DeepOpnEligibilityResult {
  status: DeepOpnOverallStatus
  datasetVersion: string
  perParcel: ParcelDeepOpnEligibility[]
  coveredParcelEids: string[]
  uncoveredParcelEids: string[]
  coveredAreaShare: number | null
}

interface CachedEligibilityRow {
  parcel_eid: string
  dataset_version?: string | null
  status: "eligible" | "ineligible"
  reason_codes: string[] | null
  primary_eup_code: string | null
  eup_codes: string[] | null
  coverage_share: number | null
  verbatim_articles: number | null
  computed_at?: string | null
}

const ELIGIBILITY_CACHE_TTL_MS = 24 * 60 * 60 * 1000

function isCachedRowStale(row: CachedEligibilityRow): boolean {
  if (!row.computed_at) {
    return false
  }
  const computedMs = Date.parse(row.computed_at)
  if (!Number.isFinite(computedMs)) {
    return true
  }

  return Date.now() - computedMs > ELIGIBILITY_CACHE_TTL_MS
}

interface ComputedEligibilityRow {
  parcel_eid: string
  has_parcel: boolean
  has_geom: boolean
  municipality: string | null
  is_city_muni: boolean
  is_park_10520: boolean
  primary_eup_code: string | null
  eup_codes: string[] | null
  coverage_share: number | null
  intersection_area_m2: number | null
  verbatim_articles: number | null
}

const DEFAULT_DATASET_VERSION = "opn-v1"

function makeUnknownResult(
  eids: readonly string[],
  datasetVersion = DEFAULT_DATASET_VERSION
): DeepOpnEligibilityResult {
  return {
    status: "unknown",
    datasetVersion,
    perParcel: eids.map((parcelEid) => ({
      parcelEid,
      status: "unknown",
      reasonCodes: ["ELIGIBILITY_UNAVAILABLE"],
      primaryEupCode: null,
      eupCodes: [],
      coverageShare: null,
      verbatimArticles: 0,
    })),
    coveredParcelEids: [],
    uncoveredParcelEids: [...eids],
    coveredAreaShare: null,
  }
}

/**
 * Single source of truth for Deep OPN (39,90 €) parcel eligibility.
 * - Checks `opn.parcel_eligibility` first (invalidated on `opn_eup` ingest).
 * - On miss, computes from `cadastre.parcels` + `cadastre.opn_eup_zones` + active `verbatim`
 *   `cadastre.opn_decree_articles` using strict `ST_Intersects` (no `ST_DWithin` 1m sliver),
 *   requiring `coverage_share >= 0.10 OR intersection_area_m2 >= 20` and non-`10520` park.
 *   Additive future hook: when `cadastre.parcel_spatial_acts` / OPPN is populated, extend the
 *   `parcel_zones` CTE with its rows (same aggregation columns) without changing this contract.
 * - Upserts the computed row into `opn.parcel_eligibility`.
 * - Fails closed with `status: "unknown"` when `geoSql` is null or any query errors.
 */
export async function getDeepOpnEligibility(
  geoSql: GeoSqlClient | null | undefined,
  parcelEids: readonly string[],
  options?: {
    datasetVersion?: string
    /** Optional in-memory WKT geometry keyed by parcel EID to avoid racing persistParcelToPostgis(). */
    parcelGeomWkt?: Record<string, string>
  }
): Promise<DeepOpnEligibilityResult> {
  const eids = Array.from(
    new Set(parcelEids.map((e) => e.trim()).filter(Boolean))
  )
  const datasetVersion =
    options?.datasetVersion?.trim() || DEFAULT_DATASET_VERSION

  if (eids.length === 0) {
    return {
      status: "ineligible",
      datasetVersion,
      perParcel: [],
      coveredParcelEids: [],
      uncoveredParcelEids: [],
      coveredAreaShare: 0,
    }
  }

  if (!geoSql) {
    return makeUnknownResult(eids, datasetVersion)
  }

  try {
    const byEid = new Map<string, ParcelDeepOpnEligibility>()

    const cachedRes = await geoSql.query<CachedEligibilityRow>(
      `SELECT parcel_eid,
              dataset_version,
              status,
              reason_codes,
              primary_eup_code,
              eup_codes,
              coverage_share::float8 AS coverage_share,
              verbatim_articles,
              computed_at::text AS computed_at
       FROM opn.parcel_eligibility
       WHERE dataset_version = $1
         AND parcel_eid = ANY($2::text[])`,
      [datasetVersion, eids]
    )

    for (const row of cachedRes.rows) {
      if (isCachedRowStale(row)) {
        continue
      }
      byEid.set(row.parcel_eid, {
        parcelEid: row.parcel_eid,
        status: row.status,
        basis:
          row.status === "eligible"
            ? "direct"
            : (row.reason_codes ?? []).includes("NO_EUP_INTERSECTION")
              ? "no_eup"
              : "ambiguous",
        reasonCodes: row.reason_codes ?? [],
        primaryEupCode: row.primary_eup_code ?? null,
        eupCodes: row.eup_codes ?? [],
        coverageShare:
          typeof row.coverage_share === "number" ? row.coverage_share : null,
        verbatimArticles: Number(row.verbatim_articles ?? 0),
      })
    }

    const missingEids = eids.filter((eid) => !byEid.has(eid))
    if (missingEids.length > 0) {
      const missingWkt = missingEids.map(
        (eid) => options?.parcelGeomWkt?.[eid] ?? null
      )
      const computedRes = await geoSql.query<ComputedEligibilityRow>(
        `WITH target_eids AS (
           SELECT * FROM unnest($1::text[], $2::text[]) AS u(parcel_eid, wkt_override)
         ),
         parcel_src AS (
           SELECT t.parcel_eid,
                  (p.eid IS NOT NULL OR t.wkt_override IS NOT NULL) AS has_parcel,
                  p.municipality,
                  CASE
                    WHEN t.wkt_override IS NOT NULL
                      THEN ST_SetSRID(ST_GeomFromText(t.wkt_override), 3794)
                    ELSE p.geom
                  END AS geom
           FROM target_eids t
           LEFT JOIN cadastre.parcels p ON p.eid = t.parcel_eid
         ),
         parcel_zones AS (
           SELECT ps.parcel_eid,
                  ps.has_parcel,
                  (ps.geom IS NOT NULL) AS has_geom,
                  ps.municipality,
                  COALESCE(z.is_city_municipality, false) AS is_city_muni,
                  COALESCE(z.nrp_code = '10520', false) AS is_park_10520,
                  z.eup_code,
                  CASE
                    WHEN ps.geom IS NOT NULL AND z.geom IS NOT NULL
                      THEN ST_Area(ST_Intersection(z.geom, ps.geom))
                    ELSE 0
                  END AS intersection_area_m2,
                  CASE
                    WHEN ps.geom IS NOT NULL AND z.geom IS NOT NULL
                      AND NOT ST_IsEmpty(ST_Buffer(ps.geom, -1.0))
                      AND ST_Area(ST_Buffer(ps.geom, -1.0)) > 0
                      THEN LEAST(
                        1.0,
                        ST_Area(ST_Intersection(z.geom, ST_Buffer(ps.geom, -1.0)))
                          / ST_Area(ST_Buffer(ps.geom, -1.0))
                      )
                    WHEN ps.geom IS NOT NULL AND z.geom IS NOT NULL AND ST_Area(ps.geom) > 0
                      THEN LEAST(1.0, ST_Area(ST_Intersection(z.geom, ps.geom)) / ST_Area(ps.geom))
                    ELSE 0
                  END AS zone_share,
                  (
                    SELECT COUNT(*)::int
                    FROM cadastre.opn_decree_articles a
                    WHERE (a.municipality_code = z.municipality_code
                           OR ltrim(a.municipality_code, '0') = ltrim(z.municipality_code, '0'))
                      AND (a.eup_code IS NULL OR a.eup_code = z.eup_code)
                      AND a.confidence = 'verbatim'
                      AND (a.valid_to IS NULL OR a.valid_to >= CURRENT_DATE)
                  ) AS verbatim_articles
           FROM parcel_src ps
           LEFT JOIN cadastre.opn_eup_zones z
             ON ps.geom IS NOT NULL
            AND ST_Intersects(z.geom, ps.geom)
         ),
         agg AS (
           SELECT parcel_eid,
                  BOOL_OR(has_parcel) AS has_parcel,
                  BOOL_OR(has_geom) AS has_geom,
                  MAX(municipality) AS municipality,
                  BOOL_OR(is_city_muni) AS is_city_muni,
                  BOOL_OR(is_park_10520) AS is_park_10520,
                  (ARRAY_AGG(eup_code ORDER BY intersection_area_m2 DESC NULLS LAST)
                    FILTER (WHERE eup_code IS NOT NULL))[1] AS primary_eup_code,
                  ARRAY_REMOVE(ARRAY_AGG(DISTINCT eup_code), NULL) AS eup_codes,
                  COALESCE(
                    SUM(zone_share) FILTER (
                      WHERE is_city_muni AND NOT is_park_10520 AND verbatim_articles > 0
                    ),
                    0
                  )::float8 AS coverage_share,
                  COALESCE(
                    SUM(intersection_area_m2) FILTER (
                      WHERE is_city_muni AND NOT is_park_10520 AND verbatim_articles > 0
                    ),
                    0
                  )::float8 AS intersection_area_m2,
                  COALESCE(
                    MAX(verbatim_articles) FILTER (
                      WHERE is_city_muni AND NOT is_park_10520
                    ),
                    0
                  )::int AS verbatim_articles
           FROM parcel_zones
           GROUP BY parcel_eid
         )
         SELECT parcel_eid,
                has_parcel,
                has_geom,
                municipality,
                is_city_muni,
                is_park_10520,
                primary_eup_code,
                eup_codes,
                coverage_share,
                intersection_area_m2,
                verbatim_articles
         FROM agg`,
        [missingEids, missingWkt]
      )

      const computedByEid = new Map<string, ComputedEligibilityRow>()
      for (const row of computedRes.rows) {
        computedByEid.set(row.parcel_eid, row)
      }

      for (const eid of missingEids) {
        const row = computedByEid.get(eid)
        const reasonCodes: string[] = []
        let status: "eligible" | "ineligible" = "ineligible"
        const coverageShare = Number(row?.coverage_share ?? 0)
        const intersectionArea = Number(row?.intersection_area_m2 ?? 0)
        const verbatimArticles = Number(row?.verbatim_articles ?? 0)
        const isTransientMissing = !row || !row.has_parcel || !row.has_geom
        const effectiveIsCityMuni =
          Boolean(row?.is_city_muni) ||
          isCityMunicipalityName(row?.municipality)

        if (isTransientMissing) {
          reasonCodes.push("GEOM_MISSING")
        } else {
          if (!effectiveIsCityMuni) reasonCodes.push("NON_CITY_MUNI")
          if (row.is_park_10520) reasonCodes.push("PUBLIC_GREEN_10520")
          if (!row.primary_eup_code) reasonCodes.push("NO_EUP_INTERSECTION")
          if (verbatimArticles <= 0) reasonCodes.push("NO_VERBATIM_ARTICLES")
          if (coverageShare < 0.1 && intersectionArea < 20) {
            reasonCodes.push("INSUFFICIENT_EUP_COVERAGE")
          }
          if (
            effectiveIsCityMuni &&
            !row.is_park_10520 &&
            verbatimArticles > 0 &&
            (coverageShare >= 0.1 || intersectionArea >= 20)
          ) {
            status = "eligible"
          }
        }

        const entry: ParcelDeepOpnEligibility = {
          parcelEid: eid,
          status,
          reasonCodes: status === "eligible" ? [] : reasonCodes,
          primaryEupCode: row?.primary_eup_code ?? null,
          eupCodes: row?.eup_codes ?? [],
          coverageShare: Number(coverageShare.toFixed(4)),
          verbatimArticles,
        }
        byEid.set(eid, entry)

        // Never persist transient states (GEOM_MISSING / ELIGIBILITY_UNAVAILABLE)
        if (!isTransientMissing) {
          await geoSql.query(
            `INSERT INTO opn.parcel_eligibility (
               parcel_eid, dataset_version, status, reason_codes,
               primary_eup_code, eup_codes, coverage_share, verbatim_articles
             )
             VALUES ($1, $2, $3, $4::text[], $5, $6::text[], $7, $8)
             ON CONFLICT (parcel_eid, dataset_version) DO UPDATE
               SET status = EXCLUDED.status,
                   reason_codes = EXCLUDED.reason_codes,
                   primary_eup_code = EXCLUDED.primary_eup_code,
                   eup_codes = EXCLUDED.eup_codes,
                   coverage_share = EXCLUDED.coverage_share,
                   verbatim_articles = EXCLUDED.verbatim_articles,
                   computed_at = now()`,
            [
              eid,
              datasetVersion,
              entry.status,
              entry.reasonCodes,
              entry.primaryEupCode,
              entry.eupCodes,
              entry.coverageShare,
              entry.verbatimArticles,
            ]
          )
        }
      }
    }

    const perParcel = eids.map(
      (eid) =>
        byEid.get(eid) ?? {
          parcelEid: eid,
          status: "unknown" as const,
          reasonCodes: ["ELIGIBILITY_UNAVAILABLE"],
          primaryEupCode: null,
          eupCodes: [],
          coverageShare: null,
          verbatimArticles: 0,
        }
    )

    if (perParcel.some((p) => p.status === "unknown")) {
      return makeUnknownResult(eids, datasetVersion)
    }

    const coveredParcelEids = perParcel
      .filter((p) => p.status === "eligible")
      .map((p) => p.parcelEid)
    const uncoveredParcelEids = perParcel
      .filter((p) => p.status === "ineligible")
      .map((p) => p.parcelEid)

    let status: DeepOpnOverallStatus = "ineligible"
    if (coveredParcelEids.length === perParcel.length) {
      status = "eligible"
    } else if (coveredParcelEids.length > 0) {
      status = "partial"
    }

    const totalWeighted = perParcel.reduce(
      (acc, p) =>
        acc + (p.parcelAreaM2 && p.parcelAreaM2 > 0 ? p.parcelAreaM2 : 1),
      0
    )
    const coveredWeighted = perParcel.reduce(
      (acc, p) =>
        p.status === "eligible"
          ? acc + (p.parcelAreaM2 && p.parcelAreaM2 > 0 ? p.parcelAreaM2 : 1)
          : acc,
      0
    )
    const coveredAreaShare =
      totalWeighted > 0
        ? Number((coveredWeighted / totalWeighted).toFixed(4))
        : 0

    return {
      status,
      datasetVersion,
      perParcel,
      coveredParcelEids,
      uncoveredParcelEids,
      coveredAreaShare,
    }
  } catch {
    return makeUnknownResult(eids, datasetVersion)
  }
}
