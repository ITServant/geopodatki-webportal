import { createHash } from "node:crypto"

export type LegalizationRegimeStatus = "enacted" | "proposed" | "repealed"
export type DateInput = string | Date | null | undefined

export interface LegalizationRegimeRow {
  id: string
  act: string
  article: string
  title_sl: string
  effect: string
  applies_to: string
  cutoff_date: string | Date
  filing_deadline_date: DateInput
  effective_from: DateInput
  repealed_at: DateInput
  status: LegalizationRegimeStatus
  conditions_json: Record<string, unknown> | null
  evidence_priority_json: string[] | null
  legal_basis_url: string | null
  explanation_template_sl: string
  reviewed_by: string | null
  reviewed_at: DateInput
}

export interface LegalizationRegimeDto {
  id: string
  act: string
  article: string
  titleSl: string
  effect: string
  appliesTo: string
  cutoffDate: string
  filingDeadlineDate: string | null
  effectiveFrom: string | null
  repealedAt: string | null
  status: LegalizationRegimeStatus
  conditionsJson: Record<string, unknown>
  evidencePriorityJson: string[]
  legalBasisUrl: string | null
  explanationTemplateSl: string
  reviewedBy: string | null
  reviewedAt: string | null
}

export interface LegalizationVerificationLogDto {
  id: string
  rulesSha256: string
  verifiedBy: string | null
  verifiedAt: string | null
  pisrsCheckedAt: string | null
  pisrsDiffSummary: string | null
}

function formatDateOnly(value: DateInput): string | null {
  if (!value) return null
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10)
  }
  const str = String(value).trim()
  if (!str) return null

  return str.slice(0, 10)
}

function formatTimestampIso(value: DateInput): string | null {
  if (!value) return null
  if (value instanceof Date) {
    return value.toISOString()
  }
  const str = String(value).trim()

  return str || null
}

export function mapRegimeRowToDto(
  row: LegalizationRegimeRow
): LegalizationRegimeDto {
  return {
    id: row.id,
    act: row.act,
    article: row.article,
    titleSl: row.title_sl,
    effect: row.effect,
    appliesTo: row.applies_to,
    cutoffDate: formatDateOnly(row.cutoff_date) ?? "",
    filingDeadlineDate: formatDateOnly(row.filing_deadline_date),
    effectiveFrom: formatDateOnly(row.effective_from),
    repealedAt: formatDateOnly(row.repealed_at),
    status: row.status,
    conditionsJson: row.conditions_json ?? {},
    evidencePriorityJson: Array.isArray(row.evidence_priority_json)
      ? row.evidence_priority_json
      : [],
    legalBasisUrl: row.legal_basis_url ?? null,
    explanationTemplateSl: row.explanation_template_sl,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: formatTimestampIso(row.reviewed_at),
  }
}

export function computeLegalRulesSha256(
  regimes: readonly LegalizationRegimeDto[]
): { fullSha256: string; shortHash: string } {
  const active = [...regimes]
    .filter((r) => r.status !== "repealed")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((r) => ({
      id: r.id,
      act: r.act,
      article: r.article,
      titleSl: r.titleSl,
      effect: r.effect,
      appliesTo: r.appliesTo,
      cutoffDate: r.cutoffDate,
      filingDeadlineDate: r.filingDeadlineDate,
      effectiveFrom: r.effectiveFrom,
      repealedAt: r.repealedAt,
      status: r.status,
      conditionsJson: r.conditionsJson,
      evidencePriorityJson: r.evidencePriorityJson,
      legalBasisUrl: r.legalBasisUrl,
      explanationTemplateSl: r.explanationTemplateSl,
      reviewedBy: r.reviewedBy,
      reviewedAt: r.reviewedAt,
    }))

  const fullSha256 = createHash("sha256")
    .update(JSON.stringify(active))
    .digest("hex")

  return {
    fullSha256,
    shortHash: fullSha256.slice(0, 8),
  }
}
