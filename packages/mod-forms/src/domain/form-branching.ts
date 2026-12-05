import { ok, type Result } from "@itservant/core/result"

import {
  type AnswerMap,
  type FieldKey,
  type FormRegistryError,
  getRegistry,
  type Stage,
} from "./form-registry.js"

export interface ResolvedForm {
  presented: FieldKey[]
  required: FieldKey[]
}

/**
 * Resolve which fields a given stage presents, and which of those are required.
 *
 * `version` selects an immutable registry, so a stored answer set replays
 * against the schema that produced it.
 */
export function resolveForm(
  version: string,
  stage: Stage | string,
  answers: AnswerMap
): Result<ResolvedForm, FormRegistryError> {
  const regResult = getRegistry(version)
  if (!regResult.ok) {
    return regResult
  }

  const presented: FieldKey[] = []
  const required: FieldKey[] = []

  for (const field of regResult.value) {
    if (!field.presentedWhen(stage, answers)) {
      continue
    }
    presented.push(field.key)
    if (field.requiredWhen(stage, answers)) {
      required.push(field.key)
    }
  }

  return ok({ presented, required })
}
