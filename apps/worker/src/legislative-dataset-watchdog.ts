import { createHash } from "node:crypto"

import type { SqlExecutor } from "@itservant/core/worker"
import { enqueueEmailJob } from "@itservant/mod-ops/email"

const BRAND_ID = "geopodatki"
const DEFAULT_PISRS_API_BASE = "https://pisrs.si/extapi"
const DEFAULT_STALE_DAYS = 90

export interface WatchdogLogger {
  info: (msg: string, meta?: Record<string, unknown>) => void
  warn: (msg: string, meta?: Record<string, unknown>) => void
}

export interface PisrsApiWatchResult {
  skipped: boolean
  reason?: string
  hash?: string
  changed: boolean
  alertInserted: boolean
  emailEnqueued: boolean
}

export interface DatasetFreshnessWatchResult {
  checkedCount: number
  staleLayers: {
    datasetKey: string
    source: string
    asOf: string
    ageDays: number
    alerted: boolean
  }[]
}

function canonicalizePisrsPayload(payload: unknown): string {
  const extractItems = (data: unknown): Record<string, unknown>[] => {
    if (Array.isArray(data)) {
      return data.filter(
        (x): x is Record<string, unknown> => typeof x === "object" && x !== null
      )
    }
    if (typeof data === "object" && data !== null) {
      const obj = data as Record<string, unknown>
      for (const key of ["data", "items", "seznam", "results"]) {
        if (Array.isArray(obj[key])) {
          return obj[key].filter(
            (x): x is Record<string, unknown> =>
              typeof x === "object" && x !== null
          )
        }
      }
    }

    return []
  }

  const normalized = extractItems(payload)
    .map((item) => ({
      eva: String(item.eva ?? item.id ?? item.sifra ?? ""),
      naziv: String(item.naziv ?? item.title ?? ""),
      predpisiKiPosegajo:
        item.predpisiKiPosegajo ?? item.predpisi_ki_posegajo ?? null,
      podrejeniPredpisi:
        item.podrejeniPredpisi ?? item.podrejeni_predpisi ?? null,
      datumUveljavitve:
        item.datumUveljavitve ??
        item.datum_uveljavitve ??
        item.effectiveFrom ??
        null,
      datumSpremembe:
        item.datumSpremembe ??
        item.datumZadnjeSpremembe ??
        item.updatedAt ??
        null,
    }))
    .sort(
      (a, b) => a.eva.localeCompare(b.eva) || a.naziv.localeCompare(b.naziv)
    )

  return JSON.stringify(normalized)
}

export async function runPisrsApiLegislationWatch(input: {
  appSql: SqlExecutor
  pisrsApiToken?: string
  pisrsApiBaseUrl?: string
  adminAlertEmail?: string
  fetchFn?: typeof fetch
  now?: Date
  logger?: WatchdogLogger
}): Promise<PisrsApiWatchResult> {
  const token =
    input.pisrsApiToken?.trim() ?? process.env.PISRS_API_TOKEN?.trim() ?? ""
  if (!token) {
    input.logger?.info("Skipping PISRS API legislation watch (no token)", {
      envVar: "PISRS_API_TOKEN",
    })

    return {
      skipped: true,
      reason: "PISRS_API_TOKEN_UNSET",
      changed: false,
      alertInserted: false,
      emailEnqueued: false,
    }
  }

  const now = input.now ?? new Date()
  const fetchImpl = input.fetchFn ?? fetch
  const baseUrl = (
    input.pisrsApiBaseUrl?.trim() ||
    process.env.PISRS_API_BASE_URL?.trim() ||
    DEFAULT_PISRS_API_BASE
  ).replace(/\/$/, "")

  const headers = {
    accept: "application/json",
    authorization: `Bearer ${token}`,
    "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
  }

  const [registerRes, preparingRes] = await Promise.all([
    fetchImpl(`${baseUrl}/predpis/register-predpisov/seznam?q=ZAKO8244`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    }),
    fetchImpl(`${baseUrl}/predpis/predpisi-v-pripravi/seznam?q=ZAKO8244`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    }),
  ])

  if (!registerRes.ok || !preparingRes.ok) {
    throw new Error(
      `API-PISRS HTTP error: register=${String(registerRes.status)} preparing=${String(preparingRes.status)}`
    )
  }

  const [registerJson, preparingJson] = await Promise.all([
    registerRes.json(),
    preparingRes.json(),
  ])

  const digestInput = JSON.stringify({
    register: canonicalizePisrsPayload(registerJson),
    preparing: canonicalizePisrsPayload(preparingJson),
  })
  const hash = createHash("sha256").update(digestInput, "utf8").digest("hex")
  const cronKey = `legal.pisrs_api_hash:${hash}`

  const existing = await input.appSql<{ name: string }>(
    `SELECT name FROM core.cron_state WHERE name = $1 LIMIT 1`,
    [cronKey]
  )

  if (existing.length > 0) {
    input.logger?.info("PISRS API legislation watch: unchanged hash", { hash })

    return {
      skipped: false,
      hash,
      changed: false,
      alertInserted: false,
      emailEnqueued: false,
    }
  }

  await input.appSql(
    `INSERT INTO core.cron_state (name, next_run_at, last_run_at)
     VALUES ($1, $2::timestamptz, $2::timestamptz)
     ON CONFLICT (name) DO UPDATE SET last_run_at = EXCLUDED.last_run_at`,
    [cronKey, now.toISOString()]
  )

  const ruleCode = `pisrs_gz1_hash_${hash.slice(0, 12)}`
  const alertTitle = "Sprememba zakonodaje v API-PISRS (GZ-1 / prostorski akti)"
  const alertRationale = `Zaznan je nov SHA-256 povzetek API-PISRS za ZAKO8244 (hash ${hash.slice(0, 16)}…). Preverite predpise, ki posegajo, podrejene predpise in datume uveljavitve v Control Plane.`

  await input.appSql(
    `INSERT INTO control_plane.advisory_alerts (
       brand_id, rule_code, severity, title, rationale, recommended_module, status
     )
     VALUES ($1, $2, 'urgent', $3, $4, 'mod-cadastre', 'open')
     ON CONFLICT (brand_id, rule_code) WHERE status = 'open' DO NOTHING`,
    [BRAND_ID, ruleCode, alertTitle, alertRationale]
  )

  let emailEnqueued = false
  const adminEmail =
    input.adminAlertEmail?.trim() || process.env.ADMIN_ALERT_EMAIL?.trim() || ""
  if (adminEmail) {
    const pgClient = {
      query: async (text: string, params?: unknown[]) => ({
        rows: [...(await input.appSql(text, params))],
      }),
    }
    await enqueueEmailJob(
      pgClient,
      {
        to: adminEmail,
        templatePayload: {
          template: "admin_alert",
          subject: alertTitle,
          message: alertRationale,
        } as unknown as Parameters<
          typeof enqueueEmailJob
        >[1]["templatePayload"],
      },
      `pisrs-watch:${hash}`
    )
    emailEnqueued = true
  }

  input.logger?.warn("PISRS API legislation hash changed; alert recorded", {
    hash,
    ruleCode,
    emailEnqueued,
  })

  return {
    skipped: false,
    hash,
    changed: true,
    alertInserted: true,
    emailEnqueued,
  }
}

interface DatasetSnapshotRow {
  dataset_key: string
  source: string
  as_of: string
  updated_at: string
}

export async function runDatasetFreshnessWatch(input: {
  appSql: SqlExecutor
  geoSql: SqlExecutor
  staleDays?: number
  now?: Date
  logger?: WatchdogLogger
}): Promise<DatasetFreshnessWatchResult> {
  const now = input.now ?? new Date()
  const staleDays = input.staleDays ?? DEFAULT_STALE_DAYS

  const rows = await input.geoSql<DatasetSnapshotRow>(
    `SELECT dataset_key, source, as_of::text AS as_of, updated_at::text AS updated_at
     FROM cadastre.dataset_snapshot
     ORDER BY dataset_key ASC`
  )

  const staleLayers: DatasetFreshnessWatchResult["staleLayers"] = []

  for (const row of rows) {
    const refDateMs = Date.parse(row.as_of || row.updated_at)
    if (!Number.isFinite(refDateMs)) continue

    const ageDays = Math.floor((now.getTime() - refDateMs) / 86_400_000)
    if (ageDays <= staleDays) continue

    const dedupeKey = `dataset.stale_alert:${row.dataset_key}:${row.as_of}`
    const alreadyAlerted = await input.appSql<{ name: string }>(
      `SELECT name FROM core.cron_state WHERE name = $1 LIMIT 1`,
      [dedupeKey]
    )

    if (alreadyAlerted.length > 0) {
      staleLayers.push({
        datasetKey: row.dataset_key,
        source: row.source,
        asOf: row.as_of,
        ageDays,
        alerted: false,
      })
      continue
    }

    await input.appSql(
      `INSERT INTO core.cron_state (name, next_run_at, last_run_at)
       VALUES ($1, $2::timestamptz, $2::timestamptz)
       ON CONFLICT (name) DO UPDATE SET last_run_at = EXCLUDED.last_run_at`,
      [dedupeKey, now.toISOString()]
    )

    const ruleCode = `dataset_stale_${row.dataset_key}`.slice(0, 64)
    await input.appSql(
      `INSERT INTO control_plane.advisory_alerts (
         brand_id, rule_code, severity, title, rationale, recommended_module, status
       )
       VALUES ($1, $2, 'opportunity', $3, $4, 'mod-cadastre', 'open')
       ON CONFLICT (brand_id, rule_code) WHERE status = 'open' DO NOTHING`,
      [
        BRAND_ID,
        ruleCode,
        `Zastarel prostorski sloj: ${row.dataset_key} (${String(ageDays)} dni)`,
        `Vir ${row.source} za sloj ${row.dataset_key} ima zadnji datum osvežitve ${row.as_of} (${String(ageDays)} dni, prag ${String(staleDays)} dni).`,
      ]
    )

    staleLayers.push({
      datasetKey: row.dataset_key,
      source: row.source,
      asOf: row.as_of,
      ageDays,
      alerted: true,
    })
  }

  input.logger?.info("Completed weekly dataset freshness watch", {
    checkedCount: rows.length,
    staleCount: staleLayers.length,
    newlyAlerted: staleLayers.filter((l) => l.alerted).length,
  })

  return {
    checkedCount: rows.length,
    staleLayers,
  }
}
