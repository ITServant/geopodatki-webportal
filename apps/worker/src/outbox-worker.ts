import {
  type EntitlementModuleId,
  forEachBrandWithRls,
  OutboxDispatcher,
  type OutboxSqlClient,
  type OutboxSubscriber,
  pruneDispatchedOutboxEvents,
  resolveCapabilities,
  type SignedEntitlementManifest,
} from "@itservant/core"
import { vascoTelemetryProvider } from "@itservant/mod-accounting-vasco"
import { commerceTelemetryProvider } from "@itservant/mod-commerce"
import {
  crmTelemetryProvider,
  projectDomainEventToCrm,
  pruneGatedActivities,
} from "@itservant/mod-crm"
import { formsTelemetryProvider } from "@itservant/mod-forms"
import { geoTelemetryProvider } from "@itservant/mod-geo"
import { reservationsTelemetryProvider } from "@itservant/mod-reservations"
import {
  HeartbeatTransmitter,
  TelemetryCollector,
} from "@itservant/mod-telemetry"

export function createCrmOutboxSubscriber(): OutboxSubscriber {
  return {
    id: "crm",
    handle: async (event, txSql) => {
      await projectDomainEventToCrm(txSql, event)
    },
  }
}

export function createCrmOutboxDispatcher(options?: {
  batchSize?: number
  disabledSubscribersEnv?: string
}): OutboxDispatcher {
  return new OutboxDispatcher({
    subscribers: [createCrmOutboxSubscriber()],
    batchSize: options?.batchSize,
    disabledSubscribersEnv:
      options?.disabledSubscribersEnv ??
      process.env.IT_SERVANT_DISABLE_SUBSCRIBERS,
  })
}

export async function drainAllPendingBrands(
  sql: OutboxSqlClient,
  dispatcher: OutboxDispatcher
): Promise<number> {
  const brandsResult = await sql.query<{ brand_id: string }>(
    `SELECT DISTINCT brand_id
     FROM core.domain_events
     WHERE dispatched_at IS NULL
     LIMIT 50`
  )

  let totalDispatched = 0

  for (const row of brandsResult.rows ?? []) {
    await sql.query("BEGIN")
    try {
      const summary = await dispatcher.drainBrandBatch(sql, row.brand_id)

      await sql.query("COMMIT")
      totalDispatched += summary.dispatched
    } catch (error) {
      await sql.query("ROLLBACK")
      throw error
    }
  }

  return totalDispatched
}

export async function runDailyGatedCrmPrune(
  sql: OutboxSqlClient
): Promise<number> {
  const entitlements = await sql.query<{
    brand_id: string
    entitlement_mode: "legacy_unmanaged" | "managed"
    manifest_json: SignedEntitlementManifest | null
  }>(
    `SELECT brand_id, entitlement_mode, manifest_json
     FROM core.brand_entitlements`
  )

  let totalDeleted = 0

  for (const row of entitlements.rows ?? []) {
    const resolved = resolveCapabilities({
      mountedModules: ["crm"],
      entitlementMode: row.entitlement_mode,
      manifest: row.manifest_json,
    })
    const allowUi = resolved.capabilitiesByModule.crm?.allowUi ?? true

    if (!allowUi) {
      await sql.query("BEGIN")
      try {
        await sql.query("SELECT set_config('app.brand_id', $1, true)", [
          row.brand_id,
        ])
        const res = await pruneGatedActivities(sql, row.brand_id, {
          allowUi: false,
          retainDays: 90,
        })

        await sql.query("COMMIT")
        totalDeleted += res.deletedCount
      } catch (error) {
        await sql.query("ROLLBACK")
        throw error
      }
    }
  }

  return totalDeleted
}

export function startOutboxScheduler(
  sql: OutboxSqlClient,
  options?: {
    pollIntervalMs?: number
    pruneIntervalMs?: number
    onError?: (err: unknown) => void
  }
): () => void {
  const dispatcher = createCrmOutboxDispatcher()
  const rawPollMs = Math.trunc(
    Number(process.env.OUTBOX_POLL_INTERVAL_MS ?? "5000")
  )
  const pollIntervalMs =
    options?.pollIntervalMs ??
    (Number.isFinite(rawPollMs) && rawPollMs >= 250 ? rawPollMs : 5000)
  const pruneIntervalMs = options?.pruneIntervalMs ?? 24 * 60 * 60 * 1000

  let draining = false
  let pruning = false

  const runPollCycle = async () => {
    if (draining) return
    draining = true
    try {
      await drainAllPendingBrands(sql, dispatcher)
    } catch (error) {
      options?.onError?.(error)
    } finally {
      draining = false
    }
  }

  const runPruneCycle = async () => {
    if (pruning) return
    pruning = true
    try {
      await runDailyGatedCrmPrune(sql)
      const brandsRes = await sql.query<{ brand_id: string }>(
        `SELECT brand_id FROM core.brand_entitlements`
      )
      const brandIds = (brandsRes.rows ?? []).map((r) => r.brand_id)

      if (brandIds.length > 0) {
        await forEachBrandWithRls(sql, brandIds, (txSql, brandId) =>
          pruneDispatchedOutboxEvents(txSql, brandId, 395)
        )
      }
    } catch (error) {
      options?.onError?.(error)
    } finally {
      pruning = false
    }
  }

  const pollTimer = setInterval(() => {
    runPollCycle()
  }, pollIntervalMs)

  const pruneTimer = setInterval(() => {
    runPruneCycle()
  }, pruneIntervalMs)

  return () => {
    clearInterval(pollTimer)
    clearInterval(pruneTimer)
  }
}

export async function runDailyTelemetryCycle(
  sql: OutboxSqlClient,
  options?: {
    buildSha?: string
    mountedModules?: readonly EntitlementModuleId[]
  }
): Promise<number> {
  const brandsResult = await sql.query<{ brand_id: string }>(
    `SELECT brand_id FROM core.brand_entitlements`
  )
  const configuredBrands =
    process.env.BRAND_IDS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean) ??
    (process.env.APP_DEFAULT_BRAND_ID ? [process.env.APP_DEFAULT_BRAND_ID] : [])
  const brandIds =
    brandsResult.rows && brandsResult.rows.length > 0
      ? brandsResult.rows.map((r) => r.brand_id)
      : configuredBrands

  const collector = new TelemetryCollector()
  const transmitter = new HeartbeatTransmitter()
  const providers = [
    formsTelemetryProvider,
    commerceTelemetryProvider,
    reservationsTelemetryProvider,
    geoTelemetryProvider,
    vascoTelemetryProvider,
    crmTelemetryProvider,
  ]
  const mountedModules: readonly EntitlementModuleId[] =
    options?.mountedModules ?? [
      "consent",
      "forms",
      "geo",
      "rental",
      "reservations",
      "commerce",
      "accounting-vasco",
      "crm",
      "telemetry",
    ]
  const buildSha = options?.buildSha ?? process.env.BUILD_SHA ?? "dev"

  let transmitted = 0

  for (const brandId of brandIds) {
    await sql.query("BEGIN")
    try {
      const heartbeat = await collector.collectForBrand(sql, {
        brandId,
        buildSha,
        mountedModules,
        providers,
      })

      await transmitter.transmit(sql, heartbeat)
      await sql.query("COMMIT")
      transmitted += 1
    } catch (error) {
      await sql.query("ROLLBACK")
      throw error
    }
  }

  return transmitted
}

export function startTelemetryScheduler(
  sql: OutboxSqlClient,
  options?: {
    intervalMs?: number
    onError?: (err: unknown) => void
  }
): () => void {
  const rawMs = Math.trunc(
    Number(process.env.TELEMETRY_INTERVAL_MS ?? "86400000")
  )
  const intervalMs =
    options?.intervalMs ??
    (Number.isFinite(rawMs) && rawMs >= 1000 ? rawMs : 86_400_000)

  let collecting = false

  const runCycle = async () => {
    if (collecting) return
    collecting = true
    try {
      await runDailyTelemetryCycle(sql)
    } catch (error) {
      options?.onError?.(error)
    } finally {
      collecting = false
    }
  }

  const timer = setInterval(() => {
    runCycle()
  }, intervalMs)

  return () => {
    clearInterval(timer)
  }
}
