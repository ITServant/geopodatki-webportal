import type { BrandTelemetryHeartbeat } from "@itservant/core"
import { sql } from "@repo/db"

import { cpAdvisoryAlerts, type getControlPlaneDb } from "./db-control-plane"
import type { UmamiWebsiteStats } from "./umami-client"

export type AdvisorySeverity = "info" | "opportunity" | "urgent"

export type AdvisoryRuleCode =
  | "CRM_SPREADSHEET_BOTTLENECK"
  | "VASCO_BOOKKEEPER_BOTTLENECK"
  | "GEO_EXPANSION_SIGNAL"
  | "UNPROVISIONED_BRAND_30D"
  | "COMMERCIAL_REVIEW_DUE"
  | "DECLARED_VS_EFFECTIVE_DRIFT"
  | "OUTBOX_BACKLOG_STALLED"
  | "OUTBOX_DEAD_LETTERS_PRESENT"
  | "HEARTBEAT_STALE"
  | "TELEMETRY_TOKEN_ROTATION_INCOMPLETE"

export interface AdvisoryAlertCandidate {
  brandId: string
  ruleCode: AdvisoryRuleCode
  severity: AdvisorySeverity
  title: string
  rationale: string
  recommendedModule: string | null
}

export interface EvaluateAdvisoryInput {
  heartbeat: BrandTelemetryHeartbeat
  unprovisionedSince?: Date | string | null
  umamiStats?: UmamiWebsiteStats | null
  stagedManifestDigest?: string | null
  now?: Date
}

export function evaluateAdvisoryRules(
  input: EvaluateAdvisoryInput
): AdvisoryAlertCandidate[] {
  const { heartbeat } = input
  const now = input.now ?? new Date()
  const alerts: AdvisoryAlertCandidate[] = []
  const effective = new Set<string>(heartbeat.effective_ui_modules)
  const m = heartbeat.modules

  // 1. CRM_SPREADSHEET_BOTTLENECK
  if (!effective.has("crm") && (m.forms_unique_contacts_60d ?? 0) >= 75) {
    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "CRM_SPREADSHEET_BOTTLENECK",
      severity: "opportunity",
      title: "CRM activation opportunity",
      rationale: `${m.forms_unique_contacts_60d} unique form contacts in 60 days without active CRM UI.`,
      recommendedModule: "crm",
    })
  }

  // 2. VASCO_BOOKKEEPER_BOTTLENECK
  if (
    !effective.has("accounting-vasco") &&
    (m.commerce_orders_settled_count ?? 0) >= 40
  ) {
    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "VASCO_BOOKKEEPER_BOTTLENECK",
      severity: "opportunity",
      title: "Accounting automation opportunity",
      rationale: `${m.commerce_orders_settled_count} settled orders without active Vasco accounting export.`,
      recommendedModule: "accounting-vasco",
    })
  }

  // 3. GEO_EXPANSION_SIGNAL
  const routes = m.geo_routes_calculated ?? 0
  const outOfZone = m.geo_out_of_zone_requests ?? 0

  if (routes >= 25 && outOfZone / routes > 0.2) {
    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "GEO_EXPANSION_SIGNAL",
      severity: "info",
      title: "Delivery zone expansion signal",
      rationale: `${outOfZone} of ${routes} route lookups fell outside configured service zones (>20%).`,
      recommendedModule: "geo",
    })
  }

  // 4. UNPROVISIONED_BRAND_30D
  if (
    heartbeat.entitlement_mode === "legacy_unmanaged" &&
    input.unprovisionedSince
  ) {
    const sinceDate = new Date(input.unprovisionedSince)
    const elapsedDays =
      (now.getTime() - sinceDate.getTime()) / (24 * 60 * 60 * 1000)

    if (Number.isFinite(elapsedDays) && elapsedDays > 30) {
      alerts.push({
        brandId: heartbeat.brand_id,
        ruleCode: "UNPROVISIONED_BRAND_30D",
        severity: "urgent",
        title: "Transition brand to managed manifest",
        rationale: `Brand has remained in legacy_unmanaged mode for ${Math.floor(elapsedDays)} days.`,
        recommendedModule: null,
      })
    }
  }

  // 5. COMMERCIAL_REVIEW_DUE
  if (heartbeat.review_overdue) {
    const visitorsNote = input.umamiStats
      ? ` (${input.umamiStats.visitors} visitors / 30d)`
      : ""

    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "COMMERCIAL_REVIEW_DUE",
      severity: "opportunity",
      title: "Schedule partner growth review",
      rationale: `Commercial review date has passed${visitorsNote}.`,
      recommendedModule: null,
    })
  }

  // 6. DECLARED_VS_EFFECTIVE_DRIFT
  const manifestDigestMismatch = Boolean(
    input.stagedManifestDigest &&
    heartbeat.manifest_digest &&
    input.stagedManifestDigest !== heartbeat.manifest_digest
  )

  if (
    heartbeat.unrecognized_modules.length > 0 ||
    !heartbeat.signature_valid ||
    manifestDigestMismatch
  ) {
    let rationale = `Unrecognized modules mounted: ${heartbeat.unrecognized_modules.join(", ")}.`

    if (!heartbeat.signature_valid) {
      rationale = "Manifest signature verification failed on tenant instance."
    } else if (manifestDigestMismatch) {
      rationale = `Client manifest digest (${heartbeat.manifest_digest}) differs from latest staged manifest (${input.stagedManifestDigest}).`
    }

    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "DECLARED_VS_EFFECTIVE_DRIFT",
      severity: "urgent",
      title: "Manifest or build drift detected",
      rationale,
      recommendedModule: null,
    })
  }

  // 7. OUTBOX_BACKLOG_STALLED (6h = 21600s aligned with 24h heartbeat cycle)
  if (
    typeof heartbeat.health === "object" &&
    heartbeat.health !== null &&
    heartbeat.health.pending_outbox_count > 0 &&
    heartbeat.health.oldest_pending_age_seconds > 21600
  ) {
    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "OUTBOX_BACKLOG_STALLED",
      severity: "urgent",
      title: "Transactional outbox backlog stalled",
      rationale: `${heartbeat.health.pending_outbox_count} pending domain event(s), oldest ${heartbeat.health.oldest_pending_age_seconds}s (>21600s).`,
      recommendedModule: null,
    })
  }

  // 8. OUTBOX_DEAD_LETTERS_PRESENT
  if (
    typeof heartbeat.health === "object" &&
    heartbeat.health !== null &&
    (heartbeat.health.dead_lettered_count ?? 0) > 0
  ) {
    alerts.push({
      brandId: heartbeat.brand_id,
      ruleCode: "OUTBOX_DEAD_LETTERS_PRESENT",
      severity: "urgent",
      title: "Dead-lettered outbox events require inspection",
      rationale: `${heartbeat.health.dead_lettered_count} domain event(s) reached max retry attempts and were dead-lettered.`,
      recommendedModule: null,
    })
  }

  return alerts
}

export async function evaluateStaleHeartbeats(
  db: NonNullable<ReturnType<typeof getControlPlaneDb>>
): Promise<{ staleBrands: string[]; alertsCreated: number }> {
  const staleRes = await db.execute<{ brand_id: string; display_name: string }>(
    sql`
      SELECT t.brand_id, t.display_name
      FROM control_plane.tenants t
      WHERE t.status = 'active'
        AND COALESCE(
          (SELECT MAX(h.received_at) FROM control_plane.heartbeats h WHERE h.brand_id = t.brand_id),
          t.created_at
        ) < NOW() - INTERVAL '48 hours'
    `
  )

  const staleBrands: string[] = []
  let alertsCreated = 0

  for (const row of staleRes.rows ?? []) {
    staleBrands.push(row.brand_id)
    const inserted = await db
      .insert(cpAdvisoryAlerts)
      .values({
        brandId: row.brand_id,
        ruleCode: "HEARTBEAT_STALE",
        severity: "urgent",
        title: "Telemetry heartbeat missing (>48h)",
        rationale: `Tenant ${row.display_name} (${row.brand_id}) has not emitted a heartbeat in over 48 hours.`,
        recommendedModule: null,
        status: "open",
      })
      .onConflictDoNothing()
      .returning({ id: cpAdvisoryAlerts.id })

    if (inserted.length > 0) {
      alertsCreated += 1
    }
  }

  return { staleBrands, alertsCreated }
}
