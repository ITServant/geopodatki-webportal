import { createHash, randomUUID } from "node:crypto"

import type { SqlExecutor } from "@itservant/core/worker"

import type { WorkerLoggerLike } from "./wave-b-ingest.js"

const DEFAULT_EVRD_WFS_URL =
  "https://storitve.eprostor.gov.si/ows-ins-wfs/services/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=ps:ProtectedSite&outputFormat=application/json"
const DEFAULT_GURS_KN_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"

const URBAN_MUNICIPALITY_CODES = new Set([
  "061", // Ljubljana (MOL)
  "070", // Maribor
  "011", // Celje
  "052", // Kranj
  "050", // Koper
  "085", // Novo mesto
  "133", // Velenje
  "084", // Nova Gorica
  "096", // Ptuj
  "080", // Murska Sobota
  "112", // Slovenj Gradec
  "054", // Krško
])

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function todayIsoDate(): string {
  const now = new Date()

  return now.toISOString().slice(0, 10)
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  const str = String(raw).trim()
  if (str.length === 0) return null
  const n = Number(str.replaceAll(",", "."))

  return Number.isFinite(n) ? n : null
}

function parseOptionalInt(raw: unknown): number | null {
  const n = parseOptionalNumber(raw)

  return n !== null ? Math.trunc(n) : null
}

export const PIPELINE_MAX_ROW_DROP_RATIO = 0.2

export type PipelineRunStatus =
  | "running"
  | "swapped"
  | "aborted_drop"
  | "failed"

export interface PipelineRunResult {
  runId: string
  status: Exclude<PipelineRunStatus, "running">
  prevRowCount: number | null
  rowCount: number | null
  swapped: boolean
  errorText?: string
}

/**
 * Fail-closed row-count guard: returns true when `nextRowCount` drops by
 * strictly more than `maxDropRatio` (default 20%) relative to `prevRowCount`.
 */
export function isRowCountDropTooLarge(
  prevRowCount: number | null,
  nextRowCount: number,
  maxDropRatio: number = PIPELINE_MAX_ROW_DROP_RATIO
): boolean {
  if (prevRowCount === null || prevRowCount <= 0) return false

  return (prevRowCount - nextRowCount) / prevRowCount > maxDropRatio
}

/**
 * Records a pipeline execution in `cadastre.pipeline_run` (`running` ->
 * `swapped` | `aborted_drop` | `failed`). Aborts before `swap()` (and without
 * advancing `cadastre.dataset_snapshot`) when row count drops > 20%.
 * Invokes `onAlert` only on abort or failure.
 */
export async function executeFailClosedPipelineRun(
  geoSql: SqlExecutor,
  opts: {
    datasetKey: string
    sourceRegister: string
    datumStanja?: string | null
    maxDropRatio?: number
    stage: (runId: string) => Promise<{
      rowCount: number
      datumStanja?: string | null
    }>
    swap: (runId: string, rowCount: number) => Promise<void>
    onAlert?: (event: {
      runId: string
      datasetKey: string
      status: "aborted_drop" | "failed"
      prevRowCount: number | null
      rowCount: number | null
      errorText: string
    }) => void
  }
): Promise<PipelineRunResult> {
  const runId = randomUUID()
  const maxDropRatio = opts.maxDropRatio ?? PIPELINE_MAX_ROW_DROP_RATIO

  let prevRowCount: number | null = null
  try {
    const prevRows = await geoSql<{ row_count: number | string | null }>(
      `SELECT row_count FROM cadastre.dataset_snapshot WHERE dataset_key = $1 LIMIT 1`,
      [opts.datasetKey]
    )
    const rawPrev = prevRows[0]?.row_count
    if (rawPrev !== null && rawPrev !== undefined) {
      const parsed = Number(rawPrev)
      prevRowCount = Number.isFinite(parsed) ? Math.trunc(parsed) : null
    }
  } catch {
    prevRowCount = null
  }

  await geoSql(
    `INSERT INTO cadastre.pipeline_run (
       id, dataset_key, source_register, datum_stanja, started_at, prev_row_count, status
     ) VALUES ($1::uuid, $2, $3, $4::date, now(), $5, 'running')`,
    [
      runId,
      opts.datasetKey,
      opts.sourceRegister,
      opts.datumStanja ?? null,
      prevRowCount,
    ]
  )

  try {
    const staged = await opts.stage(runId)
    const nextRowCount = Math.trunc(staged.rowCount)
    const datumStanja = staged.datumStanja ?? opts.datumStanja ?? null

    if (isRowCountDropTooLarge(prevRowCount, nextRowCount, maxDropRatio)) {
      const dropPct =
        prevRowCount && prevRowCount > 0
          ? (((prevRowCount - nextRowCount) / prevRowCount) * 100).toFixed(1)
          : "0.0"
      const errorText = `aborted_drop: ${opts.datasetKey} row_count dropped ${dropPct}% (${String(prevRowCount)} -> ${String(nextRowCount)}, threshold ${String(Math.round(maxDropRatio * 100))}%)`

      await geoSql(
        `UPDATE cadastre.pipeline_run
         SET status = 'aborted_drop',
             finished_at = now(),
             datum_stanja = $2::date,
             row_count = $3,
             error_text = $4
         WHERE id = $1::uuid`,
        [runId, datumStanja, nextRowCount, errorText]
      )

      opts.onAlert?.({
        runId,
        datasetKey: opts.datasetKey,
        status: "aborted_drop",
        prevRowCount,
        rowCount: nextRowCount,
        errorText,
      })

      return {
        runId,
        status: "aborted_drop",
        prevRowCount,
        rowCount: nextRowCount,
        swapped: false,
        errorText,
      }
    }

    await opts.swap(runId, nextRowCount)

    await geoSql(
      `UPDATE cadastre.pipeline_run
       SET status = 'swapped',
           finished_at = now(),
           datum_stanja = $2::date,
           row_count = $3
       WHERE id = $1::uuid`,
      [runId, datumStanja, nextRowCount]
    )

    return {
      runId,
      status: "swapped",
      prevRowCount,
      rowCount: nextRowCount,
      swapped: true,
    }
  } catch (err) {
    const errorText = err instanceof Error ? err.message : String(err)
    await geoSql(
      `UPDATE cadastre.pipeline_run
       SET status = 'failed',
           finished_at = now(),
           error_text = $2
       WHERE id = $1::uuid`,
      [runId, errorText]
    )
    opts.onAlert?.({
      runId,
      datasetKey: opts.datasetKey,
      status: "failed",
      prevRowCount,
      rowCount: null,
      errorText,
    })

    return {
      runId,
      status: "failed",
      prevRowCount,
      rowCount: null,
      swapped: false,
      errorText,
    }
  }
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
/* S51.2.1 — eVRD + RNPD Ingest & Unified Protection Regime Backfill          */
/* -------------------------------------------------------------------------- */

export interface ProtectionRegimeInput {
  externalId: string
  source: "ZVKD" | "DRSV" | "ARSO" | "ZGS" | "MKGP"
  kind: string
  tier?: "spomenik" | "vplivno_obmocje" | string | null
  esdId?: string | null
  nameSl: string
  legalRef?: string | null
  severity: "info" | "caution" | "blocking"
  geomGeoJson: Record<string, unknown>
  asOf?: string
}

export function classifyEvrdTierAndSeverity(raw: {
  tier?: string | null
  kind?: string | null
  nameSl?: string | null
}): {
  tier: "spomenik" | "vplivno_obmocje"
  severity: "blocking" | "caution"
} {
  const text =
    `${raw.tier ?? ""} ${raw.kind ?? ""} ${raw.nameSl ?? ""}`.toLowerCase()
  if (
    text.includes("spomenik") ||
    text.includes("monument") ||
    text.includes("drzavnega pomena")
  ) {
    return { tier: "spomenik", severity: "blocking" }
  }

  return { tier: "vplivno_obmocje", severity: "caution" }
}

export async function ingestEvrdRnpdProtectionRegimes(opts: {
  geoSql: SqlExecutor
  records?: readonly ProtectionRegimeInput[]
  evrdUrl?: string
  backfillExisting?: boolean
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  backfilled: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  let records = [...(opts.records ?? [])]
  let offlineFallback = false

  if (records.length === 0) {
    const fetchImpl = opts.fetchFn ?? fetch
    const url = opts.evrdUrl ?? DEFAULT_EVRD_WFS_URL
    try {
      const res = await fetchImpl(url, {
        headers: { "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)" },
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        const json = (await res.json()) as {
          features?: {
            id?: string
            geometry?: Record<string, unknown>
            properties?: Record<string, unknown>
          }[]
        }
        records = (json.features ?? [])
          .filter((f) => f.geometry)
          .map((f, idx) => {
            const props = f.properties ?? {}
            const esdId = props.ESD
              ? String(props.ESD)
              : props.esd_id
                ? String(props.esd_id)
                : null
            const nameSl = String(
              props.IME ??
                props.name_sl ??
                props.SITE_NAME ??
                `EŠD ${esdId ?? idx + 1}`
            )
            const classified = classifyEvrdTierAndSeverity({
              tier: props.TIER ? String(props.TIER) : undefined,
              kind: props.ZVRST ? String(props.ZVRST) : undefined,
              nameSl,
            })

            return {
              externalId: String(f.id ?? esdId ?? `evrd-${idx + 1}`),
              source: "ZVKD",
              kind: "kulturna_dediscina",
              tier: classified.tier,
              esdId,
              nameSl,
              legalRef: props.AKTI
                ? String(props.AKTI)
                : "ZVKD-1 / eVRD (OPSI CC BY 4.0)",
              severity: classified.severity,
              geomGeoJson: f.geometry!,
              asOf,
            } satisfies ProtectionRegimeInput
          })
      } else {
        offlineFallback = true
      }
    } catch {
      offlineFallback = true
      opts.logger?.warn("eVRD/RNPD WFS unreachable, skipping remote fetch", {
        url,
      })
    }
  }

  let processed = 0
  for (const rec of records) {
    await opts.geoSql(
      `INSERT INTO cadastre.protection_regime (
         external_id, source, kind, tier, esd_id, name_sl, legal_ref, severity,
         geom, snapshot_id, as_of, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($9), 3794)),
         $10::uuid, $11::date, now()
       )
       ON CONFLICT (source, external_id) DO UPDATE SET
         kind = EXCLUDED.kind,
         tier = EXCLUDED.tier,
         esd_id = EXCLUDED.esd_id,
         name_sl = EXCLUDED.name_sl,
         legal_ref = EXCLUDED.legal_ref,
         severity = EXCLUDED.severity,
         geom = EXCLUDED.geom,
         snapshot_id = EXCLUDED.snapshot_id,
         as_of = EXCLUDED.as_of,
         updated_at = now()`,
      [
        rec.externalId,
        rec.source,
        rec.kind,
        rec.tier ?? null,
        rec.esdId ?? null,
        rec.nameSl,
        rec.legalRef ?? null,
        rec.severity,
        JSON.stringify(rec.geomGeoJson),
        snapshotId,
        rec.asOf ?? asOf,
      ]
    )
    processed += 1
  }

  let backfilled = 0
  if (opts.backfillExisting !== false) {
    const backfillRows = await opts.geoSql<{ count: number | string }>(
      `WITH inserted AS (
         INSERT INTO cadastre.protection_regime (
           external_id, source, kind, tier, esd_id, name_sl, legal_ref, severity,
           geom, snapshot_id, as_of, updated_at
         )
         SELECT
           'drsv-' || d.service_layer_key || '-' || d.parcel_eid,
           'DRSV',
           d.service_layer_key,
           COALESCE(d.hazard_class, 'obmocje'),
           NULL,
           COALESCE(d.label_sl, d.service_layer_key),
           'ZV-1 / DRSV',
           CASE WHEN COALESCE(d.hazard_class, '') ILIKE '%velika%' THEN 'blocking' ELSE 'caution' END,
           ST_Multi(d.geom),
           $1::uuid,
           $2::date,
           now()
         FROM cadastre.drsv_hazards_cache d
         WHERE d.geom IS NOT NULL
         ON CONFLICT (source, external_id) DO NOTHING
         RETURNING 1
       )
       SELECT COUNT(*)::int AS count FROM inserted`,
      [snapshotId, asOf]
    )
    backfilled = Number(backfillRows[0]?.count ?? 0)
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "evrd_rnpd",
    source: "MK eVRD / RNPD (OPSI CC BY 4.0)",
    asOf,
    cadenceDays: 30,
    rowCount: processed + backfilled,
    snapshotId,
  })

  return { processed, backfilled, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.2 — GURS KN DELI_STAVB + PROSTORI Monthly Ingest                    */
/* -------------------------------------------------------------------------- */

export interface DeliStavbRoomInput {
  prostorId: string
  roomType: string
  roomLabelSl: string
  areaM2?: number | null
  isAncillary?: boolean
  floorLabel?: string | null
}

export interface DeliStavbUnitInput {
  eid: string
  koId: number
  stavbaId: number
  delStavbeId: number
  stavbaEid?: string | null
  idZnak?: string | null
  partType: string
  floor?: number | null
  floorLabel?: string | null
  areaNetM2?: number | null
  areaUsableM2?: number | null
  roomsCount?: number | null
  hasElevator?: boolean | null
  yearBuilt?: number | null
  renovationRoofYear?: number | null
  renovationFacadeYear?: number | null
  renovationWindowsYear?: number | null
  renovationInstallationsYear?: number | null
  geomGeoJson?: Record<string, unknown> | null
  rooms?: readonly DeliStavbRoomInput[]
}

export function evaluateProstoriCompleteness(
  rooms: readonly DeliStavbRoomInput[] | undefined,
  officialNetM2: number | null | undefined
): {
  completeness: "complete" | "partial" | "none"
  hasLumpedAncillary: boolean
} {
  if (!rooms || rooms.length === 0) {
    return { completeness: "none", hasLumpedAncillary: false }
  }
  const withArea = rooms.filter(
    (r) => typeof r.areaM2 === "number" && r.areaM2 > 0
  )
  const hasLumpedAncillary = rooms.some(
    (r) =>
      Boolean(r.isAncillary) &&
      (r.roomLabelSl.toLowerCase().includes("klet") ||
        r.roomLabelSl.toLowerCase().includes("balkon") ||
        r.roomLabelSl.toLowerCase().includes("shramba"))
  )
  if (withArea.length === 0) {
    return { completeness: "none", hasLumpedAncillary }
  }
  if (withArea.length < rooms.length) {
    return { completeness: "partial", hasLumpedAncillary }
  }
  if (typeof officialNetM2 === "number" && officialNetM2 > 0) {
    const sumRooms = withArea.reduce((acc, r) => acc + (r.areaM2 ?? 0), 0)
    if (
      Math.abs(sumRooms - officialNetM2) > Math.max(3, officialNetM2 * 0.25)
    ) {
      return { completeness: "partial", hasLumpedAncillary }
    }
  }

  return { completeness: "complete", hasLumpedAncillary }
}

export async function ingestDeliStavbAndProstori(opts: {
  geoSql: SqlExecutor
  units?: readonly DeliStavbUnitInput[]
  koIds?: readonly number[]
  wfsBaseUrl?: string
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  unitsProcessed: number
  roomsProcessed: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  let units = [...(opts.units ?? [])]
  let offlineFallback = false

  if (units.length === 0) {
    const fetchImpl = opts.fetchFn ?? fetch
    const wfsBase = opts.wfsBaseUrl ?? DEFAULT_GURS_KN_WFS_URL
    const koFilter =
      opts.koIds && opts.koIds.length > 0
        ? `&CQL_FILTER=${encodeURIComponent(`KO_ID IN (${opts.koIds.join(",")})`)}`
        : ""
    const url =
      `${wfsBase}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=${encodeURIComponent("SI.GURS.KN:DELI_STAVB")}${koFilter}&count=500&outputFormat=application/json`

    try {
      const res = await fetchImpl(url, {
        headers: { "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)" },
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        const json = (await res.json()) as {
          features?: {
            geometry?: Record<string, unknown>
            properties?: Record<string, unknown>
          }[]
        }
        units = (json.features ?? [])
          .map((f) => {
            const p = f.properties ?? {}
            const koId = parseOptionalInt(p.KO_ID)
            const stavbaId = parseOptionalInt(p.ST_STAVBE)
            const delStavbeId = parseOptionalInt(p.ST_DELA_STAVBE)
            const eid = String(
              p.EID_DEL_STAVBE ??
                (koId && stavbaId && delStavbeId
                  ? `${koId}-${stavbaId}-${delStavbeId}`
                  : "")
            )
            if (!eid || !koId || !stavbaId || !delStavbeId) return null

            return {
              eid,
              koId,
              stavbaId,
              delStavbeId,
              stavbaEid: p.EID_STAVBA
                ? String(p.EID_STAVBA)
                : `${koId}-${stavbaId}`,
              idZnak: p.ID_ZNAK
                ? String(p.ID_ZNAK)
                : `${koId}-${stavbaId}-${delStavbeId}`,
              partType: String(p.VRSTA_DELA_STAVBE ?? "stanovanje"),
              floor: parseOptionalInt(p.ST_NADSTROPJA),
              floorLabel: p.NADSTROPJE ? String(p.NADSTROPJE) : null,
              areaNetM2: parseOptionalNumber(p.NETO_TLORISNA_POVRSINA),
              areaUsableM2: parseOptionalNumber(p.UPORABNA_POVRSINA),
              yearBuilt: parseOptionalInt(p.LETO_IZGRADNJE),
              geomGeoJson: f.geometry ?? null,
            } satisfies DeliStavbUnitInput
          })
          .filter((u): u is NonNullable<typeof u> => u !== null)
      } else {
        offlineFallback = true
      }
    } catch {
      offlineFallback = true
      opts.logger?.warn("GURS DELI_STAVB WFS unreachable", { url })
    }
  }

  let unitsProcessed = 0
  let roomsProcessed = 0

  for (const unit of units) {
    const { completeness, hasLumpedAncillary } = evaluateProstoriCompleteness(
      unit.rooms,
      unit.areaNetM2
    )
    const roomsCount = unit.roomsCount ?? unit.rooms?.length ?? null

    await opts.geoSql(
      `INSERT INTO cadastre.deli_stavb (
         eid, ko_id, stavba_id, del_stavbe_id, stavba_eid, id_znak, part_type,
         floor, floor_label, area_net_m2, area_usable_m2, rooms_count,
         has_elevator, year_built, renovation_roof_year, renovation_facade_year,
         renovation_windows_year, renovation_installations_year,
         prostori_completeness, has_lumped_ancillary, geom, snapshot_id, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17, $18,
         $19, $20,
         CASE WHEN $21::text IS NULL THEN NULL ELSE ST_SetSRID(ST_GeomFromGeoJSON($21), 3794) END,
         $22::uuid, now()
       )
       ON CONFLICT (eid) DO UPDATE SET
         stavba_eid = EXCLUDED.stavba_eid,
         id_znak = EXCLUDED.id_znak,
         part_type = EXCLUDED.part_type,
         floor = EXCLUDED.floor,
         floor_label = EXCLUDED.floor_label,
         area_net_m2 = EXCLUDED.area_net_m2,
         area_usable_m2 = EXCLUDED.area_usable_m2,
         rooms_count = EXCLUDED.rooms_count,
         has_elevator = EXCLUDED.has_elevator,
         year_built = EXCLUDED.year_built,
         renovation_roof_year = EXCLUDED.renovation_roof_year,
         renovation_facade_year = EXCLUDED.renovation_facade_year,
         renovation_windows_year = EXCLUDED.renovation_windows_year,
         renovation_installations_year = EXCLUDED.renovation_installations_year,
         prostori_completeness = EXCLUDED.prostori_completeness,
         has_lumped_ancillary = EXCLUDED.has_lumped_ancillary,
         geom = COALESCE(EXCLUDED.geom, cadastre.deli_stavb.geom),
         snapshot_id = EXCLUDED.snapshot_id,
         updated_at = now()`,
      [
        unit.eid,
        unit.koId,
        unit.stavbaId,
        unit.delStavbeId,
        unit.stavbaEid ?? null,
        unit.idZnak ?? null,
        unit.partType,
        unit.floor ?? null,
        unit.floorLabel ?? null,
        unit.areaNetM2 ?? null,
        unit.areaUsableM2 ?? null,
        roomsCount,
        unit.hasElevator ?? null,
        unit.yearBuilt ?? null,
        unit.renovationRoofYear ?? null,
        unit.renovationFacadeYear ?? null,
        unit.renovationWindowsYear ?? null,
        unit.renovationInstallationsYear ?? null,
        completeness,
        hasLumpedAncillary,
        unit.geomGeoJson ? JSON.stringify(unit.geomGeoJson) : null,
        snapshotId,
      ]
    )
    unitsProcessed += 1

    for (const room of unit.rooms ?? []) {
      await opts.geoSql(
        `INSERT INTO cadastre.prostori (
           del_stavbe_eid, prostor_id, room_type, room_label_sl,
           area_m2, is_ancillary, floor_label, snapshot_id, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid, now())
         ON CONFLICT (del_stavbe_eid, prostor_id) DO UPDATE SET
           room_type = EXCLUDED.room_type,
           room_label_sl = EXCLUDED.room_label_sl,
           area_m2 = EXCLUDED.area_m2,
           is_ancillary = EXCLUDED.is_ancillary,
           floor_label = EXCLUDED.floor_label,
           snapshot_id = EXCLUDED.snapshot_id,
           updated_at = now()`,
        [
          unit.eid,
          room.prostorId,
          room.roomType,
          room.roomLabelSl,
          room.areaM2 ?? null,
          Boolean(room.isAncillary),
          room.floorLabel ?? unit.floorLabel ?? null,
          snapshotId,
        ]
      )
      roomsProcessed += 1
    }
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "deli_stavb",
    source: "GURS KN DELI_STAVB (GURS — Splošni pogoji)",
    asOf,
    cadenceDays: 30,
    rowCount: unitsProcessed,
    snapshotId,
  })
  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "prostori",
    source: "GURS KN PROSTORI (GURS — Splošni pogoji)",
    asOf,
    cadenceDays: 30,
    rowCount: roomsProcessed,
    snapshotId,
  })

  return { unitsProcessed, roomsProcessed, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.3 — GURS ETN Sales & Rentals Quarterly Ingest                       */
/* -------------------------------------------------------------------------- */

export interface EtnTransactionInput {
  externalTxId: string
  txKind: "sale" | "rental"
  isMarket: boolean
  isSingleUnit: boolean
  isNonRelatedParty: boolean
  propertyType: string
  buildingType?: string | null
  statisticalDistrict?: string | null
  koId?: number | null
  yearBuilt?: number | null
  areaNetM2?: number | null
  areaUsableM2?: number | null
  amountEur: number
  hasBundledAncillary?: boolean
  ancillaryPriceEur?: number | null
  contractDate: string
  d96X: number
  d96Y: number
}

export const ETN_BATCH_SIZE = 1000

export function parseSlovenianNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  let str = String(raw).trim().replaceAll(/\s+/g, "")
  if (str.length === 0) return null
  const hasComma = str.includes(",")
  const hasDot = str.includes(".")
  if (hasComma && hasDot) {
    // Slovenian format: 1.234,56 vs US format: 1,234.56
    str =
      str.lastIndexOf(",") > str.lastIndexOf(".")
        ? str.replaceAll(".", "").replace(",", ".")
        : str.replaceAll(",", "")
  } else if (hasComma) {
    str = str.replace(",", ".")
  }
  const n = Number(str)

  return Number.isFinite(n) ? n : null
}

export function normalizeEtnDate(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`
  }
  const slMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed)
  if (slMatch) {
    const dd = slMatch[1]!.padStart(2, "0")
    const mm = slMatch[2]!.padStart(2, "0")

    return `${slMatch[3]}-${mm}-${dd}`
  }

  return null
}

export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ""
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim())
      cur = ""
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())

  return out
}

export function parseGursEtnCsv(
  csvText: string,
  txKind: "sale" | "rental"
): EtnTransactionInput[] {
  const normalizedText = csvText.replace(/^\u{FEFF}/u, "")
  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = splitCsvLine(lines[0]!, sep).map((h) =>
    h.replaceAll(/^"|"$/g, "").trim().toLowerCase()
  )
  const idx = (names: readonly string[]) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))

  const iId = idx(["id_posla", "external_tx_id", "tx_id"])
  const iMarket = idx([
    "trznost_posla",
    "trzna_vrednost",
    "is_market",
    "trznost",
  ])
  const iSingle = idx(["en_del", "is_single_unit", "stevilo_delov"])
  const iRelated = idx(["nepovezani", "is_non_related_party", "povezane_osebe"])
  const iPropType = idx([
    "vrsta_dela_stavbe",
    "vrsta_nepremicnine",
    "property_type",
    "vrsta_posla",
  ])
  const iBldType = idx(["vrsta_stavbe", "building_type"])
  const iDistrict = idx([
    "ime_obcine",
    "obcina",
    "statisticna_cetrt",
    "statistical_district",
  ])
  const iKo = idx(["sifra_ko", "ko_id"])
  const iYear = idx(["leto_izgradnje_stavbe", "leto_izgradnje", "year_built"])
  const iNet = idx([
    "prodana_povrsina",
    "povrsina_dela_stavbe",
    "neto_povrsina",
    "area_net_m2",
  ])
  const iUsable = idx(["uporabna_povrsina", "area_usable_m2"])
  const iAmount = idx([
    "pogodbena_cena_odskodnina",
    "pogodbena_cena",
    "price_eur",
    "najemnina",
    "rent_eur_month",
  ])
  const iAncillary = idx(["pridruzeni_deli", "has_bundled_ancillary"])
  const iAncPrice = idx(["cena_pridruzenih", "ancillary_price_eur"])
  const iDate = idx([
    "datum_sklenitve_pogodbe",
    "datum_sklenitve",
    "contract_date",
  ])
  const iX = idx(["e_centroid", "centroid_x", "d96_x", "e_d96", "x_d96"])
  const iY = idx(["n_centroid", "centroid_y", "d96_y", "n_d96", "y_d96"])

  const out: EtnTransactionInput[] = []
  for (let r = 1; r < lines.length; r += 1) {
    const cols = splitCsvLine(lines[r]!, sep)
    const externalTxId = cols[iId === -1 ? 0 : iId] ?? ""
    const amountEur =
      iAmount !== -1 ? parseSlovenianNumber(cols[iAmount]) : null
    const contractDateRaw = iDate !== -1 ? (cols[iDate] ?? "") : ""
    const contractDate = normalizeEtnDate(contractDateRaw)
    const d96X = iX !== -1 ? parseSlovenianNumber(cols[iX]) : null
    const d96Y = iY !== -1 ? parseSlovenianNumber(cols[iY]) : null
    if (
      !externalTxId ||
      amountEur === null ||
      amountEur <= 0 ||
      !contractDate ||
      d96X === null ||
      d96Y === null
    ) {
      continue
    }

    const rawMarket = (cols[iMarket] ?? "1").toLowerCase()
    const isMarket =
      iMarket === -1 ||
      rawMarket === "1" ||
      rawMarket === "true" ||
      rawMarket === "da"
    const rawSingle = cols[iSingle] ?? "1"
    const isSingleUnit =
      iSingle === -1 ||
      rawSingle === "1" ||
      rawSingle.toLowerCase() === "true" ||
      rawSingle.toLowerCase() === "da"
    const rawRelated = (cols[iRelated] ?? "true").toLowerCase()
    const isNonRelatedParty =
      iRelated === -1 ||
      (rawRelated !== "false" &&
        rawRelated !== "0" &&
        rawRelated !== "povezana")

    const areaNetM2 = iNet !== -1 ? parseSlovenianNumber(cols[iNet]) : null
    const areaUsableM2 =
      iUsable !== -1 ? parseSlovenianNumber(cols[iUsable]) : null
    const ancillaryPriceEur =
      iAncPrice !== -1 ? parseSlovenianNumber(cols[iAncPrice]) : null

    out.push({
      externalTxId,
      txKind,
      isMarket,
      isSingleUnit,
      isNonRelatedParty,
      propertyType: (iPropType !== -1 ? cols[iPropType] : "") || "stanovanje",
      buildingType: iBldType !== -1 ? cols[iBldType] || null : null,
      statisticalDistrict: iDistrict !== -1 ? cols[iDistrict] || null : null,
      koId: iKo !== -1 ? parseOptionalInt(cols[iKo]) : null,
      yearBuilt: iYear !== -1 ? parseOptionalInt(cols[iYear]) : null,
      areaNetM2,
      areaUsableM2,
      amountEur,
      hasBundledAncillary:
        iAncillary !== -1 &&
        ["1", "true", "da"].includes((cols[iAncillary] ?? "").toLowerCase()),
      ancillaryPriceEur,
      contractDate,
      d96X,
      d96Y,
    })
  }

  return out
}

export function classifyGursEtnCsvKind(
  filename: string
): "posli" | "delistavb" | "zemljisca" | "flat" {
  const upper = filename.toUpperCase()
  if (upper.includes("_POSLI_")) return "posli"
  if (upper.includes("_DELISTAVB_")) return "delistavb"
  if (upper.includes("_ZEMLJISCA_")) return "zemljisca"

  return "flat"
}

/**
 * Joins official multi-CSV GURS ETN KNP exports (`*_POSLI_*.csv` +
 * `*_DELISTAVB_*.csv` + `*_ZEMLJISCA_*.csv`) on `ID_POSLA`.
 * Marks `isSingleUnit = true` only when exactly 1 unit row matches the deal.
 */
export function parseGursEtnKnpBundle(opts: {
  posliCsvText: string
  delistavbCsvText?: string
  zemljiscaCsvText?: string
  txKind?: "sale" | "rental"
}): EtnTransactionInput[] {
  const txKind = opts.txKind ?? "sale"
  const toRows = (text?: string) => {
    if (!text) return null
    const lines = text
      .replace(/^\u{FEFF}/u, "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length < 2) return null
    const sep = lines[0]!.includes(";") ? ";" : ","
    const headers = splitCsvLine(lines[0]!, sep).map((h) =>
      h.replaceAll(/^"|"$/g, "").trim().toLowerCase()
    )
    const idx = (names: readonly string[]) =>
      headers.findIndex((h) => names.some((n) => h === n || h.includes(n)))

    return { sep, lines, idx }
  }

  const posli = toRows(opts.posliCsvText)
  if (!posli) return []

  const pId = posli.idx(["id_posla", "external_tx_id"])
  const pMarket = posli.idx(["trznost_posla", "trzna_vrednost", "trznost"])
  const pRelated = posli.idx(["nepovezani", "povezane_osebe"])
  const pAmount = posli.idx([
    "pogodbena_cena_odskodnina",
    "pogodbena_cena",
    "najemnina",
  ])
  const pDate = posli.idx(["datum_sklenitve_pogodbe", "datum_sklenitve"])
  const pAncillary = posli.idx(["pridruzeni_deli", "has_bundled_ancillary"])
  const pAncPrice = posli.idx(["cena_pridruzenih", "ancillary_price_eur"])

  const deals = new Map<
    string,
    {
      amountEur: number
      contractDate: string
      isMarket: boolean
      isNonRelatedParty: boolean
      hasBundledAncillary: boolean
      ancillaryPriceEur: number | null
    }
  >()

  for (let r = 1; r < posli.lines.length; r += 1) {
    const cols = splitCsvLine(posli.lines[r]!, posli.sep)
    const id = cols[pId === -1 ? 0 : pId] ?? ""
    const amountEur =
      pAmount !== -1 ? parseSlovenianNumber(cols[pAmount]) : null
    const contractDate =
      pDate !== -1 ? normalizeEtnDate(cols[pDate] ?? "") : null
    if (!id || amountEur === null || amountEur <= 0 || !contractDate) {
      continue
    }
    const rawMarket = (
      pMarket !== -1 ? (cols[pMarket] ?? "1") : "1"
    ).toLowerCase()
    const rawRelated = (
      pRelated !== -1 ? (cols[pRelated] ?? "true") : "true"
    ).toLowerCase()
    deals.set(id, {
      amountEur,
      contractDate,
      isMarket:
        pMarket === -1 ||
        rawMarket === "1" ||
        rawMarket === "true" ||
        rawMarket === "da",
      isNonRelatedParty:
        pRelated === -1 ||
        (rawRelated !== "false" &&
          rawRelated !== "0" &&
          rawRelated !== "povezana"),
      hasBundledAncillary:
        pAncillary !== -1 &&
        ["1", "true", "da"].includes((cols[pAncillary] ?? "").toLowerCase()),
      ancillaryPriceEur:
        pAncPrice !== -1 ? parseSlovenianNumber(cols[pAncPrice]) : null,
    })
  }

  interface UnitHit {
    count: number
    propertyType: string
    buildingType: string | null
    statisticalDistrict: string | null
    koId: number | null
    yearBuilt: number | null
    areaNetM2: number | null
    areaUsableM2: number | null
    d96X: number | null
    d96Y: number | null
  }
  const units = new Map<string, UnitHit>()

  const ingestUnits = (text: string | undefined, defaultType: string) => {
    const table = toRows(text)
    if (!table) return
    const uId = table.idx(["id_posla", "external_tx_id"])
    const uType = table.idx([
      "vrsta_dela_stavbe",
      "vrsta_zemljisca",
      "vrsta_nepremicnine",
      "property_type",
    ])
    const uBld = table.idx(["vrsta_stavbe", "building_type"])
    const uMuni = table.idx(["ime_obcine", "obcina", "statisticna_cetrt"])
    const uKo = table.idx(["sifra_ko", "ko_id"])
    const uYear = table.idx(["leto_izgradnje_stavbe", "leto_izgradnje"])
    const uNet = table.idx([
      "prodana_povrsina",
      "povrsina_dela_stavbe",
      "povrsina_parcele",
      "neto_povrsina",
    ])
    const uUsable = table.idx(["uporabna_povrsina"])
    const uX = table.idx([
      "e_centroid",
      "centroid_x",
      "d96_x",
      "e_d96",
      "x_d96",
    ])
    const uY = table.idx([
      "n_centroid",
      "centroid_y",
      "d96_y",
      "n_d96",
      "y_d96",
    ])

    for (let r = 1; r < table.lines.length; r += 1) {
      const cols = splitCsvLine(table.lines[r]!, table.sep)
      const id = cols[uId === -1 ? 0 : uId] ?? ""
      if (!id || !deals.has(id)) continue
      const existing = units.get(id)
      if (existing) {
        existing.count += 1
        continue
      }
      units.set(id, {
        count: 1,
        propertyType: (uType !== -1 ? cols[uType] : "") || defaultType,
        buildingType: uBld !== -1 ? cols[uBld] || null : null,
        statisticalDistrict: uMuni !== -1 ? cols[uMuni] || null : null,
        koId: uKo !== -1 ? parseOptionalInt(cols[uKo]) : null,
        yearBuilt: uYear !== -1 ? parseOptionalInt(cols[uYear]) : null,
        areaNetM2: uNet !== -1 ? parseSlovenianNumber(cols[uNet]) : null,
        areaUsableM2:
          uUsable !== -1 ? parseSlovenianNumber(cols[uUsable]) : null,
        d96X: uX !== -1 ? parseSlovenianNumber(cols[uX]) : null,
        d96Y: uY !== -1 ? parseSlovenianNumber(cols[uY]) : null,
      })
    }
  }

  ingestUnits(opts.delistavbCsvText, "stanovanje")
  ingestUnits(opts.zemljiscaCsvText, "zemljisce")

  const out: EtnTransactionInput[] = []
  for (const [id, deal] of deals) {
    const unit = units.get(id)
    if (!unit || unit.d96X === null || unit.d96Y === null) continue
    out.push({
      externalTxId: id,
      txKind,
      isMarket: deal.isMarket,
      isSingleUnit: unit.count === 1,
      isNonRelatedParty: deal.isNonRelatedParty,
      propertyType: unit.propertyType,
      buildingType: unit.buildingType,
      statisticalDistrict: unit.statisticalDistrict,
      koId: unit.koId,
      yearBuilt: unit.yearBuilt,
      areaNetM2: unit.areaNetM2,
      areaUsableM2: unit.areaUsableM2,
      amountEur: deal.amountEur,
      hasBundledAncillary: deal.hasBundledAncillary,
      ancillaryPriceEur: deal.ancillaryPriceEur,
      contractDate: deal.contractDate,
      d96X: unit.d96X,
      d96Y: unit.d96Y,
    })
  }

  return out
}

function buildEtnSalesBatchInsert(
  batch: readonly { tx: EtnTransactionInput; unitPrice: number }[],
  snapshotId: string
): { text: string; params: unknown[] } {
  const placeholders: string[] = []
  const params: unknown[] = []
  for (const [i, item] of batch.entries()) {
    const { tx, unitPrice } = item
    const b = i * 16
    placeholders.push(
      `($${b + 1}, true, true, true, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}, $${b + 13}::date, ST_SetSRID(ST_MakePoint($${b + 14}, $${b + 15}), 3794), $${b + 16}::uuid, now())`
    )
    params.push(
      tx.externalTxId,
      tx.propertyType,
      tx.buildingType ?? null,
      tx.statisticalDistrict ?? null,
      tx.koId ?? null,
      tx.yearBuilt ?? null,
      tx.areaNetM2 ?? null,
      tx.areaUsableM2 ?? null,
      tx.amountEur,
      unitPrice,
      Boolean(tx.hasBundledAncillary),
      tx.ancillaryPriceEur ?? null,
      tx.contractDate,
      tx.d96X,
      tx.d96Y,
      snapshotId
    )
  }

  return {
    text: `INSERT INTO cadastre.etn_sales (
       external_tx_id, is_market, is_single_unit, is_non_related_party,
       property_type, building_type, statistical_district, ko_id, year_built,
       area_net_m2, area_usable_m2, price_eur, price_eur_m2,
       has_bundled_ancillary, ancillary_price_eur, contract_date, geom,
       snapshot_id, updated_at
     ) VALUES ${placeholders.join(",\n")}
     ON CONFLICT (external_tx_id) DO UPDATE SET
       property_type = EXCLUDED.property_type,
       building_type = EXCLUDED.building_type,
       statistical_district = EXCLUDED.statistical_district,
       ko_id = EXCLUDED.ko_id,
       area_net_m2 = EXCLUDED.area_net_m2,
       area_usable_m2 = EXCLUDED.area_usable_m2,
       price_eur = EXCLUDED.price_eur,
       price_eur_m2 = EXCLUDED.price_eur_m2,
       contract_date = EXCLUDED.contract_date,
       geom = EXCLUDED.geom,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    params,
  }
}

function buildEtnRentalsBatchInsert(
  batch: readonly { tx: EtnTransactionInput; unitPrice: number | null }[],
  snapshotId: string
): { text: string; params: unknown[] } {
  const placeholders: string[] = []
  const params: unknown[] = []
  for (const [i, item] of batch.entries()) {
    const { tx, unitPrice } = item
    const b = i * 15
    placeholders.push(
      `($${b + 1}, true, true, true, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}::date, ST_SetSRID(ST_MakePoint($${b + 13}, $${b + 14}), 3794), $${b + 15}::uuid, now())`
    )
    params.push(
      tx.externalTxId,
      tx.propertyType,
      tx.buildingType ?? null,
      tx.statisticalDistrict ?? null,
      tx.koId ?? null,
      tx.yearBuilt ?? null,
      tx.areaNetM2 ?? null,
      tx.areaUsableM2 ?? null,
      tx.amountEur,
      unitPrice,
      Boolean(tx.hasBundledAncillary),
      tx.contractDate,
      tx.d96X,
      tx.d96Y,
      snapshotId
    )
  }

  return {
    text: `INSERT INTO cadastre.etn_rentals (
       external_tx_id, is_market, is_single_unit, is_non_related_party,
       property_type, building_type, statistical_district, ko_id, year_built,
       area_net_m2, area_usable_m2, rent_eur_month, rent_eur_m2_month,
       has_bundled_ancillary, contract_date, geom, snapshot_id, updated_at
     ) VALUES ${placeholders.join(",\n")}
     ON CONFLICT (external_tx_id) DO UPDATE SET
       property_type = EXCLUDED.property_type,
       building_type = EXCLUDED.building_type,
       statistical_district = EXCLUDED.statistical_district,
       ko_id = EXCLUDED.ko_id,
       rent_eur_month = EXCLUDED.rent_eur_month,
       rent_eur_m2_month = EXCLUDED.rent_eur_m2_month,
       contract_date = EXCLUDED.contract_date,
       geom = EXCLUDED.geom,
       snapshot_id = EXCLUDED.snapshot_id,
       updated_at = now()`,
    params,
  }
}

export async function ingestGursEtnTransactions(opts: {
  geoSql: SqlExecutor
  opsSql?: SqlExecutor
  records?: readonly EtnTransactionInput[]
  salesCsvText?: string
  rentalsCsvText?: string
  salesUrl?: string
  rentalsUrl?: string
  maxAgeMonths?: number
  batchSize?: number
  asOf?: string
  snapshotId?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  salesProcessed: number
  rentalsProcessed: number
  filteredOut: number
  offlineFallback: boolean
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const maxAgeMonths = opts.maxAgeMonths ?? 36
  const batchSize = Math.max(
    1,
    Math.min(2000, opts.batchSize ?? ETN_BATCH_SIZE)
  )
  const cutoffDate = new Date()
  cutoffDate.setMonth(cutoffDate.getMonth() - maxAgeMonths)
  const cutoffIso = cutoffDate.toISOString().slice(0, 10)

  const records: EtnTransactionInput[] = [...(opts.records ?? [])]
  let offlineFallback = false

  if (opts.salesCsvText) {
    records.push(...parseGursEtnCsv(opts.salesCsvText, "sale"))
  }
  if (opts.rentalsCsvText) {
    records.push(...parseGursEtnCsv(opts.rentalsCsvText, "rental"))
  }

  const effectiveSalesUrl = opts.salesUrl ?? process.env.GURS_ETN_ZIP_URL
  if (records.length === 0 && (effectiveSalesUrl || opts.rentalsUrl)) {
    const fetchImpl = opts.fetchFn ?? fetch
    for (const [url, kind] of [
      [effectiveSalesUrl, "sale"],
      [opts.rentalsUrl, "rental"],
    ] as const) {
      if (!url) continue
      try {
        const res = await fetchImpl(url, {
          headers: {
            "user-agent": "geopodatki.si/1.1 (+https://geopodatki.si)",
          },
          signal: AbortSignal.timeout(30_000),
        })
        if (res.ok) {
          records.push(...parseGursEtnCsv(await res.text(), kind))
        } else {
          offlineFallback = true
        }
      } catch {
        offlineFallback = true
        opts.logger?.warn("GURS ETN feed unreachable", { url, kind })
      }
    }
  }

  const validSales: { tx: EtnTransactionInput; unitPrice: number }[] = []
  const validRentals: { tx: EtnTransactionInput; unitPrice: number | null }[] =
    []
  let filteredOut = 0

  for (const tx of records) {
    if (
      !tx.isMarket ||
      !tx.isSingleUnit ||
      !tx.isNonRelatedParty ||
      tx.contractDate < cutoffIso ||
      tx.amountEur <= 0
    ) {
      filteredOut += 1
      continue
    }

    const areaForUnitPrice = tx.areaUsableM2 ?? tx.areaNetM2
    const netAmount =
      tx.hasBundledAncillary && tx.ancillaryPriceEur
        ? Math.max(1, tx.amountEur - tx.ancillaryPriceEur)
        : tx.amountEur
    const unitPrice =
      areaForUnitPrice && areaForUnitPrice > 0
        ? round2(netAmount / areaForUnitPrice)
        : null

    if (tx.txKind === "sale") {
      if (unitPrice === null || !Number.isFinite(unitPrice) || unitPrice <= 0) {
        filteredOut += 1
        continue
      }
      validSales.push({ tx, unitPrice })
    } else {
      if (
        unitPrice !== null &&
        (!Number.isFinite(unitPrice) || unitPrice <= 0)
      ) {
        filteredOut += 1
        continue
      }
      validRentals.push({ tx, unitPrice })
    }
  }

  let salesProcessed = 0
  for (let i = 0; i < validSales.length; i += batchSize) {
    const batch = validSales.slice(i, i + batchSize)
    const stmt = buildEtnSalesBatchInsert(batch, snapshotId)
    await opts.geoSql(stmt.text, stmt.params)
    salesProcessed += batch.length
  }

  let rentalsProcessed = 0
  for (let i = 0; i < validRentals.length; i += batchSize) {
    const batch = validRentals.slice(i, i + batchSize)
    const stmt = buildEtnRentalsBatchInsert(batch, snapshotId)
    await opts.geoSql(stmt.text, stmt.params)
    rentalsProcessed += batch.length
  }

  const salesCountRows = await opts.geoSql<{ cnt: number }>(
    `SELECT count(*)::int AS cnt FROM cadastre.etn_sales`
  )
  const rentalsCountRows = await opts.geoSql<{ cnt: number }>(
    `SELECT count(*)::int AS cnt FROM cadastre.etn_rentals`
  )
  const actualSalesCount = Number(salesCountRows[0]?.cnt ?? salesProcessed)
  const actualRentalsCount = Number(
    rentalsCountRows[0]?.cnt ?? rentalsProcessed
  )

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "etn_sales",
    source: "GURS ETN Prodaja (GURS — Splošni pogoji)",
    asOf,
    cadenceDays: 90,
    rowCount: actualSalesCount,
    snapshotId,
  })
  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "etn_rentals",
    source: "GURS ETN Najem (GURS — Splošni pogoji)",
    asOf,
    cadenceDays: 90,
    rowCount: actualRentalsCount,
    snapshotId,
  })

  if (opts.opsSql) {
    await opts.opsSql(
      `INSERT INTO core.cron_state (name, next_run_at, last_run_at)
       VALUES ('s51.etn_transactions_ingest', now() + interval '90 days', now())
       ON CONFLICT (name) DO UPDATE SET
         next_run_at = EXCLUDED.next_run_at,
         last_run_at = EXCLUDED.last_run_at`
    )
  }

  return { salesProcessed, rentalsProcessed, filteredOut, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S51.2.4 — GURS DMR Urban Terrain Precomputation                            */
/* -------------------------------------------------------------------------- */

export interface UrbanDmrSampleInput {
  parcelEid: string
  buildingEid?: string | null
  elevationM: number
  slopeDeg: number
  aspectDeg: number
  aspectLabel?: string | null
}

export function aspectDegToLabel(aspectDeg: number): string {
  const dirs = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"] as const
  const norm = ((aspectDeg % 360) + 360) % 360

  return dirs[Math.round(norm / 45) % 8] ?? "S"
}

export async function precomputeGursDmrUrbanTerrain(opts: {
  geoSql: SqlExecutor
  samples?: readonly UrbanDmrSampleInput[]
  municipalityCodes?: readonly string[]
  asOf?: string
  snapshotId?: string
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  urbanMunicipalities: number
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const samples = opts.samples ?? []
  let processed = 0

  for (const s of samples) {
    const aspectLabel = s.aspectLabel ?? aspectDegToLabel(s.aspectDeg)
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_terrain (
         parcel_eid, building_eid, elev_m, elevation_m, slope_deg,
         aspect, aspect_deg, source, snapshot_id, as_of, updated_at
       ) VALUES (
         $1, $2, $3, $3, $4,
         $5, $6, 'GURS_DMR', $7::uuid, $8::date, now()
       )
       ON CONFLICT (parcel_eid) DO UPDATE SET
         building_eid = COALESCE(EXCLUDED.building_eid, cadastre.parcel_terrain.building_eid),
         elev_m = EXCLUDED.elev_m,
         elevation_m = EXCLUDED.elevation_m,
         slope_deg = EXCLUDED.slope_deg,
         aspect = EXCLUDED.aspect,
         aspect_deg = EXCLUDED.aspect_deg,
         source = EXCLUDED.source,
         snapshot_id = EXCLUDED.snapshot_id,
         as_of = EXCLUDED.as_of,
         updated_at = now()`,
      [
        s.parcelEid,
        s.buildingEid ?? null,
        round2(s.elevationM),
        round2(s.slopeDeg),
        aspectLabel,
        round2(s.aspectDeg),
        snapshotId,
        asOf,
      ]
    )
    processed += 1
  }

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "gurs_dmr",
    source: "GURS DMR1 (GURS — Splošni pogoji)",
    asOf,
    cadenceDays: 180,
    rowCount: processed,
    snapshotId,
  })

  const muniCount =
    opts.municipalityCodes?.length ?? URBAN_MUNICIPALITY_CODES.size

  return { processed, urbanMunicipalities: muniCount }
}

/* -------------------------------------------------------------------------- */
/* S51.2.5 — MOL + 12 Urban OPN EUP Geometry Hash Guard                       */
/* -------------------------------------------------------------------------- */

export interface OpnEupZoneHashRow {
  id: string
  municipality_code: string
  eup_code: string
  nrp_code: string
  geom_wkb_hex: string
  geom_sha256: string | null
}

export function computeGeometrySha256(geomSerialized: string): string {
  return createHash("sha256").update(geomSerialized.trim()).digest("hex")
}

export async function guardOpnEupGeometryHashes(opts: {
  geoSql: SqlExecutor
  municipalityCodes?: readonly string[]
  asOf?: string
  snapshotId?: string
  logger?: WorkerLoggerLike
}): Promise<{
  checked: number
  needsReviewCount: number
  driftedZones: { municipalityCode: string; eupCode: string; nrpCode: string }[]
}> {
  const snapshotId = opts.snapshotId ?? randomUUID()
  const asOf = opts.asOf ?? todayIsoDate()
  const targetMunis =
    opts.municipalityCodes && opts.municipalityCodes.length > 0
      ? [...opts.municipalityCodes]
      : [...URBAN_MUNICIPALITY_CODES]

  const rows = await opts.geoSql<OpnEupZoneHashRow>(
    `SELECT
       id::text AS id,
       municipality_code,
       eup_code,
       nrp_code,
       encode(ST_AsEWKB(ST_Normalize(geom)), 'hex') AS geom_wkb_hex,
       geom_sha256
     FROM cadastre.opn_eup_zones
     WHERE municipality_code = ANY($1::text[])`,
    [targetMunis]
  )

  const driftedZones: {
    municipalityCode: string
    eupCode: string
    nrpCode: string
  }[] = []

  for (const row of rows) {
    const newHash = computeGeometrySha256(row.geom_wkb_hex)
    const drifted = Boolean(row.geom_sha256 && row.geom_sha256 !== newHash)
    const nextStatus = drifted ? "needs_review" : "verified"

    if (drifted) {
      driftedZones.push({
        municipalityCode: row.municipality_code,
        eupCode: row.eup_code,
        nrpCode: row.nrp_code,
      })
      opts.logger?.warn("OPN EUP geometry drift detected", {
        municipalityCode: row.municipality_code,
        eupCode: row.eup_code,
        nrpCode: row.nrp_code,
      })
    }

    await opts.geoSql(
      `UPDATE cadastre.opn_eup_zones
       SET geom_sha256 = $2,
           status = $3,
           last_hash_checked_at = now()
       WHERE id = $1::uuid`,
      [row.id, newHash, nextStatus]
    )
  }

  // D14: every opn_eup ingest / snapshot refresh invalidates the computed
  // Deep-OPN cache (`opn.parcel_eligibility` is a cache, not a fact), so the
  // Map / /analiza / checkout / export-pdf surfaces recompute against the new
  // polygons instead of reading the stale 24h rows.
  await opts.geoSql(`DELETE FROM opn.parcel_eligibility`)

  const totalRes = await opts.geoSql<{ cnt: number }>(
    `SELECT count(*)::int AS cnt FROM cadastre.opn_eup_zones`
  )
  const totalZoneCount = Number(totalRes[0]?.cnt ?? rows.length)

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "opn_eup",
    source: "MOL + OPN EUP (celotna tabela)",
    asOf,
    cadenceDays: 30,
    rowCount: totalZoneCount,
    snapshotId,
  })

  await upsertDatasetSnapshot(opts.geoSql, {
    datasetKey: "opn_eup_urban_12",
    source: "12 Mestnih občin OPN EUP (hash guard)",
    asOf,
    cadenceDays: 30,
    rowCount: rows.length,
    snapshotId,
  })

  return {
    checked: rows.length,
    needsReviewCount: driftedZones.length,
    driftedZones,
  }
}
