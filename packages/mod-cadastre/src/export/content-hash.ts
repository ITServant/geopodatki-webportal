import { createHash } from "node:crypto"

import type { ElaborateV1 } from "../contracts/elaborate-v1.js"

function canonicalSort(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalSort(item))
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    // eslint-disable-next-line unicorn/prefer-simple-sort-comparator
    const keys = Object.keys(record).sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0
    )
    for (const key of keys) {
      sorted[key] = canonicalSort(record[key])
    }

    return sorted
  }

  return value
}

export function canonicalizeElaborateV1(elaborate: ElaborateV1): string {
  const { generatedAt: _ignoredGeneratedAt, ...rest } = elaborate

  return JSON.stringify(canonicalSort(rest))
}

/**
 * Deterministic content-addressed SHA-256 hash: `sha256(canonicalElaborateV1Json + exporterVersion)`.
 */
export function computeArtifactSha256(
  elaborate: ElaborateV1,
  exporterVersion: string
): string {
  const canonicalJson = canonicalizeElaborateV1(elaborate)

  return createHash("sha256")
    .update(canonicalJson)
    .update(exporterVersion)
    .digest("hex")
}
