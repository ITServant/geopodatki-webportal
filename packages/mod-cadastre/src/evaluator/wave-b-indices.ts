import type { GeoSqlClient } from "../adapters/geohub-drsv-client.js"
import type {
  ParcelReportAccessibility,
  ParcelReportBuildableHeadroom,
  ParcelReportCompositeIndex,
  ParcelReportEtnMedian,
  ParcelReportHazardClass,
  ParcelReportKnockoutFlag,
  ParcelReportLandValueBand,
  ParcelReportLidarSolar,
  ParcelReportNrpBreakdown,
  ParcelReportRoadAccess,
  ParcelReportSpatialAct,
  ParcelReportTelecom,
  ParcelReportUtility,
  ParcelReportUtilityConnectionBand,
  ParcelReportV1,
  ParcelReportValuationRen,
  ParcelReportWaveB,
} from "../contracts/parcel-report-v1.js"

export const WAVE_B_ALGO_VERSION = "wave_b_v2"
export const ETN_MIN_SAMPLE_SIZE = 5
export const ETN_SOURCE_LICENSE = "CC BY 4.0"
export const REN_SOURCE_ATTRIBUTION = "GURS REN (CC BY 4.0)"
export const REN_FALLBACK_LABEL_SL =
  "Informativna posplošena vrednost GURS (ni tržna cenitev)"
export const LOW_COVERAGE_NOTICE_SL =
  "Nezadostna pokritost podatkov za zanesljivo oceno"

export interface WaveBPublishedFormulaSpec {
  key: ParcelReportCompositeIndex["key"]
  titleSl: string
  formulaSl: string
  components: readonly {
    key: string
    labelSl: string
    maxPts: number
    ruleSl: string
    source: string
  }[]
}

export const WAVE_B_PUBLISHED_FORMULAS: readonly WaveBPublishedFormulaSpec[] = [
  {
    key: "gradbeni_potencial",
    titleSl: "Gradbeni potencial",
    formulaSl:
      "Namenska raba (35) + rezerva faktorja zazidanosti (25) + včrtani pravokotnik (20) + naklon terena (10) + urejenost meje (10)",
    components: [
      {
        key: "nrp_buildable",
        labelSl: "Namenska raba prostora (NRP)",
        maxPts: 35,
        ruleSl:
          "35 točk za stavbna zemljišča (S, C, I, B, P), 12 točk za mešano/pogojno rabo, 0 točk za kmetijska (K1/K2), gozdna (G) ali vodna (V) zemljišča.",
        source: "GURS / OPN NRP",
      },
      {
        key: "fz_headroom",
        labelSl: "Prostornost po faktorju zazidanosti (FZ)",
        maxPts: 25,
        ruleSl:
          "Sorazmerno razpoložljivi rezervi zazidanosti glede na dovoljeni FZ (do 25 točk). Brez digitaliziranega OPN FZ se točke ne dodelijo (zmanjša se pokritost podatkov).",
        source: "OPN + KN Stavbe",
      },
      {
        key: "envelope_adequacy",
        labelSl: "Uporabni gradbeni ovoj (po odmikih)",
        maxPts: 20,
        ruleSl:
          "Sorazmerno razpoložljivi površini gradbenega ovoja glede na referenčni tloris 120 m² (do 20 točk).",
        source: "Katastrska geometrija",
      },
      {
        key: "terrain_suitability",
        labelSl: "Naklon terena (LiDAR / DMR)",
        maxPts: 10,
        ruleSl:
          "10 točk ob odsotnosti strmih pobočij (> 15 % naklona), sorazmerno manj glede na delež strmine.",
        source: "ARSO LiDAR / DMR",
      },
      {
        key: "boundary_clarity",
        labelSl: "Urejenost katastrske meje",
        maxPts: 10,
        ruleSl:
          "10 točk za urejeno mejo, 5 točk za delno urejeno mejo in 2 točki za neurejeno mejo.",
        source: "GURS KN",
      },
    ],
  },
  {
    key: "komunalna_dostopnost",
    titleSl: "Komunalna opremljenost in dostopnost",
    formulaSl:
      "Cestni dostop (25) + komunalni vodi (30) + optično omrežje AKOS (15) + dostopnost javnih storitev (30)",
    components: [
      {
        key: "road_access",
        labelSl: "Stik z javno cesto",
        maxPts: 25,
        ruleSl:
          "25 točk pri neposrednem stiku (0 m), 18 točk pri ≤ 15 m, 10 točk pri ≤ 50 m, sicer 0 točk.",
        source: "GURS ZKGJI",
      },
      {
        key: "core_utilities",
        labelSl: "Vodovod, elektrika in kanalizacija",
        maxPts: 30,
        ruleSl:
          "Po 10 točk za vsak vod (vodovod, elektrika, kanalizacija) pri ≤ 20 m, 5 točk pri ≤ 50 m, sicer 0 točk.",
        source: "GURS ZKGJI",
      },
      {
        key: "ftth_telecom",
        labelSl: "Optični priključek (FTTH)",
        maxPts: 15,
        ruleSl:
          "15 točk za potrjeno AKOS FTTH pokritost, 7 točk za bližino TK voda (≤ 30 m), sicer 0 točk.",
        source: "AKOS / ZKGJI",
      },
      {
        key: "public_accessibility",
        labelSl: "Časovna dostopnost (OŠ, vrtec, AC, ZD)",
        maxPts: 30,
        ruleSl:
          "4 × 7,5 točk za hojo do OŠ in vrtca ter vožnjo do AC priključka in ZD (polnih 7,5 pri ≤ 15 min, linearno padanje do 0 pri 45 min).",
        source: "Cestno in peš omrežje (GURS RPE)",
      },
    ],
  },
  {
    key: "okoljska_varnost",
    titleSl: "Okoljska varnost",
    formulaSl:
      "Osnova 100 − odbitki: poplavna nevarnost (do 40) − plazovitost in naklon (do 25) − vodovarstvena območja (do 15) − narava in dediščina (do 10) − radon (do 10)",
    components: [
      {
        key: "flood_hazard",
        labelSl: "Poplavna nevarnost (DRSV)",
        maxPts: 40,
        ruleSl:
          "−40 točk za pogoste poplave (10-letni povratni čas), −25 za srednje (100-letne) in −10 za redke (500-letne).",
        source: "DRSV Poplave",
      },
      {
        key: "landslide_erosion",
        labelSl: "Plazljivost in strm naklon (>25 %)",
        maxPts: 25,
        ruleSl:
          "−25 točk za zelo visoko plazljivost ali > 50 % površine z naklonom > 25 %, −15 za srednjo ali 20–50 %, −5 za nizko.",
        source: "GeoZS / ARSO LiDAR",
      },
      {
        key: "water_protection_vvo",
        labelSl: "Vodovarstvena območja (VVO)",
        maxPts: 15,
        ruleSl:
          "−15 točk za najožje vodovarstveno območje (VVO I), −8 točk za širša varstvena območja (VVO II/III).",
        source: "DRSV VVO",
      },
      {
        key: "nature_heritage",
        labelSl: "Natura 2000 in kulturna dediščina (eVRD)",
        maxPts: 10,
        ruleSl: "−5 točk za Natura 2000 in −5 točk za registrirano dediščino.",
        source: "ARSO / MK eVRD",
      },
      {
        key: "radon_zone",
        labelSl: "Radonsko tveganje občine",
        maxPts: 10,
        ruleSl:
          "−10 točk za občino z visokim radonskim tveganjem, −5 za srednje, 0 za nizko.",
        source: "UVPS / ARSO",
      },
    ],
  },
]

export const UTILITY_COST_TABLE_EUR = {
  water: {
    labelSl: "Vodovodni priključek",
    "0_15m": [1800, 3200],
    "15_50m": [3200, 6500],
    gt_50m: [6500, 14000],
  },
  wastewater: {
    labelSl: "Kanalizacijski priključek",
    "0_15m": [2200, 4000],
    "15_50m": [4000, 8500],
    gt_50m: [8500, 18000],
  },
  electricity: {
    labelSl: "Elektro priključek (NN)",
    "0_15m": [1500, 2800],
    "15_50m": [2800, 5800],
    gt_50m: [5800, 12000],
  },
  gas: {
    labelSl: "Plinovodni priključek",
    "0_15m": [1400, 2600],
    "15_50m": [2600, 5200],
    gt_50m: [5200, 10500],
  },
  road: {
    labelSl: "Cestni uvoz / priključek",
    "0_15m": [1200, 2800],
    "15_50m": [2800, 6500],
    gt_50m: [6500, 16000],
  },
} as const

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

export interface EtnRawRow {
  municipalityCode: string
  koId: number | null
  propertyType: string
  periodLabel: string
  sampleCount: number
  medianEurM2: number | null
  p25EurM2: number | null
  p75EurM2: number | null
  sourceLicense?: string | null
}

/**
 * Enforces the ADR-0011 `n >= 5` minimum sample-size guard on GURS ETN medians
 * to prevent thin-sample distortion while preserving `CC BY 4.0` attribution.
 */
export function applyEtnSampleGuard(row: EtnRawRow): ParcelReportEtnMedian {
  const suppressed = row.sampleCount < ETN_MIN_SAMPLE_SIZE

  return {
    municipalityCode: row.municipalityCode,
    koId: row.koId,
    propertyType: row.propertyType,
    periodLabel: row.periodLabel,
    sampleCount: row.sampleCount,
    medianEurM2: suppressed ? null : row.medianEurM2,
    p25EurM2: suppressed ? null : row.p25EurM2,
    p75EurM2: suppressed ? null : row.p75EurM2,
    suppressedDueToSmallSample: suppressed,
    sourceLicense: row.sourceLicense ?? ETN_SOURCE_LICENSE,
  }
}

export function getAspectFactor(aspect: string | null | undefined): number {
  const a = (aspect ?? "").trim().toUpperCase()
  if (!a) return 0.9
  if (["J", "S_SOUTH", "SOUTH"].includes(a)) return 1
  if (["JV", "JZ", "SE", "SW"].includes(a)) return 0.95
  if (["V", "Z", "E", "W"].includes(a)) return 0.85
  if (["SV", "SZ", "NE", "NW"].includes(a)) return 0.7
  if (["S", "N", "NORTH"].includes(a)) return 0.6

  return 0.9
}

export function computeSolarAnnualYieldKwh(
  kwp: number | null | undefined,
  irradianceKwhM2Yr: number | null | undefined,
  aspect?: string | null
): { estimatedAnnualYieldKwh: number | null; aspectFactor: number } {
  const factor = getAspectFactor(aspect)
  if (kwp === null || kwp === undefined || !Number.isFinite(kwp) || kwp <= 0) {
    return { estimatedAnnualYieldKwh: null, aspectFactor: factor }
  }
  const irr =
    irradianceKwhM2Yr !== null &&
    irradianceKwhM2Yr !== undefined &&
    irradianceKwhM2Yr > 0
      ? irradianceKwhM2Yr
      : 1180
  // Specific yield ~ 0.85 performance ratio * (irr / 1000) * 1000 kWh/kWp = 0.85 * irr
  const yieldKwh = Math.round(kwp * irr * 0.85 * factor)

  return { estimatedAnnualYieldKwh: yieldKwh, aspectFactor: factor }
}

export interface WaveBIndicesInput {
  areaOfficialM2: number
  boundaryStatus: ParcelReportV1["boundaryStatus"]
  nrpBreakdown: readonly ParcelReportNrpBreakdown[]
  utilityDistances: readonly ParcelReportUtility[]
  hazardClasses: readonly ParcelReportHazardClass[]
  derivedMetrics: ParcelReportV1["derivedMetrics"]
  existingFz?: number | null
  elevM?: number | null
  slopeDeg?: number | null
  aspect?: string | null
  accessibility?: ParcelReportAccessibility | null
  lidarSolar?: ParcelReportLidarSolar | null
  telecom?: ParcelReportTelecom | null
  roadAccess?: ParcelReportRoadAccess | null
  spatialActs?: readonly ParcelReportSpatialAct[]
  roadCorridor?: string | null
  zgsForestZone?: string | null
  fzMax?: number | null
  fiMax?: number | null
  existingFootprintM2?: number
  existingGfaM2?: number
  inscribedRectAreaM2?: number | null
}

function classifyNrpCode(
  code: string
): "buildable" | "mixed" | "non_buildable" {
  const c = code.trim().toUpperCase()
  if (!c) return "mixed"
  if (/^[SCIBP]/.test(c)) return "buildable"
  if (/^(K1|K2|G|V|N)/.test(c)) return "non_buildable"

  return "mixed"
}

export function hasBuildableNrp(
  nrpBreakdown: readonly ParcelReportNrpBreakdown[]
): boolean {
  return nrpBreakdown.some((s) => classifyNrpCode(s.nrpCode) === "buildable")
}

function scoreTravelMinutes(min: number | null | undefined): number {
  if (min === null || min === undefined || !Number.isFinite(min)) return 0
  if (min <= 15) return 7.5
  if (min >= 45) return 0

  return round1(7.5 * (1 - (min - 15) / 30))
}

function scoreGtfsTransitBonus(
  walkMin: number | null | undefined,
  dailyDepartures: number | null | undefined
): number {
  if (walkMin === null || walkMin === undefined || !Number.isFinite(walkMin)) {
    return 0
  }
  const walkPts =
    walkMin <= 5
      ? 4
      : walkMin <= 10
        ? 3
        : walkMin <= 15
          ? 2
          : walkMin <= 25
            ? 1
            : 0
  const freqPts =
    (dailyDepartures ?? 0) >= 30 ? 2 : (dailyDepartures ?? 0) >= 10 ? 1 : 0

  return clamp(walkPts + freqPts, 0, 6)
}

function scoreCoreUtility(u: ParcelReportUtility | undefined): number {
  if (!u || u.opuscenost || u.nearestDistanceM === null) return 0
  if (u.nearestDistanceM <= 20) return 10
  if (u.nearestDistanceM <= 50) return 5

  return 0
}

function classifyFloodDeduction(hazards: readonly ParcelReportHazardClass[]): {
  deduction: number
  isCriticalQ10: boolean
} {
  if (hazards.length === 0) return { deduction: 0, isCriticalQ10: false }

  let maxDed = 0
  let isCriticalQ10 = false
  for (const h of hazards) {
    const code = (h.rawCode ?? "").trim().toUpperCase()
    const layer = (h.serviceLayerKey ?? "").trim().toLowerCase()
    const rank = h.severityRank ?? 0

    if (
      code === "HQ10" ||
      code === "NUV4" ||
      rank >= 4 ||
      layer.includes("q10")
    ) {
      maxDed = Math.max(maxDed, 40)
      isCriticalQ10 = true
    } else if (code === "HQ100" || code === "NUV3" || rank === 3) {
      maxDed = Math.max(maxDed, 25)
    } else if (code === "HQ500" || code === "NUV2" || rank === 2) {
      maxDed = Math.max(maxDed, 10)
    } else {
      maxDed = Math.max(maxDed, 10)
    }
  }

  return { deduction: maxDed, isCriticalQ10 }
}

function classifyLandslideDeduction(
  hazards: readonly ParcelReportHazardClass[],
  slopeGt25: number
): number {
  let maxDed = 0
  if (slopeGt25 > 50) maxDed = 25
  else if (slopeGt25 >= 20) maxDed = 15
  else if (slopeGt25 > 5) maxDed = 5

  for (const h of hazards) {
    const code = (h.rawCode ?? "").trim().toUpperCase()
    const rank = h.severityRank ?? 0
    if (rank >= 4 || code === "NUV4" || code === "GEOS_HIGH") {
      maxDed = Math.max(maxDed, 25)
    } else if (rank === 3 || code === "NUV3" || code === "GEOS_MED") {
      maxDed = Math.max(maxDed, 15)
    } else {
      maxDed = Math.max(maxDed, 5)
    }
  }

  return maxDed
}

function classifyVvoDeduction(hazards: readonly ParcelReportHazardClass[]): {
  deduction: number
  isVvo1: boolean
} {
  if (hazards.length === 0) return { deduction: 0, isVvo1: false }

  let maxDed = 0
  let isVvo1 = false
  for (const h of hazards) {
    const code = (h.rawCode ?? "").trim().toUpperCase()
    const rank = h.severityRank ?? 0
    if (code === "VVO_I" || code === "VVO1" || rank >= 4) {
      maxDed = Math.max(maxDed, 15)
      isVvo1 = true
    } else {
      maxDed = Math.max(maxDed, 8)
    }
  }

  return { deduction: maxDed, isVvo1 }
}

function buildIndexResult(
  key: ParcelReportCompositeIndex["key"],
  titleSl: string,
  formulaSl: string,
  score: number,
  inputs: ParcelReportCompositeIndex["inputs"]
): ParcelReportCompositeIndex {
  const clampedInputs = inputs.map((i) => ({
    ...i,
    earnedPts: i.available ? round1(clamp(i.earnedPts, 0, i.weightPts)) : 0,
  }))
  const availableWeight = clampedInputs
    .filter((i) => i.available)
    .reduce((acc, i) => acc + i.weightPts, 0)
  const coveragePct = Math.round(clamp(availableWeight, 0, 100))

  return {
    key,
    titleSl,
    score: Math.round(clamp(score, 0, 100)),
    maxScore: 100,
    coveragePct,
    lowCoverageNoticeSl: coveragePct < 50 ? LOW_COVERAGE_NOTICE_SL : null,
    formulaSl,
    inputs: clampedInputs,
  }
}

export function computeWaveBCompositeIndices(
  input: WaveBIndicesInput
): [
  ParcelReportCompositeIndex,
  ParcelReportCompositeIndex,
  ParcelReportCompositeIndex,
] {
  // 1. Gradbeni potencial (0-100, NO silent neutral defaults)
  const hasNrp = input.nrpBreakdown.length > 0
  let nrpPts = 0
  let nrpRaw = "Ni podatka o NRP"
  if (hasNrp) {
    let weighted = 0
    for (const seg of input.nrpBreakdown) {
      const cls = classifyNrpCode(seg.nrpCode)
      const factor = cls === "buildable" ? 35 : cls === "mixed" ? 12 : 0
      weighted += (factor * clamp(seg.sharePct, 0, 100)) / 100
    }
    nrpPts = round1(clamp(weighted, 0, 35))
    nrpRaw = input.nrpBreakdown
      .map((s) => `${s.nrpCode} (${String(Math.round(s.sharePct))} %)`)
      .join(", ")
  }

  const dm = input.derivedMetrics
  const hasFzHeadroom =
    dm?.fzHeadroomM2 !== null && dm?.fzHeadroomM2 !== undefined
  const canonicalFz =
    input.existingFz !== null &&
    input.existingFz !== undefined &&
    Number.isFinite(input.existingFz)
      ? input.existingFz
      : (input.existingFootprintM2 ?? 0) > 0 && input.areaOfficialM2 > 0
        ? (input.existingFootprintM2 ?? 0) / input.areaOfficialM2
        : null
  const hasFz =
    hasFzHeadroom || (canonicalFz !== null && input.areaOfficialM2 > 0)
  let fzPts = 0
  let fzRaw = "OPN FZ ni digitaliziran"
  if (
    hasFzHeadroom &&
    dm?.fzHeadroomM2 !== null &&
    dm?.fzHeadroomM2 !== undefined
  ) {
    const refMax = Math.max(input.areaOfficialM2 * 0.4, 1)
    fzPts =
      dm.fzHeadroomM2 <= 0
        ? 0
        : round1(clamp(dm.fzHeadroomM2 / refMax, 0, 1) * 25)
    fzRaw = `${dm.fzHeadroomM2.toFixed(1).replace(".", ",")} m² rezerve`
  } else if (canonicalFz !== null && input.areaOfficialM2 > 0) {
    const refFzCeiling = 0.4
    const headroomM2 = Math.max(
      0,
      (refFzCeiling - canonicalFz) * input.areaOfficialM2
    )
    const refMax = Math.max(input.areaOfficialM2 * refFzCeiling, 1)
    fzPts = round1(clamp(headroomM2 / refMax, 0, 1) * 25)
    fzRaw = `Obstoječi FZ ${(canonicalFz * 100).toFixed(1).replace(".", ",")} % (ocena do 40 %)`
  }

  const envAreaFromMetrics =
    dm?.buildableEnvelopeAreaM2 !== null &&
    dm?.buildableEnvelopeAreaM2 !== undefined &&
    Number.isFinite(dm.buildableEnvelopeAreaM2) &&
    dm.buildableEnvelopeAreaM2 > 0
      ? dm.buildableEnvelopeAreaM2
      : null
  const envAreaFromInscribed =
    input.inscribedRectAreaM2 !== null &&
    input.inscribedRectAreaM2 !== undefined &&
    Number.isFinite(input.inscribedRectAreaM2) &&
    input.inscribedRectAreaM2 > 0
      ? input.inscribedRectAreaM2
      : null
  const rawEnvArea =
    envAreaFromMetrics ??
    envAreaFromInscribed ??
    dm?.buildableEnvelopeAreaM2 ??
    input.inscribedRectAreaM2 ??
    null
  const hasEnv = rawEnvArea !== null && rawEnvArea !== undefined
  let envPts = 0
  let envRaw = "Ni izračunanega ovoja"
  if (hasEnv && rawEnvArea !== undefined && rawEnvArea !== null) {
    envPts = round1(clamp(rawEnvArea / 120, 0, 1) * 20)
    envRaw = `${rawEnvArea.toFixed(1).replace(".", ",")} m²`
  }

  const hasLidar =
    input.lidarSolar?.slopeGt15Pct !== null &&
    input.lidarSolar?.slopeGt15Pct !== undefined
  const hasSlopeDeg =
    input.slopeDeg !== null &&
    input.slopeDeg !== undefined &&
    Number.isFinite(input.slopeDeg) &&
    (input.slopeDeg > 0 || (input.elevM !== null && input.elevM !== undefined))
  const hasTerrain = hasLidar || hasSlopeDeg
  let terrainPts = 0
  let terrainRaw = "Ni LiDAR / DMR podatka"
  if (
    hasLidar &&
    input.lidarSolar?.slopeGt15Pct !== null &&
    input.lidarSolar?.slopeGt15Pct !== undefined
  ) {
    terrainPts = round1(
      10 * (1 - clamp(input.lidarSolar.slopeGt15Pct / 100, 0, 1))
    )
    terrainRaw = `${input.lidarSolar.slopeGt15Pct.toFixed(1)} % površine > 15 %`
  } else if (
    hasSlopeDeg &&
    input.slopeDeg !== null &&
    input.slopeDeg !== undefined
  ) {
    terrainPts = round1(10 * (1 - clamp(input.slopeDeg / 25, 0, 1)))
    terrainRaw = `povpr. naklon ${input.slopeDeg.toFixed(1)}°`
  }

  const hasBoundary =
    input.boundaryStatus !== null && input.boundaryStatus !== "UNKNOWN"
  const boundaryPts =
    input.boundaryStatus === "UREJENA"
      ? 10
      : input.boundaryStatus === "DELNO_UREJENA"
        ? 5
        : input.boundaryStatus === "NEUREJENA"
          ? 2
          : 0

  const gradbeniIndex = buildIndexResult(
    "gradbeni_potencial",
    "Gradbeni potencial",
    WAVE_B_PUBLISHED_FORMULAS[0]!.formulaSl,
    nrpPts + fzPts + envPts + terrainPts + boundaryPts,
    [
      {
        key: "nrp_buildable",
        labelSl: "Namenska raba prostora (NRP)",
        rawValue: nrpRaw,
        weightPts: 35,
        earnedPts: nrpPts,
        available: hasNrp,
        source: "GURS / OPN NRP",
      },
      {
        key: "fz_headroom",
        labelSl: "Rezerva faktorja zazidanosti (FZ)",
        rawValue: fzRaw,
        weightPts: 25,
        earnedPts: fzPts,
        available: hasFz,
        source: "OPN + KN Stavbe",
      },
      {
        key: "envelope_adequacy",
        labelSl: "Uporabni gradbeni ovoj",
        rawValue: envRaw,
        weightPts: 20,
        earnedPts: envPts,
        available: hasEnv,
        source: "Katastrska geometrija",
      },
      {
        key: "terrain_suitability",
        labelSl: "Naklon terena",
        rawValue: terrainRaw,
        weightPts: 10,
        earnedPts: terrainPts,
        available: hasTerrain,
        source: hasLidar ? "ARSO LiDAR / DMR" : "GURS DMR",
      },
      {
        key: "boundary_clarity",
        labelSl: "Urejenost meje",
        rawValue: input.boundaryStatus ?? "UNKNOWN",
        weightPts: 10,
        earnedPts: boundaryPts,
        available: hasBoundary,
        source: "GURS KN",
      },
    ]
  )

  // 2. Komunalna opremljenost in dostopnost (0-100)
  const byKind = new Map(input.utilityDistances.map((u) => [u.kind, u]))
  const road = byKind.get("road")
  const rpeRoad = input.roadAccess
  const hasUtilityRoad =
    road !== undefined && !road.opuscenost && road.nearestDistanceM !== null
  const hasUtilityRoadPresence = road !== undefined && !road.opuscenost
  const hasRoad = hasUtilityRoadPresence || Boolean(rpeRoad)

  let roadPts = hasUtilityRoad
    ? road.intersects || road.nearestDistanceM === 0
      ? 25
      : road.nearestDistanceM! <= 15
        ? 18
        : road.nearestDistanceM! <= 50
          ? 10
          : road.nearestDistanceM! <= 100
            ? 5
            : 0
    : hasUtilityRoadPresence
      ? 10
      : 0

  if (rpeRoad) {
    if (
      rpeRoad.roadCategory !== "brez_neposrednega_stika" &&
      (rpeRoad.directPublicRoadFrontageM ?? 0) > 0
    ) {
      roadPts = 25
    } else if (rpeRoad.roadCategory === "brez_neposrednega_stika") {
      const dist = rpeRoad.nearestPublicRoadM
      roadPts =
        dist !== null && dist !== undefined
          ? dist <= 15
            ? 18
            : dist <= 50
              ? 10
              : 0
          : 0
    }
  }

  const water = byKind.get("water")
  const elec = byKind.get("electricity")
  const waste = byKind.get("wastewater")
  const hasCoreDist =
    (water?.nearestDistanceM !== null &&
      water?.nearestDistanceM !== undefined) ||
    (elec?.nearestDistanceM !== null && elec?.nearestDistanceM !== undefined) ||
    (waste?.nearestDistanceM !== null && waste?.nearestDistanceM !== undefined)
  const hasCorePresence =
    (water !== undefined && !water.opuscenost) ||
    (elec !== undefined && !elec.opuscenost) ||
    (waste !== undefined && !waste.opuscenost)
  const hasCore = hasCoreDist || hasCorePresence
  const waterPts = scoreCoreUtility(water)
  const elecPts = scoreCoreUtility(elec)
  const wastePts = scoreCoreUtility(waste)
  const corePts = hasCoreDist
    ? waterPts + elecPts + wastePts
    : hasCorePresence
      ? 15
      : 0

  const telecomUtil = byKind.get("telecom")
  const hasTelecom =
    input.telecom !== null && input.telecom !== undefined
      ? true
      : telecomUtil?.nearestDistanceM !== null &&
        telecomUtil?.nearestDistanceM !== undefined
  const ftthPts = input.telecom?.ftthAvailable
    ? 15
    : telecomUtil &&
        !telecomUtil.opuscenost &&
        telecomUtil.nearestDistanceM !== null &&
        telecomUtil.nearestDistanceM <= 30
      ? 7
      : 0

  const acc = input.accessibility
  const hasAcc = acc !== null && acc !== undefined
  const baseAccPts = acc
    ? round1(
        scoreTravelMinutes(acc.walkSchoolMin) +
          scoreTravelMinutes(acc.walkKindergartenMin) +
          scoreTravelMinutes(acc.driveMotorwayMin) +
          scoreTravelMinutes(acc.driveHealthCenterMin)
      )
    : 0
  const hasTransit =
    acc?.transitWalkMin !== null && acc?.transitWalkMin !== undefined
  const transitBonus = hasTransit
    ? scoreGtfsTransitBonus(acc?.transitWalkMin, acc?.dailyDepartures)
    : 0
  const accPts = acc ? round1(clamp(baseAccPts + transitBonus, 0, 30)) : 0

  const komunalnaInputs: ParcelReportCompositeIndex["inputs"] = [
    {
      key: "road_access",
      labelSl: "Cestni dostop",
      rawValue: rpeRoad
        ? rpeRoad.roadCategory === "brez_neposrednega_stika"
          ? `brez neposrednega stika (${rpeRoad.nearestPublicRoadM !== null ? `${rpeRoad.nearestPublicRoadM.toFixed(1).replace(".", ",")} m` : "potrebna služnost"})`
          : `${rpeRoad.roadCategory.replaceAll("_", " ")} (${(rpeRoad.directPublicRoadFrontageM ?? 0).toFixed(1).replace(".", ",")} m stika)`
        : hasUtilityRoad
          ? `${road!.nearestDistanceM!.toFixed(1).replace(".", ",")} m`
          : hasUtilityRoadPresence
            ? "zaznano v bližini"
            : "ni podatka",
      weightPts: 25,
      earnedPts: roadPts,
      available: hasRoad,
      source: rpeRoad ? "GURS RPE" : "GURS ZKGJI",
    },
    {
      key: "core_utilities",
      labelSl: "Vodovod, elektrika, kanalizacija",
      rawValue: hasCoreDist
        ? `voda ${String(waterPts)}/10, elektrika ${String(elecPts)}/10, kanal ${String(wastePts)}/10`
        : hasCorePresence
          ? "zaznano v bližini (ZKGJI)"
          : "ni podatka ZKGJI",
      weightPts: 30,
      earnedPts: corePts,
      available: hasCore,
      source: "GURS ZKGJI",
    },
    {
      key: "ftth_telecom",
      labelSl: "Optični internet (AKOS FTTH)",
      rawValue: input.telecom
        ? input.telecom.ftthAvailable
          ? `FTTH da (${input.telecom.maxDownMbps ?? "?"} Mbps)`
          : "FTTH ne"
        : hasTelecom
          ? `TK vod ${telecomUtil!.nearestDistanceM!.toFixed(1).replace(".", ",")} m`
          : "ni podatka",
      weightPts: 15,
      earnedPts: ftthPts,
      available: hasTelecom,
      source: input.telecom ? "AKOS" : "GURS ZKGJI",
    },
    {
      key: "public_accessibility",
      labelSl: "Dostopnost javnih storitev",
      rawValue: acc
        ? `OŠ ${acc.walkSchoolMin ?? "—"} min, vrtec ${acc.walkKindergartenMin ?? "—"} min, AC ${acc.driveMotorwayMin ?? "—"} min, ZD ${acc.driveHealthCenterMin ?? "—"} min${hasTransit ? `, JPP ${acc.nearestTransitStopName ?? "postaja"} (${acc.transitWalkMin} min)` : ""}`
        : "ni podatka o dostopnosti",
      weightPts: 30,
      earnedPts: accPts,
      available: hasAcc,
      source: acc
        ? hasTransit
          ? `${acc.routerEngine} + NAP GTFS`
          : acc.routerEngine
        : "Cestno in peš omrežje (GURS RPE)",
    },
  ]
  const komunalnaAvailableWeight = komunalnaInputs
    .filter((i) => i.available)
    .reduce((acc, i) => acc + i.weightPts, 0)
  const komunalnaRawScore = roadPts + corePts + ftthPts + accPts
  const komunalnaNormalizedScore =
    komunalnaAvailableWeight > 0
      ? (komunalnaRawScore / komunalnaAvailableWeight) * 100
      : 0

  const komunalnaIndex = buildIndexResult(
    "komunalna_dostopnost",
    "Komunalna opremljenost in dostopnost",
    WAVE_B_PUBLISHED_FORMULAS[1]!.formulaSl,
    komunalnaNormalizedScore,
    komunalnaInputs
  )

  // 3. Okoljska varnost (100 minus structured deductions)
  const floodHazards = input.hazardClasses.filter((h) => h.domain === "flood")
  const { deduction: floodDed } = classifyFloodDeduction(floodHazards)

  const landslideHazards = input.hazardClasses.filter(
    (h) => h.domain === "landslide" || h.domain === "erosion"
  )
  const slopeGt25 = input.lidarSolar?.slopeGt25Pct ?? 0
  const slideDed = classifyLandslideDeduction(landslideHazards, slopeGt25)

  const vvoHazards = input.hazardClasses.filter(
    (h) => h.domain === "water_protection"
  )
  const { deduction: vvoDed } = classifyVvoDeduction(vvoHazards)

  const hasNature = input.hazardClasses.some((h) => h.domain === "nature")
  const hasHeritage = input.hazardClasses.some((h) => h.domain === "heritage")
  const natureDed = (hasNature ? 5 : 0) + (hasHeritage ? 5 : 0)

  const radon = (dm?.radonZone ?? "").trim().toLowerCase()
  const radonDed =
    radon.includes("visok") || radon.includes("high")
      ? 10
      : radon.includes("srednj") ||
          radon.includes("zmern") ||
          radon.includes("medium") ||
          radon.includes("moderate")
        ? 5
        : 0
  const radonDisplaySl =
    radon === "low"
      ? "nizko"
      : radon === "moderate" || radon === "medium"
        ? "zmerno"
        : radon === "high"
          ? "visoko"
          : (dm?.radonZone ?? "Nizko / ni podatka")

  const okoljskaIndex = buildIndexResult(
    "okoljska_varnost",
    "Okoljska varnost",
    WAVE_B_PUBLISHED_FORMULAS[2]!.formulaSl,
    100 - floodDed - slideDed - vvoDed - natureDed - radonDed,
    [
      {
        key: "flood_hazard",
        labelSl: "Poplavna nevarnost (DRSV)",
        rawValue:
          floodHazards.length > 0
            ? floodHazards.map((h) => h.labelSl).join("; ")
            : "Brez poplavne nevarnosti",
        weightPts: 40,
        earnedPts: 40 - floodDed,
        available: true,
        source: "DRSV Poplave",
      },
      {
        key: "landslide_erosion",
        labelSl: "Plazljivost in strm naklon (>25 %)",
        rawValue:
          [
            ...landslideHazards.map((h) => h.labelSl),
            ...(slopeGt25 > 0
              ? [`naklon >25 %: ${slopeGt25.toFixed(1)} %`]
              : []),
          ].join("; ") || "Brez plazovne nevarnosti",
        weightPts: 25,
        earnedPts: 25 - slideDed,
        available: true,
        source: "GeoZS / ARSO LiDAR",
      },
      {
        key: "water_protection_vvo",
        labelSl: "Vodovarstvena območja (VVO)",
        rawValue:
          vvoHazards.length > 0
            ? vvoHazards.map((h) => h.labelSl).join("; ")
            : "Izven VVO",
        weightPts: 15,
        earnedPts: 15 - vvoDed,
        available: true,
        source: "DRSV VVO",
      },
      {
        key: "nature_heritage",
        labelSl: "Natura 2000 in eVRD dediščina",
        rawValue:
          [
            ...(hasNature ? ["Natura 2000"] : []),
            ...(hasHeritage ? ["Kulturna dediščina (eVRD)"] : []),
          ].join(", ") || "Brez varstvenih območij",
        weightPts: 10,
        earnedPts: 10 - natureDed,
        available: true,
        source: "ARSO / MK eVRD",
      },
      {
        key: "radon_zone",
        labelSl: "Radonsko tveganje",
        rawValue: radonDisplaySl,
        weightPts: 10,
        earnedPts: 10 - radonDed,
        available: dm?.radonZone !== null && dm?.radonZone !== undefined,
        source: "UVPS / ARSO",
      },
    ]
  )

  return [gradbeniIndex, komunalnaIndex, okoljskaIndex]
}

export function computeKnockoutFlags(
  input: WaveBIndicesInput
): ParcelReportKnockoutFlag[] {
  const flags: ParcelReportKnockoutFlag[] = []

  if (
    input.nrpBreakdown.length > 0 &&
    input.nrpBreakdown.every(
      (s) => classifyNrpCode(s.nrpCode) === "non_buildable"
    )
  ) {
    flags.push({
      code: "NON_BUILDABLE_NRP",
      labelSl: "Nezazidljiva namenska raba (K1/K2/G/V)",
      severity: "blocking",
      source: "GURS / OPN NRP",
    })
  }

  const zkgjiRoad = input.utilityDistances.find(
    (u) => u.kind === "road" && !u.opuscenost
  )
  const hasZkgjiRoadProximity =
    zkgjiRoad !== undefined &&
    (zkgjiRoad.nearestDistanceM === null || zkgjiRoad.nearestDistanceM <= 100)
  const hasRpeDirectRoad =
    Boolean(input.roadAccess) &&
    input.roadAccess!.roadCategory !== "brez_neposrednega_stika"

  if (
    input.derivedMetrics?.landlockedRisk &&
    !hasZkgjiRoadProximity &&
    !hasRpeDirectRoad
  ) {
    flags.push({
      code: "LANDLOCKED_NO_ROAD",
      labelSl: "Brez neposrednega cestnega dostopa",
      severity: "blocking",
      source: "GURS ZKGJI",
    })
  }

  if (input.roadAccess?.roadCategory === "brez_neposrednega_stika") {
    flags.push({
      code: "NO_DIRECT_PUBLIC_ROAD",
      labelSl:
        "Brez neposrednega stika z javno cesto (potrebna služnost dostopa)",
      severity: "warning",
      source: "GURS RPE",
    })
  }

  const floodRes = classifyFloodDeduction(
    input.hazardClasses.filter((h) => h.domain === "flood")
  )
  if (floodRes.isCriticalQ10) {
    flags.push({
      code: "FLOOD_HQ10",
      labelSl: "Visoka poplavna nevarnost (Q10)",
      severity: "blocking",
      source: "DRSV Poplave",
    })
  }

  const vvoRes = classifyVvoDeduction(
    input.hazardClasses.filter((h) => h.domain === "water_protection")
  )
  if (vvoRes.isVvo1) {
    flags.push({
      code: "VVO_I",
      labelSl: "Najožje vodovarstveno območje (VVO I)",
      severity: "blocking",
      source: "DRSV VVO",
    })
  }

  if (input.roadCorridor) {
    flags.push({
      code: "ROAD_CORRIDOR",
      labelSl: `Varovalni pas ceste (${input.roadCorridor})`,
      severity: "warning",
      source: "DRSI / ZCes-2",
    })
  }

  if (input.hazardClasses.some((h) => h.domain === "heritage")) {
    flags.push({
      code: "EVRD_HERITAGE",
      labelSl: "Varstveni režim kulturne dediščine (eVRD)",
      severity: "warning",
      source: "MK eVRD",
    })
  }

  if (input.zgsForestZone) {
    flags.push({
      code: "ZGS_FOREST",
      labelSl: "Gozdno zemljišče / gozdni rob (ZGS)",
      severity: "warning",
      source: "ZGS",
    })
  }

  return flags
}

export function computeRemainingBuildableHeadroom(opts: {
  areaOfficialM2: number
  fzMax?: number | null
  fiMax?: number | null
  existingFootprintM2?: number
  existingGfaM2?: number
  inscribedRectAreaM2?: number | null
  sourceLabel?: string
}): ParcelReportBuildableHeadroom | null {
  const rawFz = opts.fzMax ?? null
  const rawFi = opts.fiMax ?? null
  if (rawFz === null && rawFi === null) return null

  const normalizedFz =
    rawFz !== null && Number.isFinite(rawFz) && rawFz > 0
      ? rawFz > 1 && rawFz <= 100
        ? rawFz / 100
        : rawFz
      : null
  // Physically FZ cannot exceed 1.0 (100 % of parcel footprint)
  const fzMax =
    normalizedFz !== null && normalizedFz > 0 && normalizedFz <= 1
      ? normalizedFz
      : null
  const normalizedFi =
    rawFi !== null && Number.isFinite(rawFi) && rawFi > 0 ? rawFi : null
  // Guard against misparsed decree numbers (e.g. article numbers / heights)
  const fiMax =
    normalizedFi !== null && normalizedFi > 0 && normalizedFi <= 10
      ? normalizedFi
      : null
  if (fzMax === null && fiMax === null) return null

  const existingFootprintM2 = round2(Math.max(0, opts.existingFootprintM2 ?? 0))
  const existingGfaM2 = round2(Math.max(0, opts.existingGfaM2 ?? 0))
  const maxAllowedFootprintM2 =
    fzMax !== null
      ? Math.min(opts.areaOfficialM2, opts.areaOfficialM2 * fzMax)
      : null

  const remainingFootprintM2 =
    maxAllowedFootprintM2 !== null
      ? round2(Math.max(0, maxAllowedFootprintM2 - existingFootprintM2))
      : null
  const remainingGfaM2 =
    fiMax !== null
      ? round2(Math.max(0, opts.areaOfficialM2 * fiMax - existingGfaM2))
      : null

  return {
    fzMax,
    fiMax,
    existingFootprintM2,
    existingGfaM2,
    remainingFootprintM2,
    remainingGfaM2,
    sourceLabel: opts.sourceLabel ?? "OPN + KN Stavbe",
  }
}

export function computeIndicativeLandValueBand(opts: {
  areaOfficialM2: number
  nrpBreakdown: readonly ParcelReportNrpBreakdown[]
  etnMarketMedian: ParcelReportEtnMedian | null
  hazardClasses: readonly ParcelReportHazardClass[]
  slopeGt25Pct?: number | null
}): ParcelReportLandValueBand | null {
  const etn = opts.etnMarketMedian
  if (
    !etn ||
    etn.suppressedDueToSmallSample ||
    etn.medianEurM2 === null ||
    !hasBuildableNrp(opts.nrpBreakdown)
  ) {
    return null
  }

  const p25Rate = etn.p25EurM2 ?? etn.medianEurM2 * 0.85
  const p75Rate = etn.p75EurM2 ?? etn.medianEurM2 * 1.15

  let factor = 1
  const reasons: string[] = []
  const floodRes = classifyFloodDeduction(
    opts.hazardClasses.filter((h) => h.domain === "flood")
  )
  if (floodRes.deduction >= 25) {
    factor -= 0.25
    reasons.push("poplavna nevarnost (−25 %)")
  }
  if ((opts.slopeGt25Pct ?? 0) > 25) {
    factor -= 0.15
    reasons.push("strm naklon > 25 % (−15 %)")
  }
  if (opts.hazardClasses.some((h) => h.domain === "water_protection")) {
    factor -= 0.1
    reasons.push("VVO režim (−10 %)")
  }

  const clampedFactor = round2(clamp(factor, 0.45, 1))

  return {
    p25Eur: Math.round(p25Rate * opts.areaOfficialM2 * clampedFactor),
    medianEur: Math.round(
      etn.medianEurM2 * opts.areaOfficialM2 * clampedFactor
    ),
    p75Eur: Math.round(p75Rate * opts.areaOfficialM2 * clampedFactor),
    adjustmentFactor: clampedFactor,
    adjustmentReasonSl:
      reasons.length > 0 ? reasons.join(", ") : "Brez korekcije za omejitve",
    disclaimerSl: "Informativna tržna ocena (ni uradna cenitev po ZUPPS)",
  }
}

export function computeUtilityConnectionCostBand(
  utilityDistances: readonly ParcelReportUtility[],
  opts?: { hasExistingBuilding?: boolean }
): ParcelReportUtilityConnectionBand {
  const byKind = new Map(utilityDistances.map((u) => [u.kind, u]))
  const kinds = ["water", "wastewater", "electricity", "gas", "road"] as const
  const hasExistingBuilding = Boolean(opts?.hasExistingBuilding)

  const coreKinds = new Set(["water", "wastewater", "electricity", "road"])
  const servicedCoreCount = (
    ["water", "wastewater", "electricity", "road"] as const
  ).filter((k) => {
    const m = byKind.get(k)

    return (
      m &&
      !m.opuscenost &&
      m.nearestDistanceM !== null &&
      m.nearestDistanceM <= 50
    )
  }).length
  const isServicedBuiltPlot = hasExistingBuilding && servicedCoreCount >= 2

  const items = kinds.map((kind) => {
    const spec = UTILITY_COST_TABLE_EUR[kind]
    const match = byKind.get(kind)
    const dist = match && !match.opuscenost ? match.nearestDistanceM : null

    if (dist === null) {
      // Gas is optional on serviced urban/existing plots when not present in ZKGJI
      const omitOptionalCost =
        kind === "gas" && (isServicedBuiltPlot || servicedCoreCount >= 2)

      return {
        kind,
        labelSl: spec.labelSl,
        distanceM: null,
        band: "unknown" as const,
        minEur: omitOptionalCost ? 0 : spec.gt_50m[0],
        maxEur: omitOptionalCost ? 0 : spec.gt_50m[1],
      }
    }
    const band =
      dist <= 15
        ? ("0_15m" as const)
        : dist <= 50
          ? ("15_50m" as const)
          : ("gt_50m" as const)

    // Existing building on a serviced plot is already connected to nearby ZKGJI mains
    const alreadyConnected =
      isServicedBuiltPlot && (band === "0_15m" || band === "15_50m")

    return {
      kind,
      labelSl: spec.labelSl,
      distanceM: round1(dist),
      band,
      minEur: alreadyConnected ? 0 : spec[band][0],
      maxEur: alreadyConnected ? 0 : spec[band][1],
    }
  })

  const komunalnoNeopremljeno = isServicedBuiltPlot
    ? false
    : items.some(
        (i) =>
          coreKinds.has(i.kind) && (i.band === "gt_50m" || i.band === "unknown")
      )

  const totalMinEur = items.reduce((s, i) => s + i.minEur, 0)
  const totalMaxEur = items.reduce((s, i) => s + i.maxEur, 0)

  return {
    items,
    totalMinEur,
    totalMaxEur,
    komunalnoNeopremljeno,
    disclaimerSl:
      isServicedBuiltPlot && totalMaxEur === 0
        ? "Parcela je že pozidana z evidentirano stavbo in priključki v neposredni bližini (informativna ocena za novogradnjo ni potrebna)"
        : "Informativna ocena gradbenega priključka; ne vključuje občinskega komunalnega prispevka in soglasij upravljavcev",
  }
}

export function buildWaveBSummary(
  input: WaveBIndicesInput & {
    etnMarketMedian?: EtnRawRow | null
    valuationRen?: ParcelReportValuationRen | null
    hasExistingBuilding?: boolean
  }
): ParcelReportWaveB {
  const etnMarketMedian = input.etnMarketMedian
    ? applyEtnSampleGuard(input.etnMarketMedian)
    : null
  const useRenFallback =
    !etnMarketMedian || etnMarketMedian.suppressedDueToSmallSample
  const valuationRen =
    useRenFallback && input.valuationRen
      ? {
          ...input.valuationRen,
          sourceAttribution:
            input.valuationRen.sourceAttribution || REN_SOURCE_ATTRIBUTION,
          labelSl: input.valuationRen.labelSl || REN_FALLBACK_LABEL_SL,
        }
      : null
  const roadAccess = input.roadAccess
    ? {
        ...input.roadAccess,
        requiresEasementCaution:
          input.roadAccess.roadCategory === "brez_neposrednega_stika",
      }
    : null
  const spatialActs = [...(input.spatialActs ?? [])]
  const compositeIndices = computeWaveBCompositeIndices(input)
  const knockoutFlags = computeKnockoutFlags(input)
  const buildableHeadroom = computeRemainingBuildableHeadroom({
    areaOfficialM2: input.areaOfficialM2,
    fzMax: input.fzMax,
    fiMax: input.fiMax,
    existingFootprintM2: input.existingFootprintM2,
    existingGfaM2: input.existingGfaM2,
  })
  const landValueBand = computeIndicativeLandValueBand({
    areaOfficialM2: input.areaOfficialM2,
    nrpBreakdown: input.nrpBreakdown,
    etnMarketMedian,
    hazardClasses: input.hazardClasses,
    slopeGt25Pct: input.lidarSolar?.slopeGt25Pct,
  })
  const utilityConnectionBand = computeUtilityConnectionCostBand(
    input.utilityDistances,
    { hasExistingBuilding: input.hasExistingBuilding }
  )

  let enrichedLidar = input.lidarSolar ?? null
  if (enrichedLidar) {
    const solarYield = computeSolarAnnualYieldKwh(
      enrichedLidar.estimatedRoofPvKwp,
      enrichedLidar.solarIrradianceKwhM2Yr,
      input.aspect
    )
    enrichedLidar = {
      ...enrichedLidar,
      estimatedAnnualYieldKwh: solarYield.estimatedAnnualYieldKwh,
      aspectFactor: solarYield.aspectFactor,
    }
  }

  return {
    algoVersion: WAVE_B_ALGO_VERSION,
    etnMarketMedian,
    valuationRen,
    roadAccess,
    spatialActs,
    accessibility: input.accessibility ?? null,
    lidarSolar: enrichedLidar,
    telecom: input.telecom ?? null,
    knockoutFlags,
    buildableHeadroom,
    landValueBand,
    utilityConnectionBand,
    compositeIndices,
  }
}

export interface LoadedWaveBData {
  etnMarketMedian: EtnRawRow | null
  valuationRen: ParcelReportValuationRen | null
  roadAccess: ParcelReportRoadAccess | null
  spatialActs: ParcelReportSpatialAct[]
  accessibility: ParcelReportAccessibility | null
  lidarSolar: ParcelReportLidarSolar | null
  telecom: ParcelReportTelecom | null
}

type SqlNumericLike = string | number | null | undefined

async function safeQueryRows<T>(
  sql: GeoSqlClient,
  text: string,
  params: unknown[]
): Promise<T[]> {
  try {
    const res = await sql.query<T>(text, params)

    return res.rows
  } catch {
    return []
  }
}

export async function loadWaveBParcelData(
  eid: string,
  municipality: string,
  koId: number,
  sql: GeoSqlClient
): Promise<LoadedWaveBData> {
  const [
    etnRows,
    accRows,
    lidarRows,
    telRows,
    renRows,
    roadAccessRows,
    spatialActRows,
  ] = await Promise.all([
    safeQueryRows<{
      municipality_code: string
      ko_id: number | null
      property_type: string
      period_label: string
      sample_count: number
      median_eur_m2: SqlNumericLike
      p25_eur_m2: SqlNumericLike
      p75_eur_m2: SqlNumericLike
      source_license: string
    }>(
      sql,
      `SELECT municipality_code, ko_id, property_type, period_label,
              sample_count, median_eur_m2, p25_eur_m2, p75_eur_m2, source_license
       FROM cadastre.etn_market_medians
       WHERE (ko_id = $1 OR municipality_code = $2)
       ORDER BY (ko_id = $1) DESC, sample_count DESC, updated_at DESC
       LIMIT 1`,
      [koId, municipality]
    ),
    safeQueryRows<{
      walk_school_min: SqlNumericLike
      walk_kindergarten_min: SqlNumericLike
      drive_motorway_min: SqlNumericLike
      drive_health_center_min: SqlNumericLike
      router_engine: string
      nearest_transit_stop_name?: string | null
      transit_mode?: "bus" | "rail" | "bus_rail" | null
      transit_walk_min?: SqlNumericLike
      daily_departures?: number | null
    }>(
      sql,
      `SELECT walk_school_min, walk_kindergarten_min, drive_motorway_min,
              drive_health_center_min, router_engine,
              nearest_transit_stop_name, transit_mode, transit_walk_min, daily_departures
       FROM cadastre.parcel_accessibility
       WHERE parcel_eid = $1
       LIMIT 1`,
      [eid]
    ),
    safeQueryRows<{
      slope_gt_15_pct: SqlNumericLike
      slope_gt_25_pct: SqlNumericLike
      estimated_roof_pv_kwp: SqlNumericLike
      solar_irradiance_kwh_m2_yr: SqlNumericLike
    }>(
      sql,
      `SELECT slope_gt_15_pct, slope_gt_25_pct, estimated_roof_pv_kwp, solar_irradiance_kwh_m2_yr
       FROM cadastre.parcel_lidar_solar
       WHERE parcel_eid = $1
       LIMIT 1`,
      [eid]
    ),
    safeQueryRows<{
      ftth_available: boolean
      max_down_mbps: number | null
      provider_count: number
      akos_snapshot_date: string | null
    }>(
      sql,
      `SELECT ftth_available, max_down_mbps, provider_count, akos_snapshot_date::text
       FROM cadastre.parcel_telecom
       WHERE parcel_eid = $1
       LIMIT 1`,
      [eid]
    ),
    safeQueryRows<{
      eid: string
      ko_id: number | null
      parcel_no: string | null
      valuation_zone: string | null
      generalized_value_eur: SqlNumericLike
      value_eur_m2: SqlNumericLike
      reference_year: number | null
      source_attribution: string
    }>(
      sql,
      `SELECT eid, ko_id, parcel_no, valuation_zone, generalized_value_eur,
              value_eur_m2, reference_year, source_attribution
       FROM cadastre.parcel_valuation_ren
       WHERE eid = $1
       LIMIT 1`,
      [eid]
    ),
    safeQueryRows<{
      eid: string
      direct_public_road_frontage_m: SqlNumericLike
      road_category:
        | "drzavna_cesta"
        | "obcinska_cesta"
        | "nekategorizirana"
        | "brez_neposrednega_stika"
      road_name: string | null
      nearest_public_road_m: SqlNumericLike
    }>(
      sql,
      `SELECT eid, direct_public_road_frontage_m, road_category, road_name, nearest_public_road_m
       FROM cadastre.parcel_road_access
       WHERE eid = $1
       LIMIT 1`,
      [eid]
    ),
    safeQueryRows<{
      act_type: "OPPN" | "DPN"
      act_code: string
      act_title: string
      status: string
      municipality_code: string | null
      intersect_share_pct: SqlNumericLike
      uradni_list_ref: string | null
    }>(
      sql,
      `SELECT act_type, act_code, act_title, status, municipality_code,
              intersect_share_pct, uradni_list_ref
       FROM cadastre.parcel_spatial_acts
       WHERE eid = $1
       ORDER BY act_type, act_code`,
      [eid]
    ),
  ])

  const etnRow = etnRows[0]
  const accRow = accRows[0]
  const lidarRow = lidarRows[0]
  const telRow = telRows[0]
  const renRow = renRows[0]
  const roadAccessRow = roadAccessRows[0]

  const toNum = (v: SqlNumericLike): number | null => {
    if (v === null || v === undefined) return null
    const n = Number(v)

    return Number.isFinite(n) ? n : null
  }

  return {
    etnMarketMedian: etnRow
      ? {
          municipalityCode: etnRow.municipality_code,
          koId: etnRow.ko_id,
          propertyType: etnRow.property_type,
          periodLabel: etnRow.period_label,
          sampleCount: Number(etnRow.sample_count),
          medianEurM2: toNum(etnRow.median_eur_m2),
          p25EurM2: toNum(etnRow.p25_eur_m2),
          p75EurM2: toNum(etnRow.p75_eur_m2),
          sourceLicense: etnRow.source_license,
        }
      : null,
    valuationRen: renRow
      ? {
          eid: renRow.eid,
          koId: renRow.ko_id,
          parcelNo: renRow.parcel_no,
          valuationZone: renRow.valuation_zone,
          generalizedValueEur: toNum(renRow.generalized_value_eur),
          valueEurM2: toNum(renRow.value_eur_m2),
          referenceYear: renRow.reference_year,
          sourceAttribution:
            renRow.source_attribution || REN_SOURCE_ATTRIBUTION,
          labelSl: REN_FALLBACK_LABEL_SL,
        }
      : null,
    roadAccess: roadAccessRow
      ? {
          eid: roadAccessRow.eid,
          directPublicRoadFrontageM: toNum(
            roadAccessRow.direct_public_road_frontage_m
          ),
          roadCategory: roadAccessRow.road_category,
          roadName: roadAccessRow.road_name,
          nearestPublicRoadM: toNum(roadAccessRow.nearest_public_road_m),
          requiresEasementCaution:
            roadAccessRow.road_category === "brez_neposrednega_stika",
        }
      : null,
    spatialActs: spatialActRows.map((a) => ({
      actType: a.act_type,
      actCode: a.act_code,
      actTitle: a.act_title,
      status: a.status,
      municipalityCode: a.municipality_code,
      intersectSharePct: toNum(a.intersect_share_pct),
      uradniListRef: a.uradni_list_ref,
    })),
    accessibility: accRow
      ? {
          walkSchoolMin: toNum(accRow.walk_school_min),
          walkKindergartenMin: toNum(accRow.walk_kindergarten_min),
          driveMotorwayMin: toNum(accRow.drive_motorway_min),
          driveHealthCenterMin: toNum(accRow.drive_health_center_min),
          routerEngine: accRow.router_engine,
          nearestTransitStopName: accRow.nearest_transit_stop_name ?? null,
          transitMode: accRow.transit_mode ?? null,
          transitWalkMin: toNum(accRow.transit_walk_min),
          dailyDepartures:
            accRow.daily_departures !== null &&
            accRow.daily_departures !== undefined
              ? Number(accRow.daily_departures)
              : null,
        }
      : null,
    lidarSolar: lidarRow
      ? {
          slopeGt15Pct: toNum(lidarRow.slope_gt_15_pct),
          slopeGt25Pct: toNum(lidarRow.slope_gt_25_pct),
          estimatedRoofPvKwp: toNum(lidarRow.estimated_roof_pv_kwp),
          solarIrradianceKwhM2Yr: toNum(lidarRow.solar_irradiance_kwh_m2_yr),
        }
      : null,
    telecom: telRow
      ? {
          ftthAvailable: Boolean(telRow.ftth_available),
          maxDownMbps: telRow.max_down_mbps,
          providerCount: Number(telRow.provider_count ?? 0),
          akosSnapshotDate: telRow.akos_snapshot_date,
        }
      : null,
  }
}
