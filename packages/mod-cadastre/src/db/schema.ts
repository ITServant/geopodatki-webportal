import {
  boolean,
  customType,
  date,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgSchema,
  type PgSchema,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core"

const geometry = (postgisType: string) =>
  customType<{ data: string; driverData: string }>({
    dataType: () => `geometry(${postgisType}, 3794)`,
  })

export const cadastreMeta = pgSchema("cadastre_meta")
export const cadastre = pgSchema("cadastre")
export const cadastreStg = pgSchema("cadastre_stg")

export const snapshotRegistry = cadastreMeta.table("snapshot_registry", {
  snapshotId: text("snapshot_id").primaryKey(),
  source: text("source").notNull(),
  releaseDate: date("release_date").notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  rowCounts: jsonb("row_counts").$type<Record<string, number>>().notNull(),
  status: text("status")
    .$type<"staged" | "active" | "archived" | "failed">()
    .notNull()
    .default("staged"),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
})

export const parcelRedirect = cadastreMeta.table("parcel_redirect", {
  id: serial("id").primaryKey(),
  oldKoId: integer("old_ko_id").notNull(),
  oldParcelNumber: text("old_parcel_number").notNull(),
  newKoId: integer("new_ko_id").notNull(),
  newParcelNumber: text("new_parcel_number").notNull(),
  validFrom: date("valid_from").notNull(),
  changeType: text("change_type").notNull(),
})

export const parcelChangeLog = cadastreMeta.table("parcel_change_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  eid: text("eid").notNull(),
  koId: integer("ko_id").notNull(),
  parcelNumber: text("parcel_number").notNull(),
  changeType: text("change_type").notNull(),
  diffSummary: jsonb("diff_summary").$type<Record<string, unknown>>().notNull(),
  detectedAt: timestamp("detected_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const legalizationCutoff = cadastreMeta.table("legalization_cutoff", {
  id: text("id").primaryKey(),
  statuteRef: text("statute_ref").notNull(),
  cutoffDate: date("cutoff_date").notNull(),
  filingHorizon: date("filing_horizon").notNull(),
  status: text("status")
    .$type<"proposed" | "enacted" | "superseded">()
    .notNull()
    .default("proposed"),
})

export const opnRule = cadastreMeta.table("opn_rule", {
  ruleId: text("rule_id").primaryKey(),
  municipalityId: text("municipality_id").notNull(),
  eupCode: text("eup_code"),
  nrpCode: text("nrp_code").notNull(),
  parameter: text("parameter").notNull(),
  value: text("value").notNull(),
  sourceAct: text("source_act").notNull(),
  citationText: text("citation_text"),
  citationLocator: text("citation_locator"),
  confidence: text("confidence")
    .$type<"verbatim" | "derived" | "curated" | "unverified">()
    .notNull()
    .default("unverified"),
  sourceDoc: text("source_doc"),
  sourceUrl: text("source_url"),
  uradniListRef: text("uradni_list_ref"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  reviewedBy: text("reviewed_by"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
})

function buildCadastrePlane<T extends string>(schema: PgSchema<T>) {
  const parcels = schema.table("parcels", {
    eid: text("eid").primaryKey(),
    koId: integer("ko_id").notNull(),
    koName: text("ko_name").notNull(),
    parcelNumber: text("parcel_number").notNull(),
    municipality: text("municipality").notNull(),
    areaOfficialM2: doublePrecision("area_official_m2").notNull(),
    areaGeomM2: doublePrecision("area_geom_m2").notNull(),
    boundaryStatus: text("boundary_status").$type<
      "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
    >(),
    centroidD96X: doublePrecision("centroid_d96_x").notNull(),
    centroidD96Y: doublePrecision("centroid_d96_y").notNull(),
    geom: geometry("MultiPolygon")("geom").notNull(),
  })

  const buildings = schema.table("buildings", {
    stavbaEid: text("stavba_eid").primaryKey(),
    parcelEid: text("parcel_eid").notNull(),
    koId: integer("ko_id").notNull(),
    buildingNumber: integer("building_number"),
    yearBuilt: integer("year_built"),
    footprintAreaM2: doublePrecision("footprint_area_m2"),
    geom: geometry("MultiPolygon")("geom").notNull(),
  })

  const buildingParts = schema.table("building_parts", {
    delStavbeEid: text("del_stavbe_eid").primaryKey(),
    stavbaEid: text("stavba_eid").notNull(),
    partNumber: integer("part_number").notNull(),
    useCode: text("use_code"),
    netFloorAreaM2: doublePrecision("net_floor_area_m2"),
  })

  const zoningNrp = schema.table("zoning_nrp", {
    id: uuid("id").defaultRandom().primaryKey(),
    parcelEid: text("parcel_eid").notNull(),
    nrpCode: text("nrp_code").notNull(),
    nrpLabel: text("nrp_label").notNull(),
    eupCode: text("eup_code"),
    sharePct: doublePrecision("share_pct").notNull(),
    geom: geometry("MultiPolygon")("geom"),
  })

  const restrictions = schema.table("restrictions", {
    id: uuid("id").defaultRandom().primaryKey(),
    parcelEid: text("parcel_eid").notNull(),
    regimeType: text("regime_type").notNull(),
    regimeCode: text("regime_code").notNull(),
    label: text("label").notNull(),
    geom: geometry("MultiPolygon")("geom"),
  })

  const addressSearch = schema.table("address_search", {
    hsEid: text("hs_eid").primaryKey(),
    parcelEid: text("parcel_eid").notNull(),
    koId: integer("ko_id").notNull(),
    parcelNumber: text("parcel_number").notNull(),
    municipality: text("municipality").notNull(),
    settlement: text("settlement").notNull(),
    street: text("street"),
    houseNumber: text("house_number").notNull(),
    postalCode: text("postal_code"),
    searchText: text("search_text").notNull(),
    searchNormalized: text("search_normalized").notNull(),
    centroid: geometry("Point")("centroid").notNull(),
  })

  const parcelGeometry = schema.table("parcel_geometry", {
    parcelEid: text("parcel_eid").primaryKey(),
    maxInscribedRectWM: doublePrecision("max_inscribed_rect_w_m"),
    maxInscribedRectHM: doublePrecision("max_inscribed_rect_h_m"),
    maxInscribedRectAreaM2: doublePrecision("max_inscribed_rect_area_m2"),
    rectFillPct: doublePrecision("rect_fill_pct"),
    elongation: doublePrecision("elongation"),
    orientationDeg: doublePrecision("orientation_deg"),
    existingFz: doublePrecision("existing_fz"),
    obstojecFzPct: doublePrecision("obstojec_fz_pct"),
  })

  const parcelTerrain = schema.table("parcel_terrain", {
    parcelEid: text("parcel_eid").primaryKey(),
    elevM: doublePrecision("elev_m"),
    slopeDeg: doublePrecision("slope_deg"),
    aspect: text("aspect"),
  })

  const parcelUtilityProximity = schema.table("parcel_utility_proximity", {
    id: uuid("id").defaultRandom().primaryKey(),
    parcelEid: text("parcel_eid").notNull(),
    kind: text("kind")
      .$type<
        "road" | "water" | "wastewater" | "electricity" | "gas" | "telecom"
      >()
      .notNull(),
    nearestDistanceM: doublePrecision("nearest_distance_m"),
    sharedBoundaryM: numeric("shared_boundary_m", { precision: 10, scale: 2 }),
    intersects: boolean("intersects").notNull().default(false),
    isUnderground: boolean("is_underground"),
    operator: text("operator"),
    opuscenost: boolean("opuscenost").notNull().default(false),
  })

  return {
    parcels,
    buildings,
    buildingParts,
    zoningNrp,
    restrictions,
    addressSearch,
    parcelGeometry,
    parcelTerrain,
    parcelUtilityProximity,
  }
}

export const cadastreTables = buildCadastrePlane(cadastre)
export const cadastreStgTables = buildCadastrePlane(cadastreStg)

export const legalizationRegime = cadastreMeta.table("legalization_regime", {
  id: text("id").primaryKey(),
  act: text("act").notNull(),
  article: text("article").notNull(),
  titleSl: text("title_sl").notNull(),
  effect: text("effect").notNull(),
  appliesTo: text("applies_to").notNull(),
  cutoffDate: date("cutoff_date").notNull(),
  filingDeadlineDate: date("filing_deadline_date"),
  effectiveFrom: date("effective_from"),
  repealedAt: date("repealed_at"),
  status: text("status").$type<"enacted" | "proposed" | "repealed">().notNull(),
  conditionsJson: jsonb("conditions_json")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  evidencePriorityJson: jsonb("evidence_priority_json")
    .$type<string[]>()
    .notNull()
    .default([]),
  legalBasisUrl: text("legal_basis_url"),
  explanationTemplateSl: text("explanation_template_sl").notNull(),
  reviewedBy: text("reviewed_by"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
})

export const legalizationRegimeHistory = cadastreMeta.table(
  "legalization_regime_history",
  {
    historyId: uuid("history_id").defaultRandom().primaryKey(),
    regimeId: text("regime_id").notNull(),
    act: text("act").notNull(),
    article: text("article").notNull(),
    titleSl: text("title_sl").notNull(),
    effect: text("effect").notNull(),
    appliesTo: text("applies_to").notNull(),
    cutoffDate: date("cutoff_date").notNull(),
    filingDeadlineDate: date("filing_deadline_date"),
    effectiveFrom: date("effective_from"),
    repealedAt: date("repealed_at"),
    status: text("status").notNull(),
    conditionsJson: jsonb("conditions_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    evidencePriorityJson: jsonb("evidence_priority_json")
      .$type<string[]>()
      .notNull(),
    legalBasisUrl: text("legal_basis_url"),
    explanationTemplateSl: text("explanation_template_sl").notNull(),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    operation: text("operation").$type<"INSERT" | "UPDATE">().notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  }
)

export const legalizationVerificationLog = cadastreMeta.table(
  "legalization_verification_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    rulesSha256: text("rules_sha256").notNull(),
    verifiedBy: text("verified_by"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    pisrsCheckedAt: timestamp("pisrs_checked_at", { withTimezone: true }),
    pisrsDiffSummary: text("pisrs_diff_summary"),
  }
)

export const parcelDerivedMetrics = cadastre.table(
  "parcel_derived_metrics",
  {
    parcelEid: text("parcel_eid").notNull(),
    algoVersion: text("algo_version").notNull(),
    snapshotId: text("snapshot_id").notNull(),
    fzHeadroomM2: numeric("fz_headroom_m2", { precision: 12, scale: 2 }),
    maxBtpM2: numeric("max_btp_m2", { precision: 12, scale: 2 }),
    buildableEnvelopeWM: numeric("buildable_envelope_w_m", {
      precision: 8,
      scale: 2,
    }),
    buildableEnvelopeHM: numeric("buildable_envelope_h_m", {
      precision: 8,
      scale: 2,
    }),
    buildableEnvelopeAreaM2: numeric("buildable_envelope_area_m2", {
      precision: 12,
      scale: 2,
    }),
    setbackAppliedM: numeric("setback_applied_m", { precision: 5, scale: 2 }),
    roadFrontageM: numeric("road_frontage_m", { precision: 10, scale: 2 }),
    isCornerParcel: boolean("is_corner_parcel"),
    landlockedRisk: boolean("landlocked_risk"),
    shapeCompactness: numeric("shape_compactness", { precision: 6, scale: 4 }),
    radonZone: text("radon_zone"),
    dataCompletenessPct: smallint("data_completeness_pct"),
    neighborhood150mJson: jsonb("neighborhood_150m_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    multiParcelBuilding: boolean("multi_parcel_building")
      .notNull()
      .default(false),
    linkedParcelEids: jsonb("linked_parcel_eids")
      .$type<string[]>()
      .notNull()
      .default([]),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.parcelEid, t.algoVersion, t.snapshotId] })]
)

export const parcelReportCache = cadastre.table(
  "parcel_report_cache",
  {
    parcelEid: text("parcel_eid").notNull(),
    algoVersion: text("algo_version").notNull(),
    snapshotId: text("snapshot_id").notNull(),
    legalRulesSha256: text("legal_rules_sha256").notNull(),
    reportJson: jsonb("report_json").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({
      columns: [t.parcelEid, t.algoVersion, t.snapshotId, t.legalRulesSha256],
    }),
  ]
)

export const etnMarketMedians = cadastre.table("etn_market_medians", {
  id: uuid("id").defaultRandom().primaryKey(),
  municipalityCode: text("municipality_code").notNull(),
  koId: integer("ko_id"),
  propertyType: text("property_type").notNull(),
  periodLabel: text("period_label").notNull(),
  sampleCount: integer("sample_count").notNull().default(0),
  medianEurM2: numeric("median_eur_m2", { precision: 10, scale: 2 }),
  p25EurM2: numeric("p25_eur_m2", { precision: 10, scale: 2 }),
  p75EurM2: numeric("p75_eur_m2", { precision: 10, scale: 2 }),
  sourceLicense: text("source_license")
    .notNull()
    .default("GURS — Splošni pogoji"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelAccessibility = cadastre.table("parcel_accessibility", {
  parcelEid: text("parcel_eid").primaryKey(),
  walkSchoolMin: numeric("walk_school_min", { precision: 6, scale: 1 }),
  walkKindergartenMin: numeric("walk_kindergarten_min", {
    precision: 6,
    scale: 1,
  }),
  driveMotorwayMin: numeric("drive_motorway_min", { precision: 6, scale: 1 }),
  driveHealthCenterMin: numeric("drive_health_center_min", {
    precision: 6,
    scale: 1,
  }),
  routerEngine: text("router_engine").notNull().default("valhalla"),
  nearestTransitStopName: text("nearest_transit_stop_name"),
  transitMode: text("transit_mode").$type<"bus" | "rail" | "bus_rail">(),
  transitWalkMin: numeric("transit_walk_min", { precision: 6, scale: 1 }),
  dailyDepartures: integer("daily_departures"),
  computedAt: timestamp("computed_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelLidarSolar = cadastre.table("parcel_lidar_solar", {
  parcelEid: text("parcel_eid").primaryKey(),
  slopeGt15Pct: numeric("slope_gt_15_pct", { precision: 5, scale: 2 }),
  slopeGt25Pct: numeric("slope_gt_25_pct", { precision: 5, scale: 2 }),
  estimatedRoofPvKwp: numeric("estimated_roof_pv_kwp", {
    precision: 8,
    scale: 2,
  }),
  solarIrradianceKwhM2Yr: numeric("solar_irradiance_kwh_m2_yr", {
    precision: 8,
    scale: 1,
  }),
  computedAt: timestamp("computed_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelTelecom = cadastre.table("parcel_telecom", {
  parcelEid: text("parcel_eid").primaryKey(),
  ftthAvailable: boolean("ftth_available").notNull().default(false),
  maxDownMbps: integer("max_down_mbps"),
  providerCount: integer("provider_count").notNull().default(0),
  akosSnapshotDate: date("akos_snapshot_date"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelValuationRen = cadastre.table("parcel_valuation_ren", {
  eid: text("eid").primaryKey(),
  koId: integer("ko_id"),
  parcelNo: text("parcel_no"),
  valuationZone: text("valuation_zone"),
  generalizedValueEur: numeric("generalized_value_eur", {
    precision: 14,
    scale: 2,
  }),
  valueEurM2: numeric("value_eur_m2", { precision: 10, scale: 2 }),
  referenceYear: integer("reference_year"),
  modelCode: text("model_code"),
  valueLevel: text("value_level"),
  refDate: date("ref_date"),
  datumStanja: date("datum_stanja"),
  pipelineRunId: uuid("pipeline_run_id"),
  subjectType: text("subject_type")
    .$type<"parcel" | "building_part">()
    .notNull()
    .default("parcel"),
  matchMethod: text("match_method").$type<"eid" | "ko_parcel_no" | "none">(),
  modelBreakdown: jsonb("model_breakdown"),
  sourceAttribution: text("source_attribution")
    .notNull()
    .default("GURS EV/REN (GURS — Splošni pogoji, ZMVN-1)"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelRoadAccess = cadastre.table("parcel_road_access", {
  eid: text("eid").primaryKey(),
  directPublicRoadFrontageM: numeric("direct_public_road_frontage_m", {
    precision: 10,
    scale: 2,
  }),
  roadCategory: text("road_category")
    .$type<
      | "drzavna_cesta"
      | "obcinska_cesta"
      | "nekategorizirana"
      | "brez_neposrednega_stika"
    >()
    .notNull(),
  roadName: text("road_name"),
  nearestPublicRoadM: numeric("nearest_public_road_m", {
    precision: 10,
    scale: 2,
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const parcelSpatialActs = cadastre.table(
  "parcel_spatial_acts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eid: text("eid").notNull(),
    actType: text("act_type").$type<"OPPN" | "DPN">().notNull(),
    actCode: text("act_code").notNull(),
    actTitle: text("act_title").notNull(),
    status: text("status").notNull(),
    municipalityCode: text("municipality_code"),
    intersectSharePct: numeric("intersect_share_pct", {
      precision: 5,
      scale: 2,
    }),
    uradniListRef: text("uradni_list_ref"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique("parcel_spatial_acts_eid_type_code_uq").on(
      t.eid,
      t.actType,
      t.actCode
    ),
  ]
)

/** PII-free public read projection backed by `cadastre.parcel_public_view` in PostgreSQL. */
export const parcelPublicView = cadastre
  .view("parcel_public_view", {
    eid: text("eid").notNull(),
    koId: integer("ko_id").notNull(),
    koName: text("ko_name").notNull(),
    parcelNumber: text("parcel_number").notNull(),
    municipality: text("municipality").notNull(),
    areaOfficialM2: doublePrecision("area_official_m2").notNull(),
    areaGeomM2: doublePrecision("area_geom_m2").notNull(),
    boundaryStatus: text("boundary_status"),
    centroidD96X: doublePrecision("centroid_d96_x").notNull(),
    centroidD96Y: doublePrecision("centroid_d96_y").notNull(),
    maxInscribedRectWM: doublePrecision("max_inscribed_rect_w_m"),
    maxInscribedRectHM: doublePrecision("max_inscribed_rect_h_m"),
    existingFz: doublePrecision("existing_fz"),
    elevM: doublePrecision("elev_m"),
    slopeDeg: doublePrecision("slope_deg"),
  })
  .existing()
