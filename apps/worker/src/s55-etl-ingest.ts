import { randomUUID } from "node:crypto"

import type { SqlExecutor } from "@itservant/core/worker"
import {
  ZCES2_CORRIDOR_WIDTHS_M,
  type Zces2RoadCategory,
} from "@itservant/mod-cadastre"

import type { WorkerLoggerLike } from "./wave-b-ingest.js"

function todayIsoDate(): string {
  const now = new Date()

  return now.toISOString().slice(0, 10)
}

async function upsertDatasetSnapshot(
  geoSql: SqlExecutor,
  opts: {
    datasetKey: string
    source: string
    asOf: string
    cadenceDays: number
    rowCount: number
    snapshotId: string
  }
): Promise<void> {
  await geoSql(
    `INSERT INTO cadastre.dataset_snapshot (
       dataset_key, source, as_of, cadence_days, row_count, snapshot_id, updated_at
     ) VALUES ($1, $2, $3::date, $4, $5, $6::uuid, now())
     ON CONFLICT (dataset_key) DO UPDATE SET
       source = EXCLUDED.source,
       as_of = EXCLUDED.as_of,
       cadence_days = EXCLUDED.cadence_days,
       row_count = EXCLUDED.row_count,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    [
      opts.datasetKey,
      opts.source,
      opts.asOf,
      opts.cadenceDays,
      opts.rowCount,
      opts.snapshotId,
    ]
  )
}

/* -------------------------------------------------------------------------- */
/* 1. MOPE EIz (Energetske izkaznice) Monthly Bulk Register Ingestion         */
/* -------------------------------------------------------------------------- */

export interface MopeEizIngestRow {
  eizId: string
  koId: number
  stavbaNum: number
  delStavbeNum?: number | null
  stavbaEid?: string | null
  delStavbeEid?: string | null
  energyClass: string
  heatingDemandKwhM2a?: number | null
  primaryEnergyKwhM2a?: number | null
  co2KgM2a?: number | null
  eizType?: string | null
  issuedAt?: string | null
  validUntil?: string | null
}

export async function ingestMopeEizBatch(
  geoSql: SqlExecutor,
  rows: readonly MopeEizIngestRow[],
  opts?: { asOf?: string; snapshotId?: string; logger?: WorkerLoggerLike }
): Promise<{ upserted: number; matchedStavba: number }> {
  const asOf = opts?.asOf ?? todayIsoDate()
  const snapshotId = opts?.snapshotId ?? randomUUID()
  let upserted = 0
  let matchedStavba = 0

  for (const row of rows) {
    const res = await geoSql<{ stavba_eid: string | null }>(
      `WITH resolved_building AS (
         SELECT b.stavba_eid
         FROM cadastre.buildings b
         WHERE b.ko_id = $2 AND b.building_number = $3
         LIMIT 1
       ),
       resolved_unit AS (
         SELECT bp.del_stavbe_eid
         FROM cadastre.building_parts bp
         JOIN cadastre.buildings b ON b.stavba_eid = bp.stavba_eid
         WHERE b.ko_id = $2
           AND b.building_number = $3
           AND $4::int IS NOT NULL
           AND bp.part_number = $4::int
         LIMIT 1
       )
       INSERT INTO cadastre.mope_eiz (
         eiz_id, ko_id, stavba_num, del_stavbe_num,
         stavba_eid, del_stavbe_eid, energy_class,
         heating_demand_kwh_m2a, primary_energy_kwh_m2a, co2_kg_m2a,
         eiz_type, issued_at, valid_until, as_of
       ) VALUES (
         $1, $2, $3, $4,
         COALESCE($5, (SELECT stavba_eid FROM resolved_building)),
         COALESCE($6, (SELECT del_stavbe_eid FROM resolved_unit)),
         $7, $8, $9, $10, $11, $12::date, $13::date, $14::date
       )
       ON CONFLICT (eiz_id) DO UPDATE SET
         ko_id = EXCLUDED.ko_id,
         stavba_num = EXCLUDED.stavba_num,
         del_stavbe_num = EXCLUDED.del_stavbe_num,
         stavba_eid = COALESCE(EXCLUDED.stavba_eid, cadastre.mope_eiz.stavba_eid),
         del_stavbe_eid = COALESCE(EXCLUDED.del_stavbe_eid, cadastre.mope_eiz.del_stavbe_eid),
         energy_class = EXCLUDED.energy_class,
         heating_demand_kwh_m2a = EXCLUDED.heating_demand_kwh_m2a,
         primary_energy_kwh_m2a = EXCLUDED.primary_energy_kwh_m2a,
         co2_kg_m2a = EXCLUDED.co2_kg_m2a,
         eiz_type = EXCLUDED.eiz_type,
         issued_at = EXCLUDED.issued_at,
         valid_until = EXCLUDED.valid_until,
         as_of = EXCLUDED.as_of
       RETURNING stavba_eid`,
      [
        row.eizId,
        row.koId,
        row.stavbaNum,
        row.delStavbeNum ?? null,
        row.stavbaEid ?? null,
        row.delStavbeEid ?? null,
        row.energyClass,
        row.heatingDemandKwhM2a ?? null,
        row.primaryEnergyKwhM2a ?? null,
        row.co2KgM2a ?? null,
        row.eizType ?? null,
        row.issuedAt ?? null,
        row.validUntil ?? null,
        asOf,
      ]
    )
    upserted++
    if (res[0]?.stavba_eid) matchedStavba++
  }

  await upsertDatasetSnapshot(geoSql, {
    datasetKey: "mope_eiz",
    source: "MOPE Portal Energetika",
    asOf,
    cadenceDays: 30,
    rowCount: upserted,
    snapshotId,
  })
  opts?.logger?.info?.("s55.etl.mope_eiz.complete", { upserted, matchedStavba })

  return { upserted, matchedStavba }
}

/* -------------------------------------------------------------------------- */
/* 2. DRSI / DARS ZCes-2 Road Protection Corridors Ingestion                  */
/* -------------------------------------------------------------------------- */

export interface Zces2CorridorIngestRow {
  corridorId: string
  roadCategory: Zces2RoadCategory
  roadCode?: string | null
  roadName?: string | null
  operator: "DARS" | "DRSI"
  geomGeoJson: Record<string, unknown>
}

export async function ingestZces2CorridorsBatch(
  geoSql: SqlExecutor,
  rows: readonly Zces2CorridorIngestRow[],
  opts?: { asOf?: string; snapshotId?: string; logger?: WorkerLoggerLike }
): Promise<{ upserted: number }> {
  const asOf = opts?.asOf ?? todayIsoDate()
  const snapshotId = opts?.snapshotId ?? randomUUID()
  let upserted = 0

  for (const row of rows) {
    const widthM = ZCES2_CORRIDOR_WIDTHS_M[row.roadCategory] ?? 10
    await geoSql(
      `INSERT INTO cadastre.zces2_road_corridors (
         corridor_id, road_category, road_code, road_name,
         operator, corridor_width_m, geom, as_of
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($7), 3794)),
         $8::date
       )
       ON CONFLICT (corridor_id) DO UPDATE SET
         road_category = EXCLUDED.road_category,
         road_code = EXCLUDED.road_code,
         road_name = EXCLUDED.road_name,
         operator = EXCLUDED.operator,
         corridor_width_m = EXCLUDED.corridor_width_m,
         geom = EXCLUDED.geom,
         as_of = EXCLUDED.as_of`,
      [
        row.corridorId,
        row.roadCategory,
        row.roadCode ?? null,
        row.roadName ?? null,
        row.operator,
        widthM,
        JSON.stringify(row.geomGeoJson),
        asOf,
      ]
    )
    upserted++
  }

  await upsertDatasetSnapshot(geoSql, {
    datasetKey: "zces2_road_corridors",
    source: "DRSI / DARS ZCes-2",
    asOf,
    cadenceDays: 90,
    rowCount: upserted,
    snapshotId,
  })
  opts?.logger?.info?.("s55.etl.zces2.complete", { upserted })

  return { upserted }
}

/* -------------------------------------------------------------------------- */
/* 3. ARSO L_den / L_night Strategic Noise Maps & Coverage Ingestion          */
/* -------------------------------------------------------------------------- */

export interface ArsoNoiseContourIngestRow {
  contourId: string
  noiseSource: string
  indicator: "L_den" | "L_night"
  dbLow: number
  dbHigh?: number | null
  geomGeoJson: Record<string, unknown>
}

export interface ArsoNoiseCoverageIngestRow {
  coverageId: string
  zoneName: string
  geomGeoJson: Record<string, unknown>
}

export async function ingestArsoNoiseBatch(
  geoSql: SqlExecutor,
  input: {
    contours: readonly ArsoNoiseContourIngestRow[]
    coverageZones: readonly ArsoNoiseCoverageIngestRow[]
  },
  opts?: { asOf?: string; snapshotId?: string; logger?: WorkerLoggerLike }
): Promise<{ contoursUpserted: number; coverageUpserted: number }> {
  const asOf = opts?.asOf ?? todayIsoDate()
  const snapshotId = opts?.snapshotId ?? randomUUID()
  let contoursUpserted = 0
  let coverageUpserted = 0

  for (const cov of input.coverageZones) {
    await geoSql(
      `INSERT INTO cadastre.arso_noise_coverage (coverage_id, zone_name, geom)
       VALUES ($1, $2, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($3), 3794)))
       ON CONFLICT (coverage_id) DO UPDATE SET
         zone_name = EXCLUDED.zone_name,
         geom = EXCLUDED.geom`,
      [cov.coverageId, cov.zoneName, JSON.stringify(cov.geomGeoJson)]
    )
    coverageUpserted++
  }

  for (const c of input.contours) {
    await geoSql(
      `INSERT INTO cadastre.arso_noise_contours (
         contour_id, noise_source, indicator, db_low, db_high, geom, as_of
       ) VALUES (
         $1, $2, $3, $4, $5,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($6), 3794)),
         $7::date
       )
       ON CONFLICT (contour_id) DO UPDATE SET
         noise_source = EXCLUDED.noise_source,
         indicator = EXCLUDED.indicator,
         db_low = EXCLUDED.db_low,
         db_high = EXCLUDED.db_high,
         geom = EXCLUDED.geom,
         as_of = EXCLUDED.as_of`,
      [
        c.contourId,
        c.noiseSource,
        c.indicator,
        c.dbLow,
        c.dbHigh ?? null,
        JSON.stringify(c.geomGeoJson),
        asOf,
      ]
    )
    contoursUpserted++
  }

  await upsertDatasetSnapshot(geoSql, {
    datasetKey: "arso_noise_maps",
    source: "ARSO Strateške karte hrupa",
    asOf,
    cadenceDays: 365,
    rowCount: contoursUpserted,
    snapshotId,
  })
  opts?.logger?.info?.("s55.etl.arso_noise.complete", {
    contoursUpserted,
    coverageUpserted,
  })

  return { contoursUpserted, coverageUpserted }
}
