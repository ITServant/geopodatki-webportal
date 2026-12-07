/**
 * National GURS Incremental & Monthly Reconciliation CLI.
 * Usage:
 *   node --experimental-strip-types scripts/geo/sync-national-gurs.ts --mode=incremental
 *   node --experimental-strip-types scripts/geo/sync-national-gurs.ts --mode=full
 */
import { runDeriveStageAndActivate } from "../../packages/mod-cadastre/src/index.ts"

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const DELTA_LAYERS = [
  "SI.GURS.KN:PARCELE_H",
  "SI.GURS.KN:STAVBE_H",
  "SI.GURS.KN:HISNE_STEVILKE_H",
  "SI.GURS.KN:PARCELE_X_NAMENSKE_RABE_H",
] as const

interface DeltaFeature {
  properties?: {
    EID?: string | number
    EID_PARCELA?: string
    DATUM_SYS?: string
    KO_ID?: number
    ST_PARCELE?: string
  }
}

async function fetchLayerDelta(
  layer: string,
  sinceIso: string
): Promise<DeltaFeature[]> {
  const cql = `DATUM_SYS >= '${sinceIso}'`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${encodeURIComponent(layer)}&CQL_FILTER=${encodeURIComponent(cql)}` +
    `&count=250&outputFormat=application/json`

  try {
    const res = await fetch(url, {
      headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) return []
    const json = (await res.json()) as { features?: DeltaFeature[] }

    return Array.isArray(json.features) ? json.features : []
  } catch {
    return []
  }
}

async function main() {
  try {
    process.loadEnvFile(".env")
  } catch {
    // Optional .env
  }

  const modeArg = process.argv.find((a) => a.startsWith("--mode="))
  const mode = modeArg === "--mode=full" ? "full" : "incremental"
  const sinceDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const since = sinceDate.toISOString().slice(0, 19)

  const dbUrl = process.env.DATABASE_URL_GEO?.trim()
  if (!dbUrl) {
    console.log(
      `[sync-national-gurs] DATABASE_URL_GEO not set; running dry-run (${mode}).`
    )
  }

  if (mode === "incremental") {
    const results = await Promise.all(
      DELTA_LAYERS.map(async (layer) => ({
        layer,
        rows: await fetchLayerDelta(layer, since),
      }))
    )
    const summary = results.map((r) => `${r.layer}: ${String(r.rows.length)}`)
    console.log(
      `[sync-national-gurs] Incremental delta check since ${since}:`,
      summary.join(", ")
    )
    if (!dbUrl) return

    const { default: pg } = await import("pg")
    const client = new pg.Client({
      connectionString: dbUrl,
      connectionTimeoutMillis: 3000,
    })
    await client.connect()
    try {
      for (const { layer, rows } of results) {
        for (const row of rows) {
          const eid = String(
            row.properties?.EID_PARCELA ?? row.properties?.EID ?? ""
          )
          if (eid) {
            await client.query(
              `INSERT INTO cadastre_meta.parcel_change_log (parcel_eid, change_type, detail)
               VALUES ($1, $2, $3::jsonb)
               ON CONFLICT DO NOTHING`,
              [
                eid,
                "gurs_delta",
                JSON.stringify({
                  layer,
                  datumSys: row.properties?.DATUM_SYS ?? since,
                }),
              ]
            )
          }
        }
      }
    } finally {
      await client.end()
    }

    return
  }

  // Monthly full reconciliation + activate_snapshot() + ANALYZE
  if (!dbUrl) return
  const { default: pg } = await import("pg")
  const client = new pg.Client({
    connectionString: dbUrl,
    connectionTimeoutMillis: 3000,
  })
  await client.connect()
  try {
    const nowDate = new Date()
    const snapshotId = `gurs-kn-${nowDate.toISOString().slice(0, 10)}`
    const sqlExec = {
      query: async <T = Record<string, unknown>>(
        text: string,
        params?: unknown[]
      ) => {
        const res = await client.query(text, params)

        return { rows: res.rows as T[] }
      },
    }
    await runDeriveStageAndActivate(sqlExec, snapshotId)
    await client.query("ANALYZE cadastre.parcels; ANALYZE cadastre.buildings;")
    console.log(
      `[sync-national-gurs] Monthly reconciliation complete: ${snapshotId}`
    )
  } finally {
    await client.end()
  }
}

await main()
