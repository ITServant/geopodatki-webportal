import type { EntitlementMode, ModuleId } from "./entitlements.js"

export type BrandHealthStatus = "healthy" | "degraded" | "unhealthy"

export type MetricKind =
  | "distinct_humans"
  | "operational_count"
  | "cents"
  | "seconds"
  | "ratio"

export interface BrandTelemetryHealthSummary {
  status: BrandHealthStatus
  pending_outbox_count: number
  oldest_pending_age_seconds: number
  dead_lettered_count?: number
}

export interface BrandTelemetryHeartbeat {
  schema_version: 1
  brand_id: string
  build_sha: string
  entitlement_mode: EntitlementMode
  manifest_digest: string | null
  signature_valid: boolean
  crypto_expired: boolean
  review_overdue: boolean
  mounted_modules: ModuleId[]
  effective_ui_modules: ModuleId[]
  unrecognized_modules: ModuleId[]
  modules: Record<string, number>
  health: BrandHealthStatus | BrandTelemetryHealthSummary
}

export interface TelemetrySqlClient {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows?: T[]; rowCount?: number | null }>
}

export interface ModuleTelemetryProvider {
  readonly moduleId: ModuleId
  readonly metricKinds?: Record<string, MetricKind>
  collect: (
    sql: TelemetrySqlClient,
    brandId: string
  ) => Promise<Record<string, unknown>>
}

const VALID_METRIC_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/

export function applyKAnonymityFloor(count: number, k = 5): number {
  if (!Number.isFinite(count) || count < k) {
    return 0
  }

  return Math.floor(count)
}

export function sanitizeMetricValue(
  value: number,
  kind: MetricKind,
  k = 5
): number {
  if (!Number.isFinite(value)) {
    return 0
  }

  if (kind === "distinct_humans") {
    return applyKAnonymityFloor(value, k)
  }

  return value
}

export function normalizeModuleTelemetry(
  raw: Record<string, unknown>,
  k = 5,
  metricKinds?: Record<string, MetricKind>
): Record<string, number> {
  const normalized: Record<string, number> = {}

  for (const [key, value] of Object.entries(raw)) {
    if (!VALID_METRIC_KEY_RE.test(key)) {
      continue
    }

    if (typeof value !== "number" || !Number.isFinite(value)) {
      continue
    }

    const kind = metricKinds?.[key]

    normalized[key] = kind
      ? sanitizeMetricValue(value, kind, k)
      : applyKAnonymityFloor(value, k)
  }

  return normalized
}
