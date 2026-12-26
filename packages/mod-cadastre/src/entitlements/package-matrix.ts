import type { PropertyArchetype } from "../classifier/archetype-classifier.js"

export const ALL_ARCHETYPES: readonly PropertyArchetype[] = [
  "PARCELA",
  "HISA",
  "STANOVANJE",
  "KMETIJSKO",
  "POSLOVNO",
] as const

export const LAND_AND_BUILDING_ARCHETYPES: readonly PropertyArchetype[] = [
  "PARCELA",
  "HISA",
  "KMETIJSKO",
  "POSLOVNO",
] as const

export type EntitlementArtifact =
  | "summary_free"
  | "dxf"
  | "gpkg"
  | "pdf_report"
  | "pdf_report_investor"
  | "analiza_web"
  | "deep_opn"

export const ALL_ENTITLEMENT_ARTIFACTS: readonly EntitlementArtifact[] = [
  "summary_free",
  "dxf",
  "gpkg",
  "pdf_report",
  "pdf_report_investor",
  "analiza_web",
  "deep_opn",
] as const

export type CanonicalSku =
  | "summary_free"
  | "dxf_only"
  | "pdf_report"
  | "pdf_report_investor"
  | "bundle_pdf_dxf"
  | "bundle_deep_opn"
  | "pack_5"
  | "pack_10"
  | "topup_pro_single"
  | "topup_pro_plus_single"
  | "topup_studio_single"
  | "b2b_pro_monthly"
  | "b2b_pro_plus_monthly"
  | "b2b_studio_monthly"
  | "b2b_pro_annual"
  | "b2b_pro_plus_annual"
  | "b2b_studio_annual"
  | "b2b_pro_prepaid_6m"

export class ForbiddenArchetype extends Error {
  readonly code = "ForbiddenArchetype" as const
  readonly status = 403 as const
  readonly sku: string
  readonly archetype: string
  readonly artifact?: string

  constructor(
    sku: string,
    archetype: string,
    artifact?: string,
    message?: string
  ) {
    super(
      message ??
        `Kombinacija paketa '${sku}'${artifact ? `, dokumenta '${artifact}'` : ""} in tipa nepremičnine '${archetype}' ni dovoljena.`
    )
    this.name = "ForbiddenArchetype"
    this.sku = sku
    this.archetype = archetype
    this.artifact = artifact
  }
}

export interface SkuMatrixEntry {
  sku: CanonicalSku
  segment: "consumer" | "business" | "credits"
  nameSl: string
  amountEur: number
  annualMonthlyEur?: number
  billingPeriod: "one_off" | "monthly" | "annual"
  monthlyCredits?: number
  creditsTotal?: number
  validityMonths?: number
  /** Existing Stripe/Minimax price ID lookup key (e.g. pdf_report_investor reuses 19,90 EUR price). */
  priceLookupSku: CanonicalSku
  allowedArchetypes: readonly PropertyArchetype[]
  allowedArtifacts: readonly EntitlementArtifact[]
  requiresCityMunicipality?: boolean
}

/**
 * @deprecated Canonical gates and limits live in `ops.feature_entitlement`
 * (`@itservant/mod-ops` `FEATURE_ENTITLEMENT_SEED`). Prices live in
 * `pricing.price_version`. Kept for 1-release backward compatibility.
 */
export const SKU_ARCHETYPE_MATRIX: Record<CanonicalSku, SkuMatrixEntry> = {
  summary_free: {
    sku: "summary_free",
    segment: "consumer",
    nameSl: "Informativni povzetek",
    amountEur: 0,
    billingPeriod: "one_off",
    priceLookupSku: "summary_free",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: ["summary_free"],
  },
  dxf_only: {
    sku: "dxf_only",
    segment: "consumer",
    nameSl: "CAD paket (DXF in GPKG)",
    amountEur: 9.9,
    billingPeriod: "one_off",
    priceLookupSku: "dxf_only",
    allowedArchetypes: LAND_AND_BUILDING_ARCHETYPES,
    allowedArtifacts: ["dxf", "gpkg"],
  },
  pdf_report: {
    sku: "pdf_report",
    segment: "consumer",
    nameSl: "Poročilo o nepremičnini",
    amountEur: 14.9,
    billingPeriod: "one_off",
    priceLookupSku: "pdf_report",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: ["summary_free", "pdf_report", "analiza_web"],
  },
  pdf_report_investor: {
    sku: "pdf_report_investor",
    segment: "consumer",
    nameSl: "Investicijsko poročilo za stanovanje",
    amountEur: 19.9,
    billingPeriod: "one_off",
    // Reuses the existing 19,90 EUR Stripe & Minimax price configuration
    priceLookupSku: "bundle_pdf_dxf",
    allowedArchetypes: ["STANOVANJE"],
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
    ],
  },
  bundle_pdf_dxf: {
    sku: "bundle_pdf_dxf",
    segment: "consumer",
    nameSl: "Celoten paket (Poročilo, DXF in GPKG)",
    amountEur: 19.9,
    billingPeriod: "one_off",
    priceLookupSku: "bundle_pdf_dxf",
    allowedArchetypes: LAND_AND_BUILDING_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  bundle_deep_opn: {
    sku: "bundle_deep_opn",
    segment: "consumer",
    nameSl: "Celoten paket z globinskim OPN (mestne občine)",
    amountEur: 39.9,
    billingPeriod: "one_off",
    priceLookupSku: "bundle_deep_opn",
    allowedArchetypes: LAND_AND_BUILDING_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
    requiresCityMunicipality: true,
  },
  pack_5: {
    sku: "pack_5",
    segment: "credits",
    nameSl: "Projektna zaloga 5× Celoten paket",
    amountEur: 79,
    billingPeriod: "one_off",
    creditsTotal: 5,
    validityMonths: 12,
    priceLookupSku: "pack_5",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  pack_10: {
    sku: "pack_10",
    segment: "credits",
    nameSl: "Projektna zaloga 10× Celoten paket",
    amountEur: 139,
    billingPeriod: "one_off",
    creditsTotal: 10,
    validityMonths: 12,
    priceLookupSku: "pack_10",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  topup_pro_single: {
    sku: "topup_pro_single",
    segment: "business",
    nameSl: "Dokup paketa — naročnik Pro",
    amountEur: 19,
    billingPeriod: "one_off",
    priceLookupSku: "topup_pro_single",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  topup_pro_plus_single: {
    sku: "topup_pro_plus_single",
    segment: "business",
    nameSl: "Dokup paketa — naročnik Pro+",
    amountEur: 14,
    billingPeriod: "one_off",
    priceLookupSku: "topup_pro_plus_single",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  topup_studio_single: {
    sku: "topup_studio_single",
    segment: "business",
    nameSl: "Dokup paketa — naročnik Studio",
    amountEur: 9,
    billingPeriod: "one_off",
    priceLookupSku: "topup_studio_single",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  b2b_pro_monthly: {
    sku: "b2b_pro_monthly",
    segment: "business",
    nameSl: "Pro",
    amountEur: 49,
    annualMonthlyEur: 39.2,
    billingPeriod: "monthly",
    monthlyCredits: 7,
    priceLookupSku: "b2b_pro_monthly",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  b2b_pro_plus_monthly: {
    sku: "b2b_pro_plus_monthly",
    segment: "business",
    nameSl: "Pro+",
    amountEur: 99,
    annualMonthlyEur: 79.2,
    billingPeriod: "monthly",
    monthlyCredits: 25,
    priceLookupSku: "b2b_pro_plus_monthly",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  b2b_studio_monthly: {
    sku: "b2b_studio_monthly",
    segment: "business",
    nameSl: "Studio",
    amountEur: 199,
    annualMonthlyEur: 159.2,
    billingPeriod: "monthly",
    monthlyCredits: 70,
    priceLookupSku: "b2b_studio_monthly",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  b2b_pro_annual: {
    sku: "b2b_pro_annual",
    segment: "business",
    nameSl: "Pro (letna naročnina, -20 %)",
    amountEur: 470.4,
    annualMonthlyEur: 39.2,
    billingPeriod: "annual",
    monthlyCredits: 7,
    priceLookupSku: "b2b_pro_annual",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
  b2b_pro_plus_annual: {
    sku: "b2b_pro_plus_annual",
    segment: "business",
    nameSl: "Pro+ (letna naročnina, -20 %)",
    amountEur: 950.4,
    annualMonthlyEur: 79.2,
    billingPeriod: "annual",
    monthlyCredits: 25,
    priceLookupSku: "b2b_pro_plus_annual",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  b2b_studio_annual: {
    sku: "b2b_studio_annual",
    segment: "business",
    nameSl: "Studio (letna naročnina, -20 %)",
    amountEur: 1910.4,
    annualMonthlyEur: 159.2,
    billingPeriod: "annual",
    monthlyCredits: 70,
    priceLookupSku: "b2b_studio_annual",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
      "deep_opn",
    ],
  },
  b2b_pro_prepaid_6m: {
    sku: "b2b_pro_prepaid_6m",
    segment: "business",
    nameSl: "6-mesečni predplačniški zakup Pro",
    amountEur: 249,
    billingPeriod: "one_off",
    monthlyCredits: 7,
    priceLookupSku: "b2b_pro_prepaid_6m",
    allowedArchetypes: ALL_ARCHETYPES,
    allowedArtifacts: [
      "summary_free",
      "pdf_report",
      "pdf_report_investor",
      "analiza_web",
      "dxf",
      "gpkg",
    ],
  },
}

export function isArtifactAllowedForArchetype(
  artifact: EntitlementArtifact,
  archetype?: PropertyArchetype | null
): boolean {
  if (!archetype) return true
  if (archetype === "STANOVANJE") {
    return (
      [
        "summary_free",
        "pdf_report",
        "pdf_report_investor",
        "analiza_web",
      ] as readonly EntitlementArtifact[]
    ).includes(artifact)
  }
  if (artifact === "pdf_report_investor") {
    return false
  }

  return true
}

export function isSkuAllowedForArchetype(
  sku: string,
  archetype?: PropertyArchetype | null
): boolean {
  const entry = SKU_ARCHETYPE_MATRIX[sku as CanonicalSku]
  if (!entry) return false
  if (!archetype) return true

  return entry.allowedArchetypes.includes(archetype)
}

export function assertSkuAllowedForArchetype(
  sku: string,
  archetype?: PropertyArchetype | null
): void {
  if (!isSkuAllowedForArchetype(sku, archetype)) {
    throw new ForbiddenArchetype(sku, archetype ?? "UNKNOWN")
  }
}

export function assertSkuArtifactArchetypeAllowed(
  sku: string,
  artifact: EntitlementArtifact,
  archetype: PropertyArchetype
): void {
  const entry = SKU_ARCHETYPE_MATRIX[sku as CanonicalSku]
  if (!entry) {
    throw new ForbiddenArchetype(
      sku,
      archetype,
      artifact,
      `Neznan SKU '${sku}'.`
    )
  }
  if (!entry.allowedArchetypes.includes(archetype)) {
    throw new ForbiddenArchetype(sku, archetype, artifact)
  }
  if (!entry.allowedArtifacts.includes(artifact)) {
    throw new ForbiddenArchetype(sku, archetype, artifact)
  }
  if (!isArtifactAllowedForArchetype(artifact, archetype)) {
    throw new ForbiddenArchetype(sku, archetype, artifact)
  }
}

export function getAllowedSkusForArtifactAndArchetype(
  artifact: EntitlementArtifact,
  archetype?: PropertyArchetype | null
): CanonicalSku[] {
  if (!isArtifactAllowedForArchetype(artifact, archetype)) {
    return []
  }

  return (Object.values(SKU_ARCHETYPE_MATRIX) as SkuMatrixEntry[])
    .filter(
      (entry) =>
        entry.allowedArtifacts.includes(artifact) &&
        (!archetype || entry.allowedArchetypes.includes(archetype))
    )
    .map((entry) => entry.sku)
}
