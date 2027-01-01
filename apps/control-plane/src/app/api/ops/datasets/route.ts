import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getGeoSqlExecutor, getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse } from "@/lib/ops-request"

export interface PipelineRunSummary {
  id: string
  dataset_key: string
  source_register: string
  datum_stanja: string | null
  started_at: string
  finished_at: string | null
  row_count: number | null
  prev_row_count: number | null
  status: "running" | "swapped" | "aborted_drop" | "failed"
  error_text: string | null
}

export interface DatasetSnapshotRow {
  dataset_key: string
  source: string | null
  as_of: string | null
  cadence_days: number | null
  row_count: number
  updated_at: string | null
  status: "full" | "sample"
  freshness: "fresh" | "warn" | "stale"
  age_days: number | null
  latestRun: PipelineRunSummary | null
}

export interface CronStateRow {
  job_key: string
  last_run_at: string | null
  next_run_at: string | null
  last_status: string | null
  last_error: string | null
  updated_at: string | null
}

function classifyDatasetStatus(
  datasetKey: string,
  rowCount: number
): "full" | "sample" {
  if (datasetKey === "etn_sales") {
    return rowCount >= 500 ? "full" : "sample"
  }

  return rowCount >= 100 ? "full" : "sample"
}

function classifyFreshness(
  status: "full" | "sample",
  asOf: string | null,
  cadenceDays: number | null
): { freshness: "fresh" | "warn" | "stale"; ageDays: number | null } {
  if (!asOf) {
    return { freshness: status === "full" ? "warn" : "stale", ageDays: null }
  }
  const ts = Date.parse(asOf)
  if (!Number.isFinite(ts)) {
    return { freshness: status === "full" ? "warn" : "stale", ageDays: null }
  }
  const ageDays = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000))
  if (status === "sample") {
    return { freshness: "stale", ageDays }
  }
  const cadence = cadenceDays && cadenceDays > 0 ? cadenceDays : 30
  if (ageDays <= cadence) {
    return { freshness: "fresh", ageDays }
  }
  if (ageDays <= cadence * 2) {
    return { freshness: "warn", ageDays }
  }

  return { freshness: "stale", ageDays }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const geoSql = getGeoSqlExecutor()
  const opsSql = getOpsSqlExecutor()

  const snapshots: DatasetSnapshotRow[] = []
  const latestRunsByDataset = new Map<string, PipelineRunSummary>()
  const pipelineRuns: PipelineRunSummary[] = []
  let liveCounts = {
    opnEupZones: 0,
    parcelPublicView: 0,
    etnSalesTotal: 0,
    etnSalesPriced: 0,
    etnMunicipalitiesWith5Plus: 0,
  }
  const cronState: CronStateRow[] = []

  if (geoSql) {
    try {
      const [snapRes, opnRes, parcelRes, etnRes, etnMuniRes, runsRes] =
        await Promise.allSettled([
          geoSql.query<{
            dataset_key: string
            source: string | null
            as_of: string | null
            cadence_days: number | null
            row_count: number | null
            updated_at: string | null
          }>(
            `SELECT
               dataset_key,
               source,
               as_of::text AS as_of,
               cadence_days,
               COALESCE(row_count, 0)::int AS row_count,
               updated_at::text AS updated_at
             FROM cadastre.dataset_snapshot
             ORDER BY dataset_key ASC`
          ),
          geoSql.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM cadastre.opn_eup_zones`
          ),
          geoSql.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM cadastre.parcel_public_view`
          ),
          geoSql.query<{ total: number; priced: number }>(
            `SELECT
               count(*)::int AS total,
               count(*) FILTER (WHERE price_eur_m2 IS NOT NULL)::int AS priced
             FROM cadastre.etn_sales`
          ),
          geoSql.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt
             FROM (
               SELECT lower(trim(statistical_district)) AS municipality
               FROM cadastre.etn_sales
               WHERE is_market = true
                 AND is_single_unit = true
                 AND is_non_related_party = true
                 AND price_eur_m2 IS NOT NULL
                 AND price_eur_m2 > 0
                 AND contract_date >= CURRENT_DATE - INTERVAL '24 months'
                 AND statistical_district IS NOT NULL
                 AND trim(statistical_district) <> ''
               GROUP BY lower(trim(statistical_district))
               HAVING count(*) >= 5
             ) t`
          ),
          geoSql.query<PipelineRunSummary>(
            `SELECT DISTINCT ON (dataset_key)
               id::text AS id,
               dataset_key,
               source_register,
               datum_stanja::text AS datum_stanja,
               started_at::text AS started_at,
               finished_at::text AS finished_at,
               row_count,
               prev_row_count,
               status,
               error_text
             FROM cadastre.pipeline_run
             ORDER BY dataset_key ASC, started_at DESC`
          ),
        ])

      if (runsRes.status === "fulfilled") {
        for (const run of runsRes.value.rows) {
          latestRunsByDataset.set(run.dataset_key, run)
          pipelineRuns.push(run)
        }
      }

      if (snapRes.status === "fulfilled") {
        for (const r of snapRes.value.rows) {
          const rowCount = Number(r.row_count ?? 0)
          const status = classifyDatasetStatus(r.dataset_key, rowCount)
          const { freshness, ageDays } = classifyFreshness(
            status,
            r.as_of,
            r.cadence_days
          )
          snapshots.push({
            dataset_key: r.dataset_key,
            source: r.source,
            as_of: r.as_of,
            cadence_days: r.cadence_days,
            row_count: rowCount,
            updated_at: r.updated_at,
            status,
            freshness,
            age_days: ageDays,
            latestRun: latestRunsByDataset.get(r.dataset_key) ?? null,
          })
        }
      }

      if (opnRes.status === "fulfilled") {
        liveCounts = {
          ...liveCounts,
          opnEupZones: Number(opnRes.value.rows[0]?.cnt ?? 0),
        }
      }
      if (parcelRes.status === "fulfilled") {
        liveCounts = {
          ...liveCounts,
          parcelPublicView: Number(parcelRes.value.rows[0]?.cnt ?? 0),
        }
      }
      if (etnRes.status === "fulfilled") {
        liveCounts = {
          ...liveCounts,
          etnSalesTotal: Number(etnRes.value.rows[0]?.total ?? 0),
          etnSalesPriced: Number(etnRes.value.rows[0]?.priced ?? 0),
        }
      }
      if (etnMuniRes.status === "fulfilled") {
        liveCounts = {
          ...liveCounts,
          etnMunicipalitiesWith5Plus: Number(
            etnMuniRes.value.rows[0]?.cnt ?? 0
          ),
        }
      }
    } catch (err) {
      console.error("[ops/datasets] geo query failed:", err)
    }
  }

  if (opsSql) {
    try {
      const cronRes = await opsSql.query<{
        job_key: string
        last_run_at: string | null
        next_run_at: string | null
      }>(
        `SELECT
           name AS job_key,
           last_run_at::text AS last_run_at,
           next_run_at::text AS next_run_at
         FROM core.cron_state
         ORDER BY last_run_at DESC NULLS LAST, name ASC
         LIMIT 25`
      )
      for (const row of cronRes.rows) {
        cronState.push({
          job_key: row.job_key,
          last_run_at: row.last_run_at,
          next_run_at: row.next_run_at,
          last_status: row.last_run_at ? "scheduled" : "pending",
          last_error: null,
          updated_at: row.last_run_at ?? row.next_run_at,
        })
      }
    } catch (err) {
      console.error("[ops/datasets] cron_state query failed:", err)
    }
  }

  const parcelCountMeta = {
    source: geoSql ? "geo_db" : "unavailable",
    note: geoSql
      ? liveCounts.parcelPublicView > 0 && liveCounts.parcelPublicView < 1000
        ? "Prikazano je dejansko število vrstic v cadastre.parcel_public_view (Geo DB). Nizka vrednost pomeni vzorčni/delni izvoz, ne celotnega katastra RS (~1,7 M parcel)."
        : "Neposredni count(*) iz cadastre.parcel_public_view v povezani Geo DB."
      : "DATABASE_URL_GEO ni nastavljen — število parcel ni na voljo.",
  }

  return NextResponse.json({
    snapshots,
    pipelineRuns,
    liveCounts,
    parcelCountMeta,
    cronState,
    geoDbConnected: Boolean(geoSql),
    ingestConfigured: Boolean(process.env.GURS_ETN_ZIP_URL?.trim()),
    thresholds: {
      etnFullMinRows: 500,
      defaultFullMinRows: 100,
    },
  })
}
