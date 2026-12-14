import type { ClaimMetadata } from "./hero-and-permit-rules.js"

export type ProstoriCompleteness = "complete" | "partial" | "none"

export interface ProstorRoomInput {
  prostorId: string
  roomType: string
  roomLabelSl: string
  areaM2: number | null
  isAncillary: boolean
  floorLabel?: string | null
}

export interface UnitProstoriInput {
  eid: string
  areaUsableM2: number | null
  areaNetM2: number | null
  prostoriCompleteness: ProstoriCompleteness
  hasLumpedAncillary: boolean
  rooms: readonly ProstorRoomInput[]
}

export interface EvaluatedProstoriUnit {
  eid: string
  prostoriCompleteness: ProstoriCompleteness
  officialUsableAreaM2: number | null
  officialUsableLabelSl: string
  /** Never derived from usable area when partial/none */
  officialNetAreaM2: number | null
  /** Empty when partial or none */
  rooms: ProstorRoomInput[]
  hasLumpedAncillary: boolean
  ancillaryNoticeSl: string | null
  uiChipSl: string | null
  pdfBannerSl: string | null
  allowEtnValuationBand: boolean
}

export const ZVETL_NOTICE_SL =
  "Možna zahteva po ZVEtL, preverite v katastru/zemljiški knjigi"

/**
 * ADR-04: Evaluates PROSTORI completeness degradation.
 * - For partial/none: only official DELI_STAVB areas, empty room breakdown,
 *   never derives neto from uporabna, never sums partial rooms,
 *   shows "omejeni podatki" chip, suppresses ETN valuation band.
 * - If hasLumpedAncillary: flags "vključuje pomožne prostore" and excludes from €/m² bands.
 */
export function evaluateProstoriDegradation(
  unit: UnitProstoriInput
): EvaluatedProstoriUnit {
  const isComplete = unit.prostoriCompleteness === "complete"
  const allowEtnValuationBand = isComplete && !unit.hasLumpedAncillary

  return {
    eid: unit.eid,
    prostoriCompleteness: unit.prostoriCompleteness,
    officialUsableAreaM2: unit.areaUsableM2,
    officialUsableLabelSl: "uporabna površina (uradni podatek)",
    officialNetAreaM2: isComplete ? unit.areaNetM2 : null,
    rooms: isComplete ? [...unit.rooms] : [],
    hasLumpedAncillary: unit.hasLumpedAncillary,
    ancillaryNoticeSl: unit.hasLumpedAncillary
      ? "vključuje pomožne prostore"
      : null,
    uiChipSl: isComplete ? null : "omejeni podatki",
    pdfBannerSl: isComplete
      ? unit.hasLumpedAncillary
        ? "Podatki o površini vključujejo pomožne prostore (klet/balkon); primerjalna cenovna analiza ETN €/m² je izključena."
        : null
      : "Podatki o prostorih (SI.GURS.KN:PROSTORI) so delni ali manjkajo; prikazane so izključno uradne površine DELI_STAVB brez cenovne primerjave ETN.",
    allowEtnValuationBand,
  }
}

export interface ZvetlEvaluationInput {
  footprintM2: number | null | undefined
  parcelAreaM2: number | null | undefined
  unitsCount: number | null | undefined
  yearBuilt: number | null | undefined
  isMultiDwelling: boolean
}

export interface ZvetlEvaluationResult {
  triggered: boolean
  ratioFootprintToParcel: number | null
  conditions: {
    footprintRatioOver085: boolean
    unitsCountAtLeast4: boolean
    built1945To1991: boolean
    isMultiDwelling: boolean
  }
  noticeSl: string | null
  claim: ClaimMetadata
}

/**
 * ADR-04: 4-condition ZVEtL heuristic (all 4 required):
 * (a) footprint_m2 / parcel_area_m2 > 0.85
 * (b) units_count >= 4 in DELI_STAVB
 * (c) year_built in 1945..1991
 * (d) building type is multi-dwelling
 */
export function evaluateZvetlRisk(
  input: ZvetlEvaluationInput
): ZvetlEvaluationResult {
  const ratio =
    typeof input.footprintM2 === "number" &&
    typeof input.parcelAreaM2 === "number" &&
    input.parcelAreaM2 > 0
      ? input.footprintM2 / input.parcelAreaM2
      : null

  const footprintRatioOver085 = ratio !== null && ratio > 0.85
  const unitsCountAtLeast4 =
    typeof input.unitsCount === "number" && input.unitsCount >= 4
  const built1945To1991 =
    typeof input.yearBuilt === "number" &&
    input.yearBuilt >= 1945 &&
    input.yearBuilt <= 1991
  const isMultiDwelling = input.isMultiDwelling === true

  const triggered =
    footprintRatioOver085 &&
    unitsCountAtLeast4 &&
    built1945To1991 &&
    isMultiDwelling

  return {
    triggered,
    ratioFootprintToParcel:
      ratio !== null ? Math.round(ratio * 1000) / 1000 : null,
    conditions: {
      footprintRatioOver085,
      unitsCountAtLeast4,
      built1945To1991,
      isMultiDwelling,
    },
    noticeSl: triggered ? ZVETL_NOTICE_SL : null,
    claim: {
      confidence: triggered ? "medium" : "high",
      basis:
        "4-kriterijska hevristika GURS KN (tloris/parcela > 0,85, >= 4 deli stavb, 1945–1991, večstanovanjska stavba).",
      disclaimer:
        "Informativno opozorilo brez podatkov o lastništvu sosednjih parcel; ni pravna presoja po ZVEtL.",
    },
  }
}
