import type { GursIngestSqlExecutor } from "./gurs-loader.js"

export interface ParcelGeometryInput {
  areaGeomM2: number
  footprintAreaM2: number
  rectW: number | null
  rectH: number | null
  elongation: number | null
  orientationDeg: number | null
}

export interface DerivedParcelGeometry {
  maxInscribedRectWM: number | null
  maxInscribedRectHM: number | null
  maxInscribedRectAreaM2: number | null
  rectFillPct: number | null
  elongation: number | null
  orientationDeg: number | null
  existingFz: number | null
  obstojecFzPct: number | null
}

export function computeParcelGeometryMetrics(
  input: ParcelGeometryInput
): DerivedParcelGeometry {
  const rectArea =
    input.rectW !== null && input.rectH !== null
      ? Number((input.rectW * input.rectH).toFixed(2))
      : null

  const rectFillPct =
    rectArea !== null && input.areaGeomM2 > 0
      ? Number(((rectArea / input.areaGeomM2) * 100).toFixed(2))
      : null

  const existingFz =
    input.areaGeomM2 > 0
      ? Number((input.footprintAreaM2 / input.areaGeomM2).toFixed(4))
      : null

  const obstojecFzPct =
    existingFz !== null ? Number((existingFz * 100).toFixed(2)) : null

  return {
    maxInscribedRectWM: input.rectW,
    maxInscribedRectHM: input.rectH,
    maxInscribedRectAreaM2: rectArea,
    rectFillPct,
    elongation: input.elongation,
    orientationDeg: input.orientationDeg,
    existingFz,
    obstojecFzPct,
  }
}

export interface ParcelTerrainInput {
  dmrElevM: number | null
  dmrSlopeDeg: number | null
  dmrAspect: string | null
  gerkNagibAvg: number | null
}

export function resolveParcelTerrain(input: ParcelTerrainInput) {
  return {
    elevM: input.dmrElevM,
    slopeDeg: input.dmrSlopeDeg ?? input.gerkNagibAvg,
    aspect: input.dmrAspect,
  }
}

export interface RawUtilityProximity {
  parcelEid: string
  kind:
    | "road"
    | "water"
    | "wastewater"
    | "electricity"
    | "gas"
    | "district_heating"
    | "telecom"
  nearestDistanceM: number | null
  isUnderground: boolean | null
  operator: string | null
  opuscenost: boolean
}

export function filterActiveUtilities(
  rows: readonly RawUtilityProximity[]
): RawUtilityProximity[] {
  return rows.filter((row) => !row.opuscenost)
}

export async function runDeriveStageAndActivate(
  sql: GursIngestSqlExecutor,
  snapshotId: string
): Promise<void> {
  await sql.query(`
    INSERT INTO cadastre_stg.parcel_geometry (
      parcel_eid, max_inscribed_rect_w_m, max_inscribed_rect_h_m,
      max_inscribed_rect_area_m2, rect_fill_pct, elongation, orientation_deg,
      existing_fz, obstojec_fz_pct
    )
    SELECT
      p.eid,
      NULL,
      NULL,
      NULL,
      NULL,
      NULL,
      NULL,
      CASE WHEN p.area_geom_m2 > 0 THEN COALESCE(SUM(b.footprint_area_m2), 0) / p.area_geom_m2 ELSE NULL END,
      CASE WHEN p.area_geom_m2 > 0 THEN (COALESCE(SUM(b.footprint_area_m2), 0) / p.area_geom_m2) * 100 ELSE NULL END
    FROM cadastre_stg.parcels p
    LEFT JOIN cadastre_stg.buildings b ON b.parcel_eid = p.eid
    GROUP BY p.eid, p.area_geom_m2
    ON CONFLICT (parcel_eid) DO UPDATE SET
      existing_fz = EXCLUDED.existing_fz,
      obstojec_fz_pct = EXCLUDED.obstojec_fz_pct
  `)

  await sql.query(`
    DELETE FROM cadastre_stg.parcel_utility_proximity
    WHERE opuscenost = true
  `)

  await sql.query(`SELECT cadastre_meta.activate_snapshot($1)`, [snapshotId])
}
