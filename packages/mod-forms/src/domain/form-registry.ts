import { err, ok, type Result } from "@itservant/core/result"

/**
 * The versioned form registry (ADR-020-P).
 *
 * The field registry and branching are CODE (L9), carrying a
 * `FORM_SCHEMA_VERSION`. Every report or form request records the version that
 * produced it, so a stored answer set can be interpreted against the schema
 * that produced it. Registry versions are IMMUTABLE and kept in the codebase.
 */
export const FORM_SCHEMA_VERSION = "2026.10.1"

export type Stage =
  | "initial"
  | "selecting"
  | "has_offer"
  | "reserved"
  | "signed"
  | "spa_signed"
  | "already_bought"
  | "resale"
  | "completed"
  | (string & {})

export const STAGES: readonly string[] = [
  "initial",
  "selecting",
  "has_offer",
  "reserved",
  "signed",
  "completed",
]

/** The 4-state answer taxonomy (ADR-013-P). */
export type AnswerState = "answered" | "empty" | "unknown" | "declined"

export interface AnswerValue {
  state: AnswerState
  valueText?: string | null
  valueJson?: unknown
}

export type AnswerMap = Readonly<Record<string, AnswerValue | undefined>>

export type FieldType =
  | "text"
  | "email"
  | "tel"
  | "select"
  | "multiselect_ranked"
  | "money"
  | "file"
  | "textarea"
  | "checkbox"

export type KnownFieldKey =
  | "contactName"
  | "contactEmail"
  | "contactPhone"
  | "preferredContact"
  | "stage"
  | "projectName"
  | "developer"
  | "location"
  | "unitNumber"
  | "attachments"
  | "investmentGoal"
  | "consentContact"
  | "privacy"
  | "marketing"

export type FieldKey = KnownFieldKey | (string & {})

export interface FieldSpec {
  key: FieldKey
  type: FieldType
  presentedWhen: (stage: any, answers: AnswerMap) => boolean
  requiredWhen: (stage: any, answers: AnswerMap) => boolean
  allowsUnknown: boolean
  allowsDeclined: boolean
}

export function isOfferStage(stage: string): boolean {
  return stage !== "initial" && stage !== "selecting"
}

function isAnswered(answers: AnswerMap, key: FieldKey): boolean {
  return answers[key]?.state === "answered"
}

const always = () => true
const never = () => false

export function createField(
  key: FieldKey,
  type: FieldType,
  opts: {
    presentedWhen?: (stage: any, answers: AnswerMap) => boolean
    requiredWhen?: (stage: any, answers: AnswerMap) => boolean
    allowsUnknown?: boolean
    allowsDeclined?: boolean
  } = {}
): FieldSpec {
  return {
    key,
    type,
    presentedWhen: opts.presentedWhen ?? always,
    requiredWhen: opts.requiredWhen ?? never,
    allowsUnknown: opts.allowsUnknown ?? false,
    allowsDeclined: opts.allowsDeclined ?? false,
  }
}

export const FORM_FIELDS_V2026: readonly FieldSpec[] = [
  createField("contactName", "text", { requiredWhen: always }),
  createField("contactEmail", "email", { requiredWhen: always }),
  createField("contactPhone", "tel", {
    allowsUnknown: true,
    allowsDeclined: true,
  }),
  createField("preferredContact", "select"),
  createField("stage", "select", { requiredWhen: always }),
  createField("projectName", "text", {
    presentedWhen: isOfferStage,
    requiredWhen: isOfferStage,
    allowsUnknown: true,
  }),
  createField("developer", "text", {
    presentedWhen: isOfferStage,
    allowsUnknown: true,
  }),
  createField("location", "text", {
    allowsUnknown: true,
    allowsDeclined: true,
  }),
  createField("unitNumber", "text", {
    presentedWhen: isOfferStage,
    allowsUnknown: true,
  }),
  createField("attachments", "file", {
    presentedWhen: isOfferStage,
    requiredWhen: (stage, answers) =>
      isOfferStage(stage) &&
      (!isAnswered(answers, "projectName") ||
        !isAnswered(answers, "developer")),
  }),
  createField("investmentGoal", "select", {
    allowsUnknown: true,
    allowsDeclined: true,
  }),
  createField("consentContact", "checkbox", { requiredWhen: always }),
  createField("privacy", "checkbox", { requiredWhen: always }),
  createField("marketing", "checkbox"),
]

const REGISTRY: Record<string, readonly FieldSpec[]> = {
  [FORM_SCHEMA_VERSION]: FORM_FIELDS_V2026,
}

export function registerFormSchema(
  version: string,
  fields: readonly FieldSpec[]
): void {
  REGISTRY[version] = fields
}

export type FormRegistryError = {
  code: "FORM_VERSION_UNKNOWN"
  version: string
}

export function getRegistry(
  version: string
): Result<readonly FieldSpec[], FormRegistryError> {
  const fields = REGISTRY[version]
  if (!fields) {
    return err({ code: "FORM_VERSION_UNKNOWN", version })
  }

  return ok(fields)
}

export function fieldByKey(
  version: string,
  key: FieldKey
): FieldSpec | undefined {
  return REGISTRY[version]?.find((f) => f.key === key)
}
