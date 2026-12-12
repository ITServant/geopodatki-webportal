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
  ParcelReportBuildingLegalizationSchema,
  ParcelReportBuildingRegimeEvalSchema,
  ParcelReportDerivedMetricsSchema,
  ParcelReportHazardClassSchema,
  ParcelReportNrpBreakdownSchema,
  ParcelReportUtilitySchema,
  ParcelReportV1Schema,
  type ParcelReportBuildingLegalization,
  type ParcelReportBuildingRegimeEval,
  type ParcelReportHazardClass,
  type ParcelReportUtility,
  type ParcelReportV1,
} from "./contracts/parcel-report-v1.js"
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
