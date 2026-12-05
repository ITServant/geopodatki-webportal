import { err, ok, type Result } from "@itservant/core/result"

import { resolveForm } from "./form-branching.js"
import {
  type AnswerMap,
  type AnswerState,
  type FieldSpec,
  getRegistry,
  type Stage,
} from "./form-registry.js"

function hasValue(
  valueText: string | null | undefined,
  valueJson: unknown
): boolean {
  const textPresent =
    typeof valueText === "string" && valueText.trim().length > 0
  const jsonPresent =
    valueJson !== null &&
    valueJson !== undefined &&
    !(Array.isArray(valueJson) && valueJson.length === 0)

  return textPresent || jsonPresent
}

export type AnswerValidationError = {
  code: "ANSWER_INVALID"
  fieldKey: string
  reason: string
}

export type FormValidationError =
  | AnswerValidationError
  | { code: "REQUIRED_FIELD_MISSING"; fieldKey: string }
  | { code: "FORM_VERSION_UNKNOWN"; version: string }

/**
 * Validate a single answer against its field spec (ADR-013-P).
 *
 * Rules:
 *   answered               → value REQUIRED
 *   empty|unknown|declined  → value MUST be null/empty
 *   unknown only where field.allowsUnknown
 *   declined only where field.allowsDeclined
 */
export function validateAnswer(
  field: FieldSpec,
  state: AnswerState,
  value: { valueText?: string | null; valueJson?: unknown }
): Result<true, AnswerValidationError> {
  const valueText = value.valueText ?? null
  const valueJson = value.valueJson ?? null

  if (state === "answered") {
    if (!hasValue(valueText, valueJson)) {
      return err({
        code: "ANSWER_INVALID",
        fieldKey: field.key,
        reason: "answered requires a value",
      })
    }

    return ok(true)
  }

  // empty | unknown | declined — no value may accompany a non-answer.
  if (hasValue(valueText, valueJson)) {
    return err({
      code: "ANSWER_INVALID",
      fieldKey: field.key,
      reason: `${state} must not carry a value`,
    })
  }

  if (state === "unknown" && !field.allowsUnknown) {
    return err({
      code: "ANSWER_INVALID",
      fieldKey: field.key,
      reason: "field does not allow unknown",
    })
  }
  if (state === "declined" && !field.allowsDeclined) {
    return err({
      code: "ANSWER_INVALID",
      fieldKey: field.key,
      reason: "field does not allow declined",
    })
  }

  return ok(true)
}

/**
 * Validate a whole answer set for a stage.
 *
 * A required presented field must carry a NON-empty state. unknown and
 * declined satisfy "required" — the client responded; empty does not.
 * A row is stored for EVERY presented field, including empty (ADR-013-P).
 */
export function validateForm(
  version: string,
  stage: Stage | string,
  answers: AnswerMap
): Result<true, FormValidationError> {
  const registry = getRegistry(version)
  if (!registry.ok) {
    return registry
  }

  const resolved = resolveForm(version, stage, answers)
  if (!resolved.ok) {
    return resolved
  }

  for (const field of registry.value) {
    const isPresented = resolved.value.presented.includes(field.key)
    const isRequired = resolved.value.required.includes(field.key)
    const answer = answers[field.key]

    if (isPresented) {
      if (!answer) {
        if (isRequired) {
          return err({
            code: "REQUIRED_FIELD_MISSING",
            fieldKey: field.key,
          })
        }
        continue
      }

      if (isRequired && answer.state === "empty") {
        return err({
          code: "REQUIRED_FIELD_MISSING",
          fieldKey: field.key,
        })
      }

      const answerValidation = validateAnswer(field, answer.state, answer)
      if (!answerValidation.ok) {
        return answerValidation
      }
    }
  }

  return ok(true)
}
