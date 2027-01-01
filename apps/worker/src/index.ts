import { execFile } from "node:child_process"
import { randomBytes, randomUUID } from "node:crypto"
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
  JobQueue,
  type JobHandlerContext,
  orderExpireHandler,
  RetryAfterError,
  type SqlExecutor,
  WorkerRunner,
} from "@itservant/core/worker"
import {
  createAccountingErpAdapter,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"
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
  attachSepaProformaArtifacts,
  buildInvoicePdf,
  enqueueEmailJob,
  formatLjubljanaDateSl,
  formatShortOrderId,
  lookupSkuLabelSl,
  proformaNumberFromReference,
  sendTransactionalEmail,
  signInvoiceLinkToken,
  type EmailAttachment,
  type EmailSendJobPayload,
  type EmailTemplatePayload,
} from "@itservant/mod-ops/email"
import { closeAllAppDbs, getAppDb } from "@repo/db"
import { createLogging } from "@repo/logging"

import { runBillingDunningTick } from "./billing-dunning.js"
import {
  PdfRendererVersionMismatchError,
  checkPdfRendererVersion,
  putCompletedPdfToS3,
  type ExportPdfJobPayload,
} from "./export-pdf-guard.js"
import { syncFursLegalEntityRegistry } from "./furs-registry-sync.js"
import {
  runIncrementalGursDeltaSync,
  startGursSyncScheduler,
} from "./gurs-sync-scheduler.js"
import {
  runDatasetFreshnessWatch,
  runPisrsApiLegislationWatch,
} from "./legislative-dataset-watchdog.js"
import { sendOrderPaidUmamiEvent } from "./lib/umami-revenue.js"
import { processMinimaxAccountingOutbox } from "./minimax-outbox-worker.js"
import {
  startOutboxScheduler,
  startTelemetryScheduler,
  type TransactionalOutboxSqlClient,
} from "./outbox-worker.js"
import { runPisrsWatchdog } from "./pisrs-watch.js"
import { reconcileRevolutSepaTransactions } from "./revolut-sepa-reconciler.js"
import { archiveInvoicePdfToS3 } from "./s3-invoice-archive.js"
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
  geoSql: SqlExecutor = sql,
  options: { paymentPool?: PgPoolLike } = {}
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
      "email.order_paid",
      "accounting.issue_invoice",
      "accounting.issue_credit_note",
      "entitlement.grant",
      "ops.paid_artifact_sla_check",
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
    async (payload: ExportPdfJobPayload, _ctx: JobHandlerContext) => {
      const versionGuard = checkPdfRendererVersion(payload.rendererVersion)
      if (!versionGuard.ok) {
        logger.warn("Requeueing export-pdf due to rendererVersion mismatch", {
          jobId: payload.jobId ?? payload.payloadKey ?? null,
          expectedVersion: versionGuard.expectedVersion,
          activeVersion: versionGuard.activeVersion,
        })
        throw new PdfRendererVersionMismatchError(
          versionGuard.expectedVersion,
          versionGuard.activeVersion
        )
      }

      if (payload.prewarm && !payload.elaborate) {
        logger.info(
          "Skipping legacy export-pdf prewarm job without elaborate payload",
          {
            jobId: payload.jobId ?? payload.payloadKey ?? null,
            orderId: payload.orderId ?? null,
          }
        )

        return
      }

      if (!payload.elaborate) {
        throw new Error(
          `export-pdf job ${payload.jobId ?? payload.payloadKey ?? "unknown"} missing elaborate payload`
        )
      }

      const result = buildAnalizaReportPdf(payload.elaborate as ElaborateV1, {
        exporterVersion: payload.exporterVersion,
        generatedDateSl: payload.generatedDateSl,
      })

      if (payload.s3CacheKey) {
        const s3Res = await putCompletedPdfToS3(
          payload.s3CacheKey,
          result.pdfBytes,
          versionGuard.activeVersion
        )
        logger.info("Generated and atomically uploaded PDF export to S3", {
          contentHash: result.contentHash,
          s3CacheKey: payload.s3CacheKey,
          uploaded: s3Res.uploaded,
          sha256: s3Res.sha256,
          bytes: result.pdfBytes.length,
        })

        return
      }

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
      // B3: proforma executive emails carry the scannable EPC QR PNG + branded
      // Proforma PDF; any artifact failure degrades back to the plain email.
      let enriched = payload
      try {
        enriched = await attachSepaProformaArtifacts(payload)
      } catch (err) {
        logger.warn("email.send failed to attach SEPA proforma artifacts", {
          to: payload.to,
          template: payload.templatePayload.template,
          error: err instanceof Error ? err.message : String(err),
        })
      }
      if (enriched.templatePayload.template === "order_sepa_instructions") {
        const sepaPayload = enriched.templatePayload
        const existingAccountUrl = sepaPayload.accountUrl ?? ""
        if (!existingAccountUrl.includes("/api/auth/magic-link/verify")) {
          const appUrl = (
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          ).replace(/\/$/, "")
          try {
            const token = randomBytes(24).toString("hex")
            const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
            const expiresAt = expiresAtDate.toISOString()
            await sql(
              `INSERT INTO public."verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
               VALUES ($1, $2, $3, $4, now(), now())`,
              [
                randomUUID(),
                token,
                JSON.stringify({
                  email: payload.to.trim().toLowerCase(),
                  name: sepaPayload.buyerName ?? "",
                }),
                expiresAt,
              ]
            )
            enriched = {
              ...enriched,
              templatePayload: {
                ...sepaPayload,
                accountUrl: `${appUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/sl/racun")}`,
              },
            }
          } catch (err) {
            logger.warn(
              "email.send failed to mint SEPA account magic-link token",
              {
                orderId: sepaPayload.orderId,
                error: err instanceof Error ? err.message : String(err),
              }
            )
          }
        }
      }
      const result = await sendTransactionalEmail(enriched, {
        jobId: String(ctx.job?.id ?? ctx.job?.attempts ?? Date.now()),
        db: pgClient,
        dedupeKey: ctx.job?.dedupe_key ?? null,
      })
      if (result.mode === "deduped") {
        logger.info("email.send deduplicated (already delivered)", {
          to: payload.to,
          template: payload.templatePayload.template,
          dedupeKey: ctx.job?.dedupe_key ?? null,
          messageId: result.messageId ?? null,
        })

        return
      }
      if (result.deadLetter) {
        logger.warn("email.send dead-lettered and recipient suppressed", {
          to: payload.to,
          template: payload.templatePayload.template,
          statusCode: result.statusCode,
          error: result.error,
        })

        return
      }
      if (!result.sent && result.retryable) {
        // Typed Retry-After: the runner honours the provider's window instead
        // of overwriting run_at with exponential backoff (D12).
        throw new RetryAfterError(
          result.retryAfterSeconds ?? 60,
          result.error ??
            `Resend transient failure (${String(result.statusCode ?? 0)})`
        )
      }
      if (!result.sent) {
        logger.warn("email.send not delivered", {
          to: payload.to,
          template: payload.templatePayload.template,
          mode: result.mode,
          statusCode: result.statusCode,
          error: result.error,
        })

        return
      }
      logger.info("Processed email.send job", {
        to: payload.to,
        template: payload.templatePayload.template,
        mode: result.mode,
        messageId: result.messageId ?? null,
      })
    }
  )

  runner.registerHandler(
    "email.order_paid",
    async (
      payload: {
        orderId?: string
        buyerEmail?: string | null
        amountCents?: number
      },
      ctx: JobHandlerContext
    ) => {
      const orderId = payload.orderId?.trim()
      if (!orderId) {
        logger.warn("email.order_paid missing orderId", { jobId: ctx.job?.id })

        return
      }

      const orderRows = await sql<{
        order_id: string
        payment_state: string
        payment_method: string
        payment_reference_rf: string | null
        sku: string | null
        parcel_eid: string | null
        company_id: string | null
        email_sent_at: string | null
        amount_charged_cents: number | null
        unit_amount_cents: number | null
        buyer_email_normalized: string | null
        buyer_email: string | null
        ko_id: string | null
        parcel_number: string | null
        parcels_param: string | null
        parcel_numbers_json: unknown
        total_area_m2: string | null
        company_name: string | null
        company_tax_number: string | null
      }>(
        `SELECT o.order_id,
                o.payment_state,
                o.payment_method,
                o.payment_reference_rf,
                pv.sku,
                o.parcel_eid,
                o.company_id,
                o.email_sent_at::text AS email_sent_at,
                o.amount_charged_cents,
                COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                o.buyer_email_normalized,
                o.acquisition->>'buyerEmail' AS buyer_email,
                o.acquisition->>'koId' AS ko_id,
                o.acquisition->>'parcelNumber' AS parcel_number,
                o.acquisition->>'parcels' AS parcels_param,
                o.acquisition->'parcelNumbers' AS parcel_numbers_json,
                o.acquisition->>'totalAreaM2' AS total_area_m2,
                COALESCE(c.legal_name, o.billing_snapshot_json->>'legalName') AS company_name,
                COALESCE(c.tax_number, o.billing_snapshot_json->>'taxNumber') AS company_tax_number
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         LEFT JOIN ops.company c ON c.id = o.company_id
         WHERE o.order_id = $1
         LIMIT 1`,
        [orderId]
      )
      const order = orderRows[0]
      if (!order || order.payment_state !== "paid") {
        logger.info("email.order_paid skipped (order missing or unpaid)", {
          orderId,
          paymentState: order?.payment_state ?? null,
        })

        return
      }

      if (order.email_sent_at) {
        logger.info("email.order_paid skipped (already sent)", { orderId })

        return
      }

      // Authoritative server-side revenue telemetry (zero PII, non-blocking, <= 2s timeout).
      // Fires once per paid order across Stripe, Admin SEPA, and Revolut SEPA paths.
      const orderAmountCents = Number(
        order.amount_charged_cents ??
          payload.amountCents ??
          order.unit_amount_cents ??
          0
      )
      const orderSku = order.sku ?? "unknown"
      const isB2bUmamiFlow =
        Boolean(order.company_id) || orderSku.startsWith("b2b_")
      void sendOrderPaidUmamiEvent({
        amountCents: orderAmountCents,
        paymentMethod: order.payment_method,
        sku: orderSku,
        flow: isB2bUmamiFlow ? "b2b" : "b2c",
        promoUsed: false,
        isTestMode: Boolean(
          (order as { is_test_mode?: boolean | null }).is_test_mode
        ),
      })

      const buyerEmail = (
        order.buyer_email_normalized ??
        order.buyer_email ??
        payload.buyerEmail ??
        ""
      ).trim()
      if (!buyerEmail) {
        logger.warn("email.order_paid skipped (no buyerEmail)", { orderId })

        return
      }

      const stampEmailSentAt = async (): Promise<void> => {
        try {
          await sql(
            `UPDATE ops.order_ext
             SET email_sent_at = now()
             WHERE order_id = $1
               AND email_sent_at IS NULL`,
            [orderId]
          )
        } catch {
          // Non-fatal: dedupe is already enforced by ops.email_delivery_log
        }
      }

      const appUrl = (
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      ).replace(/\/$/, "")
      let koId: string | number | null = order.ko_id
      let parcelNumber: string | null = order.parcel_number

      if ((!koId || !parcelNumber) && order.parcel_eid?.trim()) {
        try {
          const pRows = await geoSql<{
            ko_id: number
            parcel_number: string
          }>(
            `SELECT ko_id, parcel_number
               FROM cadastre.parcels
               WHERE eid = $1
               LIMIT 1`,
            [order.parcel_eid.trim()]
          )
          if (pRows[0]) {
            koId = pRows[0].ko_id
            parcelNumber = pRows[0].parcel_number
          }
        } catch {
          // Non-fatal; fall back to /racun
        }
      }

      const hasParcelRoute =
        koId !== null &&
        koId !== undefined &&
        String(koId).trim().length > 0 &&
        Boolean(parcelNumber?.trim())
      const encodedKo = hasParcelRoute
        ? encodeURIComponent(String(koId).trim())
        : ""
      const encodedParcel = hasParcelRoute
        ? encodeURIComponent(parcelNumber!.trim().replaceAll("/", "-"))
        : ""
      const orderQuery = `?order=${encodeURIComponent(orderId)}`
      const analizaUrl = hasParcelRoute
        ? `${appUrl}/analiza/${encodedKo}/${encodedParcel}${orderQuery}`
        : `${appUrl}/racun`
      const entitlesCadArtifacts = [
        "dxf_only",
        "bundle_pdf_dxf",
        "bundle_deep_opn",
      ].includes(order.sku ?? "")
      const dxfDownloadUrl =
        hasParcelRoute && entitlesCadArtifacts
          ? `${appUrl}/analiza/${encodedKo}/${encodedParcel}/skica.dxf${orderQuery}`
          : null
      const gpkgDownloadUrl =
        hasParcelRoute && entitlesCadArtifacts
          ? `${appUrl}/analiza/${encodedKo}/${encodedParcel}/skica.gpkg${orderQuery}`
          : null
      const primaryParcelParts = (parcelNumber ?? "")
        .split("+")
        .map((p) => p.trim())
        .filter(Boolean)
      const mergedExtraParcels = (order.parcels_param ?? "")
        .split(/[+,]/)
        .map((p) => p.trim())
        .filter(Boolean)
      const jsonParcelNumbers = Array.isArray(order.parcel_numbers_json)
        ? order.parcel_numbers_json
            .filter((p): p is string => typeof p === "string")
            .map((p) => p.trim())
            .filter(Boolean)
        : []
      const allParcelNums = hasParcelRoute
        ? Array.from(
            new Set([
              ...primaryParcelParts,
              ...mergedExtraParcels,
              ...jsonParcelNumbers,
            ])
          )
        : []
      const parsedTotalArea = order.total_area_m2
        ? Number(order.total_area_m2)
        : NaN
      const totalAreaSuffix =
        Number.isFinite(parsedTotalArea) && parsedTotalArea > 0
          ? ` (${Math.round(parsedTotalArea).toLocaleString("sl-SI")} m²)`
          : ""
      const parcelLabel = hasParcelRoute
        ? allParcelNums.length > 1
          ? `k.o. ${String(koId).trim()} · parcele ${allParcelNums.join(", ")}${totalAreaSuffix}`
          : `k.o. ${String(koId).trim()} · parcela ${parcelNumber!.trim()}${totalAreaSuffix}`
        : null

      const amountEurCents = Number(
        order.amount_charged_cents ??
          payload.amountCents ??
          order.unit_amount_cents ??
          0
      )

      const isLiveMode =
        process.env.PAYMENT_MODE?.trim().toLowerCase() === "live"
      const isB2bOrder = Boolean(order.company_id && order.company_name)

      // In test mode only, attach the internal non-fiscal preview PDF (`R-...`).
      // In live mode, official fiscalized/SEPA invoices come strictly from Minimax
      // via `invoice_minimax_issued`.
      let attachments: EmailAttachment[] | undefined
      if (!isLiveMode) {
        try {
          const invoiceNumber = proformaNumberFromReference(
            order.payment_reference_rf ?? "",
            orderId
          ).replace(/^PR-/, "R-")
          const invoice = await buildInvoicePdf({
            documentNumber: invoiceNumber,
            orderId,
            orderShortId: formatShortOrderId(orderId),
            issuedAtSl: formatLjubljanaDateSl(new Date()),
            buyerName: order.company_name ?? undefined,
            buyerEmail,
            buyerTaxNumber: order.company_tax_number ?? undefined,
            reference: order.payment_reference_rf ?? "",
            paymentMethod: order.payment_method,
            isPaid: true,
            items: [
              {
                labelSl: lookupSkuLabelSl(order.sku),
                unitLabelSl: "paketna enota",
                qty: 1,
                unitAmountEur: amountEurCents / 100,
              },
            ],
            amountEurCents,
          })
          attachments = [
            {
              filename: `${invoiceNumber}.pdf`,
              content: invoice.pdfBytes,
              contentType: "application/pdf",
            },
          ]
        } catch (err) {
          logger.warn("email.order_paid failed to build invoice PDF", {
            orderId,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      const invoiceLinkSecret =
        process.env.INVOICE_LINK_SECRET?.trim() ||
        process.env.BETTER_AUTH_SECRET?.trim() ||
        ""
      const invoiceDownloadUrl =
        isB2bOrder && invoiceLinkSecret
          ? `${appUrl}/api/account/orders/${encodeURIComponent(orderId)}/proforma?token=${encodeURIComponent(
              signInvoiceLinkToken(orderId, invoiceLinkSecret)
            )}`
          : null

      await takeEmailRateToken()
      const pgClient = {
        query: async (text: string, params?: unknown[]) => ({
          rows: [...(await sql(text, params))],
        }),
      }
      const isB2bSubOrPack =
        isB2bOrder &&
        (!hasParcelRoute ||
          order.sku?.startsWith("b2b_") ||
          order.sku?.startsWith("pack_"))

      const mintMagicLink = async (
        callbackPath: string
      ): Promise<string | null> => {
        try {
          const token = randomBytes(24).toString("hex")
          const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
          const expiresAt = expiresAtDate.toISOString()
          await sql(
            `INSERT INTO public."verification" (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, now(), now())`,
            [
              randomUUID(),
              token,
              JSON.stringify({
                email: buyerEmail.toLowerCase(),
                name: order.company_name ?? "",
              }),
              expiresAt,
            ]
          )

          return `${appUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(callbackPath)}`
        } catch (err) {
          logger.warn("email.order_paid failed to mint magic-link token", {
            orderId,
            callbackPath,
            error: err instanceof Error ? err.message : String(err),
          })

          return null
        }
      }

      const analizaMagicUrl =
        hasParcelRoute && !isB2bSubOrPack
          ? await mintMagicLink(
              `/sl/analiza/${encodedKo}/${encodedParcel}?order=${encodeURIComponent(orderId)}`
            )
          : null
      const accountMagicUrl = await mintMagicLink("/sl/racun")

      const mergedParcelFields =
        allParcelNums.length > 1
          ? {
              parcelNumbers: allParcelNums,
              koId: String(koId).trim(),
              totalAreaM2: Number.isFinite(parsedTotalArea)
                ? parsedTotalArea
                : null,
            }
          : undefined
      const templatePayload: EmailTemplatePayload = isB2bOrder
        ? {
            template: "order_confirmed_b2b",
            orderId,
            amountEurCents,
            companyName: order.company_name!,
            taxNumber: order.company_tax_number ?? "",
            parcelLabel,
            ...mergedParcelFields,
            pdfUrl: isB2bSubOrPack ? null : analizaUrl,
            ...(dxfDownloadUrl && { dxfUrl: dxfDownloadUrl }),
            ...(gpkgDownloadUrl && { gpkgUrl: gpkgDownloadUrl }),
            ...(invoiceDownloadUrl && { invoiceUrl: invoiceDownloadUrl }),
            ...((isB2bSubOrPack
              ? accountMagicUrl
              : (analizaMagicUrl ?? accountMagicUrl)) && {
              magicLoginUrl: isB2bSubOrPack
                ? accountMagicUrl!
                : (analizaMagicUrl ?? accountMagicUrl)!,
            }),
            isSubscriptionOrPack: Boolean(isB2bSubOrPack),
            accountUrl: accountMagicUrl ?? `${appUrl}/racun`,
          }
        : {
            template: "order_confirmed_b2c",
            orderId,
            amountEurCents,
            parcelLabel,
            ...mergedParcelFields,
            packageType: order.sku,
            sku: order.sku,
            ...((analizaMagicUrl ?? accountMagicUrl) && {
              magicLoginUrl: (analizaMagicUrl ?? accountMagicUrl)!,
            }),
            accountUrl: accountMagicUrl ?? `${appUrl}/racun`,
            ...(order.sku === "dxf_only"
              ? {
                  dxfUrl: dxfDownloadUrl ?? analizaUrl,
                  ...(gpkgDownloadUrl && { gpkgUrl: gpkgDownloadUrl }),
                }
              : {
                  pdfUrl: analizaUrl,
                  ...(dxfDownloadUrl && { dxfUrl: dxfDownloadUrl }),
                  ...(gpkgDownloadUrl && { gpkgUrl: gpkgDownloadUrl }),
                }),
          }
      const result = await sendTransactionalEmail(
        {
          to: buyerEmail,
          ...(attachments ? { attachments } : undefined),
          templatePayload,
        },
        {
          jobId: String(ctx.job?.id ?? orderId),
          db: pgClient,
          dedupeKey: ctx.job?.dedupe_key ?? null,
        }
      )

      if (result.deadLetter) {
        logger.warn("email.order_paid dead-lettered and recipient suppressed", {
          orderId,
          to: buyerEmail,
          statusCode: result.statusCode,
          error: result.error,
        })

        return
      }

      if (result.mode === "deduped") {
        await stampEmailSentAt()
        logger.info("email.order_paid deduplicated (already delivered)", {
          orderId,
          to: buyerEmail,
          dedupeKey: ctx.job?.dedupe_key ?? null,
          messageId: result.messageId ?? null,
        })

        return
      }

      if (!result.sent && result.retryable) {
        throw new RetryAfterError(
          result.retryAfterSeconds ?? 60,
          result.error ??
            `Resend transient failure (${String(result.statusCode ?? 0)})`
        )
      }

      if (!result.sent) {
        logger.warn("email.order_paid not delivered", {
          orderId,
          to: buyerEmail,
          mode: result.mode,
          statusCode: result.statusCode,
          error: result.error,
        })

        return
      }

      // Strictly post-delivery stamp (D13): email_sent_at is owned by the
      // worker and written only after the provider confirmed the send.
      await stampEmailSentAt()

      logger.info("Processed email.order_paid job", {
        orderId,
        to: buyerEmail,
        mode: result.mode,
        messageId: result.messageId ?? null,
      })
    }
  )

  runner.registerHandler(
    "accounting.issue_invoice",
    async (
      payload: {
        orderId?: string
        paymentMethod?: "card" | "bank_transfer"
        amountCents?: number
      },
      ctx: JobHandlerContext
    ) => {
      const orderId = payload.orderId?.trim()
      if (!orderId) {
        logger.warn("accounting.issue_invoice missing orderId", {
          jobId: ctx.job?.id,
        })

        return
      }

      const orderRows = await sql<{
        order_id: string
        payment_method: string
        payment_state: string
        amount_charged_cents: number | null
        unit_amount_cents: number | null
        revolut_tx_id: string | null
        is_test_mode: boolean | null
      }>(
        `SELECT o.order_id,
                o.payment_method,
                o.payment_state,
                o.amount_charged_cents,
                COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                o.revolut_tx_id,
                COALESCE(o.is_test_mode, false) AS is_test_mode
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         WHERE o.order_id = $1
         LIMIT 1`,
        [orderId]
      )
      const order = orderRows[0]
      if (!order || order.payment_state !== "paid") {
        logger.info(
          "accounting.issue_invoice skipped (order missing or unpaid)",
          {
            orderId,
            paymentState: order?.payment_state ?? null,
          }
        )

        return
      }

      const outboxPaymentMethod =
        (payload.paymentMethod ?? order.payment_method) === "bank_transfer"
          ? "bank_transfer"
          : "card"
      const amountCents = Number(
        payload.amountCents ??
          order.amount_charged_cents ??
          order.unit_amount_cents ??
          0
      )

      await sql(
        `INSERT INTO ops.accounting_outbox (
           order_id, idempotency_key, payment_method, tax_regime,
           amount_eur, revolut_tx_id, is_test_mode, status
         )
         VALUES ($1, $2, $3, 'non_vat', $4, $5, $6, 'pending')
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          orderId,
          `invoice:${orderId}`,
          outboxPaymentMethod,
          (amountCents / 100).toFixed(2),
          order.revolut_tx_id ?? null,
          Boolean(order.is_test_mode),
        ]
      )

      logger.info("Processed accounting.issue_invoice job", {
        orderId,
        outboxPaymentMethod,
      })
    }
  )

  runner.registerHandler(
    "accounting.issue_credit_note",
    async (
      payload: {
        orderId?: string
        chargeId?: string
        disputeId?: string
        refundAmountCents?: number
        cumulativeRefundCents?: number
        isFullRefund?: boolean
        reason?: string
      },
      ctx: JobHandlerContext
    ) => {
      const orderId = payload.orderId?.trim()
      if (!orderId) {
        logger.warn("accounting.issue_credit_note missing orderId", {
          jobId: ctx.job?.id,
        })

        return
      }

      const orderRows = await sql<{
        order_id: string
        payment_method: string
        is_test_mode: boolean | null
        amount_charged_cents: number | string | null
        buyer_email_normalized: string | null
        acquisition: Record<string, unknown> | null
      }>(
        `SELECT o.order_id,
                o.payment_method,
                COALESCE(o.is_test_mode, false) AS is_test_mode,
                o.amount_charged_cents,
                o.buyer_email_normalized,
                o.acquisition
         FROM ops.order_ext o
         WHERE o.order_id = $1
         LIMIT 1`,
        [orderId]
      )
      const order = orderRows[0]
      if (!order) {
        logger.warn("accounting.issue_credit_note order not found", {
          orderId,
        })

        return
      }

      const refundAmountCents = Number(payload.refundAmountCents ?? 0)
      const cumulativeRefundCents =
        payload.cumulativeRefundCents != null
          ? Number(payload.cumulativeRefundCents)
          : refundAmountCents
      const chargeId = String(payload.chargeId ?? payload.disputeId ?? orderId)
      const ref = payload.disputeId ? `dispute:${payload.disputeId}` : chargeId
      const idempotencyKey = `credit_note:${orderId}:${ref}:${String(cumulativeRefundCents)}`

      // Dedupe pre-check: retries of an already-processed credit note are no-ops.
      const existing = await sql<{ id: string }>(
        `SELECT id
         FROM ops.accounting_outbox
         WHERE idempotency_key = $1
         LIMIT 1`,
        [idempotencyKey]
      )
      if (existing[0]) {
        logger.info(
          "accounting.issue_credit_note already processed (idempotent)",
          { orderId, idempotencyKey }
        )

        return
      }

      // Original legal invoice — its ERP id feeds Minimax `copytocreditnote`
      // and its number is recorded as the referenced Račun on the Dobropis.
      const originalRows = await sql<{
        id: string | null
        invoice_number: string | null
        minimax_invoice_id: number | null
      }>(
        `SELECT id, invoice_number, minimax_invoice_id
         FROM accounting.issued_invoice
         WHERE order_id = $1
           AND credit_note_of IS NULL
         ORDER BY issued_at DESC
         LIMIT 1`,
        [orderId]
      )
      const original = originalRows[0]

      // ERP boundary: issuance goes through AccountingErpAdapter exclusively.
      const adapter = createAccountingErpAdapter({
        sql: {
          query: async <T = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[]
          ) => ({ rows: [...(await sql<T>(text, params))] }),
        } as AccountingSqlExecutor,
        env: process.env,
      })
      const issued = await adapter.issueCreditNote({
        externalRef: orderId,
        originalExternalRef: orderId,
        originalInvoiceNumber: original?.invoice_number ?? null,
        originalExternalDocumentId:
          original?.minimax_invoice_id != null
            ? String(original.minimax_invoice_id)
            : null,
        paymentMethod:
          order.payment_method === "bank_transfer" ? "bank_transfer" : "card",
        amountCents: refundAmountCents,
        originalTotalCents:
          order.amount_charged_cents != null
            ? Number(order.amount_charged_cents)
            : null,
        isFullRefund: payload.isFullRefund,
        reason: payload.reason ?? null,
        isTestMode: Boolean(order.is_test_mode),
      })

      let creditNotePdfObjectKey: string | null = null
      if (issued.mode === "live" && issued.pdfBase64) {
        const now = new Date()
        const year = now.getFullYear()
        const targetKey = `invoices/${String(year)}/${issued.documentNumber}.pdf`
        const archiveRes = await archiveInvoicePdfToS3({
          objectKey: targetKey,
          // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target lacks Uint8Array.fromBase64
          pdfBytes: Buffer.from(issued.pdfBase64, "base64"),
          invoiceNumber: issued.documentNumber,
          orderId,
        })
        if (archiveRes.archived && archiveRes.objectKey) {
          creditNotePdfObjectKey = archiveRes.objectKey
        }
      }

      // Durable, idempotent audit entry on the ORDER (outbox payload now carries
      // the real ERP ref — not a stub marker).
      await sql(
        `INSERT INTO ops.accounting_outbox (
           order_id, idempotency_key, payment_method, tax_regime,
           amount_eur, is_test_mode, status, invoice_number, payload
         ) VALUES ($1, $2, $3, 'non_vat', $4, $5, 'synced', $6, $7::jsonb)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          orderId,
          idempotencyKey,
          order.payment_method,
          (Math.max(0, refundAmountCents) / 100).toFixed(2),
          Boolean(order.is_test_mode),
          issued.documentNumber,
          JSON.stringify({
            kind: "credit_note",
            orderId,
            chargeId,
            refundAmountCents,
            isFullRefund: Boolean(payload.isFullRefund),
            reason: payload.reason ?? null,
            erpProvider: issued.providerId,
            erpMode: issued.mode,
            erpExternalDocumentId: issued.externalDocumentId,
            erpRef: issued.documentNumber,
          }),
        ]
      )

      // Ledger-level ERP ref (accounting.issued_invoice) for live crediting.
      if (issued.mode === "live" && original?.id) {
        await sql(
          `INSERT INTO accounting.issued_invoice (
             order_id, invoice_number, invoice_series, zoi, eor,
             minimax_invoice_id, pdf_object_key, credit_note_of, is_test_mode
           ) VALUES ($1, $2, 'DOP', $3, $4, NULLIF($5, '')::bigint, $6, $7::uuid, $8)
           ON CONFLICT (invoice_number) DO UPDATE SET
             zoi = COALESCE(accounting.issued_invoice.zoi, EXCLUDED.zoi),
             eor = COALESCE(accounting.issued_invoice.eor, EXCLUDED.eor),
             pdf_object_key = COALESCE(accounting.issued_invoice.pdf_object_key, EXCLUDED.pdf_object_key)`,
          [
            orderId,
            issued.documentNumber,
            issued.zoi,
            issued.eor,
            issued.externalDocumentId,
            creditNotePdfObjectKey,
            original.id,
            Boolean(order.is_test_mode),
          ]
        )
      }

      const creditNoteRecipient =
        order.buyer_email_normalized?.trim() ||
        (typeof order.acquisition?.buyerEmail === "string"
          ? order.acquisition.buyerEmail.trim()
          : "") ||
        null
      if (creditNoteRecipient) {
        try {
          const appUrl =
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          const pgClient = {
            query: async (text: string, params?: unknown[]) => ({
              rows: [...(await sql(text, params))],
            }),
          }
          await enqueueEmailJob(
            pgClient,
            {
              to: creditNoteRecipient,
              replyTo: "podpora@geopodatki.si",
              templatePayload: {
                template: "credit_note",
                orderId,
                creditNoteNumber: issued.documentNumber,
                amountEurCents: refundAmountCents,
                reasonSl: payload.reason ?? null,
                accountUrl: `${appUrl}/racun`,
              },
            },
            `credit-note-email:${idempotencyKey}`
          )
        } catch (err) {
          logger.warn("Failed to enqueue credit_note email", {
            orderId,
            creditNoteNumber: issued.documentNumber,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      logger.info("Processed accounting.issue_credit_note job", {
        orderId,
        refundAmountCents,
        erpMode: issued.mode,
        erpRef: issued.documentNumber,
        erpExternalDocumentId: issued.externalDocumentId,
      })
    }
  )

  runner.registerHandler(
    "entitlement.grant",
    async (
      payload: {
        orderId?: string
        sku?: string | null
        userId?: string | null
      },
      ctx: JobHandlerContext
    ) => {
      const orderId = payload.orderId?.trim()
      if (!orderId) {
        logger.warn("entitlement.grant missing orderId", {
          jobId: ctx.job?.id,
        })

        return
      }

      const orderRows = await sql<{
        order_id: string
        user_id: string | null
        payment_state: string
        paid_at: string | null
        stripe_subscription_id: string | null
        sku: string | null
      }>(
        `SELECT o.order_id,
                o.user_id,
                o.payment_state,
                o.paid_at::text AS paid_at,
                o.stripe_subscription_id,
                pv.sku
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         WHERE o.order_id = $1
         LIMIT 1`,
        [orderId]
      )
      const order = orderRows[0]
      if (!order || order.payment_state !== "paid") {
        logger.info("entitlement.grant skipped (order missing or unpaid)", {
          orderId,
          paymentState: order?.payment_state ?? null,
        })

        return
      }

      if (!order.paid_at) {
        await sql(
          `UPDATE ops.order_ext
           SET paid_at = COALESCE(paid_at, now())
           WHERE order_id = $1`,
          [orderId]
        )
      }

      const effectiveSku = payload.sku ?? order.sku
      if (effectiveSku === "pack_5" || effectiveSku === "pack_10") {
        await sql(
          `UPDATE ops.credit_pack_balance
           SET credits_remaining = credits_total,
               expires_at = COALESCE(expires_at, now() + interval '12 months')
           WHERE order_id = $1 AND credits_remaining = 0`,
          [orderId]
        )
      }

      const effectiveUserId = payload.userId ?? order.user_id
      if (effectiveUserId && effectiveSku) {
        await sql(
          `UPDATE ops.subscription
           SET stripe_subscription_id = COALESCE(stripe_subscription_id, $1),
               status = 'active',
               updated_at = now()
           WHERE user_id = $2 AND sku = $3 AND status = 'incomplete'`,
          [order.stripe_subscription_id ?? null, effectiveUserId, effectiveSku]
        )
      }

      logger.info("Processed entitlement.grant job", {
        orderId,
        sku: effectiveSku ?? null,
      })
    }
  )

  const runPaidOrderSlaCheck = async () => {
    let overdueRows: readonly {
      order_id: string
      buyer_email: string | null
      email_missing: boolean
      accounting_failed: boolean
    }[]
    try {
      overdueRows = await sql<{
        order_id: string
        buyer_email: string | null
        email_missing: boolean
        accounting_failed: boolean
      }>(
        `SELECT o.order_id,
                o.buyer_email_normalized AS buyer_email,
                (o.buyer_email_normalized IS NOT NULL AND o.email_sent_at IS NULL) AS email_missing,
                EXISTS (
                  SELECT 1 FROM ops.accounting_outbox ao
                  WHERE ao.order_id = o.order_id
                    AND ao.status IN ('failed', 'dead_letter')
                ) AS accounting_failed
         FROM ops.order_ext o
         WHERE o.payment_state = 'paid'
           AND o.is_test_mode = false
           AND COALESCE(o.paid_at, o.created_at) >= now() - interval '7 days'
           AND COALESCE(o.paid_at, o.created_at) < now() - interval '10 minutes'
           AND (
             (o.buyer_email_normalized IS NOT NULL AND o.email_sent_at IS NULL)
             OR EXISTS (
               SELECT 1 FROM ops.accounting_outbox ao
               WHERE ao.order_id = o.order_id
                 AND ao.status IN ('failed', 'dead_letter')
             )
           )
           AND NOT EXISTS (
             SELECT 1 FROM core.job_queue jq
             WHERE jq.dedupe_key = 'ops-sla-no-artifact:' || o.order_id
           )
           AND NOT EXISTS (
             SELECT 1 FROM ops.email_delivery_log edl
             WHERE edl.dedupe_key = 'ops-sla-no-artifact:' || o.order_id
           )
         ORDER BY COALESCE(o.paid_at, o.created_at) ASC
         LIMIT 20`
      )
    } catch (err) {
      logger.error("paid_no_artifact_sla SQL query failed", {
        error: err instanceof Error ? err.message : String(err),
      })

      return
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
      const reasons: string[] = []
      if (row.email_missing) {
        reasons.push("potrditvena e-pošta še ni bila poslana")
      }
      if (row.accounting_failed) {
        reasons.push("Minimax račun je v stanju failed/dead_letter")
      }
      const reasonText = reasons.length > 0 ? ` (${reasons.join("; ")})` : ""
      await enqueueEmailJob(
        pgClient,
        {
          to: adminEmail,
          templatePayload: {
            template: "admin_ops_alert",
            alertKind: "paid_no_artifact_sla",
            titleSl: "Plačano naročilo z SLA zamudo > 10 min",
            detailsSl: `Naročilo ${row.order_id} je plačano že več kot 10 minut brez zaključene obdelave${reasonText}.`,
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

  runner.registerHandler(
    "ops.paid_artifact_sla_check",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await runPaidOrderSlaCheck()
    }
  )

  runner.registerHandler(
    "revolut.reconcile_sepa",
    async (_payload: Record<string, unknown>, _ctx: JobHandlerContext) => {
      await reconcileRevolutSepaTransactions({
        sql,
        logger,
        pool: options.paymentPool,
      })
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
        opsSql: sql,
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

async function seedCronSlots(sql: SqlExecutor): Promise<void> {
  await sql(
    `INSERT INTO core.cron_state (name, next_run_at)
     VALUES (unnest($1::text[]), now())
     ON CONFLICT (name) DO NOTHING`,
    [
      [
        "revolut.sepa_reconcile",
        "billing.dunning_tick",
        "minimax.sync_outbox",
        "sepa.proforma_lifecycle",
        "ops.paid_artifact_sla_check",
      ],
    ]
  )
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
    paymentPool?: PgPoolLike
    onShutdown?: () => Promise<void>
  }
): Promise<void> {
  const geoSql = options?.geoSql ?? sql
  const runner = createWorkerRunner(sql, geoSql, {
    paymentPool: options?.paymentPool,
  })
  const cronJobQueue = new JobQueue(sql)
  await seedCronSlots(sql)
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
      if (
        !(await cronJobQueue.acquireCronSlot("revolut.sepa_reconcile", 900))
      ) {
        return
      }
      try {
        await reconcileRevolutSepaTransactions({
          sql,
          logger,
          pool: options?.paymentPool,
        })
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
      if (!(await cronJobQueue.acquireCronSlot("billing.dunning_tick", 3600))) {
        return
      }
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
      if (!(await cronJobQueue.acquireCronSlot("minimax.sync_outbox", 240))) {
        return
      }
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

  const paidSlaTimer = setInterval(
    async () => {
      if (
        !(await cronJobQueue.acquireCronSlot(
          "ops.paid_artifact_sla_check",
          240
        ))
      ) {
        return
      }
      try {
        await cronJobQueue.enqueue(
          "ops.paid_artifact_sla_check",
          {},
          {
            dedupeKey: `ops.paid_artifact_sla_check:${Math.floor(Date.now() / (5 * 60 * 1000))}`,
          }
        )
      } catch (err) {
        logger.error("Paid order SLA watchdog enqueue failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    },
    5 * 60 * 1000
  )

  const sepaLifecycleTimer = setInterval(
    async () => {
      if (
        !(await cronJobQueue.acquireCronSlot("sepa.proforma_lifecycle", 900))
      ) {
        return
      }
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
  let lastPisrsApiWatchDate = ""
  let lastDatasetFreshnessDate = ""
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

    if (hour === 6 && minute >= 15 && lastPisrsApiWatchDate !== dateKey) {
      lastPisrsApiWatchDate = dateKey
      try {
        await runPisrsApiLegislationWatch({ appSql: sql, logger })
      } catch (err) {
        logger.error("Daily PISRS API legislation watch failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    if (
      weekday === "Mon" &&
      hour === 6 &&
      minute >= 30 &&
      lastDatasetFreshnessDate !== dateKey
    ) {
      lastDatasetFreshnessDate = dateKey
      try {
        await runDatasetFreshnessWatch({ appSql: sql, geoSql, logger })
      } catch (err) {
        logger.error("Weekly dataset freshness watch failed", {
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
    clearInterval(paidSlaTimer)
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
    paymentPool: appPool,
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
