import {
  type ConfigEnvelope,
  type ConfigSource,
  FAIL_POLICY,
  type FailPolicy,
  type ModuleId,
} from "./envelope.js"

export type ConfigLifecycleState = "fresh" | "stale" | "expired"
export type { ConfigSource }

export interface EvaluatedConfigState {
  state: ConfigLifecycleState
  source: ConfigSource
  highRiskFrozen: boolean
  activeEnvelope: ConfigEnvelope | null
  failPolicy: Record<ModuleId, FailPolicy>
}

export interface StateMachineEvaluationOptions {
  nowMs: number
  crlIssuedAtMs?: number
  envelope: ConfigEnvelope | null
  source: ConfigSource
}

/**
 * Seven-day window between expiresAt and hard expiry (§4.1.2, F35).
 */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

export function evaluateLifecycleState(
  opts: StateMachineEvaluationOptions
): EvaluatedConfigState {
  if (!opts.envelope || opts.source === "build_default") {
    return {
      state: "expired",
      source: "build_default",
      highRiskFrozen: false,
      activeEnvelope: null,
      failPolicy: FAIL_POLICY,
    }
  }

  const now = opts.nowMs
  const expiresAtMs = Date.parse(opts.envelope.expiresAt)

  // Check CRL freshness: if CRL is older than 7d, freeze high-risk fields (§4.1.2)
  const isCrlStale =
    opts.crlIssuedAtMs !== undefined && now - opts.crlIssuedAtMs > SEVEN_DAYS_MS

  if (now < expiresAtMs) {
    return {
      state: "fresh",
      source: opts.source,
      highRiskFrozen: isCrlStale,
      activeEnvelope: opts.envelope,
      failPolicy: FAIL_POLICY,
    }
  }

  if (now < expiresAtMs + SEVEN_DAYS_MS) {
    return {
      state: "stale",
      source: opts.source,
      highRiskFrozen: true, // High risk fields permanently frozen in stale mode
      activeEnvelope: opts.envelope,
      failPolicy: FAIL_POLICY,
    }
  }

  // Beyond 7 days after expiresAt -> hard expired, fall back to build default + FAIL_POLICY
  return {
    state: "expired",
    source: "build_default",
    highRiskFrozen: false,
    activeEnvelope: null,
    failPolicy: FAIL_POLICY,
  }
}
