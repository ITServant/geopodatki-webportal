export type ProtectionRegimeSource =
  | "ZVKD"
  | "DRSV"
  | "ARSO"
  | "ZGS"
  | "MKGP"
  | "DRSI"
  | "DARS"
export type ProtectionRegimeSeverity = "info" | "caution" | "blocking"

export interface ProtectionRegimeRecord {
  id: string
  source: ProtectionRegimeSource
  kind: string
  tier: string | null
  esdId: string | null
  nameSl: string
  legalRef: string | null
  severity: ProtectionRegimeSeverity
  asOf: string
}

export interface MnenjedajalecProjection {
  authorityCode: ProtectionRegimeSource
  authorityNameSl: string
  regimeCount: number
  highestSeverity: ProtectionRegimeSeverity
  esdIds: string[]
  reasonSl: string
}

export interface UnifiedRegimesResult {
  regimes: ProtectionRegimeRecord[]
  mnenjedajalci: MnenjedajalecProjection[]
  hasZvkdSpomenik: boolean
  hasZvkdVplivnoObmocje: boolean
}

export const AUTHORITY_LABELS: Record<ProtectionRegimeSource, string> = {
  ZVKD: "Zavod za varstvo kulturne dediščine Slovenije (ZVKD)",
  DRSV: "Direkcija RS za vode (DRSV)",
  ARSO: "Agencija RS za okolje / ZRSVN (ARSO)",
  ZGS: "Zavod za gozdove Slovenije (ZGS)",
  MKGP: "Ministrstvo za kmetijstvo, gozdarstvo in prehrano (MKGP)",
  DRSI: "Direkcija RS za infrastrukturo (DRSI — ZCes-2)",
  DARS: "Družba za avtoceste v RS (DARS — ZCes-2)",
}

const SEVERITY_RANK: Record<ProtectionRegimeSeverity, number> = {
  blocking: 3,
  caution: 2,
  info: 1,
}

/**
 * ADR-03: Unified projection of cadastre.protection_regime / fn_regimes(subject_key).
 * Both Map 4 (Karta 4) and Page 4 (Mnenjedajalci) consume this exact single source of truth.
 */
export function resolveRegimesAndMnenjedajalci(
  records: readonly ProtectionRegimeRecord[]
): UnifiedRegimesResult {
  const deduped = new Map<string, ProtectionRegimeRecord>()
  for (const r of records) {
    const cleanName = r.nameSl?.trim() ?? ""
    if (!cleanName && !r.esdId?.trim()) {
      continue
    }
    const normalizedRecord: ProtectionRegimeRecord = {
      ...r,
      nameSl: cleanName,
      esdId: r.esdId?.trim() || null,
    }
    const key = `${normalizedRecord.source}:${normalizedRecord.esdId ?? ""}:${normalizedRecord.kind}:${normalizedRecord.nameSl}`
    if (!deduped.has(key)) {
      deduped.set(key, normalizedRecord)
    }
  }

  const regimes = Array.from(deduped.values()).sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
    if (sevDiff !== 0) return sevDiff
    const srcDiff = a.source.localeCompare(b.source, "sl")
    if (srcDiff !== 0) return srcDiff

    return a.nameSl.localeCompare(b.nameSl, "sl")
  })

  const byAuthority = new Map<
    ProtectionRegimeSource,
    ProtectionRegimeRecord[]
  >()
  for (const r of regimes) {
    const arr = byAuthority.get(r.source) ?? []
    arr.push(r)
    byAuthority.set(r.source, arr)
  }

  const mnenjedajalci: MnenjedajalecProjection[] = Array.from(
    byAuthority,
    ([source, items]) => {
      let highest: ProtectionRegimeSeverity = "info"
      const esdIds: string[] = []
      for (const item of items) {
        if (SEVERITY_RANK[item.severity] > SEVERITY_RANK[highest]) {
          highest = item.severity
        }
        if (item.esdId && !esdIds.includes(item.esdId)) {
          esdIds.push(item.esdId)
        }
      }

      const topNames = items
        .slice(0, 2)
        .map((i) => {
          const name = i.nameSl.trim()
          const esd = i.esdId?.trim()
          if (name && esd) return `${name} (EŠD ${esd})`
          if (name) return name
          if (esd) return `EŠD ${esd}`

          return ""
        })
        .filter((s) => s.length > 0)
        .join("; ")

      return {
        authorityCode: source,
        authorityNameSl: AUTHORITY_LABELS[source],
        regimeCount: items.length,
        highestSeverity: highest,
        esdIds,
        reasonSl:
          items.length > 2 && topNames.length > 0
            ? `${topNames} (+${items.length - 2})`
            : topNames,
      }
    }
  ).sort(
    (a, b) =>
      SEVERITY_RANK[b.highestSeverity] - SEVERITY_RANK[a.highestSeverity]
  )

  const hasZvkdSpomenik = regimes.some(
    (r) => r.source === "ZVKD" && r.tier === "spomenik"
  )
  const hasZvkdVplivnoObmocje = regimes.some(
    (r) => r.source === "ZVKD" && r.tier === "vplivno_obmocje"
  )

  return {
    regimes,
    mnenjedajalci,
    hasZvkdSpomenik,
    hasZvkdVplivnoObmocje,
  }
}
