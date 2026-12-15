export {
  NrpSegmentSchema,
  ParcelSummaryV1Schema,
  type ParcelSummaryV1,
} from "./contracts/parcel-summary-v1.js"
export {
  ElaborateV1Schema,
  type ElaborateV1,
} from "./contracts/elaborate-v1.js"
export {
  ParcelReportAccessibilitySchema,
  ParcelReportBuildableHeadroomSchema,
  ParcelReportBuildingHazardCrossCheckSchema,
  ParcelReportBuildingLegalizationSchema,
  ParcelReportBuildingRegimeEvalSchema,
  ParcelReportCompositeIndexInputSchema,
  ParcelReportCompositeIndexSchema,
  ParcelReportDerivedMetricsSchema,
  ParcelReportEtnMedianSchema,
  ParcelReportHazardClassSchema,
  ParcelReportKnockoutFlagSchema,
  ParcelReportLandValueBandSchema,
  ParcelReportLidarSolarSchema,
  ParcelReportNrpBreakdownSchema,
  ParcelReportRoadAccessSchema,
  ParcelReportSpatialActSchema,
  ParcelReportTelecomSchema,
  ParcelReportUtilityConnectionBandSchema,
  ParcelReportUtilityConnectionItemSchema,
  ParcelReportUtilitySchema,
  ParcelReportV1Schema,
  ParcelReportValuationRenSchema,
  ParcelReportWaveBSchema,
  type ParcelReportAccessibility,
  type ParcelReportBuildableHeadroom,
  type ParcelReportBuildingHazardCrossCheck,
  type ParcelReportBuildingLegalization,
  type ParcelReportBuildingRegimeEval,
  type ParcelReportCompositeIndex,
  type ParcelReportEtnMedian,
  type ParcelReportHazardClass,
  type ParcelReportKnockoutFlag,
  type ParcelReportLandValueBand,
  type ParcelReportLidarSolar,
  type ParcelReportRoadAccess,
  type ParcelReportSpatialAct,
  type ParcelReportTelecom,
  type ParcelReportUtility,
  type ParcelReportUtilityConnectionBand,
  type ParcelReportV1,
  type ParcelReportValuationRen,
  type ParcelReportWaveB,
} from "./contracts/parcel-report-v1.js"
export {
  computeCanonicalMergedFz,
  type CanonicalFzParcelInput,
  type CanonicalFzResult,
} from "./evaluator/canonical-fz.js"
export {
  PARCEL_REPORT_ALGO_VERSION,
  buildCanonicalUtilityProfile,
  buildParcelReport,
  buildParcelReportFromData,
  deduplicateAndGroupHazards,
  normalizeHazardClassLabel,
  type BuildParcelReportDataInput,
  type BuildParcelReportOptions,
  type RawHazardPolygonInput,
} from "./evaluator/build-parcel-report.js"
export {
  DEFAULT_LEGALIZATION_REGIMES,
  computeLegalRulesSha256,
  evaluateBuildingAgainstRegimes,
  type LegalizationRegimeRule,
} from "./evaluator/legalization-regime-engine.js"
export {
  ETN_MIN_SAMPLE_SIZE,
  ETN_SOURCE_LICENSE,
  LOW_COVERAGE_NOTICE_SL,
  REN_FALLBACK_LABEL_SL,
  REN_SOURCE_ATTRIBUTION,
  UTILITY_COST_TABLE_EUR,
  WAVE_B_ALGO_VERSION,
  WAVE_B_PUBLISHED_FORMULAS,
  applyEtnSampleGuard,
  buildWaveBSummary,
  computeIndicativeLandValueBand,
  computeKnockoutFlags,
  computeRemainingBuildableHeadroom,
  computeSolarAnnualYieldKwh,
  computeUtilityConnectionCostBand,
  computeWaveBCompositeIndices,
  getAspectFactor,
  hasBuildableNrp,
  loadWaveBParcelData,
  type EtnRawRow,
  type LoadedWaveBData,
  type WaveBIndicesInput,
  type WaveBPublishedFormulaSpec,
} from "./evaluator/wave-b-indices.js"
export {
  DEFAULT_INFORMATIVNI_ODMIK_M,
  WAVE_A_ALGO_VERSION,
  classifyRadonZone,
  computeFzHeadroomM2,
  computeMaxBtpM2,
  computeShapeCompactness,
  computeWaveADerivedMetrics,
  getOrComputeWaveADerivedMetrics,
  insetPolygonRingD96,
  resolveSetbackM,
  type WaveADerivedInput,
  type WaveADerivedMetrics,
} from "./evaluator/wave-a-derived.js"
export { PRIMER_PRIKAZA_PARCELS } from "./fixtures/primer-prikaza.js"
export {
  PII_COLUMN_TRIPWIRE_RE,
  assertNoPiiColumns,
  hasPiiColumnName,
} from "./guards/pii-tripwire.js"
export {
  FeatureFlaggedDofEpochProvider,
  selectEvidenceClass,
  type DofEpochId,
  type DofEpochProvider,
  type DofEpochResult,
  type EvidenceClassInput,
} from "./adapters/dof-epochs.js"
export {
  PartialHazardAdapter,
  type ArsoHazardLookup,
  type ArsoHazardProvider,
} from "./adapters/arso-hazards.js"
export {
  FeatureFlaggedUrszrAdapter,
  type UrszrCivilProtectionProvider,
  type UrszrHazardLookup,
} from "./adapters/urszr-hazards.js"
export {
  isPointInRingD96,
  parseAddressLocality,
  pointToRingDistanceM,
  selectConfirmedHouseParcel,
  type AddressMatchPrecision,
  type ConfirmedHouseParcelCandidate,
} from "./adapters/address-resolution.js"
export {
  parseTrailingHouseNumber,
  PhotonFallbackClient,
  type PhotonHit,
} from "./adapters/photon-fallback.js"
export {
  GURS_LAYER_ALLOWLISTS,
  ingestGursSnapshot,
  sanitizeLayerRow,
  type GursHistoryDelta,
  type GursIngestSqlExecutor,
  type GursLayerName,
  type GursSnapshotBatch,
} from "./etl/gurs-loader.js"
export {
  computeParcelGeometryMetrics,
  filterActiveUtilities,
  resolveParcelTerrain,
  runDeriveStageAndActivate,
  type DerivedParcelGeometry,
  type ParcelGeometryInput,
  type ParcelTerrainInput,
  type RawUtilityProximity,
} from "./etl/derive-metrics.js"
export {
  canonicalizeElaborateV1,
  computeArtifactSha256,
} from "./export/content-hash.js"
export {
  buildElaborateV1,
  type ElaborateBuildingInput,
  type ElaborateOpnRuleInput,
  type ElaborateV1Input,
} from "./evaluator/build-elaborate-v1.js"
export {
  buildGursPmtilesArchives,
  buildPmtilesArchive,
  d96tmToWgs84,
  decodeMvtTile,
  encodeMvtTile,
  extractPmtilesTile,
  lonLatToTileXY,
  wgs84ToD96tm,
  type DecodedMvtFeature,
  type DecodedMvtTile,
  type PmtilesArchive,
  type PmtilesEntry,
  type PmtilesLayerName,
  type VectorTileFeatureInput,
} from "./tiles/pmtiles-builder.js"
export {
  buildSummaryPdf,
  formatBoundaryStatusLabelSl,
  type SummaryPdfBonitetaRow,
  type SummaryPdfBuildingRow,
  type SummaryPdfDejanskaRabaRow,
  type SummaryPdfInscribedRect,
  type SummaryPdfInput,
  type SummaryPdfLinkedParcel,
  type SummaryPdfNrpRow,
  type SummaryPdfUtilityRow,
} from "./pdf/summary-pdf.js"
export {
  buildAnalizaReportPdf,
  type AnalizaReportPdfResult,
} from "./pdf/analiza-report-pdf.js"
export {
  cadastre,
  cadastreMeta,
  cadastreStg,
  cadastreStgTables,
  cadastreTables,
  etnMarketMedians,
  legalizationCutoff,
  legalizationRegime,
  legalizationRegimeHistory,
  legalizationVerificationLog,
  opnRule,
  parcelAccessibility,
  parcelChangeLog,
  parcelDerivedMetrics,
  parcelLidarSolar,
  parcelPublicView,
  parcelRedirect,
  parcelReportCache,
  parcelTelecom,
  snapshotRegistry,
} from "./db/schema.js"
export {
  solveRotatedMaxInscribedRect,
  type InscribedRectResult,
} from "./geometry/inscribed-rect.js"
export {
  formatDateSI,
  formatDateTimeSI,
  formatDecimalSI,
  formatFZ,
  formatParcelNo,
} from "./format/slovenian.js"
export {
  GEOHUB_BASE_URL,
  GEOHUB_DRSV_LAYERS,
  computeParcelBboxD96,
  normalizeOcZan,
  resolveDrsvAndMkHazards,
  type DrsvHazardItem,
  type DrsvHazardsResolution,
  type GeoSqlClient,
  type GeohubLayerSpec,
  type HazardDomain,
} from "./adapters/geohub-drsv-client.js"
export {
  CITY_MUNICIPALITIES_SL,
  isCityMunicipalityName,
  resolveDeepOpnForParcel,
  type DeepOpnResolution,
  type OpnDecreeArticleItem,
} from "./opn/deep-opn-resolver.js"
export {
  USER_BUNDLE_ADJACENT_TITLE_SL,
  USER_BUNDLE_SCOPE_BANNER_SL,
  buildSubjectKey,
  computeSortedVersionedHash,
  parseSubjectKey,
  type ParsedSubjectKey,
  type SubjectEntityType,
} from "./subject/subject-key.js"
export {
  CLASSIFIER_VERSION,
  NRP_CLASS_CATALOG,
  classifyPropertyArchetype,
  type ArchetypeClassificationResult,
  type ArchetypeClassifierInput,
  type NrpClassSpec,
  type PropertyArchetype,
} from "./classifier/archetype-classifier.js"
export {
  buildArchetypeHeroKpis,
  computeAggregateBuildingFzPct,
  evaluateTwoRowLegalization,
  type ClaimMetadata,
  type HeroKpiInput,
  type HeroKpiItem,
  type PermitEvidenceSource,
  type TwoRowLegalizationResult,
  type TwoRowLegalizationRow,
} from "./evaluator/hero-and-permit-rules.js"
export {
  resolveRegimesAndMnenjedajalci,
  type MnenjedajalecProjection,
  type ProtectionRegimeRecord,
  type ProtectionRegimeSeverity,
  type ProtectionRegimeSource,
  type UnifiedRegimesResult,
} from "./evaluator/protection-regimes.js"
export {
  computeBoundaryDistanceM,
  computeBuildableClipping,
  pointInRingD96,
  polygonAreaD96,
  type BuildableClippingInput,
  type BuildableClippingResult,
  type NrpZonePolygonD96,
  type PointD96,
  type RingD96,
} from "./geometry/buildable-clipping.js"
export {
  ZVETL_NOTICE_SL,
  evaluateProstoriDegradation,
  evaluateZvetlRisk,
  type EvaluatedProstoriUnit,
  type ProstoriCompleteness,
  type ProstorRoomInput,
  type UnitProstoriInput,
  type ZvetlEvaluationInput,
  type ZvetlEvaluationResult,
} from "./evaluator/prostori-and-zvetl.js"
export {
  STALE_DATASET_NOTICE_SL,
  buildDatasetProvenanceEntry,
  computeIsStale,
  evaluateEtnRentalComps,
  evaluateEtnSalesComps,
  type ConfidenceTier,
  type DatasetKey,
  type DatasetProvenanceEntry,
  type DatasetProvenanceMap,
  type EtnBandResult,
  type EtnCompTransaction,
  type EtnRenFallbackContext,
} from "./evaluator/etn-and-provenance.js"
export {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
  slugifyObcinaName,
  type Municipality212Record,
} from "./data/slovenian-municipalities-212.js"
export {
  PREEMPTION_ADVISORY_NOTE_SL,
  evaluatePreemptionRights,
  type MunicipalityPreemptionDecree,
  type PreemptionEvaluationResult,
  type PreemptionRightHit,
} from "./evaluator/preemption-rights.js"
export {
  ALL_ARCHETYPES,
  ALL_ENTITLEMENT_ARTIFACTS,
  ForbiddenArchetype,
  LAND_AND_BUILDING_ARCHETYPES,
  SKU_ARCHETYPE_MATRIX,
  assertSkuAllowedForArchetype,
  assertSkuArtifactArchetypeAllowed,
  getAllowedSkusForArtifactAndArchetype,
  isArtifactAllowedForArchetype,
  isSkuAllowedForArchetype,
  type CanonicalSku,
  type EntitlementArtifact,
  type SkuMatrixEntry,
} from "./entitlements/package-matrix.js"
export {
  PVGIS_API_BASE_URL,
  PVGIS_TIMEOUT_MS,
  fetchPvgisSolarYield,
  roundPvgisCoordKey,
  type PvgisSolarYieldResult,
} from "./adapters/pvgis-client.js"
export {
  ARSO_OUTSIDE_COVERAGE_LABEL_SL,
  ZCES2_CORRIDOR_WIDTHS_M,
  evaluateArsoNoise,
  evaluateMopeEiz,
  evaluateZces2Corridors,
  type ArsoNoiseContourHit,
  type ArsoNoiseEvaluation,
  type EnergyClass,
  type MopeEizEvaluation,
  type MopeEizRecord,
  type Zces2CorridorHit,
  type Zces2EvaluationResult,
  type Zces2RoadCategory,
} from "./adapters/s55-perks.js"
export {
  classifyHisaPermitRegime,
  classifySeismicEra,
  classifyUtilityAccessibility,
  computeS55DerivedMetrics,
  getDecadeHeatingBenchmarkKwhM2a,
  type HisaPermitRegimeCode,
  type HisaPermitRegimeResult,
  type S55DerivedMetricsInput,
  type S55DerivedMetricsResult,
  type UtilityAccessibilityClass,
} from "./evaluator/s55-derived-metrics.js"
export {
  getDeepOpnEligibility,
  type DeepOpnEligibilityResult,
  type DeepOpnOverallStatus,
  type DeepOpnParcelStatus,
  type ParcelDeepOpnEligibility,
} from "./opn/deep-opn-eligibility.js"
