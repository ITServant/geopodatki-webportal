import { z } from "zod"

import { ElaborateV1Schema } from "./elaborate-v1.js"

export const ParcelReportUtilitySchema = z.object({
  kind: z.enum([
    "road",
    "water",
    "wastewater",
    "electricity",
    "gas",
    "telecom",
  ]),
  nearestDistanceM: z.number().nullable(),
  sharedBoundaryM: z.number().nullable(),
  intersects: z.boolean(),
  isUnderground: z.boolean().nullable(),
  operator: z.string().nullable(),
  opuscenost: z.boolean(),
})

export const ParcelReportHazardClassSchema = z.object({
  domain: z.enum([
    "flood",
    "erosion",
    "landslide",
    "avalanche",
    "water_protection",
    "water_land",
    "nature",
    "heritage",
    "agglomeration",
  ]),
  rawCode: z.string().nullable().optional(),
  serviceLayerKey: z.string().nullable().optional(),
  severityRank: z.number().int().min(1).max(4).nullable().optional(),
  probabilityClass: z.string(),
  labelSl: z.string(),
  intersectAreaM2: z.number().nullable(),
  intersectSharePct: z.number().nullable(),
  polygonCount: z.number().int().min(1),
})

export const ParcelReportNrpBreakdownSchema = z.object({
  nrpCode: z.string(),
  nrpLabel: z.string(),
  eupCode: z.string().nullable(),
  sharePct: z.number(),
})

export const ParcelReportBuildingRegimeEvalSchema = z.object({
  regimeId: z.string(),
  act: z.string(),
  article: z.string(),
  regimeStatus: z.enum(["enacted", "proposed", "repealed"]),
  outcome: z.enum([
    "PASS_LIKELY",
    "UNCERTAIN",
    "FAIL_LIKELY",
    "NOT_APPLICABLE",
  ]),
  evidenceClass: z.enum(["A", "B", "C", "D"]),
  unreviewed: z.boolean(),
  unreviewedBadgeSl: z.string().nullable(),
  explanationSl: z.string(),
})

export const ParcelReportBuildingHazardCrossCheckSchema = z.object({
  buildingFootprintDirectlyAffected: z.boolean(),
  parcelCornerOnly: z.boolean(),
  affectedDomains: z.array(z.string()),
  summarySl: z.string(),
})

export const ParcelReportBuildingLegalizationSchema = z.object({
  stavbaEid: z.string(),
  stStavbe: z.string().nullable(),
  yearBuilt: z.number().int().nullable(),
  floors: z.number().int().nullable(),
  registrationStatus: z.enum([
    "REGISTERED",
    "REGISTERED_NO_PARTS",
    "UNREGISTERED_LIKELY",
  ]),
  footprintAreaM2: z.number().nullable(),
  hazardCrossCheck:
    ParcelReportBuildingHazardCrossCheckSchema.nullable().optional(),
  regimeEvaluations: z.array(ParcelReportBuildingRegimeEvalSchema),
})

export const ParcelReportNeighborhood150mSchema = z.object({
  buildingCount: z.number().int().nullable().optional(),
  medianFootprintM2: z.number().nullable().optional(),
  medianFloors: z.number().nullable().optional(),
  nrpMix: z.record(z.string(), z.number()).default({}),
})

export const ParcelReportDerivedMetricsSchema = z.object({
  fzHeadroomM2: z.number().nullable(),
  maxBtpM2: z.number().nullable(),
  buildableEnvelopeWM: z.number().nullable(),
  buildableEnvelopeHM: z.number().nullable(),
  buildableEnvelopeAreaM2: z.number().nullable(),
  setbackAppliedM: z.number().nullable(),
  setbackIsInformative: z.boolean().optional(),
  roadFrontageM: z.number().nullable(),
  isCornerParcel: z.boolean().nullable(),
  landlockedRisk: z.boolean().nullable(),
  shapeCompactness: z.number().nullable(),
  radonZone: z.string().nullable(),
  dataCompletenessPct: z.number().int().min(0).max(100).nullable(),
  neighborhood150m: ParcelReportNeighborhood150mSchema.nullable().optional(),
  multiParcelBuilding: z.boolean(),
  linkedParcelEids: z.array(z.string()),
})

export const ParcelReportEtnMedianSchema = z.object({
  municipalityCode: z.string(),
  koId: z.number().int().nullable(),
  propertyType: z.string(),
  periodLabel: z.string(),
  sampleCount: z.number().int().min(0),
  medianEurM2: z.number().nullable(),
  p25EurM2: z.number().nullable(),
  p75EurM2: z.number().nullable(),
  suppressedDueToSmallSample: z.boolean(),
  sourceLicense: z.string().default("GURS — Splošni pogoji / ZMVN-1"),
})

export const ParcelReportAccessibilitySchema = z.object({
  walkSchoolMin: z.number().nullable(),
  walkKindergartenMin: z.number().nullable(),
  driveMotorwayMin: z.number().nullable(),
  driveHealthCenterMin: z.number().nullable(),
  routerEngine: z.string(),
  nearestTransitStopName: z.string().nullable().optional(),
  transitMode: z.enum(["bus", "rail", "bus_rail"]).nullable().optional(),
  transitWalkMin: z.number().nullable().optional(),
  dailyDepartures: z.number().int().nullable().optional(),
})

export const ParcelReportValuationRenSchema = z.object({
  eid: z.string(),
  koId: z.number().int().nullable(),
  parcelNo: z.string().nullable(),
  valuationZone: z.string().nullable(),
  generalizedValueEur: z.number().nullable(),
  valueEurM2: z.number().nullable(),
  referenceYear: z.number().int().nullable(),
  sourceAttribution: z
    .string()
    .default("GURS EV/REN (GURS — Splošni pogoji, ZMVN-1)"),
  labelSl: z
    .string()
    .default("Informativna posplošena vrednost GURS (ni tržna cenitev)"),
})

export const ParcelReportRoadAccessSchema = z.object({
  eid: z.string(),
  directPublicRoadFrontageM: z.number().nullable(),
  roadCategory: z.enum([
    "drzavna_cesta",
    "obcinska_cesta",
    "nekategorizirana",
    "brez_neposrednega_stika",
  ]),
  roadName: z.string().nullable(),
  nearestPublicRoadM: z.number().nullable(),
  requiresEasementCaution: z.boolean().default(false),
})

export const ParcelReportSpatialActSchema = z.object({
  actType: z.enum(["OPPN", "DPN"]),
  actCode: z.string(),
  actTitle: z.string(),
  status: z.string(),
  municipalityCode: z.string().nullable(),
  intersectSharePct: z.number().nullable(),
  uradniListRef: z.string().nullable(),
})

export const ParcelReportLidarSolarSchema = z.object({
  slopeGt15Pct: z.number().nullable(),
  slopeGt25Pct: z.number().nullable(),
  estimatedRoofPvKwp: z.number().nullable(),
  solarIrradianceKwhM2Yr: z.number().nullable(),
  estimatedAnnualYieldKwh: z.number().nullable().optional(),
  aspectFactor: z.number().nullable().optional(),
})

export const ParcelReportTelecomSchema = z.object({
  ftthAvailable: z.boolean(),
  maxDownMbps: z.number().int().nullable(),
  providerCount: z.number().int().min(0),
  akosSnapshotDate: z.string().nullable(),
})

export const ParcelReportCompositeIndexInputSchema = z.object({
  key: z.string(),
  labelSl: z.string(),
  rawValue: z.string(),
  weightPts: z.number(),
  earnedPts: z.number(),
  available: z.boolean().default(true),
  source: z.string(),
})

export const ParcelReportCompositeIndexSchema = z.object({
  key: z.enum([
    "gradbeni_potencial",
    "komunalna_dostopnost",
    "okoljska_varnost",
  ]),
  titleSl: z.string(),
  score: z.number().int().min(0).max(100),
  maxScore: z.literal(100),
  coveragePct: z.number().int().min(0).max(100).default(100),
  lowCoverageNoticeSl: z.string().nullable().default(null),
  formulaSl: z.string(),
  inputs: z.array(ParcelReportCompositeIndexInputSchema),
})

export const ParcelReportKnockoutFlagSchema = z.object({
  code: z.string(),
  labelSl: z.string(),
  severity: z.enum(["blocking", "warning"]),
  source: z.string(),
})

export const ParcelReportBuildableHeadroomSchema = z.object({
  fzMax: z.number().nullable(),
  fiMax: z.number().nullable(),
  existingFootprintM2: z.number(),
  existingGfaM2: z.number(),
  remainingFootprintM2: z.number().nullable(),
  remainingGfaM2: z.number().nullable(),
  sourceLabel: z.string(),
})

export const ParcelReportLandValueBandSchema = z.object({
  p25Eur: z.number(),
  medianEur: z.number(),
  p75Eur: z.number(),
  adjustmentFactor: z.number(),
  adjustmentReasonSl: z.string(),
  disclaimerSl: z.string(),
})

export const ParcelReportUtilityConnectionItemSchema = z.object({
  kind: z.enum(["water", "wastewater", "electricity", "gas", "road"]),
  labelSl: z.string(),
  distanceM: z.number().nullable(),
  band: z.enum(["0_15m", "15_50m", "gt_50m", "unknown"]),
  minEur: z.number(),
  maxEur: z.number(),
})

export const ParcelReportUtilityConnectionBandSchema = z.object({
  items: z.array(ParcelReportUtilityConnectionItemSchema),
  totalMinEur: z.number(),
  totalMaxEur: z.number(),
  komunalnoNeopremljeno: z.boolean(),
  disclaimerSl: z.string(),
})

export const ParcelReportWaveBSchema = z.object({
  algoVersion: z.string().default("wave_b_v1"),
  etnMarketMedian: ParcelReportEtnMedianSchema.nullable(),
  valuationRen: ParcelReportValuationRenSchema.nullable().optional(),
  roadAccess: ParcelReportRoadAccessSchema.nullable().optional(),
  spatialActs: z.array(ParcelReportSpatialActSchema).optional().default([]),
  accessibility: ParcelReportAccessibilitySchema.nullable(),
  lidarSolar: ParcelReportLidarSolarSchema.nullable(),
  telecom: ParcelReportTelecomSchema.nullable(),
  knockoutFlags: z.array(ParcelReportKnockoutFlagSchema).default([]),
  buildableHeadroom:
    ParcelReportBuildableHeadroomSchema.nullable().default(null),
  landValueBand: ParcelReportLandValueBandSchema.nullable().default(null),
  utilityConnectionBand:
    ParcelReportUtilityConnectionBandSchema.nullable().default(null),
  compositeIndices: z.array(ParcelReportCompositeIndexSchema).length(3),
})

export const ParcelReportV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
  algoVersion: z.string().default("wave_b_v1"),
  generatedAt: z.string().datetime(),
  snapshotId: z.string(),
  crs: z.literal("EPSG:3794"),
  eid: z.string(),
  parcelLabel: z.string(),
  koId: z.number().int(),
  koName: z.string(),
  parcelNumber: z.string(),
  municipality: z.string(),
  areaOfficialM2: z.number(),
  areaGeomM2: z.number(),
  areaDeltaPct: z.number(),
  boundaryStatus: z
    .enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA", "UNKNOWN"])
    .nullable(),
  existingFz: z.number().nullable(),
  existingFzFormatted: z.string(),
  eupCode: z.string().nullable(),
  nrpBreakdown: z.array(ParcelReportNrpBreakdownSchema),
  utilityDistances: z.array(ParcelReportUtilitySchema).length(6),
  hazardClasses: z.array(ParcelReportHazardClassSchema),
  legalizationEvidenceClass: z.enum(["A", "B", "C", "D"]),
  legalizationStatus: z.enum([
    "PASS_LIKELY",
    "UNCERTAIN",
    "FAIL_LIKELY",
    "NOT_APPLICABLE",
  ]),
  legalRulesHash: z.string().length(8),
  legalVerifiedAt: z.string().nullable(),
  unreviewedRegimeBadgeSl: z.string().nullable(),
  buildingMatrix: z.array(ParcelReportBuildingLegalizationSchema),
  derivedMetrics: ParcelReportDerivedMetricsSchema.nullable(),
  waveB: ParcelReportWaveBSchema.nullable().optional(),
  legacyReport: ElaborateV1Schema,
})

export type ParcelReportV1 = z.infer<typeof ParcelReportV1Schema>
export type ParcelReportWaveB = z.infer<typeof ParcelReportWaveBSchema>
export type ParcelReportCompositeIndex = z.infer<
  typeof ParcelReportCompositeIndexSchema
>
export type ParcelReportEtnMedian = z.infer<typeof ParcelReportEtnMedianSchema>
export type ParcelReportAccessibility = z.infer<
  typeof ParcelReportAccessibilitySchema
>
export type ParcelReportLidarSolar = z.infer<
  typeof ParcelReportLidarSolarSchema
>
export type ParcelReportTelecom = z.infer<typeof ParcelReportTelecomSchema>
export type ParcelReportValuationRen = z.infer<
  typeof ParcelReportValuationRenSchema
>
export type ParcelReportRoadAccess = z.infer<
  typeof ParcelReportRoadAccessSchema
>
export type ParcelReportSpatialAct = z.infer<
  typeof ParcelReportSpatialActSchema
>
export type ParcelReportNrpBreakdown = z.infer<
  typeof ParcelReportNrpBreakdownSchema
>
export type ParcelReportKnockoutFlag = z.infer<
  typeof ParcelReportKnockoutFlagSchema
>
export type ParcelReportBuildableHeadroom = z.infer<
  typeof ParcelReportBuildableHeadroomSchema
>
export type ParcelReportLandValueBand = z.infer<
  typeof ParcelReportLandValueBandSchema
>
export type ParcelReportUtilityConnectionBand = z.infer<
  typeof ParcelReportUtilityConnectionBandSchema
>
export type ParcelReportBuildingHazardCrossCheck = z.infer<
  typeof ParcelReportBuildingHazardCrossCheckSchema
>
export type ParcelReportUtility = z.infer<typeof ParcelReportUtilitySchema>
export type ParcelReportHazardClass = z.infer<
  typeof ParcelReportHazardClassSchema
>
export type ParcelReportBuildingLegalization = z.infer<
  typeof ParcelReportBuildingLegalizationSchema
>
export type ParcelReportBuildingRegimeEval = z.infer<
  typeof ParcelReportBuildingRegimeEvalSchema
>
