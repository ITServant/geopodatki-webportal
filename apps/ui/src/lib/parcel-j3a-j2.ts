import { PROVENANCE_MISSING } from "@itservant/mod-cadastre"

import type { GeoParcelFound } from "./analiza-export-gate"
import { getGeoPool } from "./geo-db"

export type EvMatchMethod = "eid" | "ko_parcel_no" | "none"

export interface RegisterProvenanceSidecar {
  sourceRegister: string
  datumStanja: string
  pipelineRunId: string | null
}

export interface J3aConsentZoneHit {
  eidOmejit: string
  vrstaId: number | null
  stAkta: string | null
  opisUrl: string | null
  veljavnostOd: string | null
  veljavnostDo: string | null
  statementSl: string
}

export interface J3aRegimeZoneHit {
  posebniReId: string
  maskaOom: string
  vodovarstvId: string | null
  gozdniRezId: string | null
  varovalniId: string | null
  zaprtiGozId: string | null
  statementSl: string
}

export interface J3aBonitetaHit {
  eidBonite: string
  boniteta: number
  povrsinaM2: number | null
  statementSl: string
}

export interface J2EvUnitBreakdown {
  id_parc_enota: string
  id_model: string
  raven: string | null
  delez_povrsine: number | null
  posplosena_vrednost: number | null
}

export interface J2EvValuationResult {
  matchMethod: EvMatchMethod
  eid: string | null
  koId: number | null
  parcelNo: string | null
  modelCode: string | null
  valueLevel: string | null
  generalizedValueEur: number | null
  valueEurM2: number | null
  refDate: string
  subjectType: "parcel" | "building_part"
  modelBreakdown: J2EvUnitBreakdown[]
  provenance: RegisterProvenanceSidecar
}

export interface J2EmvZoneHit {
  modelCode: string
  zoneId: string
  zoneName: string
  valueLevel: number
  validFrom: string | null
  refDate: string
}

export interface J2EvBuildingValuation {
  stavbaEid: string
  koId: number | null
  buildingNumber: number | null
  yearBuilt: number | null
  floors: number | null
  areaM2: number | null
  unitsCount: number
  generalizedValueEur: number | null
  refDate: string
  provenance: RegisterProvenanceSidecar
}

export interface J2EvUnitValuation {
  delStavbeEid: string
  stavbaEid: string
  partNumber: number | null
  apartmentNumber: number | null
  floorNo: number | null
  usableAreaM2: number | null
  modelCode: string | null
  valueLevel: string | null
  generalizedValueEur: number | null
  refDate: string
  provenance: RegisterProvenanceSidecar
}

export interface ParcelJ3aJ2Extras {
  j3a: {
    consentZones: J3aConsentZoneHit[]
    regimeZones: J3aRegimeZoneHit[]
    bonitete: J3aBonitetaHit[]
    provenance: {
      kn155: RegisterProvenanceSidecar
      kn156: RegisterProvenanceSidecar
      kn124: RegisterProvenanceSidecar
    }
  }
  j2: {
    ev: J2EvValuationResult
    /** Separate EV 361 building valuations (ZMVN-1: NEVER naively summed with land EV 361). */
    evBuildings?: J2EvBuildingValuation[]
    /** Separate EV 361 unit/part valuations (DEL_STAVBE_ENOTA). */
    evUnits?: J2EvUnitValuation[]
    emvZones: J2EmvZoneHit[]
    provenance: RegisterProvenanceSidecar
  }
}

export interface GeoSqlLike {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

/**
 * Forbidden legal conclusions / valuation opinions that must never appear in
 * J3A or J2 rendered copy.
 */
export const FORBIDDEN_J3A_J2_PHRASES_SL = [
  "soglasje ni potrebno",
  "parcelacija je dovoljena",
  "podcenjeno",
  "precenjeno",
] as const

export const J2_ZMVN1_DISCLAIMER_SL =
  "Posplošena vrednost in vrednostne cone (EMV) predstavljajo statistični podatek GURS po ZMVN-1 na referenčni datum 1. 1. 2025 in ne pomenijo tržne cene ali cenitve nepremičnine."

export function buildConsentZoneStatementSl(stAkta: string | null): string {
  const actPart = stAkta ? ` (akt: ${stAkta})` : ""

  return `Parcela sega v območje evidentirane omejitve oz. soglasja po KN 155${actPart}.`
}

export function buildRegimeZoneStatementSl(maskaOom: string): string {
  return `Parcela sega v območje posebnega režima po KN 156 (oznaka režima: ${maskaOom}).`
}

export function buildBonitetaStatementSl(boniteta: number): string {
  return `Na delu parcele je evidentirana boniteta zemljišča ${String(boniteta)} točk po KN 124.`
}

function emptyProvenance(sourceRegister: string): RegisterProvenanceSidecar {
  return {
    sourceRegister,
    datumStanja: PROVENANCE_MISSING,
    pipelineRunId: null,
  }
}

export function createEmptyParcelJ3aJ2Extras(): ParcelJ3aJ2Extras {
  return {
    j3a: {
      consentZones: [],
      regimeZones: [],
      bonitete: [],
      provenance: {
        kn155: emptyProvenance("GURS_KN_155"),
        kn156: emptyProvenance("GURS_KN_156"),
        kn124: emptyProvenance("GURS_KN_124"),
      },
    },
    j2: {
      ev: {
        matchMethod: "none",
        eid: null,
        koId: null,
        parcelNo: null,
        modelCode: null,
        valueLevel: null,
        generalizedValueEur: null,
        valueEurM2: null,
        refDate: "2025-01-01",
        subjectType: "parcel",
        modelBreakdown: [],
        provenance: emptyProvenance("GURS_EV_361"),
      },
      evBuildings: [],
      evUnits: [],
      emvZones: [],
      provenance: emptyProvenance("GURS_EMV_128"),
    },
  }
}

type NumericLike = string | number | null | undefined

interface EvDbRow {
  eid: string
  ko_id: number | null
  parcel_no: string | null
  model_code: string | null
  value_level: string | null
  generalized_value_eur: NumericLike
  value_eur_m2: NumericLike
  ref_date: string | null
  datum_stanja: string | null
  pipeline_run_id: string | null
  subject_type: "parcel" | "building_part" | null
  model_breakdown: J2EvUnitBreakdown[] | null
}

function formatDateOrMissing(raw: string | Date | null | undefined): string {
  if (!raw) return PROVENANCE_MISSING
  if (raw instanceof Date) return raw.toISOString().slice(0, 10)
  const s = String(raw).trim()

  return s.length > 0 ? s.slice(0, 10) : PROVENANCE_MISSING
}

function toFiniteOrNull(raw: NumericLike): number | null {
  if (raw === null || raw === undefined) return null
  const n = Number(raw)

  return Number.isFinite(n) ? n : null
}

/**
 * Standalone EV 361 lookup: tries `eid` first, then falls back to
 * `(ko_id, parcel_no)` for parcels split/merged after 2025-01-01.
 */
export async function lookupEvBuildingsByParcelEid(
  geoSql: GeoSqlLike,
  parcelEid: string
): Promise<J2EvBuildingValuation[]> {
  if (!parcelEid) return []
  try {
    const res = await geoSql.query<{
      stavba_eid: string
      ko_id: number | null
      building_number: number | null
      year_built: number | null
      floors: number | null
      area_m2: NumericLike
      units_count: number
      generalized_value_eur: NumericLike
      ref_date: string | null
      datum_stanja: string | null
      pipeline_run_id: string | null
    }>(
      `SELECT stavba_eid, ko_id, building_number, year_built, floors,
              area_m2, units_count, generalized_value_eur, ref_date,
              datum_stanja, pipeline_run_id
       FROM cadastre.ev361_building_valuation
       WHERE $1 = ANY(parcel_eids)
       ORDER BY building_number ASC NULLS LAST
       LIMIT 20`,
      [parcelEid]
    )

    return res.rows.map((r) => ({
      stavbaEid: r.stavba_eid,
      koId: r.ko_id,
      buildingNumber: r.building_number,
      yearBuilt: r.year_built,
      floors: r.floors,
      areaM2: toFiniteOrNull(r.area_m2),
      unitsCount: Number(r.units_count ?? 0),
      generalizedValueEur: toFiniteOrNull(r.generalized_value_eur),
      refDate: formatDateOrMissing(r.ref_date),
      provenance: {
        sourceRegister: "GURS_EV_361",
        datumStanja: formatDateOrMissing(r.datum_stanja),
        pipelineRunId: r.pipeline_run_id ?? null,
      },
    }))
  } catch {
    return []
  }
}

export async function lookupEvUnitsByParcelEid(
  geoSql: GeoSqlLike,
  parcelEid: string
): Promise<J2EvUnitValuation[]> {
  if (!parcelEid) return []
  try {
    const res = await geoSql.query<{
      del_stavbe_eid: string
      stavba_eid: string
      part_number: number | null
      apartment_number: number | null
      floor_no: number | null
      usable_area_m2: NumericLike
      model_code: string | null
      value_level: string | null
      generalized_value_eur: NumericLike
      ref_date: string | null
      datum_stanja: string | null
      pipeline_run_id: string | null
    }>(
      `SELECT u.del_stavbe_eid, u.stavba_eid, u.part_number,
              u.apartment_number, u.floor_no, u.usable_area_m2,
              u.model_code, u.value_level, u.generalized_value_eur,
              u.ref_date, u.datum_stanja, u.pipeline_run_id
       FROM cadastre.ev361_unit_valuation u
       JOIN cadastre.ev361_building_valuation b
         ON b.stavba_eid = u.stavba_eid
       WHERE $1 = ANY(b.parcel_eids)
       ORDER BY u.stavba_eid ASC, u.part_number ASC NULLS LAST
       LIMIT 50`,
      [parcelEid]
    )

    return res.rows.map((r) => ({
      delStavbeEid: r.del_stavbe_eid,
      stavbaEid: r.stavba_eid,
      partNumber: r.part_number,
      apartmentNumber: r.apartment_number,
      floorNo: r.floor_no,
      usableAreaM2: toFiniteOrNull(r.usable_area_m2),
      modelCode: r.model_code,
      valueLevel: r.value_level,
      generalizedValueEur: toFiniteOrNull(r.generalized_value_eur),
      refDate: formatDateOrMissing(r.ref_date),
      provenance: {
        sourceRegister: "GURS_EV_361",
        datumStanja: formatDateOrMissing(r.datum_stanja),
        pipelineRunId: r.pipeline_run_id ?? null,
      },
    }))
  } catch {
    return []
  }
}

export async function lookupEvValuationWithFallback(
  geoSql: GeoSqlLike,
  params: { eid: string; koId: number; parcelNo: string }
): Promise<J2EvValuationResult> {
  const empty = createEmptyParcelJ3aJ2Extras().j2.ev

  try {
    const byEid = await geoSql.query<EvDbRow>(
      `SELECT eid, ko_id, parcel_no, model_code, value_level,
              generalized_value_eur, value_eur_m2, ref_date, datum_stanja,
              pipeline_run_id, subject_type, model_breakdown
       FROM cadastre.parcel_valuation_ren
       WHERE eid = $1
       ORDER BY ref_date DESC NULLS LAST
       LIMIT 1`,
      [params.eid]
    )

    let row = byEid.rows[0]
    let matchMethod: EvMatchMethod = row ? "eid" : "none"

    if (!row && params.koId && params.parcelNo) {
      const byKoParcel = await geoSql.query<EvDbRow>(
        `SELECT eid, ko_id, parcel_no, model_code, value_level,
                generalized_value_eur, value_eur_m2, ref_date, datum_stanja,
                pipeline_run_id, subject_type, model_breakdown
         FROM cadastre.parcel_valuation_ren
         WHERE ko_id = $1 AND parcel_no = $2
         ORDER BY ref_date DESC NULLS LAST
         LIMIT 1`,
        [params.koId, params.parcelNo]
      )
      row = byKoParcel.rows[0]
      matchMethod = row ? "ko_parcel_no" : "none"
    }

    if (!row) {
      return empty
    }

    return {
      matchMethod,
      eid: row.eid,
      koId: row.ko_id,
      parcelNo: row.parcel_no,
      modelCode: row.model_code,
      valueLevel: row.value_level,
      generalizedValueEur: toFiniteOrNull(row.generalized_value_eur),
      valueEurM2: toFiniteOrNull(row.value_eur_m2),
      refDate: formatDateOrMissing(row.ref_date),
      subjectType:
        row.subject_type === "building_part" ? "building_part" : "parcel",
      modelBreakdown: Array.isArray(row.model_breakdown)
        ? row.model_breakdown
        : [],
      provenance: {
        sourceRegister: "GURS_EV_361",
        datumStanja: formatDateOrMissing(row.datum_stanja),
        pipelineRunId: row.pipeline_run_id ?? null,
      },
    }
  } catch {
    return empty
  }
}

function buildD96GeomSql(summary: GeoParcelFound): {
  expr: string
  params: unknown[]
} {
  const ring = summary.parcelRingD96
  if (Array.isArray(ring) && ring.length >= 3) {
    const first = ring[0]!
    const last = ring.at(-1)!
    const closed =
      first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first]
    const wkt = `POLYGON((${closed.map(([x, y]) => `${x} ${y}`).join(", ")}))`

    return {
      expr: "ST_GeomFromText($1, 3794)",
      params: [wkt],
    }
  }

  return {
    expr: "ST_SetSRID(ST_Point($1, $2), 3794)",
    params: [summary.centroidD96X, summary.centroidD96Y],
  }
}

/**
 * Standalone J3A (KN 155/156/124) and J2 (EV 361 + EMV 128) lookup.
 * Works identically for PostGIS-backed and live WFS-resolved parcels because
 * it intersects directly on `summary.parcelRingD96` / centroid and joins EV
 * via `summary.eid` -> `(ko_id, parcel_no)` fallback.
 */
export async function loadParcelJ3aJ2Extras(
  summary: GeoParcelFound
): Promise<ParcelJ3aJ2Extras> {
  const empty = createEmptyParcelJ3aJ2Extras()
  const geoPool = getGeoPool()
  if (!geoPool) return empty

  const geoSql: GeoSqlLike = {
    query: <T = Record<string, unknown>>(text: string, params?: unknown[]) =>
      geoPool.query(text, params) as unknown as Promise<{ rows: T[] }>,
  }

  const target = buildD96GeomSql(summary)

  const [
    kn155Rows,
    kn156Rows,
    kn124Rows,
    emvRows,
    evResult,
    evBuildings,
    evUnits,
  ] = await Promise.all([
    (async () => {
      try {
        const res = await geoSql.query<{
          eid_omejit: string
          vrsta_id: number | null
          st_akta: string | null
          opis_url: string | null
          veljavnost_od: string | null
          veljavnost_do: string | null
          datum_stanja: string | null
          pipeline_run_id: string | null
        }>(
          `SELECT eid_omejit, vrsta_id, st_akta, opis_url,
                    veljavnost_od, veljavnost_do, datum_stanja, pipeline_run_id
             FROM cadastre.kn_subdivision_consent_zones
             WHERE ST_Intersects(geom, ${target.expr})
             LIMIT 25`,
          target.params
        )

        return res.rows
      } catch {
        return []
      }
    })(),
    (async () => {
      try {
        const res = await geoSql.query<{
          posebni_re_id: string
          maska_oom: string
          vodovarstv_id: string | null
          gozdni_rez_id: string | null
          varovalni_id: string | null
          zaprti_goz_id: string | null
          datum_stanja: string | null
          pipeline_run_id: string | null
        }>(
          `SELECT posebni_re_id::text, maska_oom,
                    vodovarstv_id::text, gozdni_rez_id::text,
                    varovalni_id::text, zaprti_goz_id::text,
                    datum_stanja, pipeline_run_id
             FROM cadastre.kn_regime_zones
             WHERE ST_Intersects(geom, ${target.expr})
             LIMIT 25`,
          target.params
        )

        return res.rows
      } catch {
        return []
      }
    })(),
    (async () => {
      try {
        const res = await geoSql.query<{
          eid_bonite: string
          boniteta: number
          povrsina_m2: string | number | null
          datum_stanja: string | null
          pipeline_run_id: string | null
        }>(
          `SELECT eid_bonite, boniteta, povrsina_m2,
                    datum_stanja, pipeline_run_id
             FROM cadastre.kn_boniteta
             WHERE ST_Intersects(geom, ${target.expr})
             ORDER BY boniteta DESC
             LIMIT 25`,
          target.params
        )

        return res.rows
      } catch {
        return []
      }
    })(),
    (async () => {
      try {
        const res = await geoSql.query<{
          model_code: string
          zone_id: string
          zone_name: string
          value_level: number
          valid_from: string | null
          ref_date: string
          datum_stanja: string | null
          pipeline_run_id: string | null
        }>(
          `SELECT model_code, zone_id::text, zone_name, value_level,
                    valid_from, ref_date, datum_stanja, pipeline_run_id
             FROM cadastre.emv_zones
             WHERE ST_Intersects(geom, ${target.expr})
             ORDER BY ref_date DESC, model_code ASC
             LIMIT 40`,
          target.params
        )

        return res.rows
      } catch {
        return []
      }
    })(),
    lookupEvValuationWithFallback(geoSql, {
      eid: summary.eid,
      koId: summary.koId,
      parcelNo: summary.parcelNumber,
    }),
    lookupEvBuildingsByParcelEid(geoSql, summary.eid),
    lookupEvUnitsByParcelEid(geoSql, summary.eid),
  ])

  const first155 = kn155Rows[0]
  const first156 = kn156Rows[0]
  const first124 = kn124Rows[0]
  const firstEmv = emvRows[0]

  return {
    j3a: {
      consentZones: kn155Rows.map((r) => ({
        eidOmejit: r.eid_omejit,
        vrstaId: r.vrsta_id,
        stAkta: r.st_akta,
        opisUrl: r.opis_url,
        veljavnostOd: r.veljavnost_od
          ? formatDateOrMissing(r.veljavnost_od)
          : null,
        veljavnostDo: r.veljavnost_do
          ? formatDateOrMissing(r.veljavnost_do)
          : null,
        statementSl: buildConsentZoneStatementSl(r.st_akta),
      })),
      regimeZones: kn156Rows.map((r) => ({
        posebniReId: r.posebni_re_id,
        maskaOom: r.maska_oom,
        vodovarstvId: r.vodovarstv_id,
        gozdniRezId: r.gozdni_rez_id,
        varovalniId: r.varovalni_id,
        zaprtiGozId: r.zaprti_goz_id,
        statementSl: buildRegimeZoneStatementSl(r.maska_oom),
      })),
      bonitete: kn124Rows.map((r) => ({
        eidBonite: r.eid_bonite,
        boniteta: Number(r.boniteta),
        povrsinaM2: toFiniteOrNull(r.povrsina_m2),
        statementSl: buildBonitetaStatementSl(Number(r.boniteta)),
      })),
      provenance: {
        kn155: first155
          ? {
              sourceRegister: "GURS_KN_155",
              datumStanja: formatDateOrMissing(first155.datum_stanja),
              pipelineRunId: first155.pipeline_run_id ?? null,
            }
          : empty.j3a.provenance.kn155,
        kn156: first156
          ? {
              sourceRegister: "GURS_KN_156",
              datumStanja: formatDateOrMissing(first156.datum_stanja),
              pipelineRunId: first156.pipeline_run_id ?? null,
            }
          : empty.j3a.provenance.kn156,
        kn124: first124
          ? {
              sourceRegister: "GURS_KN_124",
              datumStanja: formatDateOrMissing(first124.datum_stanja),
              pipelineRunId: first124.pipeline_run_id ?? null,
            }
          : empty.j3a.provenance.kn124,
      },
    },
    j2: {
      ev: evResult,
      evBuildings,
      evUnits,
      emvZones: emvRows.map((r) => ({
        modelCode: r.model_code,
        zoneId: r.zone_id,
        zoneName: r.zone_name,
        valueLevel: Number(r.value_level),
        validFrom: r.valid_from ? formatDateOrMissing(r.valid_from) : null,
        refDate: formatDateOrMissing(r.ref_date),
      })),
      provenance: firstEmv
        ? {
            sourceRegister: "GURS_EMV_128",
            datumStanja: formatDateOrMissing(firstEmv.datum_stanja),
            pipelineRunId: firstEmv.pipeline_run_id ?? null,
          }
        : empty.j2.provenance,
    },
  }
}
