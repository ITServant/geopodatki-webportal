import {
  PROVENANCE_MISSING,
  buildDatasetProvenanceEntry,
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

/**
 * Fetches real register `as_of` dates from `cadastre.dataset_snapshot`.
 * Returns an empty map on DB error or missing pool — never fakes `new Date()`.
 */
export async function fetchRegisterProvenanceMap(): Promise<
  Partial<DatasetProvenanceMap>
> {
  const pool = getGeoPool()
  if (!pool) return {}

  try {
    const res = await pool.query<RegisterSnapshotRow>(
      `SELECT dataset_key, source, as_of::text AS as_of, cadence_days
       FROM cadastre.dataset_snapshot`
    )
    const now = new Date()
    const map: Record<
      string,
      ReturnType<typeof buildDatasetProvenanceEntry>
    > = {}
    for (const row of res.rows) {
      if (!row.dataset_key || !row.as_of) continue
      const cleanDate = row.as_of.slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) continue
      map[row.dataset_key] = buildDatasetProvenanceEntry(
        {
          source: row.source,
          as_of: cleanDate,
          cadence_days:
            Number.isFinite(row.cadence_days) && row.cadence_days > 0
              ? row.cadence_days
              : 90,
        },
        now
      )
    }

    return map as Partial<DatasetProvenanceMap>
  } catch {
    return {}
  }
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
