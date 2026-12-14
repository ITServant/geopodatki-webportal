import { createHash } from "node:crypto"

export type SubjectEntityType = "parcel" | "building" | "unit" | "property"

export interface ParsedSubjectKey {
  raw: string
  type: SubjectEntityType | "unknown"
  eid: string
  bundleHash: string | null
  isUserScopedBundle: boolean
}

export const USER_BUNDLE_SCOPE_BANNER_SL =
  "Obseg, ki ga je določil uporabnik, ni katastrski podatek"
export const USER_BUNDLE_ADJACENT_TITLE_SL =
  "Sosednje parcele (niso del stavbe)"

/**
 * Computes a deterministic versioned hash over sorted unique parcel EIDs/IDs.
 */
export function computeSortedVersionedHash(
  parcelIds: readonly string[],
  version = "v1"
): string {
  const normalized = Array.from(
    new Set(parcelIds.map((id) => id.trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "en"))

  const digest = createHash("sha256")
    .update(`${version}:${normalized.join(",")}`)
    .digest("hex")
    .slice(0, 16)

  return `${version}_${digest}`
}

/**
 * Builds a canonical ADR-04 subject_key:
 * - parcel:{eid}
 * - building:{eid}
 * - unit:{eid}
 * - property:{sorted_versioned_hash}
 * - building:{eid}+parcels:{sorted_versioned_hash}
 */
export function buildSubjectKey(input: {
  type: SubjectEntityType
  eid?: string
  parcelIds?: readonly string[]
  bundleParcelIds?: readonly string[]
}): string {
  if (input.type === "property") {
    const ids = input.parcelIds ?? (input.eid ? [input.eid] : [])
    const hash = computeSortedVersionedHash(ids)

    return `property:${hash}`
  }

  const eid = (input.eid ?? "").trim()
  if (!eid) {
    throw new Error(`Cannot build subject_key for ${input.type} without eid`)
  }

  const base = `${input.type}:${eid}`
  if (
    input.type === "building" &&
    input.bundleParcelIds &&
    input.bundleParcelIds.length > 0
  ) {
    const bundleHash = computeSortedVersionedHash(input.bundleParcelIds)

    return `${base}+parcels:${bundleHash}`
  }

  return base
}

/**
 * Parses a canonical subject_key into its constituent parts.
 */
export function parseSubjectKey(subjectKey: string): ParsedSubjectKey {
  const raw = subjectKey.trim()
  const [primaryPart, bundlePart] = raw.split("+")
  const colonIdx = (primaryPart ?? "").indexOf(":")
  if (colonIdx <= 0) {
    return {
      raw,
      type: "unknown",
      eid: raw,
      bundleHash: null,
      isUserScopedBundle: false,
    }
  }

  const prefix = primaryPart!.slice(0, colonIdx)
  const eid = primaryPart!.slice(colonIdx + 1)
  const validType: SubjectEntityType | "unknown" = [
    "parcel",
    "building",
    "unit",
    "property",
  ].includes(prefix)
    ? (prefix as SubjectEntityType)
    : "unknown"

  const bundleHash =
    bundlePart && bundlePart.startsWith("parcels:")
      ? bundlePart.slice("parcels:".length) || null
      : null

  return {
    raw,
    type: validType,
    eid,
    bundleHash,
    isUserScopedBundle: bundleHash !== null,
  }
}
