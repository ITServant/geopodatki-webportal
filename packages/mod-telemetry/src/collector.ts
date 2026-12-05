import {
  type BrandHealthStatus,
  type BrandTelemetryHeartbeat,
  computeManifestDigest,
  type EntitlementMode,
  type EntitlementModuleId,
  type ModuleTelemetryProvider,
  normalizeModuleTelemetry,
  resolveCapabilities,
  type SignedEntitlementManifest,
  type TelemetrySqlClient,
  verifyManifestSignature,
} from "@itservant/core"
import { z } from "zod"

export const BrandTelemetryHealthObjectSchema = z
  .object({
    status: z.enum(["healthy", "degraded", "unhealthy"]),
    pending_outbox_count: z.number().int().nonnegative(),
    oldest_pending_age_seconds: z.number().int().nonnegative(),
    dead_lettered_count: z.number().int().nonnegative().optional(),
  })
  .strict()

export const BrandTelemetryHeartbeatSchema = z
  .object({
    schema_version: z.literal(1),
    brand_id: z.string().min(1),
    build_sha: z.string().min(1),
    entitlement_mode: z.enum(["legacy_unmanaged", "managed"]),
    manifest_digest: z.string().nullable(),
    signature_valid: z.boolean(),
    crypto_expired: z.boolean(),
    review_overdue: z.boolean(),
    mounted_modules: z.array(z.string().min(1)),
    effective_ui_modules: z.array(z.string().min(1)),
    unrecognized_modules: z.array(z.string().min(1)),
    modules: z.record(z.string(), z.number().finite()),
    health: z.union([
      z.enum(["healthy", "degraded", "unhealthy"]),
      BrandTelemetryHealthObjectSchema,
    ]),
  })
  .strict()

export const BrandTelemetryHeartbeatEgressSchema = BrandTelemetryHeartbeatSchema

const KNOWN_TOP_LEVEL_KEYS = new Set([
  "schema_version",
  "brand_id",
  "build_sha",
  "entitlement_mode",
  "manifest_digest",
  "signature_valid",
  "crypto_expired",
  "review_overdue",
  "mounted_modules",
  "effective_ui_modules",
  "unrecognized_modules",
  "modules",
  "health",
])

export const BrandTelemetryHeartbeatIngestSchema = z
  .object({
    schema_version: z.literal(1),
    brand_id: z.string().min(1),
    build_sha: z.string().min(1),
    entitlement_mode: z.enum(["legacy_unmanaged", "managed"]),
    manifest_digest: z.string().nullable(),
    signature_valid: z.boolean(),
    crypto_expired: z.boolean(),
    review_overdue: z.boolean(),
    mounted_modules: z.array(z.string().min(1)),
    effective_ui_modules: z.array(z.string().min(1)),
    unrecognized_modules: z.array(z.string().min(1)),
    modules: z.record(z.string(), z.unknown()),
    health: z.union([
      z.enum(["healthy", "degraded", "unhealthy"]),
      BrandTelemetryHealthObjectSchema.passthrough(),
    ]),
  })
  .passthrough()

export type HeartbeatIngestParseResult =
  | {
      success: true
      heartbeat: BrandTelemetryHeartbeat
      strippedTopLevelKeys: string[]
      strippedModuleKeys: string[]
    }
  | {
      success: false
      issues: z.ZodIssue[]
    }

export function parseHeartbeatIngestPayload(
  rawBody: unknown
): HeartbeatIngestParseResult {
  const parsed = BrandTelemetryHeartbeatIngestSchema.safeParse(rawBody)

  if (!parsed.success) {
    return { success: false, issues: parsed.error.issues }
  }

  const rawData = parsed.data
  const strippedTopLevelKeys = Object.keys(rawData).filter(
    (k) => !KNOWN_TOP_LEVEL_KEYS.has(k)
  )
  const sanitizedModules: Record<string, number> = {}
  const strippedModuleKeys: string[] = []

  for (const [k, v] of Object.entries(rawData.modules)) {
    if (typeof v === "number" && Number.isFinite(v)) {
      sanitizedModules[k] = v
    } else {
      strippedModuleKeys.push(k)
    }
  }

  const normalizedHealth: BrandTelemetryHeartbeat["health"] =
    typeof rawData.health === "string"
      ? rawData.health
      : {
          status: rawData.health.status,
          pending_outbox_count: rawData.health.pending_outbox_count,
          oldest_pending_age_seconds: rawData.health.oldest_pending_age_seconds,
          ...(rawData.health.dead_lettered_count !== undefined && {
            dead_lettered_count: rawData.health.dead_lettered_count,
          }),
        }

  return {
    success: true,
    strippedTopLevelKeys,
    strippedModuleKeys,
    heartbeat: {
      schema_version: rawData.schema_version,
      brand_id: rawData.brand_id,
      build_sha: rawData.build_sha,
      entitlement_mode: rawData.entitlement_mode,
      manifest_digest: rawData.manifest_digest,
      signature_valid: rawData.signature_valid,
      crypto_expired: rawData.crypto_expired,
      review_overdue: rawData.review_overdue,
      mounted_modules: rawData.mounted_modules,
      effective_ui_modules: rawData.effective_ui_modules,
      unrecognized_modules: rawData.unrecognized_modules,
      modules: sanitizedModules,
      health: normalizedHealth,
    },
  }
}

export interface CollectHeartbeatInput {
  brandId: string
  buildSha: string
  mountedModules: readonly EntitlementModuleId[]
  providers: readonly ModuleTelemetryProvider[]
  keyRing?: Record<string, string>
  health?: BrandHealthStatus
  kAnonymity?: number
}

export function validateHeartbeatPayload(
  payload: unknown
): BrandTelemetryHeartbeat {
  return BrandTelemetryHeartbeatSchema.parse(payload) as BrandTelemetryHeartbeat
}

export class TelemetryCollector {
  async collectForBrand(
    txSql: TelemetrySqlClient,
    input: CollectHeartbeatInput
  ): Promise<BrandTelemetryHeartbeat> {
    await txSql.query(`SELECT set_config('app.brand_id', $1, true)`, [
      input.brandId,
    ])

    const entResult = await txSql.query<{
      entitlement_mode: EntitlementMode
      manifest_json: SignedEntitlementManifest | null
      unprovisioned_since: Date | string | null
    }>(
      `SELECT entitlement_mode, manifest_json, unprovisioned_since
       FROM core.brand_entitlements
       WHERE brand_id = $1
       LIMIT 1`,
      [input.brandId]
    )

    const entRow = entResult.rows?.[0]
    const entitlementMode: EntitlementMode =
      entRow?.entitlement_mode ?? "legacy_unmanaged"
    const manifest = entRow?.manifest_json ?? null

    let signatureValid = entitlementMode === "legacy_unmanaged"
    let manifestDigest: string | null = null

    if (manifest) {
      const { signature: _sig, ...unsigned } = manifest

      manifestDigest = computeManifestDigest(unsigned)

      if (input.keyRing) {
        signatureValid = verifyManifestSignature(manifest, input.keyRing).valid
      }
    }

    const capabilities = resolveCapabilities({
      mountedModules: input.mountedModules,
      entitlementMode,
      manifest,
      signatureValid,
      unprovisionedSince: entRow?.unprovisioned_since ?? null,
    })

    const aggregatedMetrics: Record<string, number> = {}
    const k = input.kAnonymity ?? 5

    for (const provider of input.providers) {
      try {
        const rawMetrics = await provider.collect(txSql, input.brandId)
        const normalized = normalizeModuleTelemetry(
          rawMetrics,
          k,
          provider.metricKinds
        )

        for (const [metricKey, metricVal] of Object.entries(normalized)) {
          aggregatedMetrics[
            `${provider.moduleId}_${metricKey}`.replaceAll("-", "_")
          ] = metricVal
        }
      } catch {
        // Provider telemetry failures must never fail host collection
      }
    }

    let pendingOutboxCount = 0
    let oldestPendingAgeSeconds = 0
    let deadLetteredCount = 0

    try {
      const outboxLagRows = await txSql.query<{
        pending_count: number
        oldest_age_seconds: number
        dead_lettered_count: number
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE dispatched_at IS NULL AND dead_lettered_at IS NULL)::int AS pending_count,
           COALESCE(
             EXTRACT(EPOCH FROM (NOW() - MIN(occurred_at) FILTER (WHERE dispatched_at IS NULL AND dead_lettered_at IS NULL)))::int,
             0
           ) AS oldest_age_seconds,
           COUNT(*) FILTER (WHERE dead_lettered_at IS NOT NULL)::int AS dead_lettered_count
         FROM core.domain_events
         WHERE brand_id = $1`,
        [input.brandId]
      )
      const lagRow = outboxLagRows.rows?.[0]

      if (lagRow) {
        pendingOutboxCount = Math.max(
          0,
          Math.trunc(Number(lagRow.pending_count ?? 0))
        )
        oldestPendingAgeSeconds = Math.max(
          0,
          Math.trunc(Number(lagRow.oldest_age_seconds ?? 0))
        )
        deadLetteredCount = Math.max(
          0,
          Math.trunc(Number(lagRow.dead_lettered_count ?? 0))
        )
      }
    } catch {
      // Outbox lag telemetry failures must never block heartbeat emission
    }

    const heartbeat: BrandTelemetryHeartbeat = {
      schema_version: 1,
      brand_id: input.brandId,
      build_sha: input.buildSha,
      entitlement_mode: entitlementMode,
      manifest_digest: manifestDigest,
      signature_valid: signatureValid,
      crypto_expired: capabilities.cryptoExpired,
      review_overdue: capabilities.reviewOverdue,
      mounted_modules: capabilities.mountedModules,
      effective_ui_modules: capabilities.effectiveUiModules,
      unrecognized_modules: capabilities.unrecognizedModules,
      modules: aggregatedMetrics,
      health: {
        status: input.health ?? "healthy",
        pending_outbox_count: pendingOutboxCount,
        oldest_pending_age_seconds: oldestPendingAgeSeconds,
        dead_lettered_count: deadLetteredCount,
      },
    }

    return validateHeartbeatPayload(heartbeat)
  }
}
