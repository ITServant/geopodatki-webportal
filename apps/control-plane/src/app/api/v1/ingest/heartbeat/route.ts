import { parseHeartbeatIngestPayload } from "@itservant/mod-telemetry"
import { eq, sql } from "@repo/db"
import { NextResponse } from "next/server"

import { evaluateAdvisoryRules } from "@/lib/advisory-radar"
import { verifyBearerToken } from "@/lib/auth"
import {
  cpAdvisoryAlerts,
  cpHeartbeats,
  cpTenants,
  getControlPlaneDb,
} from "@/lib/db-control-plane"
import { fetchUmamiStats } from "@/lib/umami-client"

const DEFAULT_ROTATION_GRACE_MS = 14 * 24 * 60 * 60 * 1000
const ENV_ROTATION_GRACE_MS = Number(process.env.TOKEN_ROTATION_GRACE_MS)
const TOKEN_ROTATION_GRACE_MS =
  Number.isFinite(ENV_ROTATION_GRACE_MS) && ENV_ROTATION_GRACE_MS > 0
    ? ENV_ROTATION_GRACE_MS
    : DEFAULT_ROTATION_GRACE_MS

function authorizeTenantToken(
  authHeader: string | null,
  tenant: {
    telemetryTokenHash: string
    previousTelemetryTokenHash: string | null
    tokenRotatedAt: Date | null
  },
  nowMs = Date.now()
): { authorized: boolean; usedPreviousToken: boolean } {
  if (verifyBearerToken(authHeader, tenant.telemetryTokenHash)) {
    return { authorized: true, usedPreviousToken: false }
  }

  if (
    tenant.previousTelemetryTokenHash &&
    tenant.tokenRotatedAt &&
    nowMs - tenant.tokenRotatedAt.getTime() <= TOKEN_ROTATION_GRACE_MS &&
    verifyBearerToken(authHeader, tenant.previousTelemetryTokenHash)
  ) {
    return { authorized: true, usedPreviousToken: true }
  }

  return { authorized: false, usedPreviousToken: false }
}

export async function POST(request: Request) {
  let rawBody: unknown

  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  const parsed = parseHeartbeatIngestPayload(rawBody)

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid heartbeat schema", issues: parsed.issues },
      { status: 400 }
    )
  }

  const { heartbeat, strippedTopLevelKeys, strippedModuleKeys } = parsed

  if (strippedTopLevelKeys.length > 0 || strippedModuleKeys.length > 0) {
    console.warn(
      `[control-plane] Stripped unknown/non-numeric heartbeat keys for brand=${heartbeat.brand_id}: topLevel=[${strippedTopLevelKeys.join(",")}] modules=[${strippedModuleKeys.join(",")}]`
    )
  }

  const db = getControlPlaneDb()

  if (!db) {
    return NextResponse.json(
      { error: "Control plane database is not configured" },
      { status: 503 }
    )
  }

  const [tenant] = await db
    .select()
    .from(cpTenants)
    .where(eq(cpTenants.brandId, heartbeat.brand_id))
    .limit(1)

  if (!tenant) {
    return NextResponse.json({ error: "Unknown tenant" }, { status: 401 })
  }

  const authHeader = request.headers.get("authorization")
  const tokenCheck = authorizeTenantToken(authHeader, tenant)

  if (!tokenCheck.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const healthJsonPayload: Record<string, unknown> =
    typeof heartbeat.health === "string"
      ? { status: heartbeat.health }
      : { ...heartbeat.health }

  // eslint-disable-next-line unicorn/no-unused-array-method-return -- Drizzle insert builder
  await db.insert(cpHeartbeats).values({
    brandId: heartbeat.brand_id,
    buildSha: heartbeat.build_sha,
    entitlementMode: heartbeat.entitlement_mode,
    manifestDigest: heartbeat.manifest_digest,
    signatureValid: heartbeat.signature_valid,
    cryptoExpired: heartbeat.crypto_expired,
    reviewOverdue: heartbeat.review_overdue,
    mountedModules: heartbeat.mounted_modules,
    effectiveUiModules: heartbeat.effective_ui_modules,
    unrecognizedModules: heartbeat.unrecognized_modules,
    metricsJson: heartbeat.modules,
    healthJson: healthJsonPayload,
  })

  // Check if a newer signed manifest is staged in core.brand_entitlements for this brand
  let stagedManifest: Record<string, unknown> | null
  let stagedManifestDigest: string | null

  try {
    const staged = await db.execute<{
      manifest_json: Record<string, unknown> | null
      manifest_digest: string | null
    }>(
      sql`SELECT manifest_json, manifest_digest
          FROM core.brand_entitlements
          WHERE brand_id = ${heartbeat.brand_id}
          LIMIT 1`
    )

    stagedManifest = staged.rows?.[0]?.manifest_json ?? null
    stagedManifestDigest = staged.rows?.[0]?.manifest_digest ?? null
  } catch {
    stagedManifest = null
    stagedManifestDigest = null
  }

  const umamiStats = await fetchUmamiStats(tenant.umamiWebsiteId)
  const candidates = evaluateAdvisoryRules({
    heartbeat,
    unprovisionedSince: tenant.createdAt,
    umamiStats,
    stagedManifestDigest,
  })

  if (tokenCheck.usedPreviousToken) {
    candidates.push({
      brandId: heartbeat.brand_id,
      ruleCode: "TELEMETRY_TOKEN_ROTATION_INCOMPLETE",
      severity: "info",
      title: "Telemetry token rotation incomplete",
      rationale:
        "Tenant authenticated using previous_telemetry_token_hash during the 14-day grace window.",
      recommendedModule: null,
    })
  }

  let alertsCreated = 0

  for (const alert of candidates) {
    await db
      .insert(cpAdvisoryAlerts)
      .values({
        brandId: alert.brandId,
        ruleCode: alert.ruleCode,
        severity: alert.severity,
        title: alert.title,
        rationale: alert.rationale,
        recommendedModule: alert.recommendedModule,
        status: "open",
      })
      .onConflictDoNothing()
    alertsCreated += 1
  }

  return NextResponse.json({
    ok: true,
    alertsCreated,
    ...(stagedManifest && { manifest: stagedManifest }),
  })
}
