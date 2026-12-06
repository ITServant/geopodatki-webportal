export const PII_COLUMN_TRIPWIRE_RE =
  /(^|_)(ime|priimek|lastnik\w*|imetnik\w*|owner|naziv|emso|davcna(?!_stopnja)|maticna|rojstv\w*)(_|$)/i

export function hasPiiColumnName(columnName: string): boolean {
  const snakeNormalized = columnName.replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2")

  return PII_COLUMN_TRIPWIRE_RE.test(snakeNormalized)
}

export function assertNoPiiColumns(columns: readonly string[]): void {
  const flagged = columns.filter((col) => hasPiiColumnName(col))
  if (flagged.length > 0) {
    throw new Error(
      `PII tripwire blocked forbidden geo-plane columns: ${flagged.join(", ")}`
    )
  }
}
