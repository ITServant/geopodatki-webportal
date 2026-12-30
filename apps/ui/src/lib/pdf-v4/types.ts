import type {
  ClaimMetadata,
  DatasetKey,
  DatasetProvenanceMap,
  EtnBandResult,
  EvaluatedProstoriUnit,
  HeroKpiItem,
  MnenjedajalecProjection,
  PreemptionEvaluationResult,
  PropertyArchetype,
  ProtectionRegimeRecord,
  TwoRowLegalizationResult,
  ZvetlEvaluationResult,
} from "@itservant/mod-cadastre"

export type MapPurpose = "buildability" | "situation" | "utilities" | "heritage"

export interface MapPlanItem {
  purpose: MapPurpose
  titleSl: string
  subtitleSl: string
  contentHash: string
  cornerPillText: string
  datasetKey: DatasetKey
  /** Optional pre-fetched or tile-fetched raster layers (PNG/JPEG) */
  rasterBytes?: Uint8Array | null
  extraRasterBytes?: Uint8Array[]
  tileUrls?: string[]
  /** D96/TM extent for per-map scale bar and vector overlays */
  bbox?: null | { minX: number; minY: number; maxX: number; maxY: number }
  parcelRingsD96?: [number, number][][]
  buildingRingsD96?: [number, number][][]
  inscribedRectD96?: [number, number][] | null
  parcelLabelShort?: string
  isPhotoBase?: boolean
  zkgjiFeatures?: { kind: string; coordsD96: [number, number][][] }[]
  hazardPolygons?: { domain: string; ringsD96: [number, number][][] }[]
}

export interface PdfBlock {
  id: string
  kind:
    | "heading"
    | "paragraph"
    | "kpi_strip"
    | "table_row"
    | "callout"
    | "provenance_table"
    | "map_card"
  datasetKey: DatasetKey
  keepWithNext?: boolean
  textLines?: string[]
  isBold?: boolean
  fontSize?: number
  kpis?: HeroKpiItem[]
  tableCells?: [string, string, string?]
  calloutTitle?: string
  calloutBody?: string
  claim?: ClaimMetadata
  provenance?: DatasetProvenanceMap
  mapPlan?: MapPlanItem
  measuredHeight?: number
}

export interface PdfSection {
  id: string
  titleSl: string
  datasetKey: DatasetKey
  blocks: PdfBlock[]
}

export interface ReportV4CacheKeyParts {
  subjectKey: string
  archetype: PropertyArchetype
  classifierVersion: string
  parcelBundleHash: string
  reportSchemaVersion: string
  sectionSetHash: string
  rendererVersion: string
  dataFingerprint: string
}

export interface PdfWhiteLabelBranding {
  mode?: "standard" | "co_brand" | "white_label"
  companyName?: string | null
  subtitle?: string | null
  logoDataUrl?: string | null
  logoUrl?: string | null
  logoBytes?: Uint8Array | null
  contactLine?: string | null
  accentHex?: string | null
  updatedAt?: string | null
}

export interface PdfBuildingItem {
  stStavbe: string
  typeLabelSl?: string | null
  yearBuilt?: number | null
  floors?: number | null
  footprintM2?: number | null
  partsCount?: number | null
  registrationStatusSl?: string | null
}

export interface S55PerksInput {
  eiz?: null | {
    matched: boolean
    energyClass?: string | null
    heatingDemandKwhM2a?: number | null
    validUntil?: string | null
    summarySl: string
  }
  zces2?: null | {
    affected: boolean
    summarySl: string
    operatorSl?: string | null
  }
  pvgis?: null | {
    annualKwhPerKwp: number
    optimalSlopeDeg?: number | null
    optimalAzimuthDeg?: number | null
    horizonUsed?: boolean
  }
  arsoNoise?: null | {
    inCoverage: boolean
    summarySl: string
  }
}

export interface ReportV4DeepOpnArticle {
  articleNo: string
  paragraphNo?: string | null
  topic: string
  titleSl: string
  verbatimText: string
  citationLocator: string
}

export interface ReportV4DeepOpn {
  eupCode?: string | null
  eupName?: string | null
  opnActRef?: string | null
  uradniListRef?: string | null
  coveredParcelCount?: number
  totalParcelCount?: number
  coveredAreaShare?: number | null
  uncoveredParcelNumbers?: string[]
  articles: ReportV4DeepOpnArticle[]
}

export type OpnParamScalar = string | number | null

export interface ReportV4OpnParameters {
  fzMax?: OpnParamScalar
  fiMax?: OpnParamScalar
  heightMax?: string | null
  setbackMinM?: OpnParamScalar
}

export interface ReportV4ProvenanceSidecar {
  sourceRegister: string
  datumStanja: string
  pipelineRunId: string | null
}

export interface ReportV4J3aInput {
  consentZones: {
    eidOmejit: string
    stAkta: string | null
    statementSl: string
  }[]
  regimeZones: {
    posebniReId: string
    maskaOom: string
    statementSl: string
  }[]
  bonitete: {
    eidBonite: string
    boniteta: number
    povrsinaM2: number | null
    statementSl: string
  }[]
  provenance: {
    kn155: ReportV4ProvenanceSidecar
    kn156: ReportV4ProvenanceSidecar
    kn124: ReportV4ProvenanceSidecar
  }
}

export interface ReportV4J2Input {
  ev: {
    matchMethod: "eid" | "ko_parcel_no" | "none"
    eid: string | null
    koId: number | null
    parcelNo: string | null
    modelCode: string | null
    valueLevel: string | null
    generalizedValueEur: number | null
    valueEurM2: number | null
    refDate: string
    subjectType: "parcel" | "building_part"
    provenance: ReportV4ProvenanceSidecar
  }
  /** Separate EV 361 building valuations (ZMVN-1: never naively summed with land EV 361). */
  evBuildings?: {
    stavbaEid: string
    koId: number | null
    buildingNumber: number | null
    yearBuilt: number | null
    floors: number | null
    areaM2: number | null
    unitsCount: number
    generalizedValueEur: number | null
    refDate: string
    provenance: ReportV4ProvenanceSidecar
  }[]
  emvZones: {
    modelCode: string
    zoneId: string
    zoneName: string
    valueLevel: number
    validFrom: string | null
    refDate: string
  }[]
  provenance: ReportV4ProvenanceSidecar
}

export interface ReportV4Input {
  subjectKey: string
  archetype: PropertyArchetype
  /** Optional display override, e.g. "VEČSTANOVANJSKA STAVBA" for >3-unit blocks */
  archetypeLabelOverrideSl?: string | null
  classifierVersion: string
  parcelBundleHash: string
  municipalityName: string
  koName: string
  koId: number
  parcelLabel: string
  eid: string
  generatedAtIso: string
  heroKpis: HeroKpiItem[]
  provenance: DatasetProvenanceMap
  regimes: ProtectionRegimeRecord[]
  mnenjedajalci: MnenjedajalecProjection[]
  maps: MapPlanItem[]
  /** Land / house fields (omitted for STANOVANJE) */
  buildableRectAreaM2?: number | null
  freeRectAreaM2?: number | null
  buildableAreaM2?: number | null
  parcelAreaM2?: number | null
  fzPct?: number | null
  zkgjiDistances?: {
    labelSl: string
    distanceLabelSl: string
    operator?: string | null
  }[]
  twoRowLegalization?: TwoRowLegalizationResult | null
  /** Apartment (STANOVANJE) fields */
  apartmentUnit?: EvaluatedProstoriUnit | null
  floorLabelSl?: string | null
  hasElevator?: boolean | null
  renovationTimeline?: null | {
    roofYear?: number | null
    facadeYear?: number | null
    windowsYear?: number | null
  }
  zvetlRisk?: ZvetlEvaluationResult | null
  seismicEraLabelSl?: string | null
  etnSales?: EtnBandResult | null
  etnRentals?: EtnBandResult | null
  /** S54.1 Statutory Pre-Emption Rights */
  preemption?: PreemptionEvaluationResult | null
  /** S56: Explicit NRP split (code + label + %) so Page 2 never repeats parcel area */
  nrpSplit?: { code: string; labelSl: string; pct: number }[]
  /** S55 4 Final Data Perks */
  s55Perks?: S55PerksInput | null
  /** S55 STANOVANJE pdf_report_investor metrics */
  investorMetrics?: null | {
    grossRentalYieldPct: number | null
    paybackYears: number | null
    pricePercentileInKo: number | null
    iqrMedianDispersionPct: number | null
    sampleCount: number
  }
  /** S59: Registered buildings on parcel for paid PDF v4 table */
  buildings?: PdfBuildingItem[]
  /** S59: GURS REN valuation fallback/summary for land/house */
  renValuation?: null | {
    valueEurM2: number
    modelDate?: string | null
    labelSl?: string | null
  }
  /** S59: Active B2B white-label / co-brand organization branding (Pro+ & Studio) */
  branding?: PdfWhiteLabelBranding | null
  /** S70: Deep OPN / EUP decree articles for 39,90 € bundle_deep_opn PDFs */
  deepOpn?: ReportV4DeepOpn | null
  /** Sprint D: Extracted OPN numeric/text parameters for 1:1 parity */
  opnParameters?: ReportV4OpnParameters | null
  /** Sprint D: Detailed DRSV/MK hazard records for 1:1 parity */
  drsvHazards?: {
    serviceLayerKey: string
    domain: string
    severityRank: number
    labelSl: string
    detailSl?: string | null
    intersectAreaM2?: number | null
    intersectSharePct?: number | null
    nearestDistanceM?: number | null
  }[]
  /** Sprint 2: 1:1 /analiza -> PDF v4 parity fields */
  joinedParcels?: {
    parcelNumber: string
    areaM2: number
    boundaryStatus?: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
    boundaryStatusSl?: string
  }[]
  buildableRectWidthM?: number | null
  buildableRectHeightM?: number | null
  buildableHeadroom?: null | {
    remainingFootprintM2: number | null
    remainingGfaM2: number | null
    existingFootprintM2: number
    existingGfaM2: number
  }
  legalizationVerdict?: null | {
    classLabelSl?: string | null
    cutoffLabelSl?: string | null
    verdict150Sl: string
    verdict146aSl: string
    boundaryStatusSl: string
    multiUnitNoteSl?: string | null
  }
  seismicZone?: null | { pgaG: number; labelSl: string }
  hazardCrossChecks?: { buildingLabelSl: string; summarySl: string }[]
  knockoutFlags?: {
    labelSl: string
    severity: "blocking" | "warning"
    source: string
  }[]
  utilityConnectionBand?: null | {
    totalMinEur: number
    totalMaxEur: number
    disclaimerSl: string
  }
  compositeIndices?: {
    key: string
    titleSl: string
    score: number
    coveragePct: number
    formulaSl: string
    inputs: {
      labelSl: string
      rawValue: string
      earnedPts: number
      weightPts: number
      available: boolean
    }[]
  }[]
  recommendedNextSteps?: { step: string; legalBasis: string }[]
  /** J-Alpha-4: J3A factual register statements (KN 155/156/124) */
  j3a?: ReportV4J3aInput | null
  /** J-Alpha-4: J2 mass valuation register (EV 361 + EMV 128, ref. 1. 1. 2025) */
  j2?: ReportV4J2Input | null
}

export interface PdfV4BuildResult {
  pdfBytes: Uint8Array
  contentHash: string
  cacheKey: ReportV4CacheKeyParts
  pageCount: number
  pageFillRatios: number[]
  mapContentHashes: string[]
  appendixRegimeCount: number
  renderedSectionIds: string[]
  renderedDatasetKeys: DatasetKey[]
  extractedText: string
}
