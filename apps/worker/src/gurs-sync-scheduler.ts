import type { SqlExecutor } from "@itservant/core/worker"

import { executeFailClosedPipelineRun } from "./s51-etl-ingest.js"

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const DAILY_DELTA_LAYERS = [
  "SI.GURS.KN:PARCELE_H",
  "SI.GURS.KN:STAVBE_H",
  "SI.GURS.KN:HISNE_STEVILKE_H",
  "SI.GURS.KN:PARCELE_X_NAMENSKE_RABE_H",
] as const

interface DeltaFeatureItem {
  properties?: {
    EID?: string | number
    EID_PARCELA?: string
    KO_ID?: number | string
    ST_PARCELE?: string
    DATUM_SYS?: string
  }
}

async function processDeltaLayer(
  sql: SqlExecutor,
  layer: string,
  since: string
): Promise<number> {
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${encodeURIComponent(layer)}&CQL_FILTER=${encodeURIComponent(`DATUM_SYS >= '${since}'`)}` +
    `&count=200&outputFormat=application/json`

  try {
    const res = await fetch(url, {
      headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return 0
    const json = (await res.json()) as { features?: DeltaFeatureItem[] }
    let logged = 0
    for (const feat of json.features ?? []) {
      const eid = String(
        feat.properties?.EID_PARCELA ?? feat.properties?.EID ?? ""
      )
      if (!eid) continue
      const koIdRaw = Number(feat.properties?.KO_ID ?? 0)
      const koId = Number.isFinite(koIdRaw) ? koIdRaw : 0
      const parcelNumber = String(feat.properties?.ST_PARCELE ?? "")
      await sql(
        `INSERT INTO cadastre_meta.parcel_change_log (eid, ko_id, parcel_number, change_type, diff_summary)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT DO NOTHING`,
        [
          eid,
          koId,
          parcelNumber,
          "gurs_delta",
          JSON.stringify({
            layer,
            datumSys: feat.properties?.DATUM_SYS ?? since,
          }),
        ]
      )
      logged += 1
    }

    return logged
  } catch {
    return 0
  }
}

export async function runIncrementalGursDeltaSync(sql: SqlExecutor): Promise<{
  checkedLayers: number
  loggedChanges: number
}> {
  const sinceDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const since = sinceDate.toISOString().slice(0, 19)
  let loggedChanges = 0

  for (const layer of DAILY_DELTA_LAYERS) {
    loggedChanges += await processDeltaLayer(sql, layer, since)
  }

  return { checkedLayers: DAILY_DELTA_LAYERS.length, loggedChanges }
}

/**
 * Registers daily 02:30 CET incremental GURS delta sync and monthly 1st 03:00 CET
 * full reconciliation + ANALYZE timers.
 */
export function startGursSyncScheduler(
  sql: SqlExecutor,
  opts?: {
    onIncremental?: (res: {
      checkedLayers: number
      loggedChanges: number
    }) => void
    onMonthly?: (snapshotId: string) => void
    onError?: (err: unknown) => void
  }
): () => void {
  let lastDailyDate = ""
  let lastMonthlyMonth = ""

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Ljubljana",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })

  const runTick = async () => {
    const parts = formatter.formatToParts(new Date())
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
    const dateKey = `${get("year")}-${get("month")}-${get("day")}`
    const monthKey = `${get("year")}-${get("month")}`
    const hour = Number(get("hour"))
    const minute = Number(get("minute"))

    if (
      hour === 2 &&
      minute >= 30 &&
      minute < 35 &&
      lastDailyDate !== dateKey
    ) {
      lastDailyDate = dateKey
      try {
        const res = await runIncrementalGursDeltaSync(sql)
        opts?.onIncremental?.(res)
      } catch (err) {
        opts?.onError?.(err)
      }
    }

    if (
      get("day") === "01" &&
      hour === 3 &&
      minute < 5 &&
      lastMonthlyMonth !== monthKey
    ) {
      lastMonthlyMonth = monthKey
      const snapshotId = `gurs-kn-${dateKey}`
      const runResult = await executeFailClosedPipelineRun(sql, {
        datasetKey: "GURS_KN_PARCELE",
        sourceRegister: "GURS KN",
        datumStanja: dateKey,
        stage: async () => {
          const rows = await sql<{ cnt: number | string }>(
            `SELECT count(*)::int AS cnt FROM cadastre.parcels`
          )
          const rowCount = Number(rows[0]?.cnt ?? 0)

          return {
            rowCount: Number.isFinite(rowCount) ? rowCount : 0,
            datumStanja: dateKey,
          }
        },
        swap: async () => {
          await sql("SELECT cadastre_meta.activate_snapshot($1)", [snapshotId])
          await sql("ANALYZE cadastre.parcels; ANALYZE cadastre.buildings;")
        },
        onAlert: (event) => {
          opts?.onError?.(new Error(event.errorText))
        },
      })
      if (runResult.swapped) {
        opts?.onMonthly?.(snapshotId)
      }
    }
  }

  const timer = setInterval(() => {
    void runTick()
  }, 60_000)

  return () => {
    clearInterval(timer)
  }
}
