export type PisrsAlertKind =
  | "NONE"
  | "NOT_CONFIGURED"
  | "FETCH_ERROR"
  | "LAW_CHANGED"

/**
 * Classifies a `cadastre_meta.legalization_verification_log.pisrs_diff_summary`
 * string so an unset token or HTTP/network failure is surfaced accurately
 * instead of a false-positive `LAW_CHANGED` alert.
 */
export function classifyPisrsAlert(
  summary: string | null | undefined
): PisrsAlertKind {
  const normalized = summary?.trim() ?? ""
  if (!normalized) return "NONE"

  const lower = normalized.toLowerCase()
  if (
    lower.includes("pisrs_api_token") ||
    lower.includes("extapi preskočen") ||
    lower.includes("še ni nastavljen")
  ) {
    return "NOT_CONFIGURED"
  }

  if (
    lower.startsWith("pisrs check failed") ||
    lower.startsWith("fetch error") ||
    /\bhttp\s*(4\d\d|5\d\d)\b/.test(lower) ||
    lower.includes("404")
  ) {
    return "FETCH_ERROR"
  }

  if (lower.startsWith("brez sprememb")) {
    return "NONE"
  }

  return "LAW_CHANGED"
}
