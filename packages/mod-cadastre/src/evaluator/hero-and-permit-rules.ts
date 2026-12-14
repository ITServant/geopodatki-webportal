import type { PropertyArchetype } from "../classifier/archetype-classifier.js"

export type PermitEvidenceSource = "eGraditev" | "arhiv" | "unknown"

export interface ClaimMetadata {
  confidence: "high" | "medium" | "low"
  basis: string
  disclaimer: string
}

export interface HeroKpiItem {
  key: string
  labelSl: string
  valueFormatted: string
  unit?: string
  noteSl?: string
}

export interface HeroKpiInput {
  buildableGbpM2?: number | null
  permitRegimeLabelSl?: string | null
  existingFzPct?: number | null
  regimeCount?: number | null
  priceVsMedianPct?: number | null
  renovationRecencyLabelSl?: string | null
  usableAreaM2?: number | null
  floorLabelSl?: string | null
  bonitetaScore?: number | null
  zkzPreemptionLabelSl?: string | null
  fiHeadroom?: number | null
  roadAccessLabelSl?: string | null
}

/**
 * ADR-01: Removes legalizationReadiness from hero KPIs across all archetypes
 * and returns archetype-specific hero KPIs.
 */
export function buildArchetypeHeroKpis(
  archetype: PropertyArchetype,
  input: HeroKpiInput
): HeroKpiItem[] {
  switch (archetype) {
    case "PARCELA":
      return [
        {
          key: "buildable_gbp_m2",
          labelSl: "Zazidljiva GBP",
          valueFormatted:
            input.buildableGbpM2 != null
              ? `${input.buildableGbpM2.toFixed(1).replace(".", ",")} m²`
              : "Po OPN pogojih",
          unit: "m²",
        },
        {
          key: "road_access",
          labelSl: "Prometni dostop",
          valueFormatted: input.roadAccessLabelSl ?? "Preverjeno v RPE",
        },
        {
          key: "regimes",
          labelSl: "Varstveni režimi",
          valueFormatted: String(input.regimeCount ?? 0),
        },
      ]

    case "HISA":
      return [
        {
          key: "permit_regime",
          labelSl: "Status dovoljenj",
          valueFormatted: input.permitRegimeLabelSl ?? "Preverba po GZ-1",
        },
        {
          key: "existing_fz",
          labelSl: "Obstoječi FZ",
          valueFormatted:
            input.existingFzPct != null
              ? `${input.existingFzPct.toFixed(1).replace(".", ",")} %`
              : "Po katastru stavb",
        },
        {
          key: "regimes",
          labelSl: "Varstveni režimi",
          valueFormatted: String(input.regimeCount ?? 0),
        },
      ]

    case "STANOVANJE":
      return [
        {
          key: "price_vs_median_pct",
          labelSl: "Odklon od ETN mediane",
          valueFormatted:
            input.priceVsMedianPct != null
              ? `${input.priceVsMedianPct >= 0 ? "+" : ""}${input.priceVsMedianPct.toFixed(1).replace(".", ",")} %`
              : "ETN / GURS REN",
        },
        {
          key: "renovation_recency",
          labelSl: "Prenova ovoja",
          valueFormatted:
            input.renovationRecencyLabelSl ?? "Brez zabeležene prenove",
        },
        {
          key: "usable_area",
          labelSl: "Uporabna površina",
          valueFormatted:
            input.usableAreaM2 != null
              ? `${input.usableAreaM2.toFixed(1).replace(".", ",")} m²`
              : "Po DELI_STAVB",
          noteSl: input.floorLabelSl ?? undefined,
        },
      ]

    case "KMETIJSKO":
      return [
        {
          key: "boniteta",
          labelSl: "Boniteta zemljišča",
          valueFormatted:
            input.bonitetaScore != null
              ? `${input.bonitetaScore} / 100`
              : "Po GURS boniteti",
        },
        {
          key: "zkz",
          labelSl: "ZKZ / predkupna pravica",
          valueFormatted: input.zkzPreemptionLabelSl ?? "Velja ZKZ",
        },
        {
          key: "regimes",
          labelSl: "Varstveni režimi",
          valueFormatted: String(input.regimeCount ?? 0),
        },
      ]

    case "POSLOVNO":
      return [
        {
          key: "fi_headroom",
          labelSl: "Rezerva FI",
          valueFormatted:
            input.fiHeadroom != null
              ? input.fiHeadroom.toFixed(2).replace(".", ",")
              : "Po OPN pogojih",
        },
        {
          key: "access",
          labelSl: "Dostopnost in priključek",
          valueFormatted: input.roadAccessLabelSl ?? "Preverjeno v RPE",
        },
        {
          key: "permit_regime",
          labelSl: "Status dovoljenj",
          valueFormatted: input.permitRegimeLabelSl ?? "Preverba po GZ-1",
        },
      ]

    default:
      return [
        {
          key: "operator_review",
          labelSl: "Razvrstitev predmeta",
          valueFormatted: "Zahteva pregled operaterja",
        },
      ]
  }
}

export interface TwoRowLegalizationRow {
  regimeCode: "GZ1_150_DOMNEVA" | "GZ1C_146A_LEGALIZACIJA"
  titleSl: string
  conditionSl: string
  mutuallyExclusive: true
}

export interface TwoRowLegalizationResult {
  applicable: boolean
  permitEvidenceSource: PermitEvidenceSource
  rows: TwoRowLegalizationRow[]
  claim: ClaimMetadata
}

/**
 * ADR-01: Renders legalization comparison strictly when:
 * - archetype in {HISA, POSLOVNO}
 * - hasRegisteredBuilding = true
 * - permitEvidenceSource = 'unknown'
 * - buildingYear < 2006
 * Strictly as two mutually exclusive rows.
 */
export function evaluateTwoRowLegalization(input: {
  archetype: PropertyArchetype
  hasRegisteredBuilding: boolean
  permitEvidenceSource: PermitEvidenceSource
  buildingYear: number | null | undefined
}): TwoRowLegalizationResult {
  const isTargetArchetype =
    input.archetype === "HISA" || input.archetype === "POSLOVNO"
  const isPre2006 =
    typeof input.buildingYear === "number" &&
    Number.isFinite(input.buildingYear) &&
    input.buildingYear < 2006
  const applicable =
    isTargetArchetype &&
    input.hasRegisteredBuilding &&
    input.permitEvidenceSource === "unknown" &&
    isPre2006

  const claim: ClaimMetadata = {
    confidence: input.permitEvidenceSource === "unknown" ? "medium" : "high",
    basis:
      input.permitEvidenceSource === "unknown"
        ? "GURS KN ne vsebuje arhiva gradbenih/uporabnih dovoljenj upravnih enot pred 2026."
        : `Vir evidence dovoljenja: ${input.permitEvidenceSource}`,
    disclaimer:
      "Informativni prikaz možnih pravnih režimov po GZ-1 / GZ-1C; ni pravno mnenje ali potrdilo upravne enote.",
  }

  if (!applicable) {
    return {
      applicable: false,
      permitEvidenceSource: input.permitEvidenceSource,
      rows: [],
      claim,
    }
  }

  return {
    applicable: true,
    permitEvidenceSource: input.permitEvidenceSource,
    rows: [
      {
        regimeCode: "GZ1_150_DOMNEVA",
        titleSl: "Domneva GD/UD po 150. čl. GZ-1",
        conditionSl:
          "Možno za objekte, zgrajene pred zakonskimi mejniki (npr. pred 31. 12. 1967 oz. pred 1. 1. 1998/2005 ob neprekinjenem obstoju brez kasnejših nedovoljenih posegov).",
        mutuallyExclusive: true,
      },
      {
        regimeCode: "GZ1C_146A_LEGALIZACIJA",
        titleSl: "Legalizacija po GZ-1C (146.a čl.)",
        conditionSl:
          "Možno le, če objekt nima veljavnega GD/UD in ne izpolnjuje pogojev za domnevo po 150. čl. GZ-1 (objekti daljšega obstoja pred 1. 1. 2005).",
        mutuallyExclusive: true,
      },
    ],
    claim,
  }
}

/**
 * Compute existing building coverage (FZ %) against the aggregate area of all
 * parcels forming the building's `stavbišče` (multi-parcel footprint basis).
 */
export function computeAggregateBuildingFzPct(
  buildingFootprintM2: number | null | undefined,
  parcelAreasM2: readonly (number | null | undefined)[]
): number | null {
  if (
    buildingFootprintM2 === null ||
    buildingFootprintM2 === undefined ||
    !Number.isFinite(buildingFootprintM2) ||
    buildingFootprintM2 <= 0
  ) {
    return null
  }
  const totalParcelAreaM2 = parcelAreasM2.reduce<number>((sum, area) => {
    if (
      area !== null &&
      area !== undefined &&
      Number.isFinite(area) &&
      area > 0
    ) {
      return sum + area
    }

    return sum
  }, 0)
  if (totalParcelAreaM2 <= 0) {
    return null
  }

  return Math.round((buildingFootprintM2 / totalParcelAreaM2) * 1000) / 10
}
