import { assertNoPiiColumns } from "../guards/pii-tripwire.js"

export const GURS_LAYER_ALLOWLISTS = {
  NEP_PARCELE: [
    "eid",
    "ko_id",
    "ko_name",
    "parcel_number",
    "municipality",
    "area_official_m2",
    "area_geom_m2",
    "boundary_status",
    "centroid_d96_x",
    "centroid_d96_y",
    "geom_wkt",
  ],
  NEP_STAVBE: [
    "stavba_eid",
    "parcel_eid",
    "ko_id",
    "building_number",
    "year_built",
    "footprint_area_m2",
    "geom_wkt",
  ],
  NEP_DELI_STAVB: [
    "del_stavbe_eid",
    "stavba_eid",
    "part_number",
    "use_code",
    "net_floor_area_m2",
  ],
  NEP_HISNE_STEVILKE: [
    "hs_eid",
    "parcel_eid",
    "ko_id",
    "parcel_number",
    "municipality",
    "settlement",
    "street",
    "house_number",
    "postal_code",
    "centroid_wkt",
  ],
  NEP_OST_OMEJITVE: [
    "parcel_eid",
    "regime_type",
    "regime_code",
    "label",
    "geom_wkt",
  ],
  NEP_OST_POSEBNI_REZIMI: [
    "parcel_eid",
    "regime_type",
    "regime_code",
    "label",
    "geom_wkt",
  ],
  NEP_OST_DEJANSKE_RABE: [
    "parcel_eid",
    "nrp_code",
    "nrp_label",
    "share_pct",
    "geom_wkt",
  ],
  NEP_OST_NAMENSKE_RABE: [
    "parcel_eid",
    "nrp_code",
    "nrp_label",
    "eup_code",
    "share_pct",
    "geom_wkt",
  ],
  NEP_UREJENE_MEJE: ["eid", "boundary_status"],
  NEP_GRADBENE_PARCELE: ["eid", "ko_id", "parcel_number", "geom_wkt"],
  RPE: ["ko_id", "ko_name", "municipality"],
  MNVP_PIS: ["parcel_eid", "nrp_code", "nrp_label", "eup_code", "share_pct"],
} as const

export type GursLayerName = keyof typeof GURS_LAYER_ALLOWLISTS

export interface GursIngestSqlExecutor {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

export interface GursHistoryDelta {
  oldKoId: number
  oldParcelNumber: string
  newKoId: number
  newParcelNumber: string
  validFrom: string
  changeType: string
  eid: string
  diffSummary: Record<string, unknown>
}

export interface GursSnapshotBatch {
  snapshotId: string
  source: string
  releaseDate: string
  checksumSha256: string
  parcels: Record<string, unknown>[]
  buildings: Record<string, unknown>[]
  buildingParts: Record<string, unknown>[]
  houseNumbers: Record<string, unknown>[]
  zoningNrp: Record<string, unknown>[]
  restrictions: Record<string, unknown>[]
  historyDeltas: GursHistoryDelta[]
}

export function sanitizeLayerRow(
  layer: GursLayerName,
  rawRow: Record<string, unknown>
): Record<string, unknown> {
  assertNoPiiColumns(Object.keys(rawRow))
  const allowlist = new Set<string>(GURS_LAYER_ALLOWLISTS[layer])
  const sanitized: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(rawRow)) {
    if (allowlist.has(key)) {
      sanitized[key] = value
    }
  }

  return sanitized
}

export async function ingestGursSnapshot(
  sql: GursIngestSqlExecutor,
  batch: GursSnapshotBatch
): Promise<{ snapshotId: string; stagedCounts: Record<string, number> }> {
  const parcels = batch.parcels.map((r) => sanitizeLayerRow("NEP_PARCELE", r))
  const buildings = batch.buildings.map((r) =>
    sanitizeLayerRow("NEP_STAVBE", r)
  )
  const parts = batch.buildingParts.map((r) =>
    sanitizeLayerRow("NEP_DELI_STAVB", r)
  )
  const houses = batch.houseNumbers.map((r) =>
    sanitizeLayerRow("NEP_HISNE_STEVILKE", r)
  )
  const zoning = batch.zoningNrp.map((r) =>
    sanitizeLayerRow("NEP_OST_NAMENSKE_RABE", r)
  )
  const restrictions = batch.restrictions.map((r) =>
    sanitizeLayerRow("NEP_OST_OMEJITVE", r)
  )

  for (const row of parcels) {
    await sql.query(
      `INSERT INTO cadastre_stg.parcels (
         eid, ko_id, ko_name, parcel_number, municipality,
         area_official_m2, area_geom_m2, boundary_status,
         centroid_d96_x, centroid_d96_y, geom
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, ST_GeomFromText($11, 3794))`,
      [
        row.eid,
        row.ko_id,
        row.ko_name,
        row.parcel_number,
        row.municipality,
        row.area_official_m2,
        row.area_geom_m2,
        row.boundary_status ?? null,
        row.centroid_d96_x,
        row.centroid_d96_y,
        row.geom_wkt,
      ]
    )
  }

  for (const row of buildings) {
    await sql.query(
      `INSERT INTO cadastre_stg.buildings (
         stavba_eid, parcel_eid, ko_id, building_number, year_built, footprint_area_m2, geom
       ) VALUES ($1,$2,$3,$4,$5,$6, ST_GeomFromText($7, 3794))`,
      [
        row.stavba_eid,
        row.parcel_eid,
        row.ko_id,
        row.building_number ?? null,
        row.year_built ?? null,
        row.footprint_area_m2 ?? null,
        row.geom_wkt,
      ]
    )
  }

  for (const row of parts) {
    await sql.query(
      `INSERT INTO cadastre_stg.building_parts (
         del_stavbe_eid, stavba_eid, part_number, use_code, net_floor_area_m2
       ) VALUES ($1,$2,$3,$4,$5)`,
      [
        row.del_stavbe_eid,
        row.stavba_eid,
        row.part_number,
        row.use_code ?? null,
        row.net_floor_area_m2 ?? null,
      ]
    )
  }

  for (const row of zoning) {
    await sql.query(
      `INSERT INTO cadastre_stg.zoning_nrp (
         parcel_eid, nrp_code, nrp_label, eup_code, share_pct, geom
       ) VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromText($6, 3794) END)`,
      [
        row.parcel_eid,
        row.nrp_code,
        row.nrp_label,
        row.eup_code ?? null,
        row.share_pct,
        row.geom_wkt ?? null,
      ]
    )
  }

  for (const row of restrictions) {
    await sql.query(
      `INSERT INTO cadastre_stg.restrictions (
         parcel_eid, regime_type, regime_code, label, geom
       ) VALUES ($1,$2,$3,$4, CASE WHEN $5::text IS NULL THEN NULL ELSE ST_GeomFromText($5, 3794) END)`,
      [
        row.parcel_eid,
        row.regime_type,
        row.regime_code,
        row.label,
        row.geom_wkt ?? null,
      ]
    )
  }

  for (const row of houses) {
    const searchText = [
      row.street,
      row.house_number,
      row.settlement,
      row.postal_code,
      row.municipality,
    ]
      .filter((v) => typeof v === "string" && v.trim().length > 0)
      .join(" ")

    await sql.query(
      `INSERT INTO cadastre_stg.address_search (
         hs_eid, parcel_eid, ko_id, parcel_number, municipality,
         settlement, street, house_number, postal_code, search_text, centroid
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, ST_GeomFromText($11, 3794))`,
      [
        row.hs_eid,
        row.parcel_eid,
        row.ko_id,
        row.parcel_number,
        row.municipality,
        row.settlement,
        row.street ?? null,
        row.house_number,
        row.postal_code ?? null,
        searchText,
        row.centroid_wkt,
      ]
    )
  }

  for (const delta of batch.historyDeltas) {
    if (
      delta.diffSummary &&
      typeof delta.diffSummary === "object" &&
      !Array.isArray(delta.diffSummary)
    ) {
      assertNoPiiColumns(Object.keys(delta.diffSummary))
    }
    await sql.query(
      `INSERT INTO cadastre_meta.parcel_redirect (
         old_ko_id, old_parcel_number, new_ko_id, new_parcel_number, valid_from, change_type
       ) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        delta.oldKoId,
        delta.oldParcelNumber,
        delta.newKoId,
        delta.newParcelNumber,
        delta.validFrom,
        delta.changeType,
      ]
    )

    await sql.query(
      `INSERT INTO cadastre_meta.parcel_change_log (
         eid, ko_id, parcel_number, change_type, diff_summary
       ) VALUES ($1,$2,$3,$4,$5::jsonb)`,
      [
        delta.eid,
        delta.newKoId,
        delta.newParcelNumber,
        delta.changeType,
        JSON.stringify(delta.diffSummary),
      ]
    )
  }

  const stagedCounts = {
    parcels: parcels.length,
    buildings: buildings.length,
    building_parts: parts.length,
    address_search: houses.length,
    zoning_nrp: zoning.length,
    restrictions: restrictions.length,
    history_deltas: batch.historyDeltas.length,
  }

  await sql.query(
    `INSERT INTO cadastre_meta.snapshot_registry (
       snapshot_id, source, release_date, checksum_sha256, row_counts, status
     ) VALUES ($1,$2,$3,$4,$5::jsonb,'staged')
     ON CONFLICT (snapshot_id) DO UPDATE SET
       row_counts = EXCLUDED.row_counts,
       checksum_sha256 = EXCLUDED.checksum_sha256,
       status = 'staged'`,
    [
      batch.snapshotId,
      batch.source,
      batch.releaseDate,
      batch.checksumSha256,
      JSON.stringify(stagedCounts),
    ]
  )

  return { snapshotId: batch.snapshotId, stagedCounts }
}
