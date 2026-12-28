import {
  PROVENANCE_MISSING,
  buildDatasetProvenanceEntry,
  type DatasetKey,
  type DatasetProvenanceMap,
} from "@itservant/mod-cadastre"

import { formatDateSI } from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"

export interface RegisterSnapshotRow {
  dataset_key: string
  source: string
  as_of: string | null
  cadence_days: number
}

export interface PipelineRunProvenanceRow {
  id: string
  dataset_key: string
  source_register: string
  datum_stanja: string | null
  finished_at: string | null
  started_at: string
  status: string
}

const PIPELINE_KEY_TO_DATASET_KEY: Record<
  string,
  { key: DatasetKey; cadenceDays: number; fallbackSource: string }
> = {
  GURS_KN_PARCELE: {
    key: "GURS_KN_PARCELE",
    cadenceDays: 30,
    fallbackSource: "GURS KN",
  },
  parcele: {
    key: "GURS_KN_PARCELE",
    cadenceDays: 30,
    fallbackSource: "GURS KN — parcele",
  },
  kn_parcele: {
    key: "GURS_KN_PARCELE",
    cadenceDays: 30,
    fallbackSource: "GURS KN — parcele",
  },
  GURS_KN_STAVBE: {
    key: "GURS_KN_STAVBE",
    cadenceDays: 30,
    fallbackSource: "GURS KN — stavbe",
  },
  stavbe: {
    key: "GURS_KN_STAVBE",
    cadenceDays: 30,
    fallbackSource: "GURS KN — stavbe",
  },
  kn_stavbe: {
    key: "GURS_KN_STAVBE",
    cadenceDays: 30,
    fallbackSource: "GURS KN — stavbe",
  },
  deli_stavb: {
    key: "GURS_KN_DELI_STAVB",
    cadenceDays: 30,
    fallbackSource: "GURS KN — deli stavb",
  },
  prostori: {
    key: "GURS_KN_PROSTORI",
    cadenceDays: 30,
    fallbackSource: "GURS KN — prostori",
  },
  KN_155_OMEJITVE: {
    key: "GURS_KN_155" as DatasetKey,
    cadenceDays: 30,
    fallbackSource: "GURS_KN_155",
  },
  KN_156_POS_REZIMI: {
    key: "GURS_KN_156" as DatasetKey,
    cadenceDays: 30,
    fallbackSource: "GURS_KN_156",
  },
  KN_124_BONITETE: {
    key: "GURS_KN_124" as DatasetKey,
    cadenceDays: 30,
    fallbackSource: "GURS_KN_124",
  },
  EV_361_VALUATIONS: {
    key: "GURS_EV_361" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EV 361",
  },
  ev_361: {
    key: "GURS_EV_361" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EV 361",
  },
  EMV_128_ZONES: {
    key: "GURS_EMV_128" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EMV 128",
  },
  emv_128: {
    key: "GURS_EMV_128" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EMV 128",
  },
  GURS_REN: {
    key: "GURS_REN" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EV 361 / EMV 128",
  },
  gurs_ren: {
    key: "GURS_REN" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EV 361 / EMV 128",
  },
  ren: {
    key: "GURS_REN" as DatasetKey,
    cadenceDays: 365,
    fallbackSource: "EV 361 / EMV 128",
  },
  GURS_ZKGJI: {
    key: "GURS_ZKGJI",
    cadenceDays: 90,
    fallbackSource: "GURS ZKGJI",
  },
  zkgji: {
    key: "GURS_ZKGJI",
    cadenceDays: 90,
    fallbackSource: "GURS ZKGJI",
  },
  DRSV_POPLAVE_VODE: {
    key: "DRSV_POPLAVE_VODE",
    cadenceDays: 90,
    fallbackSource: "DRSV",
  },
  drsv_poplave: {
    key: "DRSV_POPLAVE_VODE",
    cadenceDays: 90,
    fallbackSource: "DRSV",
  },
  drsv_vvo: {
    key: "DRSV_POPLAVE_VODE",
    cadenceDays: 90,
    fallbackSource: "DRSV",
  },
  drsv_hazards: {
    key: "DRSV_POPLAVE_VODE",
    cadenceDays: 90,
    fallbackSource: "DRSV",
  },
  ARSO_POTRES_NARAVA: {
    key: "ARSO_POTRES_NARAVA",
    cadenceDays: 180,
    fallbackSource: "ARSO",
  },
  arso_potres: {
    key: "ARSO_POTRES_NARAVA",
    cadenceDays: 180,
    fallbackSource: "ARSO",
  },
  arso_narava: {
    key: "ARSO_POTRES_NARAVA",
    cadenceDays: 180,
    fallbackSource: "ARSO",
  },
  arso: {
    key: "ARSO_POTRES_NARAVA",
    cadenceDays: 180,
    fallbackSource: "ARSO",
  },
  etn_sales: {
    key: "GURS_ETN_SALES",
    cadenceDays: 90,
    fallbackSource: "GURS ETN — prodaje",
  },
  etn_land_sales: {
    key: "GURS_ETN_SALES",
    cadenceDays: 90,
    fallbackSource: "GURS ETN — prodaje zemljišč",
  },
  etn_rentals: {
    key: "GURS_ETN_RENTALS",
    cadenceDays: 90,
    fallbackSource: "GURS ETN — najemi",
  },
  opn_eup: {
    key: "MNVP_OPN_NRP",
    cadenceDays: 90,
    fallbackSource: "MNVP OPN",
  },
  opn_eup_urban_12: {
    key: "MNVP_OPN_NRP",
    cadenceDays: 90,
    fallbackSource: "MNVP OPN",
  },
  evrd_rnpd: {
    key: "ZVKD_EVRD_RNPD",
    cadenceDays: 30,
    fallbackSource: "MK / ZVKD — eVRD",
  },
  gurs_dmr: {
    key: "GURS_DMR",
    cadenceDays: 365,
    fallbackSource: "GURS DMR",
  },
  zces2_road_corridors: {
    key: "ZCES2_ROAD_CORRIDORS" as DatasetKey,
    cadenceDays: 90,
    fallbackSource: "DRSI / ZCes-2",
  },
  mope_eiz: {
    key: "GURS_EI" as DatasetKey,
    cadenceDays: 90,
    fallbackSource: "MOPE EIz",
  },
  arso_noise_maps: {
    key: "ARSO_POTRES_NARAVA",
    cadenceDays: 180,
    fallbackSource: "ARSO",
  },
}

const DISPLAY_REGISTER_GROUPS: readonly {
  label: string
  keys: readonly string[]
}[] = [
  { label: "GURS KN", keys: ["GURS_KN_PARCELE", "GURS_KN_STAVBE"] },
  { label: "ETN", keys: ["GURS_ETN_SALES", "GURS_ETN_RENTALS"] },
  { label: "MNVP OPN", keys: ["MNVP_OPN_NRP"] },
  { label: "DRSV", keys: ["DRSV_POPLAVE_VODE"] },
  { label: "ARSO", keys: ["ARSO_POTRES_NARAVA"] },
  { label: "ZVKD", keys: ["ZVKD_EVRD_RNPD"] },
]

function lookupPipelineMapping(
  rawKey: string
):
  | undefined
  | { key: DatasetKey; cadenceDays: number; fallbackSource: string } {
  return (
    PIPELINE_KEY_TO_DATASET_KEY[rawKey] ??
    PIPELINE_KEY_TO_DATASET_KEY[rawKey.toLowerCase()] ??
    PIPELINE_KEY_TO_DATASET_KEY[rawKey.toUpperCase()]
  )
}

function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const clean = raw.slice(0, 10)

  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : null
}

/**
 * Merges `dataset_snapshot` rows and latest `swapped` `cadastre.pipeline_run`
 * rows into a provenance map. Never fabricates `new Date()` for missing dates.
 */
export function buildRegisterProvenanceFromRows(
  snapshotRows: readonly RegisterSnapshotRow[],
  pipelineRuns: readonly PipelineRunProvenanceRow[],
  now: Date = new Date()
): Partial<DatasetProvenanceMap> {
  const map: Record<
    string,
    ReturnType<typeof buildDatasetProvenanceEntry> & {
      source_register?: string
      datum_stanja?: string
      pipeline_run_id?: string | null
    }
  > = {}

  const isNewerIso = (
    incoming: string,
    existing: string | undefined
  ): boolean => {
    if (!existing || existing === PROVENANCE_MISSING) return true
    if (incoming === PROVENANCE_MISSING) return false

    return incoming >= existing
  }

  for (const row of snapshotRows) {
    if (!row.dataset_key) continue
    const cleanDate = normalizeIsoDate(row.as_of)
    if (!cleanDate) continue
    const mapping = lookupPipelineMapping(row.dataset_key)
    const targetKey = mapping?.key ?? row.dataset_key
    const existing = map[targetKey]
    if (!isNewerIso(cleanDate, existing?.as_of)) continue
    const rawSource = row.source?.trim()
    const sourceLabel =
      rawSource && rawSource !== row.dataset_key
        ? rawSource
        : (mapping?.fallbackSource ?? rawSource ?? targetKey)

    map[targetKey] = {
      ...buildDatasetProvenanceEntry(
        {
          source: sourceLabel,
          as_of: cleanDate,
          cadence_days:
            Number.isFinite(row.cadence_days) && row.cadence_days > 0
              ? row.cadence_days
              : (mapping?.cadenceDays ?? 90),
        },
        now
      ),
      source_register: sourceLabel,
      datum_stanja: cleanDate,
    }
  }

  for (const run of pipelineRuns) {
    if (run.status !== "swapped") continue
    const mapping = lookupPipelineMapping(run.dataset_key)
    if (!mapping) continue
    const existing = map[mapping.key]
    const runDate = normalizeIsoDate(run.datum_stanja)
    if (runDate && existing && !isNewerIso(runDate, existing.as_of)) continue
    const effectiveDate = runDate ?? existing?.as_of ?? PROVENANCE_MISSING
    const sourceLabel =
      run.source_register?.trim() || existing?.source || mapping.fallbackSource

    if (effectiveDate !== PROVENANCE_MISSING || !existing) {
      map[mapping.key] = {
        ...buildDatasetProvenanceEntry(
          {
            source: sourceLabel,
            as_of: effectiveDate,
            cadence_days: existing?.cadence_days ?? mapping.cadenceDays,
          },
          now
        ),
        source_register: sourceLabel,
        datum_stanja: effectiveDate,
        pipeline_run_id: run.id,
      }
    }
  }

  return map as Partial<DatasetProvenanceMap>
}

/**
 * Fetches real register `as_of` dates from `cadastre.dataset_snapshot` and
 * latest `swapped` runs from `cadastre.pipeline_run`.
 * Returns an empty map on DB error or missing pool — never fakes `new Date()`.
 */
export async function fetchRegisterProvenanceMap(): Promise<
  Partial<DatasetProvenanceMap>
> {
  const pool = getGeoPool()
  if (!pool) return {}

  const [snapRes, runRes] = await Promise.allSettled([
    pool.query<RegisterSnapshotRow>(
      `SELECT dataset_key, source, as_of::text AS as_of, cadence_days
       FROM cadastre.dataset_snapshot`
    ),
    pool.query<PipelineRunProvenanceRow>(
      `SELECT DISTINCT ON (dataset_key)
              id::text AS id,
              dataset_key,
              source_register,
              datum_stanja::text AS datum_stanja,
              finished_at::text AS finished_at,
              started_at::text AS started_at,
              status
       FROM cadastre.pipeline_run
       WHERE status = 'swapped'
       ORDER BY dataset_key, finished_at DESC NULLS LAST, started_at DESC`
    ),
  ])

  const snapshotRows = snapRes.status === "fulfilled" ? snapRes.value.rows : []
  const pipelineRuns = runRes.status === "fulfilled" ? runRes.value.rows : []
  if (snapshotRows.length === 0 && pipelineRuns.length === 0) {
    return {}
  }

  return buildRegisterProvenanceFromRows(snapshotRows, pipelineRuns)
}

/**
 * Formats register `as_of` dates for UI footers using the same provenance
 * entries as PDF v4. Layers without an `as_of` date explicitly display
 * `"ni podatka"` rather than the current render date.
 */
export function formatRegisterAsOfFooterSl(
  provenance: Partial<DatasetProvenanceMap> | null | undefined
): string {
  const parts = DISPLAY_REGISTER_GROUPS.map(({ label, keys }) => {
    const entry = keys
      .map((k) => provenance?.[k as keyof DatasetProvenanceMap])
      .find((e) => e?.as_of)
    const formatted = entry?.as_of
      ? entry.as_of === PROVENANCE_MISSING
        ? PROVENANCE_MISSING
        : formatDateSI(entry.as_of)
      : PROVENANCE_MISSING

    return `${label}: ${formatted}`
  })

  return `Stanje registrov — ${parts.join(" · ")}`
}
