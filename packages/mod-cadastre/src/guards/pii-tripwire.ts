export const PII_COLUMN_TRIPWIRE_RE =
  /(^|_)(ime|priimek|lastnik\w*|imetnik\w*|owner|naziv|emso|davcna(?!_stopnja)|maticna|rojstv\w*)(_|$)/i

export function hasPiiColumnName(columnName: string): boolean {
  return PII_COLUMN_TRIPWIRE_RE.test(columnName)
}

export function assertNoPiiColumns(columns: readonly string[]): void {
  const flagged = columns.filter((col) => hasPiiColumnName(col))
  if (flagged.length > 0) {
    throw new Error(
      `PII tripwire blocked forbidden geo-plane columns: ${flagged.join(", ")}`
    )
  }
}
