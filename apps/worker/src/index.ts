import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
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
import {
  enqueueEmailJob,
  sendTransactionalEmail,
  type EmailSendJobPayload,
} from "@itservant/mod-ops/email"
import { closeAllAppDbs, getAppDb } from "@repo/db"
import { createLogging } from "@repo/logging"

import { runBillingDunningTick } from "./billing-dunning.js"
import { syncFursLegalEntityRegistry } from "./furs-registry-sync.js"
import {
  runIncrementalGursDeltaSync,
  startGursSyncScheduler,
} from "./gurs-sync-scheduler.js"
import { processMinimaxAccountingOutbox } from "./minimax-outbox-worker.js"
import {
  startOutboxScheduler,
  startTelemetryScheduler,
  type TransactionalOutboxSqlClient,
} from "./outbox-worker.js"
import { runPisrsWatchdog } from "./pisrs-watch.js"
import { reconcileRevolutSepaTransactions } from "./revolut-sepa-reconciler.js"
import {
  computePublicRoadFrontage,
  ingestGursValuationRen,
  ingestMnvpOppnDpn,
  ingestNapGtfsTransit,
  type GtfsStopInput,
  type GtfsTransitTarget,
  type GursValuationRenInput,
  type MnvpSpatialActInput,
  type PublicRoadFrontageInput,
} from "./s50-open-datasets-ingest.js"
import {
  guardOpnEupGeometryHashes,
  ingestDeliStavbAndProstori,
  ingestEvrdRnpdProtectionRegimes,
  ingestGursEtnTransactions,
  precomputeGursDmrUrbanTerrain,
  type DeliStavbUnitInput,
  type EtnTransactionInput as S51EtnTransactionInput,
  type ProtectionRegimeInput,
  type UrbanDmrSampleInput,
} from "./s51-etl-ingest.js"
import { runSepaProformaLifecycle } from "./sepa-proforma-lifecycle.js"
import {
  ingestAkosTelecomCoverage,
  ingestEtnMarketMedians,
  ingestParcelAccessibility,
  ingestParcelLidarSolar,
  type AkosTelecomInput,
  type EtnTransactionInput,
  type ParcelAccessibilityTarget,
  type ParcelLidarInput,
} from "./wave-b-ingest.js"

const execFileAsync = promisify(execFile)

const { logger } = createLogging({
  serviceName: "worker",
  environment: process.env.NODE_ENV ?? "development",
})

export function createWorkerRunner(
  sql: SqlExecutor,
  geoSql: SqlExecutor = sql
): WorkerRunner {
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
      "email.send",
      "revolut.reconcile_sepa",
      "billing.dunning_tick",
      "minimax.sync_outbox",
      "furs.sync_registry",
      "legal.pisrs_watch",
      "sepa.proforma_lifecycle",
      "waveb.etn_ingest",
      "waveb.accessibility_compute",
      "waveb.lidar_solar_compute",
      "waveb.akos_telecom_ingest",
      "s50.ren_valuation_ingest",
      "s50.road_frontage_compute",
      "s50.gtfs_transit_ingest",
      "s50.oppn_dpn_ingest",
      "s51.evrd_rnpd_ingest",
      "s51.deli_stavb_prostori_ingest",
      "s51.etn_transactions_ingest",
      "s51.dmr_urban_terrain",
      "s51.opn_eup_hash_guard",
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

  runner.registerHandler(
    "ingest-gurs",
    async (payload: GursSnapshotBatch, _ctx: JobHandlerContext) => {
      const ingestSql = {
        query: async <T = Record<string, unknown>>(
          text: string,
          params?: unknown[]
        ) => {
          const rows = await geoSql<T>(text, params)

          return { rows: [...rows] }
        },
      }

      await ingestGursSnapshot(ingestSql, payload)
      await runDeriveStageAndActivate(ingestSql, payload.snapshotId)
    }
  )

  runner.registerHandler(
    "build-pmtiles",
    async (payload: { zoom?: unknown }, _ctx: JobHandlerContext) => {
      const zoom = typeof payload?.zoom === "number" ? payload.zoom : 15
      const tileSql = {
        query: async <T = Record<string, unknown>>(
          text: string,
          params?: unknown[]
        ) => {
          const rows = await geoSql<T>(text, params)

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
    }
  )

  const runCadastreExport = async (
    payload: {
      elaborate: ElaborateV1
      exporterVersion?: string
    },
    _ctx: JobHandlerContext
  ) => {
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
  runner.registerHandler(
    "export-pdf",
    async (
      payload: {
        elaborate: ElaborateV1
        exporterVersion?: string
        generatedDateSl?: string
      },
      _ctx: JobHandlerContext
    ) => {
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
    }
  )

  runner.registerHandler(
    "gurs.incremental_sync",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      const res = await runIncrementalGursDeltaSync(geoSql)
      logger.info("Completed GURS incremental delta sync", res)
    }
  )

  runner.registerHandler(
    "furs.sync_registry",
    async (payload: { csvUrl?: string }, _ctx: JobHandlerContext) => {
      await syncFursLegalEntityRegistry({
        sql,
        csvUrl: payload?.csvUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "legal.pisrs_watch",
    async (payload: { pisrsApiUrl?: string }, _ctx: JobHandlerContext) => {
      await runPisrsWatchdog({
        geoSql,
        pisrsApiUrl: payload?.pisrsApiUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "sepa.proforma_lifecycle",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await runSepaProformaLifecycle({ sql, logger })
    }
  )

  runner.registerHandler(
    "gurs.monthly_reconcile",
    async (payload: { snapshotId?: unknown }, _ctx: JobHandlerContext) => {
      const now = new Date()
      const fallbackIso = now.toISOString().slice(0, 10)
      const snapshotId =
        typeof payload?.snapshotId === "string"
          ? payload.snapshotId
          : `gurs-kn-${fallbackIso}`
      await geoSql("SELECT cadastre_meta.activate_snapshot($1)", [snapshotId])
      await geoSql("ANALYZE cadastre.parcels; ANALYZE cadastre.buildings;")
      logger.info("Completed monthly GURS reconciliation", { snapshotId })
    }
  )

  let emailBucketTokens = 10
  let emailBucketLastRefillMs = Date.now()
  const takeEmailRateToken = async (): Promise<void> => {
    const nowMs = Date.now()
    const elapsedSec = (nowMs - emailBucketLastRefillMs) / 1000
    if (elapsedSec > 0) {
      emailBucketTokens = Math.min(10, emailBucketTokens + elapsedSec * 8)
      emailBucketLastRefillMs = nowMs
    }
    if (emailBucketTokens < 1) {
      const waitMs = Math.ceil(((1 - emailBucketTokens) / 8) * 1000)
      await new Promise((r) => setTimeout(r, waitMs))
      emailBucketTokens = 0
      emailBucketLastRefillMs = Date.now()
    } else {
      emailBucketTokens -= 1
    }
  }

  runner.registerHandler(
    "email.send",
    async (payload: EmailSendJobPayload, ctx: JobHandlerContext) => {
      await takeEmailRateToken()
      const pgClient = {
        query: async (text: string, params?: unknown[]) => ({
          rows: [...(await sql(text, params))],
        }),
      }
      const result = await sendTransactionalEmail(payload, {
        jobId: String(ctx.job?.id ?? ctx.job?.attempts ?? Date.now()),
        db: pgClient,
      })
      if (result.deadLetter) {
        logger.warn("email.send dead-lettered and recipient suppressed", {
          to: payload.to,
          template: payload.templatePayload.template,
          statusCode: result.statusCode,
        })

        return
      }
      if (!result.sent && result.retryable) {
        if (result.retryAfterSeconds && ctx.job?.id) {
          try {
            await sql(
              `UPDATE core.job_queue
               SET run_at = now() + make_interval(secs => $2)
               WHERE id = $1`,
              [ctx.job.id, result.retryAfterSeconds]
            )
          } catch {
            // Non-fatal
          }
        }
        throw new Error(
          result.error ??
            `Resend transient failure (${String(result.statusCode ?? 0)})`
        )
      }
      logger.info("Processed email.send job", {
        to: payload.to,
        template: payload.templatePayload.template,
        mode: result.mode,
      })
    }
  )

  runner.registerHandler(
    "ops.paid_artifact_sla_check",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      let overdueRows: readonly {
        order_id: string
        buyer_email: string | null
      }[]
      try {
        overdueRows = await sql<{
          order_id: string
          buyer_email: string | null
        }>(
          `SELECT o.id AS order_id, o.buyer_email
           FROM core.orders o
           WHERE o.status = 'paid'
             AND o.created_at < now() - interval '10 minutes'
             AND NOT EXISTS (
               SELECT 1 FROM ops.order_ext oe
               WHERE oe.order_id = o.id AND oe.artifact_ready = true
             )
           LIMIT 20`
        )
      } catch {
        overdueRows = []
      }
      const adminEmail =
        process.env.OPS_ALERT_EMAIL?.trim() ||
        process.env.SMTP_NOTIFY_TO?.trim() ||
        "podpora@geopodatki.si"
      const pgClient = {
        query: async (text: string, params?: unknown[]) => ({
          rows: [...(await sql(text, params))],
        }),
      }
      for (const row of overdueRows) {
        await enqueueEmailJob(
          pgClient,
          {
            to: adminEmail,
            templatePayload: {
              template: "admin_ops_alert",
              alertKind: "paid_no_artifact_sla",
              titleSl: "Plačano naročilo brez dokumenta > 10 min",
              detailsSl: `Naročilo ${row.order_id} je plačano že več kot 10 minut brez pripravljenega dokumenta.`,
              orderId: row.order_id,
            },
          },
          `ops-sla-no-artifact:${row.order_id}`
        )
      }
      logger.info("Completed paid_no_artifact_sla check", {
        overdueCount: overdueRows.length,
      })
    }
  )

  runner.registerHandler(
    "revolut.reconcile_sepa",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await reconcileRevolutSepaTransactions({ sql, logger })
    }
  )

  runner.registerHandler(
    "billing.dunning_tick",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await runBillingDunningTick({ sql, logger })
    }
  )

  runner.registerHandler(
    "minimax.sync_outbox",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await processMinimaxAccountingOutbox({ sql, logger })
    }
  )

  runner.registerHandler(
    "waveb.etn_ingest",
    async (
      payload: {
        transactions?: readonly EtnTransactionInput[]
        csvText?: string
        etnCsvUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestEtnMarketMedians({
        geoSql,
        transactions: payload?.transactions,
        csvText: payload?.csvText,
        etnCsvUrl: payload?.etnCsvUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "waveb.accessibility_compute",
    async (
      payload: {
        targets?: readonly ParcelAccessibilityTarget[]
        valhallaUrl?: string
        osrmUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestParcelAccessibility({
        geoSql,
        targets: payload?.targets ?? [],
        valhallaUrl: payload?.valhallaUrl,
        osrmUrl: payload?.osrmUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "waveb.lidar_solar_compute",
    async (
      payload: { parcels?: readonly ParcelLidarInput[] },
      _ctx: JobHandlerContext
    ) => {
      await ingestParcelLidarSolar({
        geoSql,
        parcels: payload?.parcels ?? [],
        logger,
      })
    }
  )

  runner.registerHandler(
    "waveb.akos_telecom_ingest",
    async (
      payload: {
        records?: readonly AkosTelecomInput[]
        csvText?: string
        akosUrl?: string
        snapshotDate?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestAkosTelecomCoverage({
        geoSql,
        records: payload?.records,
        csvText: payload?.csvText,
        akosUrl: payload?.akosUrl,
        snapshotDate: payload?.snapshotDate,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s50.ren_valuation_ingest",
    async (
      payload: {
        records?: readonly GursValuationRenInput[]
        csvText?: string
        renUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestGursValuationRen({
        geoSql,
        records: payload?.records,
        csvText: payload?.csvText,
        renUrl: payload?.renUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s50.road_frontage_compute",
    async (
      payload: {
        targets?: readonly PublicRoadFrontageInput[]
        rpeWfsUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await computePublicRoadFrontage({
        geoSql,
        targets: payload?.targets,
        rpeWfsUrl: payload?.rpeWfsUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s50.gtfs_transit_ingest",
    async (
      payload: {
        targets?: readonly GtfsTransitTarget[]
        stops?: readonly GtfsStopInput[]
        gtfsCsvText?: string
        gtfsStopsUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestNapGtfsTransit({
        geoSql,
        targets: payload?.targets,
        stops: payload?.stops,
        gtfsCsvText: payload?.gtfsCsvText,
        gtfsStopsUrl: payload?.gtfsStopsUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s50.oppn_dpn_ingest",
    async (
      payload: {
        records?: readonly MnvpSpatialActInput[]
        mnvpWfsUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestMnvpOppnDpn({
        geoSql,
        records: payload?.records,
        mnvpWfsUrl: payload?.mnvpWfsUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s51.evrd_rnpd_ingest",
    async (
      payload: {
        records?: readonly ProtectionRegimeInput[]
        evrdUrl?: string
        backfillExisting?: boolean
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestEvrdRnpdProtectionRegimes({
        geoSql,
        records: payload?.records,
        evrdUrl: payload?.evrdUrl,
        backfillExisting: payload?.backfillExisting,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s51.deli_stavb_prostori_ingest",
    async (
      payload: {
        units?: readonly DeliStavbUnitInput[]
        koIds?: readonly number[]
        wfsBaseUrl?: string
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestDeliStavbAndProstori({
        geoSql,
        units: payload?.units,
        koIds: payload?.koIds,
        wfsBaseUrl: payload?.wfsBaseUrl,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s51.etn_transactions_ingest",
    async (
      payload: {
        records?: readonly S51EtnTransactionInput[]
        salesCsvText?: string
        rentalsCsvText?: string
        salesUrl?: string
        rentalsUrl?: string
        maxAgeMonths?: number
      },
      _ctx: JobHandlerContext
    ) => {
      await ingestGursEtnTransactions({
        geoSql,
        records: payload?.records,
        salesCsvText: payload?.salesCsvText,
        rentalsCsvText: payload?.rentalsCsvText,
        salesUrl: payload?.salesUrl,
        rentalsUrl: payload?.rentalsUrl,
        maxAgeMonths: payload?.maxAgeMonths,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s51.dmr_urban_terrain",
    async (
      payload: {
        samples?: readonly UrbanDmrSampleInput[]
        municipalityCodes?: readonly string[]
      },
      _ctx: JobHandlerContext
    ) => {
      await precomputeGursDmrUrbanTerrain({
        geoSql,
        samples: payload?.samples,
        municipalityCodes: payload?.municipalityCodes,
        logger,
      })
    }
  )

  runner.registerHandler(
    "s51.opn_eup_hash_guard",
    async (
      payload: {
        municipalityCodes?: readonly string[]
      },
      _ctx: JobHandlerContext
    ) => {
      await guardOpnEupGeometryHashes({
        geoSql,
        municipalityCodes: payload?.municipalityCodes,
        logger,
      })
    }
  )

  return runner
}

interface PgPoolLike {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => Promise<{ rows: T[]; rowCount?: number | null }>
  connect?: () => Promise<{
    query: <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ) => Promise<{ rows: T[]; rowCount?: number | null }>
    release: () => void
  }>
}

function createTransactionalClientFromPool(
  pool: PgPoolLike
): TransactionalOutboxSqlClient {
  return {
    query: (text, params) => pool.query(text, params),
    runInTransaction: async (fn) => {
      if (!pool.connect) {
        await pool.query("BEGIN")
        try {
          const out = await fn({ query: (t, p) => pool.query(t, p) })
          await pool.query("COMMIT")

          return out
        } catch (error) {
          await pool.query("ROLLBACK")
          throw error
        }
      }
      const client = await pool.connect()
      try {
        await client.query("BEGIN")
        const out = await fn({
          query: (t, p) => client.query(t, p),
        })
        await client.query("COMMIT")

        return out
      } catch (error) {
        await client.query("ROLLBACK")
        throw error
      } finally {
        client.release()
      }
    },
  }
}

export async function bootstrapWorker(
  sql: SqlExecutor,
  options?: {
    geoSql?: SqlExecutor
    outboxClient?: TransactionalOutboxSqlClient
    onShutdown?: () => Promise<void>
  }
): Promise<void> {
  const geoSql = options?.geoSql ?? sql
  const runner = createWorkerRunner(sql, geoSql)
  const outboxSql: TransactionalOutboxSqlClient = options?.outboxClient ?? {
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
  const stopGursSyncScheduler = startGursSyncScheduler(geoSql, {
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

  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? "3004")
  const healthServer = createServer((req, res) => {
    if (req.url === "/health" || req.url === "/api/health") {
      const now = new Date()
      res.writeHead(200, { "content-type": "application/json" })
      res.end(
        JSON.stringify({
          status: "ok",
          service: "worker",
          timestamp: now.toISOString(),
        })
      )

      return
    }
    res.writeHead(404)
    res.end()
  })
  healthServer.listen(
    Number.isFinite(healthPort) && healthPort > 0 ? healthPort : 3004,
    "0.0.0.0"
  )

  logger.info("Starting background worker service", {
    queues: runner["queues"],
    healthPort,
  })

  runner.start()

  const revolutTimer = setInterval(
    async () => {
      try {
        await reconcileRevolutSepaTransactions({ sql, logger })
      } catch (err) {
        logger.error("Revolut SEPA reconciliation cycle failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    },
    15 * 60 * 1000
  )

  const dunningTimer = setInterval(
    async () => {
      try {
        await runBillingDunningTick({ sql, logger })
      } catch (err) {
        logger.error("Billing dunning cycle failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    },
    60 * 60 * 1000
  )

  const minimaxTimer = setInterval(
    async () => {
      try {
        await processMinimaxAccountingOutbox({ sql, logger })
      } catch (err) {
        logger.error("Minimax accounting outbox cycle failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    },
    5 * 60 * 1000
  )

  const sepaLifecycleTimer = setInterval(
    async () => {
      try {
        await runSepaProformaLifecycle({ sql, logger })
      } catch (err) {
        logger.error("SEPA proforma lifecycle cycle failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    },
    60 * 60 * 1000
  )

  let lastFursSyncDate = ""
  let lastPisrsWatchDate = ""
  const ljubljanaFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Ljubljana",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  const dailyLifecycleCronTimer = setInterval(async () => {
    const parts = ljubljanaFormatter.formatToParts(new Date())
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
    const dateKey = `${get("year")}-${get("month")}-${get("day")}`
    const weekday = get("weekday")
    const hour = Number(get("hour"))
    const minute = Number(get("minute"))

    if (hour === 3 && minute >= 15 && lastFursSyncDate !== dateKey) {
      lastFursSyncDate = dateKey
      try {
        await syncFursLegalEntityRegistry({ sql, logger })
      } catch (err) {
        logger.error("Nightly FURS legal-entity CSV sync failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    if (weekday === "Mon" && hour === 6 && lastPisrsWatchDate !== dateKey) {
      lastPisrsWatchDate = dateKey
      try {
        await runPisrsWatchdog({ geoSql, logger })
      } catch (err) {
        logger.error("Weekly PISRS watchdog failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }, 60 * 1000)

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info(`Received ${signal}, draining in-flight jobs...`)
    clearInterval(revolutTimer)
    clearInterval(dunningTimer)
    clearInterval(minimaxTimer)
    clearInterval(sepaLifecycleTimer)
    clearInterval(dailyLifecycleCronTimer)
    stopOutboxScheduler()
    stopTelemetryScheduler()
    stopGursSyncScheduler()
    await runner.stop()
    await new Promise<void>((resolve) => {
      healthServer.close(() => resolve())
    })
    if (options?.onShutdown) {
      await options.onShutdown()
    }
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

async function startWorkerFromEnv() {
  if (
    process.env.NODE_ENV?.trim().toLowerCase() === "production" &&
    process.env.PAYMENT_MODE?.trim().toLowerCase() === "live"
  ) {
    const authSecret = process.env.BETTER_AUTH_SECRET?.trim()
    if (
      !authSecret ||
      authSecret.length < 32 ||
      authSecret.toLowerCase().includes("dev-geopodatki")
    ) {
      throw new Error(
        "FATAL: BETTER_AUTH_SECRET must be >= 32 chars and non-default in production live mode."
      )
    }
    const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
    if (!stripeWebhookSecret || !stripeWebhookSecret.startsWith("whsec_")) {
      throw new Error(
        "FATAL: STRIPE_WEBHOOK_SECRET must be set in production live mode."
      )
    }
    const iban = process.env.SEPA_RECIPIENT_IBAN?.replaceAll(
      /\s+/g,
      ""
    ).toUpperCase()
    if (!iban || iban.length < 15 || iban.startsWith("LT00")) {
      throw new Error(
        "FATAL: SEPA_RECIPIENT_IBAN must be configured (not LT00...) in production live mode."
      )
    }
  }

  const appUrl =
    process.env.DATABASE_URL_APP?.trim() || process.env.DATABASE_URL?.trim()
  if (!appUrl) {
    logger.error(
      "DATABASE_URL_APP (or DATABASE_URL) is required to start worker."
    )
    // eslint-disable-next-line unicorn/no-process-exit
    process.exit(1)
  }
  const geoUrl = process.env.DATABASE_URL_GEO?.trim() || appUrl

  const appDb = getAppDb(appUrl) as unknown as { $client?: PgPoolLike }
  const geoDb = getAppDb(geoUrl) as unknown as { $client?: PgPoolLike }
  const appPool = appDb.$client
  const geoPool = geoDb.$client
  if (!appPool || !geoPool) {
    throw new Error("Failed to initialize PostgreSQL pools for worker.")
  }

  const appSql: SqlExecutor = async <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => {
    const res = await appPool.query<T>(text, params)

    return res.rows
  }
  const geoSql: SqlExecutor = async <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => {
    const res = await geoPool.query<T>(text, params)

    return res.rows
  }

  await bootstrapWorker(appSql, {
    geoSql,
    outboxClient: createTransactionalClientFromPool(appPool),
    onShutdown: async () => {
      await closeAllAppDbs()
    },
  })
}

const isDirectEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href

if (isDirectEntrypoint) {
  process.on("unhandledRejection", (reason) => {
    logger.error("Unhandled promise rejection in worker", {
      error: reason instanceof Error ? reason.message : String(reason),
    })
  })
  try {
    await startWorkerFromEnv()
  } catch (error) {
    logger.error("Worker bootstrap failed", {
      error: error instanceof Error ? error.message : String(error),
    })
    // eslint-disable-next-line unicorn/no-process-exit
    process.exit(1)
  }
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
