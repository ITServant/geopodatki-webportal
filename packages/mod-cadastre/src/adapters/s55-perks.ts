import type { ProtectionRegimeRecord } from "../evaluator/protection-regimes.js"

/* -------------------------------------------------------------------------- */
/* 1. MOPE EIz (Energetske izkaznice)                                         */
/* -------------------------------------------------------------------------- */

export type EnergyClass =
  | "A1"
  | "A2"
  | "B1"
  | "B2"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"

export interface MopeEizRecord {
  eizId: string
  koId: number
  stavbaNum: number
  delStavbeNum?: number | null
  stavbaEid?: string | null
  delStavbeEid?: string | null
  energyClass: EnergyClass | string
  heatingDemandKwhM2a: number | null
  primaryEnergyKwhM2a?: number | null
  validUntil: string | null
}

export interface MopeEizEvaluation {
  matched: boolean
  eizId: string | null
  energyClass: string | null
  heatingDemandKwhM2a: number | null
  validUntil: string | null
  summarySl: string
}

export function evaluateMopeEiz(
  records: readonly MopeEizRecord[],
  opts?: { delStavbeEid?: string | null; stavbaEid?: string | null }
): MopeEizEvaluation {
  if (records.length === 0) {
    return {
      matched: false,
      eizId: null,
      energyClass: null,
      heatingDemandKwhM2a: null,
      validUntil: null,
      summarySl: "Energetska izkaznica (MOPE EIz) v registru ni zabeležena.",
    }
  }

  const best =
    (opts?.delStavbeEid
      ? records.find((r) => r.delStavbeEid === opts.delStavbeEid)
      : undefined) ??
    (opts?.stavbaEid
      ? records.find((r) => r.stavbaEid === opts.stavbaEid)
      : undefined) ??
    records[0]!

  const demandStr =
    best.heatingDemandKwhM2a !== null
      ? ` (${best.heatingDemandKwhM2a.toFixed(1).replace(".", ",")} kWh/m²a)`
      : ""
  const validStr = best.validUntil ? `, velja do ${best.validUntil}` : ""

  return {
    matched: true,
    eizId: best.eizId,
    energyClass: best.energyClass,
    heatingDemandKwhM2a: best.heatingDemandKwhM2a,
    validUntil: best.validUntil,
    summarySl: `Energijski razred ${best.energyClass}${demandStr}${validStr}.`,
  }
}

/* -------------------------------------------------------------------------- */
/* 2. DRSI / DARS ZCes-2 Road Protection Corridors                            */
/* -------------------------------------------------------------------------- */

export type Zces2RoadCategory = "AC" | "HC" | "G1_G2" | "R1_R2_RT" | "LC"

export const ZCES2_CORRIDOR_WIDTHS_M: Record<Zces2RoadCategory, number> = {
  AC: 40,
  HC: 25,
  G1_G2: 15,
  R1_R2_RT: 10,
  LC: 5,
}

export interface Zces2CorridorHit {
  corridorId: string
  roadCategory: Zces2RoadCategory
  roadCode?: string | null
  roadName?: string | null
  operator: "DARS" | "DRSI"
  corridorWidthM: number
  overlapsParcel: boolean
  distanceM: number
}

export interface Zces2EvaluationResult {
  affected: boolean
  overlapsAny: boolean
  nearestDistanceM: number | null
  highestRoadCategory: Zces2RoadCategory | null
  corridors: Zces2CorridorHit[]
  regimeRecords: ProtectionRegimeRecord[]
  summarySl: string
}

export function evaluateZces2Corridors(
  hits: readonly Zces2CorridorHit[],
  asOf?: string
): Zces2EvaluationResult {
  const now = new Date()
  const resolvedAsOf = asOf ?? now.toISOString().slice(0, 10)
  const active = hits.filter(
    (h) => h.overlapsParcel || h.distanceM <= h.corridorWidthM
  )
  if (active.length === 0) {
    const nearest =
      hits.length > 0 ? Math.min(...hits.map((h) => h.distanceM)) : null

    return {
      affected: false,
      overlapsAny: false,
      nearestDistanceM: nearest,
      highestRoadCategory: null,
      corridors: [...hits],
      regimeRecords: [],
      summarySl:
        nearest !== null
          ? `Parcela je zunaj varovalnega pasu državnih cest in avtocest (najbližji pas ${nearest.toFixed(1).replace(".", ",")} m).`
          : "Ni zaznanega prekrivanja z varovalnim pasom državnih cest ali avtocest (ZCes-2).",
    }
  }

  const overlapsAny = active.some((h) => h.overlapsParcel)
  const nearestDistanceM = Math.min(...active.map((h) => h.distanceM))
  const priorityOrder: Zces2RoadCategory[] = [
    "AC",
    "HC",
    "G1_G2",
    "R1_R2_RT",
    "LC",
  ]
  const highestRoadCategory =
    priorityOrder.find((cat) => active.some((h) => h.roadCategory === cat)) ??
    active[0]!.roadCategory

  const regimeRecords: ProtectionRegimeRecord[] = []
  const seenOps = new Set<string>()
  for (const hit of active) {
    const key = `${hit.operator}:${hit.roadCategory}:${hit.roadCode ?? ""}`
    if (seenOps.has(key)) continue
    seenOps.add(key)
    regimeRecords.push({
      id: `zces2-${hit.corridorId}`,
      source: hit.operator,
      kind: `zces2_${hit.roadCategory.toLowerCase()}`,
      tier: hit.overlapsParcel
        ? "varovalni_pas_prekrivanje"
        : "varovalni_pas_rob",
      esdId: hit.roadCode ?? null,
      nameSl: `Varovalni pas ${hit.roadCategory} (${String(hit.corridorWidthM)} m)${hit.roadCode ? ` — ${hit.roadCode}` : ""}`,
      legalRef: "ZCes-2 (varovalni pas javne ceste)",
      severity: hit.overlapsParcel ? "caution" : "info",
      asOf: resolvedAsOf,
    })
  }

  return {
    affected: true,
    overlapsAny,
    nearestDistanceM,
    highestRoadCategory,
    corridors: [...active],
    regimeRecords,
    summarySl: `Parcela sega v varovalni pas ${highestRoadCategory} (${String(ZCES2_CORRIDOR_WIDTHS_M[highestRoadCategory])} m); obvezno soglasje/mnenje ${Array.from(new Set(active.map((h) => h.operator))).join(" / ")}.`,
  }
}

/* -------------------------------------------------------------------------- */
/* 3. ARSO L_den / L_night Strategic Noise Maps                               */
/* -------------------------------------------------------------------------- */

export const ARSO_OUTSIDE_COVERAGE_LABEL_SL =
  "Izven območja strateških kart hrupa (pokriva AC/HC, glavne ceste, železnice, MOL in MOM)"

export interface ArsoNoiseContourHit {
  noiseSource: string
  indicator: "L_den" | "L_night"
  dbLow: number
  dbHigh?: number | null
}

export interface ArsoNoiseEvaluation {
  status: "outside_coverage" | "mapped_exceeded" | "mapped_within_who"
  inCoverage: boolean
  ldenDb: number | null
  lnightDb: number | null
  whoExceeded: boolean
  whoClassSl: string
  labelSl: string
}

export function evaluateArsoNoise(input: {
  inCoverage: boolean
  contours: readonly ArsoNoiseContourHit[]
}): ArsoNoiseEvaluation {
  if (!input.inCoverage) {
    return {
      status: "outside_coverage",
      inCoverage: false,
      ldenDb: null,
      lnightDb: null,
      whoExceeded: false,
      whoClassSl: ARSO_OUTSIDE_COVERAGE_LABEL_SL,
      labelSl: ARSO_OUTSIDE_COVERAGE_LABEL_SL,
    }
  }

  const ldenVals = input.contours
    .filter((c) => c.indicator === "L_den")
    .map((c) => c.dbLow)
  const lnightVals = input.contours
    .filter((c) => c.indicator === "L_night")
    .map((c) => c.dbLow)

  const ldenDb = ldenVals.length > 0 ? Math.max(...ldenVals) : null
  const lnightDb = lnightVals.length > 0 ? Math.max(...lnightVals) : null

  // WHO environmental noise guideline: L_den >= 55 dB or L_night >= 45 dB
  const whoExceeded =
    (ldenDb !== null && ldenDb >= 55) || (lnightDb !== null && lnightDb >= 45)

  const whoClassSl = whoExceeded
    ? "WHO 55/45 dB presežen"
    : "V mejah WHO 55/45 dB"

  const parts: string[] = []
  if (ldenDb !== null) parts.push(`L_den >= ${String(ldenDb)} dB`)
  if (lnightDb !== null) parts.push(`L_night >= ${String(lnightDb)} dB`)

  return {
    status: whoExceeded ? "mapped_exceeded" : "mapped_within_who",
    inCoverage: true,
    ldenDb,
    lnightDb,
    whoExceeded,
    whoClassSl,
    labelSl:
      parts.length > 0
        ? `${parts.join(", ")} (${whoClassSl})`
        : `V območju strateških kart hrupa, brez preseganja pragov (${whoClassSl})`,
  }
}
