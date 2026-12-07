import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"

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
  buildAnalizaReportPdf,
  buildGursPmtilesArchives,
  computeArtifactSha256,
  type ElaborateV1,
  ingestGursSnapshot,
  runDeriveStageAndActivate,
  type GursSnapshotBatch,
} from "@itservant/mod-cadastre"
import { createLogging } from "@repo/logging"

const execFileAsync = promisify(execFile)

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
      "export-dxf",
      "export-gpkg",
      "export-pdf",
      "gurs.incremental_sync",
      "gurs.monthly_reconcile",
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

  const runCadastreExport = async (ctx: JobHandlerContext) => {
    const payload = ctx.job.payload as {
      elaborate: ElaborateV1
      exporterVersion?: string
    }
    const exporterVersion = payload.exporterVersion ?? "1.0.0"
    const contentHash = computeArtifactSha256(
      payload.elaborate,
      exporterVersion
    )
    const dir = await mkdtemp(path.join(tmpdir(), "gp-export-"))
    try {
      const inputJson = path.join(dir, "elaborate.json")
      const dxfOut = path.join(dir, `${contentHash}.dxf`)
      const gpkgOut = path.join(dir, `${contentHash}.gpkg`)
      await writeFile(inputJson, JSON.stringify(payload.elaborate), "utf8")
      const scriptPath = path.resolve(
        import.meta.dirname ?? ".",
        "../python/export_dxf.py"
      )
      await execFileAsync(
        process.env.PYTHON_BIN ?? "python3",
        [
          scriptPath,
          "--input",
          inputJson,
          "--dxf-out",
          dxfOut,
          "--gpkg-out",
          gpkgOut,
          "--exporter-version",
          exporterVersion,
        ],
        { timeout: 45_000 }
      )
      const outDir =
        process.env.EXPORT_OUT_DIR?.trim() ??
        path.join(tmpdir(), "geopodatki-artifacts")
      const { mkdir, copyFile } = await import("node:fs/promises")
      await mkdir(path.join(outDir, "dxf"), { recursive: true })
      await mkdir(path.join(outDir, "gpkg"), { recursive: true })
      await copyFile(dxfOut, path.join(outDir, "dxf", `${contentHash}.dxf`))
      await copyFile(gpkgOut, path.join(outDir, "gpkg", `${contentHash}.gpkg`))
      logger.info("Generated and persisted DXF/GPKG export", {
        contentHash,
        exporterVersion,
        outDir,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  runner.registerHandler("export-dxf", runCadastreExport)
  runner.registerHandler("export-gpkg", runCadastreExport)
  runner.registerHandler("export-pdf", async (ctx: JobHandlerContext) => {
    const payload = ctx.job.payload as {
      elaborate: ElaborateV1
      exporterVersion?: string
      generatedDateSl?: string
    }
    const result = buildAnalizaReportPdf(payload.elaborate, {
      exporterVersion: payload.exporterVersion,
      generatedDateSl: payload.generatedDateSl,
    })
    const outDir =
      process.env.EXPORT_OUT_DIR?.trim() ??
      path.join(tmpdir(), "geopodatki-artifacts")
    const { mkdir } = await import("node:fs/promises")
    await mkdir(path.join(outDir, "pdf"), { recursive: true })
    await writeFile(
      path.join(outDir, "pdf", `${result.contentHash}.pdf`),
      result.pdfBytes
    )
    logger.info("Generated and persisted Porocilo PDF export", {
      contentHash: result.contentHash,
      objectKey: result.objectKey,
      bytes: result.pdfBytes.length,
    })
  })

  runner.registerHandler(
    "gurs.incremental_sync",
    async (ctx: JobHandlerContext) => {
      const res = await runIncrementalGursDeltaSync(ctx.sql)
      logger.info("Completed GURS incremental delta sync", res)
    }
  )

  runner.registerHandler(
    "gurs.monthly_reconcile",
    async (ctx: JobHandlerContext) => {
      const now = new Date()
      const fallbackIso = now.toISOString().slice(0, 10)
      const snapshotId =
        typeof (ctx.job.payload as { snapshotId?: unknown }).snapshotId ===
        "string"
          ? (ctx.job.payload as { snapshotId: string }).snapshotId
          : `gurs-kn-${fallbackIso}`
      await ctx.sql("SELECT cadastre.activate_snapshot($1)", [snapshotId])
      await ctx.sql("ANALYZE cadastre.parcels; ANALYZE cadastre.buildings;")
      logger.info("Completed monthly GURS reconciliation", { snapshotId })
    }
  )

  return runner
}

import {
  runIncrementalGursDeltaSync,
  startGursSyncScheduler,
} from "./gurs-sync-scheduler.js"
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
  const stopGursSyncScheduler = startGursSyncScheduler(sql, {
    onIncremental: (res) => {
      logger.info("Daily GURS delta sync finished", res)
    },
    onMonthly: (snapshotId) => {
      logger.info("Monthly GURS reconciliation finished", { snapshotId })
    },
    onError: (err) => {
      logger.error("GURS sync scheduler cycle failed", {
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
    stopGursSyncScheduler()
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
