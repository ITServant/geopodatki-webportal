import {
  boolean,
  customType,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgSchema,
  type PgSchema,
  serial,
  text,
  timestamp,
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
