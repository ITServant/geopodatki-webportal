import type { ClaimMetadata } from "./hero-and-permit-rules.js"
import type { ProstoriCompleteness } from "./prostori-and-zvetl.js"

export type DatasetKey =
  | "GURS_KN_PARCELE"
  | "GURS_KN_STAVBE"
  | "GURS_KN_DELI_STAVB"
  | "GURS_KN_PROSTORI"
  | "MNVP_OPN_NRP"
  | "ZVKD_EVRD_RNPD"
  | "DRSV_POPLAVE_VODE"
  | "ARSO_POTRES_NARAVA"
  | "ZGS_GOZDOVI"
  | "MKGP_GERK_RABA"
  | "GURS_ZKGJI"
  | "GURS_DMR"
  | "GURS_ETN_SALES"
  | "GURS_ETN_RENTALS"
  | "GURS_REN"
  | "GURS_EI"

export type ConfidenceTier = "high" | "medium" | "low"

export interface DatasetProvenanceEntry {
  source: string
  as_of: string
  cadence_days: number
  is_stale: boolean
  confidence: ConfidenceTier
}

export type DatasetProvenanceMap = Partial<
  Record<DatasetKey, DatasetProvenanceEntry>
>

export const PROVENANCE_MISSING = "ni podatka" as const
export const STALE_DATASET_NOTICE_SL = "podatek morda ni aktualen"

/**
 * ADR-08: Freshness guard — is_stale = true when age > 2 * cadence_days.
 */
export function computeIsStale(
  asOfIsoDate: string,
  cadenceDays: number,
  referenceDate: Date = new Date()
): boolean {
  const parsed = new Date(asOfIsoDate)
  if (Number.isNaN(parsed.getTime())) return true
  const ageDays =
    (referenceDate.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24)

  return ageDays > 2 * cadenceDays
}

export function buildDatasetProvenanceEntry(
  input: {
    source: string
    as_of: string
    cadence_days: number
    confidence?: ConfidenceTier
  },
  referenceDate: Date = new Date()
): DatasetProvenanceEntry {
  const isStale = computeIsStale(input.as_of, input.cadence_days, referenceDate)

  return {
    source: input.source,
    as_of: input.as_of,
    cadence_days: input.cadence_days,
    is_stale: isStale,
    confidence: isStale ? "low" : (input.confidence ?? "high"),
  }
}

export interface EtnCompTransaction {
  externalTxId: string
  isMarket: boolean
  isSingleUnit: boolean
  isNonRelatedParty: boolean
  buildingType: string
  statisticalDistrict: string
  yearBuilt: number
  areaM2: number
  /** For sales: total price; for rentals: monthly rent */
  amountEur: number
  hasBundledAncillary: boolean
  /** Only subtracted if explicitly stated on sales */
  ancillaryPriceEur?: number | null
  contractDate: string
  distanceM: number
}

export interface EtnRenFallbackContext {
  renValueEurM2: number | null
  renModelDate: string | null
  labelSl: string
}

export interface EtnBandResult {
  pipeline: "sales" | "rentals"
  suppressed: boolean
  suppressionReasonSl: string | null
  confidence: ConfidenceTier
  badgeSl: string
  disclaimerSl: string
  sampleCount: number
  excludedCount: number
  windowMonths: 24 | 36
  radiusUsedM: 500 | 1000 | 2000 | null
  medianEurM2: number | null
  p25EurM2: number | null
  p75EurM2: number | null
  renFallback: EtnRenFallbackContext | null
  claim: ClaimMetadata
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0]!
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  const next = sorted[base + 1]
  if (next !== undefined) {
    return sorted[base]! + rest * (next - sorted[base]!)
  }

  return sorted[base]!
}

function evaluateEtnPipeline(
  pipeline: "sales" | "rentals",
  transactions: readonly EtnCompTransaction[],
  target: {
    buildingType: string
    statisticalDistrict: string
    yearBuilt: number
    areaM2: number
    prostoriCompleteness: ProstoriCompleteness
    hasLumpedAncillary: boolean
    renFallback?: EtnRenFallbackContext | null
    referenceDate?: Date
  }
): EtnBandResult {
  const refDate = target.referenceDate ?? new Date()
  const renFallback = target.renFallback ?? null

  if (target.prostoriCompleteness !== "complete" || target.hasLumpedAncillary) {
    return {
      pipeline,
      suppressed: true,
      suppressionReasonSl: target.hasLumpedAncillary
        ? "Površina vključuje pomožne prostore; primerjava €/m² je izključena."
        : "Nepopolni podatki o prostorih (PROSTORI); cenovni razpon ETN je skrit.",
      confidence: "low",
      badgeSl: "ETN razpon skrit (nepopolni podatki)",
      disclaimerSl:
        "Informativni statistični razpon ni prikazan zaradi nepopolnih podatkov o površini.",
      sampleCount: 0,
      excludedCount: transactions.length,
      windowMonths: 24,
      radiusUsedM: null,
      medianEurM2: null,
      p25EurM2: null,
      p75EurM2: null,
      renFallback,
      claim: {
        confidence: "low",
        basis:
          "ETN primerjava je zavrnjena zaradi nepopolnih podatkov PROSTORI.",
        disclaimer: "Ne nadomešča uradne cenitve po ZUPPS.",
      },
    }
  }

  const filterWindowAndCohort = (windowMonths: 24 | 36, radiusM: number) => {
    const cutoff = new Date(refDate)
    cutoff.setMonth(cutoff.getMonth() - windowMonths)
    const valuesEurM2: number[] = []
    let excluded = 0

    for (const tx of transactions) {
      if (!tx.isMarket || !tx.isSingleUnit || !tx.isNonRelatedParty) {
        excluded++
        continue
      }
      if (tx.statisticalDistrict !== target.statisticalDistrict) {
        excluded++
        continue
      }
      if (tx.buildingType !== target.buildingType) {
        excluded++
        continue
      }
      if (Math.abs(tx.yearBuilt - target.yearBuilt) > 10) {
        excluded++
        continue
      }
      if (
        target.areaM2 <= 0 ||
        Math.abs(tx.areaM2 - target.areaM2) / target.areaM2 > 0.2
      ) {
        excluded++
        continue
      }
      const d = new Date(tx.contractDate)
      if (Number.isNaN(d.getTime()) || d < cutoff) {
        excluded++
        continue
      }
      if (tx.distanceM > radiusM) {
        continue
      }

      let netAmount = tx.amountEur
      if (tx.hasBundledAncillary) {
        if (
          pipeline === "sales" &&
          typeof tx.ancillaryPriceEur === "number" &&
          tx.ancillaryPriceEur > 0 &&
          tx.amountEur > tx.ancillaryPriceEur
        ) {
          netAmount = tx.amountEur - tx.ancillaryPriceEur
        } else {
          excluded++
          continue
        }
      }

      if (tx.areaM2 > 0 && netAmount > 0) {
        valuesEurM2.push(netAmount / tx.areaM2)
      } else {
        excluded++
      }
    }

    return { valuesEurM2, excluded }
  }

  let chosenWindow: 24 | 36 = 24
  let chosenRadius: 500 | 1000 | 2000 = 500
  let bestValues: number[] = []
  let bestExcluded = 0

  const radii: (500 | 1000 | 2000)[] = [500, 1000, 2000]
  const windows: (24 | 36)[] = [24, 36]

  outer: for (const win of windows) {
    for (const rad of radii) {
      const res = filterWindowAndCohort(win, rad)
      bestValues = res.valuesEurM2
      bestExcluded = res.excluded
      chosenWindow = win
      chosenRadius = rad
      if (res.valuesEurM2.length >= 8) {
        break outer
      }
    }
  }

  const n = bestValues.length
  if (n < 5) {
    return {
      pipeline,
      suppressed: true,
      suppressionReasonSl: `Premalo primerljivih poslov (n = ${n} < 5); uporabljen je nadomestni model GURS REN.`,
      confidence: "low",
      badgeSl: `Nizek vzorec (n = ${n}) — GURS REN nadomestek`,
      disclaimerSl:
        "Informativna posplošena vrednost GURS REN (ni tržna cenitev).",
      sampleCount: n,
      excludedCount: bestExcluded,
      windowMonths: chosenWindow,
      radiusUsedM: chosenRadius,
      medianEurM2: null,
      p25EurM2: null,
      p75EurM2: null,
      renFallback,
      claim: {
        confidence: "low",
        basis: `ETN vzorec n = ${n} pod pragom 5 poslov v radiju ${chosenRadius} m (${chosenWindow} mes.).`,
        disclaimer: "Informativni podatek GURS REN; ni cenitev po ZUPPS.",
      },
    }
  }

  const sorted = [...bestValues].sort((a, b) => a - b)
  const p10 = quantile(sorted, 0.1)
  const p90 = quantile(sorted, 0.9)
  const trimmed = sorted.filter((v) => v >= p10 && v <= p90)
  const finalSample = trimmed.length >= 3 ? trimmed : sorted

  const median = Math.round(quantile(finalSample, 0.5))
  const p25 = Math.round(quantile(finalSample, 0.25))
  const p75 = Math.round(quantile(finalSample, 0.75))

  const confidence: ConfidenceTier = n >= 8 ? "high" : "medium"
  const badgeSl =
    confidence === "high"
      ? "Informativni statistični razpon (ni cenitev)"
      : `Omejen vzorec (n = ${n}) — informativni razpon`

  return {
    pipeline,
    suppressed: false,
    suppressionReasonSl: null,
    confidence,
    badgeSl,
    disclaimerSl:
      confidence === "high"
        ? "Informativni statistični razpon (ni cenitev)."
        : `Omejen vzorec (n = ${n}) — informativni razpon z dodatnim kontekstom GURS REN.`,
    sampleCount: n,
    excludedCount: bestExcluded,
    windowMonths: chosenWindow,
    radiusUsedM: chosenRadius,
    medianEurM2: median,
    p25EurM2: p25,
    p75EurM2: p75,
    renFallback: confidence === "medium" ? renFallback : null,
    claim: {
      confidence,
      basis: `GURS ETN (${pipeline}, n = ${n}, okno ${chosenWindow} mes., radij ${chosenRadius} m, P10–P90 trim).`,
      disclaimer: "Informativni statistični razpon; ni uradna cenitev.",
    },
  }
}

export function evaluateEtnSalesComps(
  transactions: readonly EtnCompTransaction[],
  target: Parameters<typeof evaluateEtnPipeline>[2]
): EtnBandResult {
  return evaluateEtnPipeline("sales", transactions, target)
}

export function evaluateEtnRentalComps(
  transactions: readonly EtnCompTransaction[],
  target: Parameters<typeof evaluateEtnPipeline>[2]
): EtnBandResult {
  return evaluateEtnPipeline("rentals", transactions, target)
}
