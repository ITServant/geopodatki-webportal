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

export interface ReportV4Input {
  subjectKey: string
  archetype: PropertyArchetype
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
  zkgjiDistances?: { labelSl: string; distanceLabelSl: string }[]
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
