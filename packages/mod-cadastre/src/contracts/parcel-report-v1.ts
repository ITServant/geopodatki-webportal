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
  regimeEvaluations: z.array(ParcelReportBuildingRegimeEvalSchema),
})

export const ParcelReportNeighborhood150mSchema = z.object({
  buildingCount: z.number().int(),
  medianFootprintM2: z.number().nullable(),
  medianFloors: z.number().nullable(),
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

export const ParcelReportV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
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
  legacyReport: ElaborateV1Schema,
})

export type ParcelReportV1 = z.infer<typeof ParcelReportV1Schema>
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
