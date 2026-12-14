import type { SubjectEntityType } from "../subject/subject-key.js"

export type PropertyArchetype =
  | "STANOVANJE"
  | "HISA"
  | "PARCELA"
  | "KMETIJSKO"
  | "POSLOVNO"
  | "UNKNOWN"

export const CLASSIFIER_VERSION = "v1.0.0"

export interface NrpClassSpec {
  code: string
  labelSl: string
  groupCode: string
  isBuildable: boolean
  isAgricultural: boolean
  isForest: boolean
}

/**
 * Authoritative NRP classification catalog matching cadastre.nrp_class (0006_s51_consolidated_geo.SQL).
 * Note: 10530 / ZV (površine za vrtičkarstvo / varovani zgodovinski vrtovi) has isBuildable = false.
 */
export const NRP_CLASS_CATALOG: Readonly<Record<string, NrpClassSpec>> = {
  "10110": {
    code: "10110",
    labelSl: "Površine enodružinskih in večstanovanjskih stavb",
    groupCode: "SS",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10120": {
    code: "10120",
    labelSl: "Površine za počitniške hiše",
    groupCode: "SP",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10210": {
    code: "10210",
    labelSl: "Površine podeželskega naselja",
    groupCode: "SK",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10310": {
    code: "10310",
    labelSl: "Posebne površine za kmetijstvo z dopolnilno gradnjo",
    groupCode: "SB",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10410": {
    code: "10410",
    labelSl: "Osrednja območja centralnih dejavnosti",
    groupCode: "CU",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10420": {
    code: "10420",
    labelSl: "Druga območja centralnih dejavnosti",
    groupCode: "CD",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10510": {
    code: "10510",
    labelSl: "Površine za oddih, rekreacijo in šport",
    groupCode: "ZS",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  "10520": {
    code: "10520",
    labelSl: "Parkovne površine",
    groupCode: "ZP",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  "10530": {
    code: "10530",
    labelSl: "Površine za vrtičkarstvo (varovani zgodovinski vrtovi)",
    groupCode: "ZV",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  "10540": {
    code: "10540",
    labelSl: "Druge urejene zelene površine",
    groupCode: "ZD",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  "10550": {
    code: "10550",
    labelSl: "Pokopališča",
    groupCode: "ZK",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  "10610": {
    code: "10610",
    labelSl: "Gospodarske cone",
    groupCode: "IG",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10620": {
    code: "10620",
    labelSl: "Površine za industrijo",
    groupCode: "IP",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10630": {
    code: "10630",
    labelSl: "Površine z objekti za kmetijsko proizvodnjo",
    groupCode: "IK",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10710": {
    code: "10710",
    labelSl: "Površine za turizem",
    groupCode: "BT",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  "10810": {
    code: "10810",
    labelSl: "Površine za športna središča",
    groupCode: "BC",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SS: {
    code: "SS",
    labelSl: "Stanovanjske površine",
    groupCode: "SS",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SSe: {
    code: "SSe",
    labelSl: "Splošne stanovanjske površine (enodružinske)",
    groupCode: "SS",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SSv: {
    code: "SSv",
    labelSl: "Večstanovanjske površine",
    groupCode: "SS",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SSs: {
    code: "SSs",
    labelSl: "Stanovanjske površine za posebne namene",
    groupCode: "SS",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SK: {
    code: "SK",
    labelSl: "Površine podeželskega naselja",
    groupCode: "SK",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SKs: {
    code: "SKs",
    labelSl: "Površine podeželskega naselja — kmetije",
    groupCode: "SK",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SB: {
    code: "SB",
    labelSl: "Površine za kmetije / dopolnilne dejavnosti",
    groupCode: "SB",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  SP: {
    code: "SP",
    labelSl: "Površine počitniških hiš",
    groupCode: "SP",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  CU: {
    code: "CU",
    labelSl: "Osrednja območja centralnih dejavnosti",
    groupCode: "CU",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  CD: {
    code: "CD",
    labelSl: "Druga območja centralnih dejavnosti",
    groupCode: "CD",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  IG: {
    code: "IG",
    labelSl: "Gospodarske cone",
    groupCode: "IG",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  IK: {
    code: "IK",
    labelSl: "Površine z objekti za kmetijsko proizvodnjo",
    groupCode: "IK",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  IP: {
    code: "IP",
    labelSl: "Površine za industrijo",
    groupCode: "IP",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  BT: {
    code: "BT",
    labelSl: "Površine za turizem",
    groupCode: "BT",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  BC: {
    code: "BC",
    labelSl: "Površine za športne centre",
    groupCode: "BC",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  BD: {
    code: "BD",
    labelSl: "Površine drugih območij",
    groupCode: "BD",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  ZS: {
    code: "ZS",
    labelSl: "Površine za oddih, rekreacijo in šport",
    groupCode: "ZS",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  ZP: {
    code: "ZP",
    labelSl: "Parkovne površine",
    groupCode: "ZP",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  ZV: {
    code: "ZV",
    labelSl: "Površine za vrtičkarstvo",
    groupCode: "ZV",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  ZD: {
    code: "ZD",
    labelSl: "Druge urejene zelene površine",
    groupCode: "ZD",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  ZK: {
    code: "ZK",
    labelSl: "Pokopališča",
    groupCode: "ZK",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  PC: {
    code: "PC",
    labelSl: "Površine cest",
    groupCode: "PC",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  PZ: {
    code: "PZ",
    labelSl: "Površine železnic",
    groupCode: "PZ",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  PO: {
    code: "PO",
    labelSl: "Ostale prometne površine",
    groupCode: "PO",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  E: {
    code: "E",
    labelSl: "Območja energetske infrastrukture",
    groupCode: "E",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  O: {
    code: "O",
    labelSl: "Območja okoljske infrastrukture",
    groupCode: "O",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  A: {
    code: "A",
    labelSl: "Površine razpršene poselitve",
    groupCode: "A",
    isBuildable: true,
    isAgricultural: false,
    isForest: false,
  },
  K1: {
    code: "K1",
    labelSl: "Najboljša kmetijska zemljišča",
    groupCode: "K1",
    isBuildable: false,
    isAgricultural: true,
    isForest: false,
  },
  K2: {
    code: "K2",
    labelSl: "Druga kmetijska zemljišča",
    groupCode: "K2",
    isBuildable: false,
    isAgricultural: true,
    isForest: false,
  },
  G: {
    code: "G",
    labelSl: "Gozdna zemljišča",
    groupCode: "G",
    isBuildable: false,
    isAgricultural: false,
    isForest: true,
  },
  V: {
    code: "V",
    labelSl: "Površinske vode",
    groupCode: "V",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  VC: {
    code: "VC",
    labelSl: "Celinske vode",
    groupCode: "V",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  VM: {
    code: "VM",
    labelSl: "Morje",
    groupCode: "V",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  VI: {
    code: "VI",
    labelSl: "Območja vodne infrastrukture",
    groupCode: "V",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  LN: {
    code: "LN",
    labelSl: "Območja mineralnih surovin",
    groupCode: "LN",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  OO: {
    code: "OO",
    labelSl: "Območja za potrebe obrambe",
    groupCode: "OO",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
  OV: {
    code: "OV",
    labelSl: "Območja za varstvo pred naravnimi nesrečami",
    groupCode: "OV",
    isBuildable: false,
    isAgricultural: false,
    isForest: false,
  },
}

export interface ArchetypeClassifierInput {
  entityType: SubjectEntityType
  hasRegisteredBuilding: boolean
  nrpCodes: readonly string[]
  /** e.g. 'residential' | 'commercial' | 'industrial' | 'mixed' | 'agricultural' | 'unknown' */
  buildingUse?: string | null
  /** For DELI_STAVB units: e.g. 'stanovanje' | 'poslovni' | 'industrial' | 'unknown' */
  unitUse?: string | null
  /** Optional explicit conflict flag from upstream data */
  hasConflictingSignals?: boolean
}

export interface ArchetypeClassificationResult {
  archetype: PropertyArchetype
  classifier_version: string
  reasons: string[]
}

const COMMERCIAL_NRP_GROUPS = new Set([
  "IG",
  "IK",
  "IP",
  "CU",
  "CD",
  "BT",
  "BC",
  "BD",
])
const COMMERCIAL_NRP_CODES = new Set([
  "IG",
  "IK",
  "IP",
  "CU",
  "CD",
  "10410",
  "10420",
  "10610",
  "10620",
  "10630",
])
const RESIDENTIAL_NRP_GROUPS = new Set(["SS", "SK", "SP", "SB", "A"])

function normalizeUse(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase()
}

const COMMERCIAL_USES = new Set([
  "commercial",
  "industrial",
  "office",
  "retail",
  "poslovni",
  "pisarna",
  "trgovina",
  "industrijski",
  "gospodarski",
  "non_residential",
])

const RESIDENTIAL_USES = new Set([
  "residential",
  "stanovanje",
  "bivalni",
  "stanovanjski",
  "hisa",
  "enodruzinska",
  "vecstanovanjska",
])

function isCommercialUse(use: string): boolean {
  return COMMERCIAL_USES.has(use)
}

function isResidentialUse(use: string): boolean {
  return RESIDENTIAL_USES.has(use)
}

/**
 * Pure deterministic 5-archetype classifier (RFC-011 §2.2).
 * Never guesses on missing or ambiguous signals: returns UNKNOWN for operator review.
 */
export function classifyPropertyArchetype(
  input: ArchetypeClassifierInput
): ArchetypeClassificationResult {
  if (input.hasConflictingSignals) {
    return {
      archetype: "UNKNOWN",
      classifier_version: CLASSIFIER_VERSION,
      reasons: ["conflicting_upstream_signals"],
    }
  }

  // 1. Explicit unit (DELI_STAVB)
  if (input.entityType === "unit") {
    const uUse = normalizeUse(input.unitUse)
    if (!uUse || uUse === "unknown" || uUse === "mixed") {
      return {
        archetype: "UNKNOWN",
        classifier_version: CLASSIFIER_VERSION,
        reasons: ["unit_use_missing_or_ambiguous"],
      }
    }
    if (isResidentialUse(uUse)) {
      return {
        archetype: "STANOVANJE",
        classifier_version: CLASSIFIER_VERSION,
        reasons: ["unit_entity", `unit_use:${uUse}`],
      }
    }
    if (isCommercialUse(uUse)) {
      return {
        archetype: "POSLOVNO",
        classifier_version: CLASSIFIER_VERSION,
        reasons: ["unit_entity", `unit_use:${uUse}`],
      }
    }

    return {
      archetype: "UNKNOWN",
      classifier_version: CLASSIFIER_VERSION,
      reasons: [`unrecognized_unit_use:${uUse}`],
    }
  }

  const resolvedNrps = input.nrpCodes
    .map((c) => NRP_CLASS_CATALOG[c.trim()])
    .filter((spec): spec is NrpClassSpec => spec !== undefined)

  if (input.nrpCodes.length === 0 || resolvedNrps.length === 0) {
    return {
      archetype: "UNKNOWN",
      classifier_version: CLASSIFIER_VERSION,
      reasons: ["missing_or_unmapped_nrp_geometry"],
    }
  }

  const bUse = normalizeUse(input.buildingUse)
  const hasCommercialNrp = resolvedNrps.some(
    (s) =>
      COMMERCIAL_NRP_CODES.has(s.code) || COMMERCIAL_NRP_GROUPS.has(s.groupCode)
  )
  const hasResidentialNrp = resolvedNrps.some((s) =>
    RESIDENTIAL_NRP_GROUPS.has(s.groupCode)
  )
  // 2. Building or parcel with registered building footprint
  if (input.hasRegisteredBuilding) {
    if (
      bUse &&
      !isResidentialUse(bUse) &&
      !isCommercialUse(bUse) &&
      bUse !== "mixed"
    ) {
      return {
        archetype: "UNKNOWN",
        classifier_version: CLASSIFIER_VERSION,
        reasons: [`unrecognized_building_use:${bUse}`],
      }
    }

    const reasons: string[] = []

    if (isCommercialUse(bUse)) {
      reasons.push("registered_building", `building_use:${bUse}`)

      return {
        archetype: "POSLOVNO",
        classifier_version: CLASSIFIER_VERSION,
        reasons,
      }
    }

    if (hasCommercialNrp && !hasResidentialNrp) {
      reasons.push("registered_building", "commercial_industrial_nrp")

      return {
        archetype: "POSLOVNO",
        classifier_version: CLASSIFIER_VERSION,
        reasons,
      }
    }

    if (hasResidentialNrp || isResidentialUse(bUse)) {
      reasons.push("registered_building", "residential_or_mixed_nrp")

      return {
        archetype: "HISA",
        classifier_version: CLASSIFIER_VERSION,
        reasons,
      }
    }

    return {
      archetype: "UNKNOWN",
      classifier_version: CLASSIFIER_VERSION,
      reasons: ["registered_building_with_non_buildable_nrp"],
    }
  }

  // 3. Unbuilt parcel or property (hasRegisteredBuilding = false)
  const hasBuildableNrp = resolvedNrps.some((s) => s.isBuildable)
  if (hasBuildableNrp) {
    const onlyIndustrialNrp = resolvedNrps
      .filter((s) => s.isBuildable)
      .every((s) => ["IG", "IK", "IP"].includes(s.groupCode))
    if (onlyIndustrialNrp && bUse === "industrial") {
      return {
        archetype: "POSLOVNO",
        classifier_version: CLASSIFIER_VERSION,
        reasons: ["unbuilt_industrial_parcel"],
      }
    }

    return {
      archetype: "PARCELA",
      classifier_version: CLASSIFIER_VERSION,
      reasons: ["unbuilt_parcel_with_buildable_nrp"],
    }
  }

  // 4. 0% buildable NRP + agricultural or forest NRP -> KMETIJSKO
  const hasAgOrForestNrp = resolvedNrps.some(
    (s) => s.isAgricultural || s.isForest
  )
  if (hasAgOrForestNrp) {
    return {
      archetype: "KMETIJSKO",
      classifier_version: CLASSIFIER_VERSION,
      reasons: ["unbuilt_agricultural_or_forest_nrp"],
    }
  }

  // 5. Zero-guessing fallback
  return {
    archetype: "UNKNOWN",
    classifier_version: CLASSIFIER_VERSION,
    reasons: ["non_buildable_non_agricultural_nrp"],
  }
}
