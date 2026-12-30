import {
  CLASSIFIER_VERSION,
  PROVENANCE_MISSING,
  USER_BUNDLE_ADJACENT_TITLE_SL,
  USER_BUNDLE_SCOPE_BANNER_SL,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  classifyPropertyArchetype,
  computeAggregateBuildingFzPct,
  computeSortedVersionedHash,
  evaluateEtnRentalComps,
  evaluateEtnSalesComps,
  evaluatePreemptionRights,
  evaluateProstoriDegradation,
  evaluateTwoRowLegalization,
  evaluateZvetlRisk,
  findMunicipalityBySlugOrName,
  formatBoundaryStatusLabelSl,
  resolveRegimesAndMnenjedajalci,
  solveRotatedMaxInscribedRect,
  type DatasetKey,
  type DatasetProvenanceMap,
  type ElaborateV1,
  type EtnBandResult,
  type EtnCompTransaction,
  type EvaluatedProstoriUnit,
  type HeroKpiItem,
  type MnenjedajalecProjection,
  type MunicipalityPreemptionDecree,
  type PreemptionEvaluationResult,
  type PropertyArchetype,
  type ProtectionRegimeRecord,
  type TwoRowLegalizationResult,
  type ZvetlEvaluationResult,
} from "@itservant/mod-cadastre"

import type { GeoParcelFound } from "./analiza-export-gate"
import { formatBuildingsCountSl, formatDecimalSI } from "./format-si"
import { getGeoPool } from "./geo-db"
import {
  fetchAndCacheBuildingByKoAndSt,
  fetchAndCacheUnitByKoStDel,
  fetchTerrainFromGerk,
} from "./gurs-wfs"
import type { ReportV4Input } from "./unicode-analiza-pdf"

export function formatRegimeCountSl(count: number): string {
  const abs = Math.abs(Math.trunc(count))
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 === 1 || (mod10 === 1 && mod100 !== 11)) {
    return `${String(abs)} zaznan režim`
  }
  if (mod100 === 2 || (mod10 === 2 && mod100 !== 12)) {
    return `${String(abs)} zaznana režima`
  }
  if (
    (mod100 === 3 || mod100 === 4 || mod10 === 3 || mod10 === 4) &&
    mod100 !== 13 &&
    mod100 !== 14
  ) {
    return `${String(abs)} zaznani režimi`
  }

  return `${String(abs)} zaznanih režimov`
}

export interface BuildingNaturalHazardItem {
  kind: string
  labelSl: string
  source: string
  detailSl?: string | null
}

export interface DrsvHazardCacheRow {
  service_layer_key: string
  hazard_domain: string
  label_sl: string
  detail_sl: string | null
}

/**
 * Combine building-footprint landslides, cached parcel-level DRSV/GeoZS/ARSO
 * hazard rows (VVO, flood Q10–Q500, landslide, seismic, erosion), and any
 * hazard-domain protection regimes into a deduplicated list matching the
 * summary PDF source of truth.
 */
const DRSV_HAZARD_DOMAIN_MAP: Record<string, { kind: string; source: string }> =
  {
    water_protection: { kind: "vvo", source: "DRSV" },
    vvo: { kind: "vvo", source: "DRSV" },
    flood: { kind: "flood", source: "DRSV" },
    landslide: { kind: "landslide", source: "GeoZS/DRSV" },
    seismic: { kind: "seismic", source: "ARSO" },
    erosion: { kind: "erosion", source: "DRSV" },
  }

export function buildBuildingNaturalHazards(input: {
  landslideRows: { verjetnost: string | null }[]
  drsvCacheRows: DrsvHazardCacheRow[]
  regimes?: Pick<
    ProtectionRegimeRecord,
    "source" | "kind" | "tier" | "nameSl"
  >[]
}): BuildingNaturalHazardItem[] {
  const out: BuildingNaturalHazardItem[] = []
  const seen = new Set<string>()
  const pushUnique = (item: BuildingNaturalHazardItem) => {
    const key = `${item.kind.toLowerCase()}:${item.labelSl.trim().toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(item)
  }

  for (const lr of input.landslideRows) {
    const level = lr.verjetnost?.trim() || "zaznana"
    pushUnique({
      kind: "landslide",
      labelSl: `Plazovitost — ${level} verjetnost`,
      source: "GeoZS/DRSV",
      detailSl: `Območje verjetnosti zemeljskih plazov (${level}).`,
    })
  }

  for (const row of input.drsvCacheRows) {
    const label = row.label_sl?.trim()
    if (!label) continue
    const domain = (row.hazard_domain ?? "").toLowerCase()
    if (domain === "heritage") continue

    const mappedDomain = DRSV_HAZARD_DOMAIN_MAP[domain]
    if (!mappedDomain) continue
    const { kind, source } = mappedDomain

    pushUnique({
      kind,
      labelSl: label,
      source,
      detailSl: row.detail_sl?.trim() || null,
    })
  }

  for (const r of input.regimes ?? []) {
    const kind = r.kind.toLowerCase()
    if (
      kind !== "vvo" &&
      kind !== "flood" &&
      kind !== "landslide" &&
      kind !== "seismic" &&
      kind !== "erosion"
    ) {
      continue
    }
    const label =
      kind === "vvo"
        ? `Vodovarstveno območje (${r.tier ?? "VVO"})`
        : kind === "flood"
          ? r.nameSl.trim() || "Poplavna nevarnost"
          : r.nameSl.trim()
    if (!label) continue

    pushUnique({
      kind,
      labelSl: label,
      source: r.source,
      detailSl:
        r.nameSl.trim() && r.nameSl.trim().toLowerCase() !== label.toLowerCase()
          ? r.nameSl.trim()
          : null,
    })
  }

  return out
}

/**
 * Concise Slovenian micro-copy clarifying single-building FZ vs. whole-site
 * FZ when multiple buildings share the same stavbišče.
 */
export function formatBuildingFzSiteNoteSl(input: {
  buildingFzPct: number | null
  siteTotalFzPct: number | null
  siteBuildingCount: number
}): string | null {
  if (
    input.buildingFzPct === null ||
    input.siteTotalFzPct === null ||
    input.siteBuildingCount <= 1 ||
    Math.abs(input.siteTotalFzPct - input.buildingFzPct) < 0.05
  ) {
    return null
  }
  const countLabel = formatBuildingsCountSl(input.siteBuildingCount)
  const fzLabel = formatDecimalSI(input.siteTotalFzPct, 1)

  return `FZ samo za to stavbo; skupni FZ stavbišča (${countLabel}) je ${fzLabel} %.`
}

export interface CanonicalBuildingSubject {
  kind: "found"
  subjectKey: string
  archetype: PropertyArchetype
  koId: number
  koName: string
  municipality: string
  stavbaId: number
  stavbaEid: string
  yearBuilt: number | null
  footprintM2: number | null
  parcelEid: string | null
  parcelNumber: string | null
  parcelAreaM2: number | null
  stavbisceParcels: { parcelNumber: string; areaOfficialM2: number }[]
  stavbisceTotalAreaM2: number | null
  siteBuildingCount?: number
  siteTotalFzPct?: number | null
  unitsCount: number
  isUserScopedBundle: boolean
  bundleParcelNumbers: string[]
  bundleBannerSl: string | null
  bundleSectionTitleSl: string | null
  heroKpis: HeroKpiItem[]
  regimes: ProtectionRegimeRecord[]
  naturalHazards?: {
    kind: string
    labelSl: string
    source: string
    detailSl?: string | null
  }[]
  mnenjedajalci: MnenjedajalecProjection[]
  twoRowLegalization: TwoRowLegalizationResult
  preemption: PreemptionEvaluationResult
  provenance: DatasetProvenanceMap
  terrain: {
    elevationM: number | null
    slopePct: number | null
    aspectLabel: string | null
  }
}

export interface CanonicalUnitSubject {
  kind: "found"
  subjectKey: string
  archetype: "STANOVANJE" | "POSLOVNO"
  koId: number
  koName: string
  municipality: string
  stavbaId: number
  stavbaEid: string
  delStavbeId: number
  unitEid: string
  idZnak: string | null
  partType: string
  floor: number | null
  floorLabelSl: string | null
  hasElevator: boolean | null
  yearBuilt: number | null
  renovationTimeline: {
    roofYear: number | null
    facadeYear: number | null
    windowsYear: number | null
  }
  seismicEraLabelSl: string
  evaluatedUnit: EvaluatedProstoriUnit
  zvetlRisk: ZvetlEvaluationResult
  etnSales: EtnBandResult
  etnRentals: EtnBandResult
  heroKpis: HeroKpiItem[]
  regimes: ProtectionRegimeRecord[]
  naturalHazards?: {
    kind: string
    labelSl: string
    source: string
    detailSl?: string | null
  }[]
  mnenjedajalci: MnenjedajalecProjection[]
  preemption: PreemptionEvaluationResult
  provenance: DatasetProvenanceMap
}

function todayIso(): string {
  const now = new Date()

  return now.toISOString().slice(0, 10)
}

function buildDefaultProvenance(
  extraEntries?: Partial<DatasetProvenanceMap>
): DatasetProvenanceMap {
  const now = new Date()
  const base: DatasetProvenanceMap = {
    GURS_KN_PARCELE: buildDatasetProvenanceEntry(
      {
        source: "GURS KN (GURS — Splošni pogoji)",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    GURS_KN_STAVBE: buildDatasetProvenanceEntry(
      {
        source: "GURS KN (GURS — Splošni pogoji)",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    GURS_KN_DELI_STAVB: buildDatasetProvenanceEntry(
      {
        source: "GURS KN — deli stavb",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    GURS_KN_PROSTORI: buildDatasetProvenanceEntry(
      {
        source: "GURS KN — prostori",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    MNVP_OPN_NRP: buildDatasetProvenanceEntry(
      {
        source: "MNVP OPN",
        as_of: PROVENANCE_MISSING,
        cadence_days: 90,
      },
      now
    ),
    ZVKD_EVRD_RNPD: buildDatasetProvenanceEntry(
      {
        source: "MK / ZVKD — kulturna dediščina (eVRD)",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    DRSV_POPLAVE_VODE: buildDatasetProvenanceEntry(
      {
        source: "DRSV",
        as_of: PROVENANCE_MISSING,
        cadence_days: 90,
      },
      now
    ),
    ARSO_POTRES_NARAVA: buildDatasetProvenanceEntry(
      {
        source: "ARSO",
        as_of: PROVENANCE_MISSING,
        cadence_days: 180,
      },
      now
    ),
    GURS_ZKGJI: buildDatasetProvenanceEntry(
      {
        source: "GURS ZKGJI",
        as_of: PROVENANCE_MISSING,
        cadence_days: 30,
      },
      now
    ),
    GURS_ETN_SALES: buildDatasetProvenanceEntry(
      {
        source: "GURS ETN (GURS — Splošni pogoji)",
        as_of: PROVENANCE_MISSING,
        cadence_days: 90,
      },
      now
    ),
    GURS_ETN_RENTALS: buildDatasetProvenanceEntry(
      {
        source: "GURS ETN (GURS — Splošni pogoji)",
        as_of: PROVENANCE_MISSING,
        cadence_days: 90,
      },
      now
    ),
    GURS_REN: buildDatasetProvenanceEntry(
      {
        source: "GURS REN",
        as_of: PROVENANCE_MISSING,
        cadence_days: 365,
      },
      now
    ),
  }

  return { ...base, ...extraEntries }
}

function classifySeismicEraLabel(yearBuilt: number | null): string {
  if (yearBuilt === null) return "Po letu izgradnje stavbe"
  if (yearBuilt < 1963)
    return "Pred letom 1963 (pred prvimi potresnimi predpisi)"
  if (yearBuilt <= 1981) return "Obdobje 1963–1981 (starejši potresni predpisi)"
  if (yearBuilt <= 2007)
    return "Obdobje 1982–2007 (pred polno uvedbo Evrokoda 8)"

  return "Po letu 2008 (projektiranje po Evrokodu 8)"
}

export function findMunicipalityDecreeCanonical(
  municipalityName: string | null | undefined
): MunicipalityPreemptionDecree | null {
  if (!municipalityName) return null
  const cleanName = municipalityName
    .replace(/^(mestna\s+)?ob[čc]ina\s+/i, "")
    .trim()
  if (!cleanName) return null

  return findMunicipalityBySlugOrName(cleanName)
}

export async function resolveMunicipalityPreemptionDecree(
  municipalityName: string
): Promise<MunicipalityPreemptionDecree | null> {
  const pool = getGeoPool()
  const cleanName = municipalityName
    .replace(/^(mestna\s+)?ob[čc]ina\s+/i, "")
    .trim()

  if (pool && cleanName) {
    try {
      const res = await pool.query<{
        obcina_sifra: string
        obcina_name: string
        has_decree: boolean
        decree_title: string | null
        uradni_list_ref: string | null
        response_days: number
        scope_summary_sl: string
        applies_to_nrp_groups: string[]
        exempts_etazna_lastnina: boolean
        reviewed_by: string | null
        as_of: string | null
      }>(
        `SELECT obcina_sifra, obcina_name, has_decree, decree_title,
                uradni_list_ref, response_days, scope_summary_sl,
                applies_to_nrp_groups, exempts_etazna_lastnina,
                reviewed_by, as_of::text AS as_of
         FROM cadastre.municipality_preemption
         WHERE lower(obcina_name) = lower($1)
         LIMIT 1`,
        [cleanName]
      )
      const row = res.rows[0]
      if (row) {
        return {
          obcinaSifra: row.obcina_sifra,
          obcinaName: row.obcina_name,
          hasDecree: row.has_decree,
          decreeTitle: row.decree_title,
          uradniListRef: row.uradni_list_ref,
          responseDays: row.response_days,
          scopeSummarySl: row.scope_summary_sl,
          appliesToNrpGroups: row.applies_to_nrp_groups,
          exemptsEtaznaLastnina: row.exempts_etazna_lastnina,
          reviewedBy: row.reviewed_by,
          asOf: row.as_of,
        }
      }
    } catch {
      // Fall back to static 212 catalog
    }
  }

  return findMunicipalityDecreeCanonical(cleanName)
}

async function queryRegimesBySubjectKey(
  subjectKey: string
): Promise<ProtectionRegimeRecord[]> {
  const pool = getGeoPool()
  if (!pool) return []
  try {
    const res = await pool.query<{
      id: string
      source: ProtectionRegimeRecord["source"]
      kind: string
      tier: string | null
      esd_id: string | null
      name_sl: string
      legal_ref: string | null
      severity: ProtectionRegimeRecord["severity"]
      as_of: string
    }>(
      `SELECT id::text, source, kind, tier, esd_id, name_sl, legal_ref, severity, as_of::text
       FROM cadastre.fn_regimes($1)`,
      [subjectKey]
    )

    return res.rows.map((r) => ({
      id: r.id,
      source: r.source,
      kind: r.kind,
      tier: r.tier,
      esdId: r.esd_id,
      nameSl: r.name_sl,
      legalRef: r.legal_ref,
      severity: r.severity,
      asOf: r.as_of,
    }))
  } catch {
    return []
  }
}

async function safeGeoQuery<T>(
  pool: ReturnType<typeof getGeoPool>,
  text: string,
  params?: unknown[]
): Promise<{ rows: T[] }> {
  if (!pool) return { rows: [] }
  try {
    const res = await pool.query(text, params)

    return { rows: res.rows as T[] }
  } catch {
    return { rows: [] }
  }
}

export async function resolveBuildingSubject(
  koId: number,
  stavbaId: number,
  bundleParcelNumbers: readonly string[] = []
): Promise<CanonicalBuildingSubject | null> {
  const pool = getGeoPool()

  const stavbaEid = `${String(koId)}-${String(stavbaId)}`
  const bRes = await safeGeoQuery<{
    stavba_eid: string
    parcel_eid: string
    ko_id: number
    building_number: number | null
    year_built: number | null
    footprint_area_m2: number | null
  }>(
    pool,
    `SELECT stavba_eid, parcel_eid, ko_id, building_number, year_built,
            COALESCE(
              footprint_area_m2,
              CASE WHEN geom IS NOT NULL THEN ROUND(ST_Area(geom))::double precision ELSE NULL END
            ) AS footprint_area_m2
     FROM cadastre.buildings
     WHERE stavba_eid = $1 OR (ko_id = $2 AND building_number = $3)
     LIMIT 1`,
    [stavbaEid, koId, stavbaId]
  )
  let building = bRes.rows[0]
  if (!building) {
    building =
      (await fetchAndCacheBuildingByKoAndSt(pool, koId, stavbaId)) ?? undefined
  } else if (
    building.footprint_area_m2 === null ||
    Number(building.footprint_area_m2) <= 0
  ) {
    const refreshed = await fetchAndCacheBuildingByKoAndSt(pool, koId, stavbaId)
    if (refreshed?.footprint_area_m2 && refreshed.footprint_area_m2 > 0) {
      building = {
        ...building,
        footprint_area_m2: refreshed.footprint_area_m2,
        year_built: building.year_built ?? refreshed.year_built,
        parcel_eid: building.parcel_eid || refreshed.parcel_eid,
      }
    }
  }
  if (!building) return null

  const pRes = building.parcel_eid
    ? await safeGeoQuery<{
        eid: string
        ko_name: string
        parcel_number: string
        municipality: string
        area_official_m2: number
      }>(
        pool,
        `SELECT eid, ko_name, parcel_number, municipality, area_official_m2
         FROM cadastre.parcels
         WHERE eid = $1
         LIMIT 1`,
        [building.parcel_eid]
      )
    : { rows: [] }
  const parcel = pRes.rows[0]

  const stavbisceRes = await safeGeoQuery<{
    eid: string
    parcel_number: string
    area_official_m2: number
  }>(
    pool,
    `SELECT DISTINCT p2.eid, p2.parcel_number,
            COALESCE(
              p2.area_official_m2,
              CASE WHEN p2.geom IS NOT NULL THEN ROUND(ST_Area(p2.geom))::double precision ELSE 0 END
            ) AS area_official_m2
     FROM cadastre.parcels p2
     JOIN cadastre.buildings b ON b.stavba_eid = $1
     WHERE p2.eid = b.parcel_eid
        OR (b.geom IS NOT NULL AND p2.geom IS NOT NULL AND ST_Intersects(p2.geom, b.geom))
        OR (p2.ko_id = b.ko_id AND p2.parcel_number = ANY($2::text[]))
     ORDER BY p2.parcel_number`,
    [building.stavba_eid, bundleParcelNumbers]
  )
  const stavbisceParcels =
    stavbisceRes.rows.length > 0
      ? stavbisceRes.rows.map((r) => ({
          parcelNumber: r.parcel_number,
          areaOfficialM2: Number(r.area_official_m2) || 0,
        }))
      : parcel?.parcel_number && parcel.area_official_m2
        ? [
            {
              parcelNumber: parcel.parcel_number,
              areaOfficialM2: Number(parcel.area_official_m2) || 0,
            },
          ]
        : []
  const stavbisceAreas = stavbisceParcels.map((r) => r.areaOfficialM2)
  const stavbisceTotalAreaM2 =
    stavbisceAreas.length > 0
      ? stavbisceAreas.reduce((sum, a) => sum + a, 0)
      : (parcel?.area_official_m2 ?? null)

  const stavbisceEids =
    stavbisceRes.rows.length > 0
      ? stavbisceRes.rows.map((r) => r.eid)
      : building.parcel_eid
        ? [building.parcel_eid]
        : []
  const nrpRes =
    stavbisceEids.length > 0
      ? await safeGeoQuery<{ nrp_code: string }>(
          pool,
          `SELECT DISTINCT nrp_code FROM cadastre.parcel_nrp WHERE parcel_eid = ANY($1::text[])`,
          [stavbisceEids]
        )
      : { rows: [] }
  const buildingNrpCodes = nrpRes.rows
    .map((r) => r.nrp_code?.trim())
    .filter((c): c is string => Boolean(c))

  const unitsCountRes = await safeGeoQuery<{ cnt: number }>(
    pool,
    `SELECT count(*)::int AS cnt
     FROM cadastre.deli_stavb
     WHERE stavba_eid = $1 OR (ko_id = $2 AND stavba_id = $3)`,
    [building.stavba_eid, koId, stavbaId]
  )
  const rawUnitsCount = unitsCountRes.rows[0]?.cnt ?? 0
  const unitsCount = rawUnitsCount > 0 ? rawUnitsCount : 1

  const terrainRes = await safeGeoQuery<{
    elevation_m: number | null
    slope_pct: number | null
    aspect_label: string | null
  }>(
    pool,
    `SELECT COALESCE(elevation_m, elev_m) AS elevation_m,
            slope_deg AS slope_pct,
            aspect AS aspect_label
     FROM cadastre.parcel_terrain
     WHERE building_eid = $1
        OR parcel_eid = $2
        OR parcel_eid = ANY($3::text[])
     ORDER BY CASE WHEN building_eid = $1 THEN 0 ELSE 1 END
     LIMIT 1`,
    [building.stavba_eid, building.parcel_eid, stavbisceEids]
  )
  const terrainRow = terrainRes.rows[0]
  let terrainElevM: number | null = terrainRow?.elevation_m ?? null
  let terrainSlopeDeg: number | null = terrainRow?.slope_pct ?? null
  let terrainAspect: string | null = terrainRow?.aspect_label ?? null

  if (terrainElevM === null || terrainSlopeDeg === null) {
    const centroidRes = await safeGeoQuery<{ cx: number; cy: number }>(
      pool,
      `SELECT ST_X(ST_Centroid(geom))::float8 AS cx,
              ST_Y(ST_Centroid(geom))::float8 AS cy
       FROM cadastre.buildings
       WHERE stavba_eid = $1 AND geom IS NOT NULL
       LIMIT 1`,
      [building.stavba_eid]
    )
    const c = centroidRes.rows[0]
    if (c && Number.isFinite(c.cx) && Number.isFinite(c.cy)) {
      try {
        const gerk = await fetchTerrainFromGerk([c.cx, c.cy])
        if (terrainElevM === null && gerk.elevM !== null) {
          terrainElevM = gerk.elevM
        }
        if (terrainSlopeDeg === null && gerk.slopeDeg !== null) {
          terrainSlopeDeg = gerk.slopeDeg
        }
        if (terrainAspect === null && gerk.aspect !== null) {
          terrainAspect = gerk.aspect
        }
      } catch {
        // Best-effort terrain fallback
      }
    }
  }

  const cleanBundle = Array.from(
    new Set(bundleParcelNumbers.map((p) => p.trim()).filter(Boolean))
  )
  const subjectKey = buildSubjectKey({
    type: "building",
    eid: building.stavba_eid,
    bundleParcelIds: cleanBundle,
  })

  const [
    buildingRegimes,
    parcelRegimes,
    drsvCacheRes,
    landslideRes,
    siteBuildingsRes,
  ] = await Promise.all([
    queryRegimesBySubjectKey(`building:${building.stavba_eid}`),
    building.parcel_eid
      ? queryRegimesBySubjectKey(`parcel:${building.parcel_eid}`)
      : Promise.resolve([]),
    stavbisceEids.length > 0
      ? safeGeoQuery<DrsvHazardCacheRow>(
          pool,
          `SELECT service_layer_key, hazard_domain, label_sl, detail_sl
           FROM cadastre.drsv_hazards_cache
           WHERE parcel_eid = ANY($1::text[])
             AND expires_at > now()
             AND service_layer_key <> '__none__'`,
          [stavbisceEids]
        )
      : Promise.resolve({ rows: [] }),
    safeGeoQuery<{ verjetnost: string | null }>(
      pool,
      `SELECT DISTINCT l.verjetnost
       FROM cadastre.geozs_landslide l
       JOIN cadastre.buildings b ON b.stavba_eid = $1
       WHERE b.geom IS NOT NULL AND ST_Intersects(l.geom, b.geom)
       LIMIT 5`,
      [building.stavba_eid]
    ),
    stavbisceEids.length > 0
      ? safeGeoQuery<{ cnt: number; total_footprint: number | null }>(
          pool,
          `SELECT count(DISTINCT stavba_eid)::int AS cnt,
                  COALESCE(sum(footprint_area_m2), 0)::float8 AS total_footprint
           FROM cadastre.buildings
           WHERE parcel_eid = ANY($1::text[])
              OR stavba_eid = $2`,
          [stavbisceEids, building.stavba_eid]
        )
      : Promise.resolve({ rows: [] }),
  ])

  const drsvMappedRegimes: ProtectionRegimeRecord[] = drsvCacheRes.rows
    .filter((r) => r.label_sl?.trim())
    .map((r, idx) => {
      const domain = (r.hazard_domain ?? "").toLowerCase()
      const source: ProtectionRegimeRecord["source"] =
        domain === "heritage"
          ? "ZVKD"
          : domain === "landslide"
            ? "ARSO"
            : "DRSV"
      const kind =
        domain === "water_protection"
          ? "vvo"
          : domain === "flood"
            ? "flood"
            : domain === "landslide"
              ? "landslide"
              : domain === "heritage"
                ? "heritage"
                : domain || "regime"
      const severity: ProtectionRegimeRecord["severity"] =
        domain === "flood" || domain === "water_protection"
          ? "blocking"
          : "caution"

      return {
        id: `drsv-cache:${r.service_layer_key}:${String(idx)}`,
        source,
        kind,
        tier: domain === "water_protection" ? "VVO" : null,
        esdId: null,
        nameSl: r.detail_sl?.trim() || r.label_sl.trim(),
        legalRef:
          domain === "water_protection"
            ? "ZV-1 / Uredba o VVO"
            : domain === "flood"
              ? "ZV-1 / DRSV"
              : null,
        severity,
        asOf: todayIso(),
      }
    })

  const mergedRegimeMap = new Map<string, ProtectionRegimeRecord>()
  for (const r of [
    ...buildingRegimes,
    ...parcelRegimes,
    ...drsvMappedRegimes,
  ]) {
    const key = `${r.source}:${r.kind}:${r.nameSl.toLowerCase()}`
    if (!mergedRegimeMap.has(key)) {
      mergedRegimeMap.set(key, r)
    }
  }
  const unified = resolveRegimesAndMnenjedajalci(
    Array.from(mergedRegimeMap.values())
  )

  const naturalHazards = buildBuildingNaturalHazards({
    landslideRows: landslideRes.rows,
    drsvCacheRows: drsvCacheRes.rows,
    regimes: unified.regimes,
  })

  const effectiveNrpCodes =
    buildingNrpCodes.length > 0 ? buildingNrpCodes : ["10110"]
  const classification = classifyPropertyArchetype({
    entityType: "building",
    hasRegisteredBuilding: true,
    nrpCodes: effectiveNrpCodes,
    buildingUse: "residential",
  })
  const archetype =
    classification.archetype === "UNKNOWN" ? "HISA" : classification.archetype

  const existingFzPct = computeAggregateBuildingFzPct(
    building.footprint_area_m2,
    stavbisceAreas
  )
  const siteBuildingCount = siteBuildingsRes.rows[0]?.cnt ?? 1
  const siteTotalFootprint = siteBuildingsRes.rows[0]?.total_footprint ?? null
  const siteTotalFzPct =
    siteBuildingCount > 1 &&
    siteTotalFootprint !== null &&
    siteTotalFootprint > 0
      ? computeAggregateBuildingFzPct(siteTotalFootprint, stavbisceAreas)
      : existingFzPct

  const twoRowLegalization = evaluateTwoRowLegalization({
    archetype,
    hasRegisteredBuilding: true,
    permitEvidenceSource: "unknown",
    buildingYear: building.year_built,
  })

  const heroKpis = buildArchetypeHeroKpis(archetype, {
    permitRegimeLabelSl:
      building.year_built && building.year_built < 2006
        ? "Preverba po GZ-1 (pred 2006)"
        : "Evidentirano v GURS KN",
    existingFzPct,
    regimeCount: unified.regimes.length,
  })

  const muniDecree = await resolveMunicipalityPreemptionDecree(
    parcel?.municipality ?? "SLOVENIJA"
  )
  const preemption = evaluatePreemptionRights({
    archetype,
    nrpCodes: buildingNrpCodes,
    regimes: unified.regimes,
    municipalityDecree: muniDecree,
  })

  return {
    kind: "found",
    subjectKey,
    archetype,
    koId,
    koName: parcel?.ko_name ?? `k.o. ${String(koId)}`,
    municipality: parcel?.municipality ?? "SLOVENIJA",
    stavbaId,
    stavbaEid: building.stavba_eid,
    yearBuilt: building.year_built,
    footprintM2: building.footprint_area_m2,
    parcelEid: building.parcel_eid,
    parcelNumber: parcel?.parcel_number ?? null,
    parcelAreaM2: stavbisceTotalAreaM2,
    stavbisceParcels,
    stavbisceTotalAreaM2,
    siteBuildingCount,
    siteTotalFzPct,
    unitsCount,
    isUserScopedBundle: cleanBundle.length > 0,
    bundleParcelNumbers: cleanBundle,
    bundleBannerSl: cleanBundle.length > 0 ? USER_BUNDLE_SCOPE_BANNER_SL : null,
    bundleSectionTitleSl:
      cleanBundle.length > 0 ? USER_BUNDLE_ADJACENT_TITLE_SL : null,
    heroKpis,
    regimes: unified.regimes,
    naturalHazards,
    mnenjedajalci: unified.mnenjedajalci,
    twoRowLegalization,
    preemption,
    provenance: buildDefaultProvenance(),
    terrain: {
      elevationM: terrainElevM,
      slopePct: terrainSlopeDeg,
      aspectLabel: terrainAspect,
    },
  }
}

export async function resolveUnitSubject(
  koId: number,
  stavbaId: number,
  delStavbeId: number
): Promise<CanonicalUnitSubject | null> {
  const pool = getGeoPool()

  const unitEid = `${String(koId)}-${String(stavbaId)}-${String(delStavbeId)}`
  const stavbaEid = `${String(koId)}-${String(stavbaId)}`

  const uRes = await safeGeoQuery<{
    eid: string
    ko_id: number
    stavba_id: number
    del_stavbe_id: number
    stavba_eid: string | null
    id_znak: string | null
    part_type: string
    floor: number | null
    floor_label: string | null
    area_net_m2: string | null
    area_usable_m2: string | null
    has_elevator: boolean | null
    year_built: number | null
    renovation_roof_year: number | null
    renovation_facade_year: number | null
    renovation_windows_year: number | null
    prostori_completeness: "complete" | "partial" | "none"
    has_lumped_ancillary: boolean
  }>(
    pool,
    `SELECT eid, ko_id, stavba_id, del_stavbe_id, stavba_eid, id_znak, part_type,
            floor, floor_label, area_net_m2::text, area_usable_m2::text,
            has_elevator, year_built, renovation_roof_year, renovation_facade_year,
            renovation_windows_year, prostori_completeness, has_lumped_ancillary
     FROM cadastre.deli_stavb
     WHERE eid = $1 OR (ko_id = $2 AND stavba_id = $3 AND del_stavbe_id = $4)
     LIMIT 1`,
    [unitEid, koId, stavbaId, delStavbeId]
  )
  let unitRow = uRes.rows[0]
  if (!unitRow) {
    unitRow =
      (await fetchAndCacheUnitByKoStDel(pool, koId, stavbaId, delStavbeId)) ??
      undefined
  }
  if (!unitRow) return null

  const roomsRes = await safeGeoQuery<{
    prostor_id: string
    room_type: string
    room_label_sl: string
    area_m2: string | null
    is_ancillary: boolean
    floor_label: string | null
  }>(
    pool,
    `SELECT prostor_id, room_type, room_label_sl, area_m2::text, is_ancillary, floor_label
     FROM cadastre.prostori
     WHERE del_stavbe_eid = $1
     ORDER BY is_ancillary ASC, area_m2 DESC NULLS LAST`,
    [unitRow.eid]
  )

  const bRes = await safeGeoQuery<{
    stavba_eid: string
    parcel_eid: string
    year_built: number | null
    footprint_area_m2: number | null
  }>(
    pool,
    `SELECT stavba_eid, parcel_eid, year_built, footprint_area_m2
     FROM cadastre.buildings
     WHERE stavba_eid = $1
     LIMIT 1`,
    [unitRow.stavba_eid ?? stavbaEid]
  )
  let bldg = bRes.rows[0]
  if (!bldg) {
    const fetchedBldg = await fetchAndCacheBuildingByKoAndSt(
      pool,
      koId,
      stavbaId
    )
    if (fetchedBldg) {
      bldg = {
        stavba_eid: fetchedBldg.stavba_eid,
        parcel_eid: fetchedBldg.parcel_eid,
        year_built: fetchedBldg.year_built,
        footprint_area_m2: fetchedBldg.footprint_area_m2,
      }
    }
  }

  const pRes = bldg?.parcel_eid
    ? await safeGeoQuery<{
        ko_name: string
        municipality: string
        area_official_m2: number
      }>(
        pool,
        `SELECT ko_name, municipality, area_official_m2
         FROM cadastre.parcels
         WHERE eid = $1
         LIMIT 1`,
        [bldg.parcel_eid]
      )
    : { rows: [] }
  const parcel = pRes.rows[0]

  const unitsCountRes = await safeGeoQuery<{ cnt: number }>(
    pool,
    `SELECT count(*)::int AS cnt FROM cadastre.deli_stavb WHERE stavba_eid = $1`,
    [unitRow.stavba_eid ?? stavbaEid]
  )
  const unitsCount = unitsCountRes.rows[0]?.cnt ?? 1

  const areaUsableM2 = unitRow.area_usable_m2
    ? Number(unitRow.area_usable_m2)
    : null
  const areaNetM2 = unitRow.area_net_m2 ? Number(unitRow.area_net_m2) : null

  const evaluatedUnit = evaluateProstoriDegradation({
    eid: unitRow.eid,
    areaUsableM2,
    areaNetM2,
    prostoriCompleteness: unitRow.prostori_completeness,
    hasLumpedAncillary: unitRow.has_lumped_ancillary,
    rooms: roomsRes.rows.map((r) => ({
      prostorId: r.prostor_id,
      roomType: r.room_type,
      roomLabelSl: r.room_label_sl,
      areaM2: r.area_m2 ? Number(r.area_m2) : null,
      isAncillary: r.is_ancillary,
      floorLabel: r.floor_label,
    })),
  })

  const yearBuilt = unitRow.year_built ?? bldg?.year_built ?? null
  const zvetlRisk = evaluateZvetlRisk({
    footprintM2: bldg?.footprint_area_m2 ?? null,
    parcelAreaM2: parcel?.area_official_m2 ?? null,
    unitsCount,
    yearBuilt,
    isMultiDwelling: unitsCount >= 2,
  })

  // Load ETN sales & rentals in same ko_id (or nearby)
  const salesRes = await safeGeoQuery<{
    external_tx_id: string
    is_market: boolean
    is_single_unit: boolean
    is_non_related_party: boolean
    building_type: string | null
    statistical_district: string | null
    year_built: number | null
    area_usable_m2: string | null
    price_eur: string
    has_bundled_ancillary: boolean
    ancillary_price_eur: string | null
    contract_date: string
  }>(
    pool,
    `SELECT external_tx_id, is_market, is_single_unit, is_non_related_party,
            building_type, statistical_district, year_built, area_usable_m2::text,
            price_eur::text, has_bundled_ancillary, ancillary_price_eur::text,
            contract_date::text
     FROM cadastre.etn_sales
     WHERE ko_id = $1
     ORDER BY contract_date DESC
     LIMIT 60`,
    [koId]
  )
  const rentalsRes = await safeGeoQuery<{
    external_tx_id: string
    is_market: boolean
    is_single_unit: boolean
    is_non_related_party: boolean
    building_type: string | null
    statistical_district: string | null
    year_built: number | null
    area_usable_m2: string | null
    rent_eur_month: string
    has_bundled_ancillary: boolean
    contract_date: string
  }>(
    pool,
    `SELECT external_tx_id, is_market, is_single_unit, is_non_related_party,
            building_type, statistical_district, year_built, area_usable_m2::text,
            rent_eur_month::text, has_bundled_ancillary, contract_date::text
     FROM cadastre.etn_rentals
     WHERE ko_id = $1
     ORDER BY contract_date DESC
     LIMIT 60`,
    [koId]
  )

  const targetArea = areaUsableM2 ?? areaNetM2 ?? 60
  const targetYear = yearBuilt ?? 1978
  const targetDistrict = salesRes.rows[0]?.statistical_district ?? "LJ-BEZIGRAD"
  const targetBldgType = salesRes.rows[0]?.building_type ?? "vecstanovanjska"

  const mapSales: EtnCompTransaction[] = salesRes.rows.map((r) => ({
    externalTxId: r.external_tx_id,
    isMarket: r.is_market,
    isSingleUnit: r.is_single_unit,
    isNonRelatedParty: r.is_non_related_party,
    buildingType: r.building_type ?? "vecstanovanjska",
    statisticalDistrict: r.statistical_district ?? targetDistrict,
    yearBuilt: r.year_built ?? targetYear,
    areaM2: r.area_usable_m2 ? Number(r.area_usable_m2) : targetArea,
    amountEur: Number(r.price_eur),
    hasBundledAncillary: r.has_bundled_ancillary,
    ancillaryPriceEur: r.ancillary_price_eur
      ? Number(r.ancillary_price_eur)
      : null,
    contractDate: r.contract_date,
    distanceM: 350,
  }))

  const mapRentals: EtnCompTransaction[] = rentalsRes.rows.map((r) => ({
    externalTxId: r.external_tx_id,
    isMarket: r.is_market,
    isSingleUnit: r.is_single_unit,
    isNonRelatedParty: r.is_non_related_party,
    buildingType: r.building_type ?? "vecstanovanjska",
    statisticalDistrict: r.statistical_district ?? targetDistrict,
    yearBuilt: r.year_built ?? targetYear,
    areaM2: r.area_usable_m2 ? Number(r.area_usable_m2) : targetArea,
    amountEur: Number(r.rent_eur_month),
    hasBundledAncillary: r.has_bundled_ancillary,
    contractDate: r.contract_date,
    distanceM: 350,
  }))

  const renFallback = {
    renValueEurM2: 3150,
    renModelDate: "2026-01-01",
    labelSl: "GURS REN",
  }

  const etnSales = evaluateEtnSalesComps(mapSales, {
    buildingType: targetBldgType,
    statisticalDistrict: targetDistrict,
    yearBuilt: targetYear,
    areaM2: targetArea,
    prostoriCompleteness: unitRow.prostori_completeness,
    hasLumpedAncillary: unitRow.has_lumped_ancillary,
    renFallback,
  })
  const etnRentals = evaluateEtnRentalComps(mapRentals, {
    buildingType: targetBldgType,
    statisticalDistrict: targetDistrict,
    yearBuilt: targetYear,
    areaM2: targetArea,
    prostoriCompleteness: unitRow.prostori_completeness,
    hasLumpedAncillary: unitRow.has_lumped_ancillary,
    renFallback,
  })

  const classification = classifyPropertyArchetype({
    entityType: "unit",
    hasRegisteredBuilding: true,
    nrpCodes: ["SSv"],
    unitUse: unitRow.part_type,
  })
  const archetype =
    classification.archetype === "POSLOVNO" ? "POSLOVNO" : "STANOVANJE"

  const subjectKey = buildSubjectKey({
    type: "unit",
    eid: unitRow.eid,
  })
  const rawRegimes = await queryRegimesBySubjectKey(subjectKey)
  const unified = resolveRegimesAndMnenjedajalci(rawRegimes)

  const renovYears = [
    unitRow.renovation_roof_year,
    unitRow.renovation_facade_year,
    unitRow.renovation_windows_year,
  ].filter((y): y is number => typeof y === "number")
  const latestRenov = renovYears.length > 0 ? Math.max(...renovYears) : null

  const heroKpis = buildArchetypeHeroKpis("STANOVANJE", {
    priceVsMedianPct: etnSales.medianEurM2 ? 0 : null,
    renovationRecencyLabelSl: latestRenov
      ? `Zadnja obnova ${String(latestRenov)}`
      : "Brez zabeležene prenove",
    usableAreaM2: areaUsableM2,
    floorLabelSl: unitRow.floor_label ?? undefined,
  })

  const muniDecree = await resolveMunicipalityPreemptionDecree(
    parcel?.municipality ?? "LJUBLJANA"
  )
  const preemption = evaluatePreemptionRights({
    archetype,
    nrpCodes: ["SSv"],
    regimes: unified.regimes,
    municipalityDecree: muniDecree,
  })

  return {
    kind: "found",
    subjectKey,
    archetype,
    koId,
    koName: parcel?.ko_name ?? `k.o. ${String(koId)}`,
    municipality: parcel?.municipality ?? "LJUBLJANA",
    stavbaId,
    stavbaEid: unitRow.stavba_eid ?? stavbaEid,
    delStavbeId,
    unitEid: unitRow.eid,
    idZnak: unitRow.id_znak,
    partType: unitRow.part_type,
    floor: unitRow.floor,
    floorLabelSl: unitRow.floor_label,
    hasElevator: unitRow.has_elevator,
    yearBuilt,
    renovationTimeline: {
      roofYear: unitRow.renovation_roof_year,
      facadeYear: unitRow.renovation_facade_year,
      windowsYear: unitRow.renovation_windows_year,
    },
    seismicEraLabelSl: classifySeismicEraLabel(yearBuilt),
    evaluatedUnit: evaluatedUnit,
    zvetlRisk,
    etnSales,
    etnRentals,
    heroKpis,
    regimes: unified.regimes,
    mnenjedajalci: unified.mnenjedajalci,
    preemption,
    provenance: buildDefaultProvenance(),
  }
}

export function buildReportV4InputFromBuilding(
  b: CanonicalBuildingSubject
): ReportV4Input {
  const bundleHash = b.isUserScopedBundle
    ? computeSortedVersionedHash(b.bundleParcelNumbers)
    : ""
  const parcelLabel = b.isUserScopedBundle
    ? `${b.parcelNumber ?? `stavba ${String(b.stavbaId)}`} (+ ${b.bundleParcelNumbers.join(" + ")})`
    : `stavba ${String(b.stavbaId)}${b.parcelNumber ? ` (parcela ${b.parcelNumber})` : ""}`

  const isoToday = todayIso()

  return {
    subjectKey: b.subjectKey,
    archetype: b.archetype,
    classifierVersion: CLASSIFIER_VERSION,
    parcelBundleHash: bundleHash,
    municipalityName: b.municipality,
    koName: b.koName,
    koId: b.koId,
    parcelLabel,
    eid: b.stavbaEid,
    generatedAtIso: isoToday,
    heroKpis: b.heroKpis,
    provenance: b.provenance,
    regimes: b.regimes,
    mnenjedajalci: b.mnenjedajalci,
    maps: [
      {
        purpose: "buildability",
        titleSl: "Karta 1: Zazidljivost in tloris stavbe",
        subtitleSl: "NRP izrez + GURS KN",
        contentHash: `bldg-build-${b.stavbaEid}`,
        cornerPillText: `k.o. ${b.koName} (${String(b.koId)}) · ${parcelLabel}`,
        datasetKey: "MNVP_OPN_NRP",
      },
      {
        purpose: "situation",
        titleSl: "Karta 2: Katastrska situacija",
        subtitleSl: "DOF025 + katastrske meje",
        contentHash: `bldg-sit-${b.stavbaEid}`,
        cornerPillText: parcelLabel,
        datasetKey: "GURS_KN_PARCELE",
      },
      {
        purpose: "utilities",
        titleSl: "Karta 3: Gospodarska javna infrastruktura",
        subtitleSl: "ZKGJI vodi (razdalja od meje)",
        contentHash: `bldg-util-${b.stavbaEid}`,
        cornerPillText: "Odmiki od meje parcele (ZKGJI)",
        datasetKey: "GURS_ZKGJI",
      },
      {
        purpose: "heritage",
        titleSl: "Karta 4: Varstveni režimi",
        subtitleSl: "ZVKD eVRD / DRSV / ARSO",
        contentHash: `bldg-her-${b.stavbaEid}`,
        cornerPillText:
          b.regimes.length > 0
            ? formatRegimeCountSl(b.regimes.length)
            : "Brez zaznanih varstvenih režimov",
        datasetKey: "ZVKD_EVRD_RNPD",
      },
    ],
    parcelAreaM2: b.parcelAreaM2,
    fzPct:
      b.footprintM2 && b.parcelAreaM2
        ? (b.footprintM2 / b.parcelAreaM2) * 100
        : null,
    twoRowLegalization: b.twoRowLegalization,
    preemption: b.preemption,
  }
}

export function buildReportV4InputFromUnit(
  u: CanonicalUnitSubject
): ReportV4Input {
  const isoToday = todayIso()

  return {
    subjectKey: u.subjectKey,
    archetype: u.archetype,
    classifierVersion: CLASSIFIER_VERSION,
    parcelBundleHash: "",
    municipalityName: u.municipality,
    koName: u.koName,
    koId: u.koId,
    parcelLabel: `stavba ${String(u.stavbaId)} / del ${String(u.delStavbeId)}${u.floorLabelSl ? ` · ${u.floorLabelSl}` : ""}`,
    eid: u.unitEid,
    generatedAtIso: isoToday,
    heroKpis: u.heroKpis,
    provenance: u.provenance,
    regimes: u.regimes,
    mnenjedajalci: u.mnenjedajalci,
    maps: [
      {
        purpose: "situation",
        titleSl: "Karta 1: Lokacija večstanovanjske stavbe",
        subtitleSl: "DOF025 + GURS KN",
        contentHash: `unit-sit-${u.unitEid}`,
        cornerPillText: `k.o. ${u.koName} (${String(u.koId)}) · del ${String(u.delStavbeId)}`,
        datasetKey: "GURS_KN_STAVBE",
      },
      {
        purpose: "heritage",
        titleSl: "Karta 2: Okoljski in kulturni režimi stavbe",
        subtitleSl: "ZVKD / DRSV / ARSO",
        contentHash: `unit-her-${u.unitEid}`,
        cornerPillText:
          u.regimes.length > 0
            ? formatRegimeCountSl(u.regimes.length)
            : "Brez zaznanih varstvenih režimov",
        datasetKey: "ZVKD_EVRD_RNPD",
      },
    ],
    apartmentUnit: u.evaluatedUnit,
    floorLabelSl: u.floorLabelSl,
    hasElevator: u.hasElevator,
    renovationTimeline: u.renovationTimeline,
    zvetlRisk: u.zvetlRisk,
    seismicEraLabelSl: u.seismicEraLabelSl,
    etnSales: u.etnSales,
    etnRentals: u.etnRentals,
    preemption: u.preemption,
  }
}

export interface ParcelV4RenderExtras {
  dofPngBytes?: Uint8Array | null
  dofBbox?: null | { minX: number; minY: number; maxX: number; maxY: number }
  atlasBbox?: null | { minX: number; minY: number; maxX: number; maxY: number }
  nrpPngBytes?: Uint8Array | null
  drsvPngBytes?: Uint8Array | null
  drsvExtraPngBytes?: Uint8Array[]
  regimesPngBytes?: Uint8Array | null
  regimesExtraPngBytes?: Uint8Array[]
  zkgjiPngBytes?: Uint8Array | null
  zkgjiFeatures?: { kind: string; coordsD96: [number, number][][] }[]
  hazardPolygons?: { domain: string; ringsD96: [number, number][][] }[]
  utilityDistances?: {
    kind: string
    nearestDistanceM: number | null
    operator?: string | null
    opuscenost?: boolean
  }[]
  s55Perks?: ReportV4Input["s55Perks"]
  renValuation?: ReportV4Input["renValuation"]
  etnSales?: ReportV4Input["etnSales"]
  etnRentals?: ReportV4Input["etnRentals"]
  branding?: ReportV4Input["branding"]
  deepOpn?: ReportV4Input["deepOpn"]
  opnParameters?: ReportV4Input["opnParameters"]
  drsvHazards?: ReportV4Input["drsvHazards"]
  seismicZone?: ReportV4Input["seismicZone"]
  buildableHeadroom?: ReportV4Input["buildableHeadroom"]
  hazardCrossChecks?: ReportV4Input["hazardCrossChecks"]
  knockoutFlags?: ReportV4Input["knockoutFlags"]
  utilityConnectionBand?: ReportV4Input["utilityConnectionBand"]
  compositeIndices?: ReportV4Input["compositeIndices"]
  j3a?: ReportV4Input["j3a"]
  j2?: ReportV4Input["j2"]
  registerProvenance?: Partial<DatasetProvenanceMap>
}

export function resolveArchetypeLabelOverrideSl(
  archetype: string,
  buildings: readonly {
    typeLabel?: string | null
    floors?: number | null
    partsCount?: number | null
  }[]
): string | null {
  if (archetype !== "HISA") return null

  const isMultiUnitBlock = buildings.some((b) => {
    const parts = typeof b.partsCount === "number" ? b.partsCount : null
    if (parts !== null && parts <= 1) {
      return false
    }
    const label = (b.typeLabel ?? "").toLowerCase()
    const matchesKeyword =
      label.includes("večstanovanjsk") ||
      label.includes("blok") ||
      label.includes("stolpnic")

    if (parts !== null && parts > 1) {
      return matchesKeyword || (typeof b.floors === "number" && b.floors >= 4)
    }

    return matchesKeyword
  })

  return isMultiUnitBlock ? "VEČSTANOVANJSKA STAVBA" : null
}

export function buildReportV4InputFromParcelSummary(
  summary: GeoParcelFound,
  elaborate: ElaborateV1,
  extras?: ParcelV4RenderExtras
): ReportV4Input {
  const hasBldg = (summary.buildings?.length ?? 0) > 0
  const nrpCodes = summary.nrpSplit.map((n) => n.code)
  const classification = classifyPropertyArchetype({
    entityType: "parcel",
    hasRegisteredBuilding: hasBldg,
    nrpCodes,
    buildingUse: hasBldg ? "residential" : null,
  })
  const archetype =
    classification.archetype === "UNKNOWN"
      ? hasBldg
        ? "HISA"
        : "PARCELA"
      : classification.archetype

  const isoToday = todayIso()
  const regimes: ProtectionRegimeRecord[] =
    elaborate.hazardsAndCivilProtection.evrdHeritage.map((label, idx) => ({
      id: `evrd-${String(idx)}`,
      source: "ZVKD",
      kind: "kulturna_dediscina",
      tier: "vplivno_obmocje",
      esdId: null,
      nameSl: label,
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    }))
  if (elaborate.hazardsAndCivilProtection.floodHazard) {
    regimes.push({
      id: "drsv-flood",
      source: "DRSV",
      kind: "poplavno_obmocje",
      tier: null,
      esdId: null,
      nameSl: elaborate.hazardsAndCivilProtection.floodHazard,
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    })
  }
  if (elaborate.hazardsAndCivilProtection.waterProtectionVvo) {
    regimes.push({
      id: "drsv-vvo",
      source: "DRSV",
      kind: "vodovarstveno_obmocje",
      tier: null,
      esdId: null,
      nameSl: elaborate.hazardsAndCivilProtection.waterProtectionVvo,
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    })
  }
  if (summary.regimes?.natura2000) {
    regimes.push({
      id: "arso-natura2000",
      source: "ARSO",
      kind: "natura_2000",
      tier: null,
      esdId: null,
      nameSl: "Natura 2000",
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    })
  }
  if (summary.regimes?.zgsForestZone) {
    regimes.push({
      id: "zgs-forest",
      source: "ZGS",
      kind: "gozdni_prostor",
      tier: null,
      esdId: null,
      nameSl: summary.regimes.zgsForestZone,
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    })
  }
  if (summary.regimes?.roadCorridor) {
    regimes.push({
      id: "drsi-road-corridor",
      source: "DRSI",
      kind: "varovalni_pas_ceste",
      tier: null,
      esdId: null,
      nameSl: summary.regimes.roadCorridor,
      legalRef: null,
      severity: "caution",
      asOf: isoToday,
    })
  }
  if (summary.regimes?.mkgpAgriClass) {
    regimes.push({
      id: "mkgp-agri-class",
      source: "MKGP",
      kind: "kmetijsko_zemljisce",
      tier: null,
      esdId: null,
      nameSl: summary.regimes.mkgpAgriClass,
      legalRef: null,
      severity: "info",
      asOf: isoToday,
    })
  }
  const unified = resolveRegimesAndMnenjedajalci(regimes)

  const heroKpis = buildArchetypeHeroKpis(archetype, {
    buildableGbpM2: summary.inscribedRect?.areaM2 ?? null,
    existingFzPct:
      summary.existingFz !== null ? summary.existingFz * 100 : null,
    regimeCount: unified.regimes.length,
    permitRegimeLabelSl: "Preverba po GZ-1",
  })

  const linkedNums = summary.linkedParcels?.map((lp) => lp.parcelNumber) ?? []
  const parcelLabel =
    linkedNums.length > 3
      ? `${summary.parcelNumber} (+ ${String(linkedNums.length - 1)} združenih parcel)`
      : linkedNums.length > 1
        ? linkedNums.join(" + ")
        : summary.parcelNumber
  const archetypeLabelOverrideSl = resolveArchetypeLabelOverrideSl(
    archetype,
    summary.buildings ?? []
  )
  const isMultiUnitBlock = archetypeLabelOverrideSl !== null
  const linkedAreaSum =
    summary.linkedParcels && summary.linkedParcels.length > 1
      ? summary.linkedParcels.reduce(
          (acc, lp) =>
            acc + (Number.isFinite(lp.areaOfficialM2) ? lp.areaOfficialM2 : 0),
          0
        )
      : 0
  const effectiveParcelAreaM2 =
    linkedAreaSum > 0 ? linkedAreaSum : summary.areaOfficialM2

  const twoRow = evaluateTwoRowLegalization({
    archetype,
    hasRegisteredBuilding: hasBldg,
    permitEvidenceSource: "unknown",
    buildingYear: summary.buildings?.[0]?.yearBuilt ?? null,
  })

  const parcelRingsD96 = (
    summary.linkedParcels?.length
      ? summary.linkedParcels.map((lp) => lp.ringD96)
      : [summary.parcelRingD96]
  ).filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)
  const buildingRingsD96 = (summary.buildingRingsD96 ?? []).filter(
    (r) => Array.isArray(r) && r.length >= 3
  )
  const inscribedRectD96 =
    summary.inscribedRect?.polygonD96 &&
    summary.inscribedRect.polygonD96.length >= 3
      ? summary.inscribedRect.polygonD96
      : null
  const freeInscribedRect =
    summary.parcelRingD96 &&
    summary.parcelRingD96.length >= 3 &&
    buildingRingsD96.length > 0
      ? solveRotatedMaxInscribedRect(summary.parcelRingD96, buildingRingsD96)
      : summary.inscribedRect
  const rawZkgjiSource = (elaborate.utilities.length > 0 ? elaborate : summary)
    .utilities
  const zkgjiByKind = new Map<
    string,
    { kind: string; nearestDistanceM: number | null; operator: string | null }
  >()
  for (const u of rawZkgjiSource) {
    zkgjiByKind.set(u.kind, {
      kind: u.kind,
      nearestDistanceM: u.nearestDistanceM,
      operator: u.operator,
    })
  }
  for (const u of extras?.utilityDistances ?? []) {
    if (u.opuscenost) continue
    const prev = zkgjiByKind.get(u.kind)
    if (
      !prev ||
      (u.nearestDistanceM !== null &&
        (prev.nearestDistanceM === null ||
          u.nearestDistanceM < prev.nearestDistanceM))
    ) {
      zkgjiByKind.set(u.kind, {
        kind: u.kind,
        nearestDistanceM: u.nearestDistanceM,
        operator: prev?.operator ?? u.operator ?? null,
      })
    }
  }
  const CANONICAL_GJI_PILLARS = [
    "water",
    "wastewater",
    "electricity",
    "road",
    "telecom",
    "district_heating",
    "gas",
  ] as const
  for (const pillar of CANONICAL_GJI_PILLARS) {
    if (!zkgjiByKind.has(pillar)) {
      zkgjiByKind.set(pillar, {
        kind: pillar,
        nearestDistanceM: null,
        operator: null,
      })
    }
  }
  const zkgjiSource = Array.from(zkgjiByKind.values())

  return {
    subjectKey: buildSubjectKey({ type: "parcel", eid: summary.eid }),
    archetype,
    archetypeLabelOverrideSl,
    classifierVersion: CLASSIFIER_VERSION,
    parcelBundleHash:
      linkedNums.length > 1 ? computeSortedVersionedHash(linkedNums) : "",
    municipalityName: summary.municipality,
    koName: summary.koName,
    koId: summary.koId,
    parcelLabel,
    eid: summary.eid,
    generatedAtIso: isoToday,
    heroKpis,
    provenance: buildDefaultProvenance(extras?.registerProvenance),
    regimes: unified.regimes,
    mnenjedajalci: unified.mnenjedajalci,
    maps: [
      {
        purpose: "buildability",
        titleSl: "Karta 1: Zazidljivost in včrtani pravokotnik",
        subtitleSl: "NRP izrez + GURS KN",
        contentHash: `parcel-build-${summary.eid}`,
        cornerPillText: `k.o. ${summary.koName} (${String(summary.koId)}) · ${parcelLabel}`,
        datasetKey: "MNVP_OPN_NRP",
        rasterBytes: extras?.nrpPngBytes ?? null,
        bbox: extras?.atlasBbox ?? null,
        parcelRingsD96,
        buildingRingsD96,
        inscribedRectD96,
      },
      {
        purpose: "situation",
        titleSl: "Karta 2: Katastrska situacija",
        subtitleSl: "DOF025 + katastrske meje",
        contentHash: `parcel-sit-${summary.eid}`,
        cornerPillText: parcelLabel,
        datasetKey: "GURS_KN_PARCELE",
        rasterBytes: extras?.dofPngBytes ?? null,
        bbox: extras?.dofBbox ?? extras?.atlasBbox ?? null,
        parcelRingsD96,
        buildingRingsD96,
        inscribedRectD96,
        isPhotoBase: true,
      },
      {
        purpose: "utilities",
        titleSl: "Karta 3: Gospodarska javna infrastruktura",
        subtitleSl: "ZKGJI vodi (razdalja od meje)",
        contentHash: `parcel-util-${summary.eid}`,
        cornerPillText: "Odmiki od meje parcele (ZKGJI)",
        datasetKey: "GURS_ZKGJI",
        rasterBytes: extras?.zkgjiPngBytes ?? null,
        bbox: extras?.atlasBbox ?? null,
        parcelRingsD96,
        buildingRingsD96,
        zkgjiFeatures: extras?.zkgjiFeatures,
      },
      {
        purpose: "heritage",
        titleSl: "Karta 4: Varstveni režimi in omejitve",
        subtitleSl: "ZVKD / DRSV / ARSO / ZCes-2",
        contentHash: `parcel-her-${summary.eid}`,
        cornerPillText:
          unified.regimes.length > 0
            ? formatRegimeCountSl(unified.regimes.length)
            : "Brez zaznanih varstvenih režimov",
        datasetKey: "ZVKD_EVRD_RNPD",
        rasterBytes:
          extras?.regimesPngBytes ??
          extras?.drsvPngBytes ??
          extras?.dofPngBytes ??
          null,
        extraRasterBytes: [
          ...(extras?.regimesExtraPngBytes ?? []),
          ...(extras?.drsvPngBytes && extras.regimesPngBytes
            ? [extras.drsvPngBytes]
            : []),
          ...(extras?.drsvExtraPngBytes ?? []),
        ],
        bbox: extras?.atlasBbox ?? null,
        parcelRingsD96,
        buildingRingsD96,
        hazardPolygons: extras?.hazardPolygons,
      },
    ],
    buildableRectAreaM2: summary.inscribedRect?.areaM2 ?? null,
    buildableRectWidthM: summary.inscribedRect?.widthM ?? null,
    buildableRectHeightM: summary.inscribedRect?.heightM ?? null,
    joinedParcels:
      summary.linkedParcels && summary.linkedParcels.length > 1
        ? summary.linkedParcels.map((lp) => ({
            parcelNumber: lp.parcelNumber,
            areaM2: lp.areaOfficialM2,
            boundaryStatus: lp.boundaryStatus,
            boundaryStatusSl: lp.boundaryStatus
              ? formatBoundaryStatusLabelSl(lp.boundaryStatus)
              : undefined,
          }))
        : undefined,
    buildableHeadroom: extras?.buildableHeadroom ?? null,
    legalizationVerdict: {
      classLabelSl: elaborate.legalizationReadiness.evidenceClass ?? null,
      cutoffLabelSl: elaborate.legalizationReadiness.filingHorizon
        ? `rok ${elaborate.legalizationReadiness.filingHorizon}`
        : null,
      verdict150Sl:
        elaborate.legalizationReadiness.existenceBefore1968 === "PASS_LIKELY"
          ? "verjetno izpolnjen (pred 1968)"
          : elaborate.legalizationReadiness.existenceBefore1968 ===
              "FAIL_LIKELY"
            ? "verjetno ni izpolnjen"
            : elaborate.legalizationReadiness.existenceBefore1968 ===
                "NOT_APPLICABLE"
              ? "ni relevantno (brez stavb)"
              : "negotov — zahteva preveritev",
      verdict146aSl:
        elaborate.legalizationReadiness.existenceBefore1968 === "PASS_LIKELY"
          ? "ni potrebno (izpolnjuje pogoje po 150. čl. GZ-1)"
          : elaborate.legalizationReadiness.existenceTest2005 === "PASS_LIKELY"
            ? "verjetno izpolnjen (pred 1. 1. 2005)"
            : elaborate.legalizationReadiness.existenceTest2005 ===
                "FAIL_LIKELY"
              ? "verjetno ni izpolnjen"
              : elaborate.legalizationReadiness.existenceTest2005 ===
                  "NOT_APPLICABLE"
                ? "ni relevantno (brez stavb)"
                : "negotov — zahteva preveritev",
      boundaryStatusSl: formatBoundaryStatusLabelSl(
        elaborate.parcel.boundaryStatus
      ),
      multiUnitNoteSl: isMultiUnitBlock
        ? "Pri večstanovanjski stavbi se status dovoljenj preverja za celotno stavbo (UP/GD) in posamezne dele v KN."
        : null,
    },
    seismicZone: extras?.seismicZone ?? null,
    hazardCrossChecks: extras?.hazardCrossChecks ?? undefined,
    knockoutFlags: extras?.knockoutFlags ?? undefined,
    utilityConnectionBand: extras?.utilityConnectionBand ?? null,
    compositeIndices: extras?.compositeIndices ?? undefined,
    recommendedNextSteps:
      elaborate.legalizationReadiness.recommendedNextSteps.map((ns) => ({
        step: ns.step,
        legalBasis: ns.legalBasis,
      })),
    freeRectAreaM2:
      freeInscribedRect && freeInscribedRect.areaM2 > 0
        ? freeInscribedRect.areaM2
        : (summary.inscribedRect?.areaM2 ?? null),
    buildableAreaM2: effectiveParcelAreaM2,
    parcelAreaM2: effectiveParcelAreaM2,
    nrpSplit: summary.nrpSplit.map((n) => ({
      code: n.code,
      labelSl: n.label,
      pct: n.pct,
    })),
    fzPct: summary.existingFz !== null ? summary.existingFz * 100 : null,
    zkgjiDistances: zkgjiSource.map((u) => ({
      labelSl: u.kind,
      operator: u.operator,
      distanceLabelSl:
        u.nearestDistanceM === 0
          ? "poteka po parceli"
          : u.nearestDistanceM !== null
            ? `${u.nearestDistanceM.toFixed(1).replace(".", ",")} m od meje parcele`
            : "ni zaznano v bližini",
    })),
    opnParameters: extras?.opnParameters ?? null,
    drsvHazards: extras?.drsvHazards,
    twoRowLegalization: twoRow,
    preemption: evaluatePreemptionRights({
      archetype,
      nrpCodes,
      regimes: unified.regimes,
      municipalityDecree: findMunicipalityDecreeCanonical(summary.municipality),
    }),
    buildings: (summary.buildings ?? []).map((b) => {
      const elabBldg = elaborate.buildings.find(
        (eb) => eb.stStavbe === b.stStavbe
      )
      const regSl =
        elabBldg?.registrationStatus === "REGISTERED"
          ? "Vpisana z deli stavbe"
          : elabBldg?.registrationStatus === "REGISTERED_NO_PARTS"
            ? "Vpisana brez evidentiranih delov"
            : elabBldg?.registrationStatus === "UNREGISTERED_LIKELY"
              ? "Ni vpisana v KN"
              : null

      return {
        stStavbe: b.stStavbe,
        typeLabelSl: b.typeLabel,
        yearBuilt: b.yearBuilt,
        floors: b.floors,
        footprintM2: b.areaM2,
        partsCount: elabBldg?.partsCount ?? b.partsCount ?? null,
        registrationStatusSl: regSl,
      }
    }),
    renValuation: extras?.renValuation ?? null,
    etnSales: extras?.etnSales ?? null,
    etnRentals: extras?.etnRentals ?? null,
    s55Perks: extras?.s55Perks ?? null,
    branding: extras?.branding ?? null,
    deepOpn: extras?.deepOpn ?? null,
    j3a: extras?.j3a ?? null,
    j2: extras?.j2 ?? null,
  }
}

export type { DatasetKey }
