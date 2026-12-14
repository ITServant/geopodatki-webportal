import {
  evaluateArsoNoise,
  evaluateMopeEiz,
  evaluateZces2Corridors,
  type ArsoNoiseContourHit,
  type MopeEizRecord,
  type Zces2CorridorHit,
} from "../adapters/s55-perks.js"
import type { PropertyArchetype } from "../classifier/archetype-classifier.js"

export type UtilityAccessibilityClass = "crosses" | "adjacent" | "near" | "far"

export function classifyUtilityAccessibility(
  distanceM: number | null | undefined
): UtilityAccessibilityClass {
  if (
    distanceM === null ||
    distanceM === undefined ||
    !Number.isFinite(distanceM)
  ) {
    return "far"
  }
  if (distanceM <= 0) return "crosses"
  if (distanceM <= 5) return "adjacent"
  if (distanceM <= 50) return "near"

  return "far"
}

export type HisaPermitRegimeCode =
  | "GZ1_150_PRE_1967"
  | "GZ1_150_SINGLE_FAMILY_PRE_2003"
  | "GZ1C_146A_PRE_2005"
  | "POST_2005_REGULAR_GD"
  | "UNKNOWN"

export interface HisaPermitRegimeResult {
  code: HisaPermitRegimeCode
  labelSl: string
  legalRef: string
}

/**
 * Mutually exclusive GZ-1 / GZ-1C permit regime classification:
 * - 150. čl. GZ-1: < 31. 12. 1967 (all buildings) or < 1. 1. 2003 (enostanovanjske stavbe)
 * - 146.a čl. GZ-1C: < 1. 1. 2005 (if not eligible for 150. čl. GZ-1)
 */
export function classifyHisaPermitRegime(input: {
  yearBuilt: number | null | undefined
  isSingleFamily?: boolean
  hasDigitalPermit?: boolean
}): HisaPermitRegimeResult {
  if (input.hasDigitalPermit) {
    return {
      code: "POST_2005_REGULAR_GD",
      labelSl: "Zabeleženo veljavno gradbeno dovoljenje",
      legalRef: "GZ-1 (redno GD/UD)",
    }
  }
  const y = input.yearBuilt
  if (typeof y !== "number" || !Number.isFinite(y)) {
    return {
      code: "UNKNOWN",
      labelSl: "Leto izgradnje ni znano — preverite arhiv UE",
      legalRef: "150. čl. GZ-1 / 146.a čl. GZ-1C",
    }
  }
  if (y < 1968) {
    return {
      code: "GZ1_150_PRE_1967",
      labelSl: "Domneva GD/UD (objekt pred 31. 12. 1967)",
      legalRef: "150. čl. GZ-1",
    }
  }
  if (input.isSingleFamily !== false && y < 2003) {
    return {
      code: "GZ1_150_SINGLE_FAMILY_PRE_2003",
      labelSl: "Domneva GD/UD (enostanovanjska stavba pred 1. 1. 2003)",
      legalRef: "150. čl. GZ-1",
    }
  }
  if (y < 2005) {
    return {
      code: "GZ1C_146A_PRE_2005",
      labelSl: "Legalizacija objekta daljšega obstoja (pred 1. 1. 2005)",
      legalRef: "146.a čl. GZ-1C",
    }
  }

  return {
    code: "POST_2005_REGULAR_GD",
    labelSl: "Objekt po 1. 1. 2005 — potrebno redno GD/UD",
    legalRef: "GZ-1 (redni postopek)",
  }
}

export function classifySeismicEra(
  yearBuilt: number | null | undefined
): string {
  if (typeof yearBuilt !== "number" || !Number.isFinite(yearBuilt)) {
    return "Neznana potresna doba"
  }
  if (yearBuilt <= 1963) return "Pred 1964 (brez potresnih predpisov)"
  if (yearBuilt <= 1981) return "1964–1981 (prvi potresni predpisi)"
  if (yearBuilt <= 2007) return "1982–2007 (novejši jugoslovanski/SI standardi)"

  return "2008+ (Evrokod 8)"
}

export function getDecadeHeatingBenchmarkKwhM2a(
  yearBuilt: number | null | undefined
): number {
  if (typeof yearBuilt !== "number" || !Number.isFinite(yearBuilt)) return 140
  if (yearBuilt < 1970) return 210
  if (yearBuilt < 1980) return 180
  if (yearBuilt < 1990) return 145
  if (yearBuilt < 2000) return 115
  if (yearBuilt < 2010) return 85
  if (yearBuilt < 2020) return 50

  return 25
}

export interface S55DerivedMetricsInput {
  archetype: PropertyArchetype
  areaM2: number
  existingFootprintM2?: number | null
  existingBtpM2?: number | null
  maxFz?: number | null
  maxFi?: number | null
  aminM2?: number | null
  setbackErodedEnvelopeM2?: number | null
  streetFrontageM?: number | null
  roadSegmentsTouching?: number | null
  consolidationCandidateEids?: readonly string[]
  steepAreaShareGt15Pct?: number | null
  steepAreaShareGt25Pct?: number | null
  slopeDeg?: number | null
  preemptionCount?: number | null
  preemptionEarliestDeadlineDays?: number | null
  utilities?: readonly { kind: string; nearestDistanceM: number | null }[]
  // HISA / STANOVANJE
  yearBuilt?: number | null
  isSingleFamily?: boolean
  hasDigitalPermit?: boolean
  heatedAreaM2?: number | null
  energyUnitEurPerKwh?: number | null
  pvgisAnnualKwhPerKwp?: number | null
  pvSystemKwp?: number | null
  eizRecords?: readonly MopeEizRecord[]
  arsoInCoverage?: boolean
  arsoContours?: readonly ArsoNoiseContourHit[]
  // STANOVANJE
  etnRentEurM2?: number | null
  etnSaleEurM2?: number | null
  eurM2PercentileKo?: number | null
  etnIqrEurM2?: number | null
  etnMedianEurM2?: number | null
  netAreaM2?: number | null
  usableAreaM2?: number | null
  ancillaryAreaM2?: number | null
  floorNumber?: number | null
  hasElevator?: boolean | null
  zvetlConditionCount?: number | null
  sharedBoundaryM?: number | null
  lastFacadeOrRoofRenovationYear?: number | null
  // KMETIJSKO / POSLOVNO
  zkzPreemptionApplies?: boolean
  zgPreemptionApplies?: boolean
  gerkActiveUseSharePct?: number | null
  bonitetniIndex?: number | null
  zces2Corridors?: readonly Zces2CorridorHit[]
}

export interface S55DerivedMetricsResult {
  parcela: {
    fzHeadroomM2: number | null
    setbackErodedEnvelopeM2: number | null
    streetFrontageM: number | null
    cornerParcelFlag: boolean
    aminShortfallM2: number | null
    consolidationCandidateEids: string[]
    steepAreaShareGt15Pct: number | null
    steepAreaShareGt25Pct: number | null
    preemptionCount: number
    preemptionEarliestDeadlineDays: number | null
    utilityAccessibility: {
      kind: string
      distanceM: number | null
      accessClass: UtilityAccessibilityClass
    }[]
  }
  hisa: {
    permitRegime: HisaPermitRegimeResult
    horizontalExtensionPotentialM2: number | null
    annualHeatingCostEur: number | null
    solarSelfSufficiencyPct: number | null
    energyClassVsDecadeBenchmark: string | null
    whoNoiseClassSl: string
  }
  stanovanje: {
    grossRentalYieldPct: number | null
    paybackYears: number | null
    eurM2PercentileKo: number | null
    iqrMedianDispersion: number | null
    netUsableRatio: number | null
    ancillarySharePct: number | null
    floorGe4NoElevator: boolean
    seismicEra: string
    zvetl4ConditionRisk: boolean
    zvetlConditionCount: number
    sharedBoundaryM: number | null
    reserveFundPressureBand: "nizka" | "zmerna" | "visoka"
  }
  kmetijskoPoslovno: {
    zkzZgPreemptionStack: string[]
    gerkActiveUseSharePct: number | null
    slopeGt15MechanizationLimit: boolean
    bonitetniIndex: number | null
    fiHeadroomM2: number | null
    zces2RoadClass: string | null
  }
  crossArchetype: {
    dataCompletenessPct: number
    disclosureRisk: "nizko" | "srednje" | "visoko"
    whatDataDoesNotCoverSl: string[]
  }
}

export function computeS55DerivedMetrics(
  input: S55DerivedMetricsInput
): S55DerivedMetricsResult {
  const fzHeadroomM2 =
    input.maxFz != null && input.maxFz > 0 && input.areaM2 > 0
      ? Number(
          Math.max(
            0,
            input.maxFz * input.areaM2 - (input.existingFootprintM2 ?? 0)
          ).toFixed(2)
        )
      : null

  const aminShortfallM2 =
    input.aminM2 != null && input.aminM2 > 0 && input.areaM2 < input.aminM2
      ? Number((input.aminM2 - input.areaM2).toFixed(2))
      : null

  const cornerParcelFlag = (input.roadSegmentsTouching ?? 0) >= 2

  const utilityAccessibility = (input.utilities ?? []).map((u) => ({
    kind: u.kind,
    distanceM: u.nearestDistanceM,
    accessClass: classifyUtilityAccessibility(u.nearestDistanceM),
  }))

  const eizEval = evaluateMopeEiz(input.eizRecords ?? [])
  const arsoEval = evaluateArsoNoise({
    inCoverage: input.arsoInCoverage ?? false,
    contours: input.arsoContours ?? [],
  })
  const zces2Eval = evaluateZces2Corridors(input.zces2Corridors ?? [])

  const permitRegime = classifyHisaPermitRegime({
    yearBuilt: input.yearBuilt,
    isSingleFamily: input.isSingleFamily,
    hasDigitalPermit: input.hasDigitalPermit,
  })

  const heatedArea =
    input.heatedAreaM2 ??
    input.usableAreaM2 ??
    input.existingFootprintM2 ??
    null
  const energyPrice = input.energyUnitEurPerKwh ?? 0.14
  const annualHeatingCostEur =
    eizEval.heatingDemandKwhM2a !== null &&
    heatedArea !== null &&
    heatedArea > 0
      ? Math.round(eizEval.heatingDemandKwhM2a * heatedArea * energyPrice)
      : null

  const pvKwp = input.pvSystemKwp ?? 10
  const solarSelfSufficiencyPct =
    input.pvgisAnnualKwhPerKwp != null &&
    eizEval.heatingDemandKwhM2a !== null &&
    heatedArea !== null &&
    heatedArea > 0 &&
    eizEval.heatingDemandKwhM2a * heatedArea > 0
      ? Number(
          Math.min(
            100,
            ((input.pvgisAnnualKwhPerKwp * pvKwp) /
              (eizEval.heatingDemandKwhM2a * heatedArea)) *
              100
          ).toFixed(1)
        )
      : null

  const decadeBenchmark = getDecadeHeatingBenchmarkKwhM2a(input.yearBuilt)
  const energyClassVsDecadeBenchmark =
    eizEval.heatingDemandKwhM2a !== null
      ? eizEval.heatingDemandKwhM2a <= decadeBenchmark
        ? `Boljše od povprečja dekade (${String(decadeBenchmark)} kWh/m²a)`
        : `Slabše od povprečja dekade (${String(decadeBenchmark)} kWh/m²a)`
      : null

  const grossRentalYieldPct =
    input.etnRentEurM2 != null &&
    input.etnSaleEurM2 != null &&
    input.etnSaleEurM2 > 0
      ? Number(
          (((input.etnRentEurM2 * 12) / input.etnSaleEurM2) * 100).toFixed(2)
        )
      : null
  const paybackYears =
    grossRentalYieldPct !== null && grossRentalYieldPct > 0
      ? Number((100 / grossRentalYieldPct).toFixed(1))
      : null
  const iqrMedianDispersion =
    input.etnIqrEurM2 != null &&
    input.etnMedianEurM2 != null &&
    input.etnMedianEurM2 > 0
      ? Number((input.etnIqrEurM2 / input.etnMedianEurM2).toFixed(3))
      : null

  const netUsableRatio =
    input.netAreaM2 != null && input.usableAreaM2 != null && input.netAreaM2 > 0
      ? Number((input.usableAreaM2 / input.netAreaM2).toFixed(3))
      : null
  const ancillarySharePct =
    input.netAreaM2 != null &&
    input.ancillaryAreaM2 != null &&
    input.netAreaM2 > 0
      ? Number(((input.ancillaryAreaM2 / input.netAreaM2) * 100).toFixed(1))
      : null

  const floorGe4NoElevator =
    (input.floorNumber ?? 0) >= 4 && input.hasElevator === false
  const zvetlConditionCount = input.zvetlConditionCount ?? 0
  const zvetl4ConditionRisk = zvetlConditionCount >= 4

  const refRenovationYear =
    input.lastFacadeOrRoofRenovationYear ?? input.yearBuilt ?? 1980
  const nowDate = new Date()
  const ageSinceRenovation = nowDate.getFullYear() - refRenovationYear
  const reserveFundPressureBand: "nizka" | "zmerna" | "visoka" =
    ageSinceRenovation >= 30
      ? "visoka"
      : ageSinceRenovation >= 15
        ? "zmerna"
        : "nizka"

  const zkzZgPreemptionStack: string[] = []
  if (input.zkzPreemptionApplies) zkzZgPreemptionStack.push("ZKZ 23. čl.")
  if (input.zgPreemptionApplies) zkzZgPreemptionStack.push("ZG 47. čl.")

  const fiHeadroomM2 =
    input.maxFi != null && input.maxFi > 0 && input.areaM2 > 0
      ? Number(
          Math.max(
            0,
            input.maxFi * input.areaM2 - (input.existingBtpM2 ?? 0)
          ).toFixed(2)
        )
      : null

  const slopeGt15MechanizationLimit =
    (input.steepAreaShareGt15Pct ?? 0) > 0 || (input.slopeDeg ?? 0) > 15

  const completenessChecks = [
    input.areaM2 > 0,
    input.maxFz != null || input.archetype === "STANOVANJE",
    (input.utilities?.length ?? 0) > 0 || input.archetype === "STANOVANJE",
    input.yearBuilt != null ||
      input.archetype === "PARCELA" ||
      input.archetype === "KMETIJSKO",
    eizEval.matched ||
      input.archetype === "PARCELA" ||
      input.archetype === "KMETIJSKO",
    input.pvgisAnnualKwhPerKwp != null || input.archetype === "STANOVANJE",
    input.etnMedianEurM2 != null,
    input.slopeDeg != null || input.archetype === "STANOVANJE",
  ]
  const dataCompletenessPct = Math.round(
    (completenessChecks.filter(Boolean).length / completenessChecks.length) *
      100
  )

  const disclosureRisk: "nizko" | "srednje" | "visoko" =
    dataCompletenessPct >= 75
      ? "nizko"
      : dataCompletenessPct >= 50
        ? "srednje"
        : "visoko"

  const whatDataDoesNotCoverSl: string[] = [
    "Zasebne služnosti, najemne pogodbe in hipoteke v zemljiški knjigi (eZK).",
    "Fizična preverba obstoječih gradbenih in uporabnih dovoljenj v arhivu upravne enote pred digitalizacijo (eGraditev).",
    "Geomehanska sestava tal in lokalna nosilnost temeljnih tal.",
  ]
  if (!arsoEval.inCoverage) {
    whatDataDoesNotCoverSl.push(arsoEval.labelSl)
  }
  if (!eizEval.matched) {
    whatDataDoesNotCoverSl.push(
      "Energetska izkaznica (MOPE EIz) ni vpisana v javni register za to stavbo/del stavbe."
    )
  }

  return {
    parcela: {
      fzHeadroomM2,
      setbackErodedEnvelopeM2: input.setbackErodedEnvelopeM2 ?? null,
      streetFrontageM: input.streetFrontageM ?? null,
      cornerParcelFlag,
      aminShortfallM2,
      consolidationCandidateEids: [...(input.consolidationCandidateEids ?? [])],
      steepAreaShareGt15Pct: input.steepAreaShareGt15Pct ?? null,
      steepAreaShareGt25Pct: input.steepAreaShareGt25Pct ?? null,
      preemptionCount: input.preemptionCount ?? 0,
      preemptionEarliestDeadlineDays:
        input.preemptionEarliestDeadlineDays ?? null,
      utilityAccessibility,
    },
    hisa: {
      permitRegime,
      horizontalExtensionPotentialM2: fzHeadroomM2,
      annualHeatingCostEur,
      solarSelfSufficiencyPct,
      energyClassVsDecadeBenchmark,
      whoNoiseClassSl: arsoEval.whoClassSl,
    },
    stanovanje: {
      grossRentalYieldPct,
      paybackYears,
      eurM2PercentileKo: input.eurM2PercentileKo ?? null,
      iqrMedianDispersion,
      netUsableRatio,
      ancillarySharePct,
      floorGe4NoElevator,
      seismicEra: classifySeismicEra(input.yearBuilt),
      zvetl4ConditionRisk,
      zvetlConditionCount,
      sharedBoundaryM: input.sharedBoundaryM ?? null,
      reserveFundPressureBand,
    },
    kmetijskoPoslovno: {
      zkzZgPreemptionStack,
      gerkActiveUseSharePct: input.gerkActiveUseSharePct ?? null,
      slopeGt15MechanizationLimit,
      bonitetniIndex: input.bonitetniIndex ?? null,
      fiHeadroomM2,
      zces2RoadClass: zces2Eval.highestRoadCategory,
    },
    crossArchetype: {
      dataCompletenessPct,
      disclosureRisk,
      whatDataDoesNotCoverSl,
    },
  }
}
