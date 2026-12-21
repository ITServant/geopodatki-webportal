export type PisrsAlertKind = "NONE" | "FETCH_ERROR" | "LAW_CHANGED"

/**
 * Classifies a `cadastre_meta.legalization_verification_log.pisrs_diff_summary`
 * string so an HTTP 404 or network failure is surfaced as `FETCH_ERROR` instead
 * of a false-positive `LAW_CHANGED` alert.
 */
export function classifyPisrsAlert(
  summary: string | null | undefined
): PisrsAlertKind {
  const normalized = summary?.trim() ?? ""
  if (!normalized) return "NONE"

  const lower = normalized.toLowerCase()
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
