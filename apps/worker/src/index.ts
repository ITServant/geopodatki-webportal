import {
  capiRetryHandler,
  consentRetentionPurgeHandler,
  geoPrecomputeCentroidsHandler,
  type JobHandlerContext,
  orderExpireHandler,
  type SqlExecutor,
  WorkerRunner,
} from "@itservant/core/worker"
import {
  buildGursPmtilesArchives,
  ingestGursSnapshot,
  runDeriveStageAndActivate,
  type GursSnapshotBatch,
} from "@itservant/mod-cadastre"
import { createLogging } from "@repo/logging"

const { logger } = createLogging({
  serviceName: "worker",
  environment: process.env.NODE_ENV ?? "development",
})

export function createWorkerRunner(sql: SqlExecutor): WorkerRunner {
  const runner = new WorkerRunner({
    sql,
    queues: [
      "mod-commerce/expire-pending-orders",
      "order.expire",
      "mod-consent/purge-expired-logs",
      "consent.retention_purge",
      "mod-geo/refresh-zone-centroids",
      "geo.precompute_centroids",
      "mod-consent/capi-retry",
      "capi.retry",
      "ingest-gurs",
      "build-pmtiles",
    ],
    idleIntervalMs: 5000,
    busyIntervalMs: 250,
    leaseInterval: "60 seconds",
    batchSize: 10,
    shutdownTimeoutMs: 30_000,
  })

  // Register domain handlers
  runner.registerHandler("order.expire", orderExpireHandler)
  runner.registerHandler(
    "mod-commerce/expire-pending-orders",
    orderExpireHandler
  )

  runner.registerHandler(
    "consent.retention_purge",
    consentRetentionPurgeHandler
  )
  runner.registerHandler(
    "mod-consent/purge-expired-logs",
    consentRetentionPurgeHandler
  )

  runner.registerHandler(
    "geo.precompute_centroids",
    geoPrecomputeCentroidsHandler
  )
  runner.registerHandler(
    "mod-geo/refresh-zone-centroids",
    geoPrecomputeCentroidsHandler
  )

  runner.registerHandler("capi.retry", capiRetryHandler)
  runner.registerHandler("mod-consent/capi-retry", capiRetryHandler)

  runner.registerHandler("ingest-gurs", async (ctx: JobHandlerContext) => {
    const batch = ctx.job.payload as unknown as GursSnapshotBatch
    const ingestSql = {
      query: async <T = Record<string, unknown>>(
        text: string,
        params?: unknown[]
      ) => {
        const rows = await ctx.sql<T>(text, params)

        return { rows: [...rows] }
      },
    }

    await ingestGursSnapshot(ingestSql, batch)
    await runDeriveStageAndActivate(ingestSql, batch.snapshotId)
  })

  runner.registerHandler("build-pmtiles", async (ctx: JobHandlerContext) => {
    const zoom =
      typeof (ctx.job.payload as { zoom?: unknown }).zoom === "number"
        ? (ctx.job.payload as { zoom: number }).zoom
        : 15
    const tileSql = {
      query: async <T = Record<string, unknown>>(
        text: string,
        params?: unknown[]
      ) => {
        const rows = await ctx.sql<T>(text, params)

        return { rows: [...rows] }
      },
    }
    const archives = await buildGursPmtilesArchives(tileSql, zoom)
    logger.info("Built GURS PMTiles archives", {
      layers: archives.map((a) => ({
        layer: a.layer,
        tiles: a.entries.length,
        meanTileBytes: Math.round(a.meanTileBytes),
      })),
    })
  })

  return runner
}

import {
  startOutboxScheduler,
  startTelemetryScheduler,
} from "./outbox-worker.js"

export async function bootstrapWorker(sql: SqlExecutor): Promise<void> {
  const runner = createWorkerRunner(sql)
  const outboxSql = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: unknown[]
    ) => {
      const rows = await sql<T>(text, params)

      return {
        rows: [...rows],
        rowCount: rows.length,
      }
    },
  }
  const stopOutboxScheduler = startOutboxScheduler(outboxSql, {
    onError: (err) => {
      logger.error("Outbox scheduler cycle failed", {
        error: err instanceof Error ? err.message : String(err),
      })
    },
  })
  const stopTelemetryScheduler = startTelemetryScheduler(outboxSql, {
    onError: (err) => {
      logger.error("Telemetry scheduler cycle failed", {
        error: err instanceof Error ? err.message : String(err),
      })
    },
  })
  logger.info("Starting background worker service", {
    queues: runner["queues"],
  })

  runner.start()

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, draining in-flight jobs...`)
    stopOutboxScheduler()
    stopTelemetryScheduler()
    await runner.stop()
    logger.info("Worker drained successfully. Exiting.")
    // eslint-disable-next-line unicorn/no-process-exit
    process.exit(0)
  }

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM")
  })
  process.on("SIGINT", () => {
    void shutdown("SIGINT")
  })
}

export {
  createCrmOutboxDispatcher,
  createCrmOutboxSubscriber,
  drainAllPendingBrands,
  runDailyGatedCrmPrune,
  runDailyTelemetryCycle,
  startOutboxScheduler,
  startTelemetryScheduler,
} from "./outbox-worker.js"
