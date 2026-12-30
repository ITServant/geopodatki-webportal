import { z } from "zod"

const ElaborateParcelSchema = z.object({
  eid: z.string(),
  koId: z.number().int(),
  koName: z.string(),
  parcelNumber: z.string(),
  municipality: z.string(),
  areaOfficialM2: z.number(),
  areaGeomM2: z.number(),
  areaDeltaPct: z.number(),
  centroidD96TM: z.tuple([z.number(), z.number()]),
  boundaryStatus: z
    .enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA", "UNKNOWN"])
    .nullable(),
})

const ElaborateGeometrySchema = z.object({
  maxInscribedRectWM: z.number().nullable(),
  maxInscribedRectHM: z.number().nullable(),
  maxInscribedRectAreaM2: z.number().nullable(),
  rectFillPct: z.number().nullable(),
  elongation: z.number().nullable(),
  orientationDeg: z.number().nullable(),
  existingFz: z.number().nullable(),
  obstojecFzPct: z.number().nullable(),
})

const ElaborateTerrainSchema = z.object({
  elevM: z.number().nullable(),
  slopeDeg: z.number().nullable(),
  aspect: z.string().nullable(),
})

const ElaborateUtilitySchema = z.object({
  kind: z.enum([
    "road",
    "water",
    "wastewater",
    "electricity",
    "gas",
    "district_heating",
    "telecom",
  ]),
  nearestDistanceM: z.number().nullable(),
  isUnderground: z.boolean().nullable(),
  operator: z.string().nullable(),
})

const ElaborateOpnRuleSchema = z.object({
  ruleId: z.string(),
  parameter: z.string(),
  value: z.string(),
  sourceAct: z.string(),
  citationText: z.string().nullable(),
  citationLocator: z.string().nullable(),
  confidence: z.enum(["verbatim", "derived", "curated", "unverified"]),
  sourceUrl: z.string().url().nullable(),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
})

const ElaborateZoningSchema = z.object({
  nrpCode: z.string().nullable(),
  nrpLabel: z.string().nullable(),
  eupCode: z.string().nullable(),
  opnRules: z.array(ElaborateOpnRuleSchema),
})

const ElaborateOpenQuestionSchema = z.object({
  question: z.string(),
  reason: z.string(),
  whatWouldResolveIt: z.string(),
})

const ElaborateBuildingSchema = z.object({
  stavbaEid: z.string(),
  stStavbe: z.string().nullable().optional(),
  yearBuilt: z.number().int().nullable().optional(),
  floors: z.number().int().nullable().optional(),
  typeLabel: z.string().nullable().optional(),
  registrationStatus: z.enum([
    "REGISTERED",
    "REGISTERED_NO_PARTS",
    "UNREGISTERED_LIKELY",
  ]),
  footprintAreaM2: z.number().nullable(),
  footprintDeltaPct: z.number().nullable(),
  extensionSuspected: z.boolean(),
  partsCount: z.number().int(),
})

const ElaborateEvidenceSchema = z.object({
  kind: z.enum([
    "dof_photo",
    "kn_year_built",
    "house_number_date",
    "kn_parts",
    "dejanska_raba",
    "gji_connection",
  ]),
  label: z.string(),
  year: z.number().int().nullable(),
  strength: z.enum(["strong", "moderate", "weak", "none"]),
  available: z.boolean(),
  note: z.string(),
})

const ElaborateMnenjedajalecSchema = z.object({
  agency: z.enum([
    "OBCINA",
    "MNVP",
    "DRSV",
    "ARSO",
    "ZVKD",
    "ZGS",
    "MKGP",
    "DRSC",
    "URSZR",
    "OTHER",
  ]),
  basis: z.string(),
  severity: z.enum(["info", "caution", "blocking"]),
})

const ElaboratePotentialBlockerSchema = z.object({
  blocker: z.enum([
    "NEVAREN_OBJEKT",
    "NEGATIVNO_MNENJE",
    "NI_MINIMALNE_KOMUNALNE_OSKRBE",
  ]),
  basis: z.enum(["observed", "procedural_unknown"]),
  evidence: z.string(),
  severity: z.enum(["info", "caution"]),
})

const ElaborateNextStepSchema = z.object({
  step: z.string(),
  providerType: z.enum([
    "geodet",
    "arhitekt",
    "projektant",
    "odvetnik",
    "obcina",
    "upravljavec_gji",
  ]),
  leadHook: z.string(),
  legalBasis: z.string(),
})

const ElaborateLegalizationReadinessSchema = z.object({
  cutoffStatus: z.enum(["proposed", "enacted", "superseded"]),
  existenceBefore1968: z
    .enum(["PASS_LIKELY", "UNCERTAIN", "FAIL_LIKELY", "NOT_APPLICABLE"])
    .optional(),
  existenceTest2005: z.enum([
    "PASS_LIKELY",
    "UNCERTAIN",
    "FAIL_LIKELY",
    "NOT_APPLICABLE",
  ]),
  permitPresumption2006: z.enum([
    "PASS_LIKELY",
    "UNCERTAIN",
    "FAIL_LIKELY",
    "NOT_APPLICABLE",
  ]),
  filingHorizon: z.string(),
  evidenceClass: z.enum(["A", "B", "C", "D"]),
  evidence: z.array(ElaborateEvidenceSchema),
  mnenjedajalci: z.array(ElaborateMnenjedajalecSchema).min(1),
  potentialBlockers: z.array(ElaboratePotentialBlockerSchema),
  recommendedNextSteps: z.array(ElaborateNextStepSchema),
  costWarnings: z.array(z.string()),
  safeHarborNoticeSl: z.string(),
})

const ElaborateHazardsSchema = z.object({
  hazardsCompleteness: z.enum(["complete", "partial", "unavailable"]),
  seismicAgG: z.number().nullable(),
  floodHazard: z.string().nullable(),
  landslideRisk: z.string().nullable(),
  waterProtectionVvo: z.string().nullable(),
  natura2000: z.boolean(),
  evrdHeritage: z.array(z.string()),
  sevesoZone: z.string().nullable(),
  roadCorridor: z.string().nullable(),
  nearestShelterDistanceM: z.number().nullable(),
  nearestSirenDistanceM: z.number().nullable(),
})

const ElaborateAttributionSchema = z.object({
  license: z.literal("CC BY 4.0"),
  sources: z.array(z.string()),
})

const ElaborateLinkedParcelSchema = z.object({
  parcelNumber: z.string(),
  areaOfficialM2: z.number(),
  boundaryStatus: z
    .enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA", "UNKNOWN"])
    .optional(),
})

export const ElaborateV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
  generatedAt: z.string().datetime(),
  snapshotId: z.string(),
  parcel: ElaborateParcelSchema,
  geometry: ElaborateGeometrySchema,
  terrain: ElaborateTerrainSchema,
  utilities: z.array(ElaborateUtilitySchema),
  zoning: ElaborateZoningSchema,
  openQuestions: z.array(ElaborateOpenQuestionSchema),
  buildings: z.array(ElaborateBuildingSchema),
  linkedParcels: z.array(ElaborateLinkedParcelSchema).optional(),
  legalizationReadiness: ElaborateLegalizationReadinessSchema,
  hazardsAndCivilProtection: ElaborateHazardsSchema,
  attribution: ElaborateAttributionSchema,
})

export type ElaborateV1 = z.infer<typeof ElaborateV1Schema>
