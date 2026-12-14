export type HazardDomain =
  | "flood"
  | "erosion"
  | "landslide"
  | "avalanche"
  | "water_protection"
  | "water_land"
  | "nature"
  | "heritage"
  | "agglomeration"

export interface GeoSqlClient {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

export type HazardSeverityRank = 0 | 1 | 2 | 3 | 4

export interface GeohubLayerSpec {
  key: string
  servicePath: string
  layerId: number
  domain: HazardDomain
  labelSl: string
  outFields: string[]
  bufferM?: number
  defaultSeverity: HazardSeverityRank
}

export const GEOHUB_BASE_URL = "https://geohub.gov.si/ags/rest/services"

export const GEOHUB_DRSV_LAYERS: readonly GeohubLayerSpec[] = [
  // Floods (DRSV/Opozorilna_KP_new)
  {
    key: "drsv_flood_frequent_4016",
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layerId: 4016,
    domain: "flood",
    labelSl: "Območje pogostih poplav",
    outFields: ["PP_ID", "PP_IME", "KAT_NEV", "OC_ZAN", "VERZIJA"],
    defaultSeverity: 4,
  },
  {
    key: "drsv_flood_rare_4017",
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layerId: 4017,
    domain: "flood",
    labelSl: "Območje redkih poplav",
    outFields: ["RP_ID", "RP_IME", "KAT_NEV", "OC_ZAN", "VERZIJA"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_flood_catastrophic_4018",
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layerId: 4018,
    domain: "flood",
    labelSl: "Območje zelo redkih (katastrofalnih) poplav",
    outFields: ["ZR_ID", "ZR_IME", "KAT_NEV", "OC_ZAN", "VERZIJA"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_flood_frp_4019",
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layerId: 4019,
    domain: "flood",
    labelSl: "Funkcionalna razlivna površina",
    outFields: ["RAZ_POV_ID", "RAZ_POV_IM", "VODPRE_IM", "VERZIJA"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_flood_area_4199",
    servicePath: "DRSV/Opozorilna_KP_new/MapServer",
    layerId: 4199,
    domain: "flood",
    labelSl: "Območje poplavljanja (združen pregled)",
    outFields: ["OBMPOPL_ID", "OBMPOPL_IME", "TIP", "VERZIJA"],
    defaultSeverity: 3,
  },
  // Avalanche, Erosion & Landslides (DRSV/Ogrozena_obmocja + GeoZS)
  {
    key: "drsv_avalanche_4400",
    servicePath: "DRSV/Ogrozena_obmocja/MapServer",
    layerId: 4400,
    domain: "avalanche",
    labelSl: "Lavinska nevarnost (NUV1)",
    outFields: ["NEVARNOST", "OPIS_NEV", "VO_IME"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_erosion_4401",
    servicePath: "DRSV/Ogrozena_obmocja/MapServer",
    layerId: 4401,
    domain: "erosion",
    labelSl: "Erozijska ogroženost (NUV1)",
    outFields: ["SIFRA", "OZNAKA", "OPIS", "VSEBINA", "DEJPOTKOMB"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_landslide_nuv1_4402",
    servicePath: "DRSV/Ogrozena_obmocja/MapServer",
    layerId: 4402,
    domain: "landslide",
    labelSl: "Plazljiva območja (NUV1)",
    outFields: ["GRIDCODE", "OPIS_GRID", "POVR_M2"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_landslide_geozs_4403",
    servicePath:
      "DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS/MapServer",
    layerId: 4403,
    domain: "landslide",
    labelSl: "Terensko preverjeni plaz (GeoZS, pas 250 m)",
    outFields: ["ST_ID", "LETO_TP", "OB_UIME", "D96_Y", "D96_X", "PO_OPIS1"],
    bufferM: 250,
    defaultSeverity: 3,
  },
  // Water Protection & Agglomerations (DRSV/Varstvo_voda)
  {
    key: "drsv_vvo_state_5361",
    servicePath: "DRSV/Varstvo_voda/MapServer",
    layerId: 5361,
    domain: "water_protection",
    labelSl: "Vodovarstveno območje — državni predpis (VVO)",
    outFields: ["VVO_ID", "VVO_IME", "REZIM_ID", "REZIM_IME", "KATEG_ID"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_vvo_muni_5362",
    servicePath: "DRSV/Varstvo_voda/MapServer",
    layerId: 5362,
    domain: "water_protection",
    labelSl: "Vodovarstveno območje — občinski odlok (VVO)",
    outFields: ["VVO_ID", "VVO_IME", "REZIM_ID", "REZIM_IME", "KATEG_ID"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_agglomeration_5426",
    servicePath: "DRSV/Varstvo_voda/MapServer",
    layerId: 5426,
    domain: "agglomeration",
    labelSl: "Aglomeracija (odvajanje odpadnih voda)",
    outFields: ["AGLO_ID", "AGLO_IME", "OB_IME", "PE_SKUPAJ"],
    defaultSeverity: 1,
  },
  // Water Lands & Riparian Zone ZV-1 (DRSV/Vodna_zemljisca)
  {
    key: "drsv_water_running_4301",
    servicePath: "DRSV/Vodna_zemljisca/MapServer",
    layerId: 4301,
    domain: "water_land",
    labelSl: "Vodno in priobalno zemljišče tekočih voda (ZV-1)",
    outFields: ["VZ_ID", "VZ_IME", "VRSTA_ID", "VRSTA_IME", "DRABA_OPIS"],
    bufferM: 15,
    defaultSeverity: 3,
  },
  {
    key: "drsv_water_standing_4302",
    servicePath: "DRSV/Vodna_zemljisca/MapServer",
    layerId: 4302,
    domain: "water_land",
    labelSl: "Vodno in priobalno zemljišče stoječih voda (ZV-1)",
    outFields: ["VZ_ID", "VZ_IME", "VRSTA_ID", "VRSTA_IME", "DRABA_OPIS"],
    bufferM: 15,
    defaultSeverity: 3,
  },
  {
    key: "drsv_water_sea_4303",
    servicePath: "DRSV/Vodna_zemljisca/MapServer",
    layerId: 4303,
    domain: "water_land",
    labelSl: "Vodno in priobalno zemljišče morja (ZV-1)",
    outFields: ["VZ_ID", "VZ_IME", "VRSTA_ID", "VRSTA_IME", "DRABA_OPIS"],
    bufferM: 40,
    defaultSeverity: 3,
  },
  // Nature Protection (DRSV/Zavarovana_in_varovana_obmocja_po_ZON)
  {
    key: "drsv_zon_local_5660",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5660,
    domain: "nature",
    labelSl: "Lokalno zavarovano območje",
    outFields: ["SIF_OBM", "IME_ZNAMEN", "PREDPIS", "STATUS"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_zon_state_5661",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5661,
    domain: "nature",
    labelSl: "Državno zavarovano območje",
    outFields: ["SIF_OBM", "IME_ZNAMEN", "PREDPIS", "STATUS"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_zon_zone_5662",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5662,
    domain: "nature",
    labelSl: "Conacija zavarovanega območja",
    outFields: ["SIF_OBM", "IME_ZNAMEN", "CONA", "STATUS"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_epo_5665",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5665,
    domain: "nature",
    labelSl: "Ekološko pomembno območje (EPO)",
    outFields: ["ID_STEV", "IME", "POVRSINAHA"],
    defaultSeverity: 2,
  },
  {
    key: "drsv_natura2000_5667",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5667,
    domain: "nature",
    labelSl: "Natura 2000",
    outFields: ["SDF_ID", "OBMOCJE", "SKUPINA", "HECTARES"],
    defaultSeverity: 3,
  },
  {
    key: "drsv_natural_value_5673",
    servicePath: "DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer",
    layerId: 5673,
    domain: "nature",
    labelSl: "Naravna vrednota",
    outFields: ["EVIDSTEV", "IME", "ZVRST", "POMEN"],
    defaultSeverity: 2,
  },
  // Cultural Heritage (MK — MKGP excluded because it requires a token)
  {
    key: "mk_evrd_3319",
    servicePath: "MK/ISKD_EVRD/MapServer",
    layerId: 3319,
    domain: "heritage",
    labelSl: "Kulturna dediščina (eVRD)",
    outFields: ["EID", "IME", "REZIM", "PODREZIM", "ZVRST", "PREDPIS"],
    defaultSeverity: 3,
  },
  {
    key: "mk_arheo_3692",
    servicePath: "MK/MK_ARHEO/MapServer",
    layerId: 3692,
    domain: "heritage",
    labelSl: "Izvedena arheološka raziskava",
    outFields: ["EID", "ST_DOK", "OE_ZVKDS", "STATUS", "VRSTA"],
    defaultSeverity: 2,
  },
] as const

export interface DrsvHazardItem {
  serviceLayerKey: string
  domain: HazardDomain
  severityRank: HazardSeverityRank
  sourceObjectId: string | null
  labelSl: string
  detailSl: string | null
  intersectAreaM2: number | null
  intersectSharePct: number | null
  nearestDistanceM: number | null
  ocZanNormalized: number | null
  attributes: Record<string, unknown>
}

export interface DrsvHazardsResolution {
  status: "ok" | "vir_nedosegljiv"
  fromCache: boolean
  items: DrsvHazardItem[]
  failedLayers: string[]
}

export function normalizeOcZan(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string") {
    const n = Number(value.trim())

    return Number.isFinite(n) && value.trim().length > 0 ? n : null
  }

  return null
}

export function computeParcelBboxD96(
  parcelRingD96: readonly [number, number][] | undefined,
  centroidD96TM: readonly [number, number],
  bufferM = 0
): [number, number, number, number] {
  if (!parcelRingD96 || parcelRingD96.length === 0) {
    const half = 15 + bufferM

    return [
      centroidD96TM[0] - half,
      centroidD96TM[1] - half,
      centroidD96TM[0] + half,
      centroidD96TM[1] + half,
    ]
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of parcelRingD96) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  return [minX - bufferM, minY - bufferM, maxX + bufferM, maxY + bufferM]
}

function polygonArea2D(ring: readonly [number, number][]): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i] ?? [0, 0]
    const [x2, y2] = ring[(i + 1) % ring.length] ?? [0, 0]
    sum += x1 * y2 - x2 * y1
  }

  return Math.abs(sum) / 2
}

function distancePointToSegmentM(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))

  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function distanceToParcelM(
  pt: readonly [number, number],
  parcelRingD96: readonly [number, number][] | undefined,
  centroidD96TM: readonly [number, number]
): number {
  if (!parcelRingD96 || parcelRingD96.length < 2) {
    return (
      Math.round(
        Math.hypot(pt[0] - centroidD96TM[0], pt[1] - centroidD96TM[1]) * 10
      ) / 10
    )
  }
  let best = Infinity
  for (let i = 0; i < parcelRingD96.length - 1; i++) {
    const a = parcelRingD96[i]!
    const b = parcelRingD96[i + 1]!
    const d = distancePointToSegmentM(pt[0], pt[1], a[0], a[1], b[0], b[1])
    if (d < best) best = d
  }

  return Math.round(best * 10) / 10
}

function buildDetailSl(
  spec: GeohubLayerSpec,
  attrs: Record<string, unknown>
): string | null {
  switch (spec.domain) {
    case "flood":
      return (
        String(
          attrs.PP_IME ??
            attrs.RP_IME ??
            attrs.ZR_IME ??
            attrs.RAZ_POV_IM ??
            attrs.OBMPOPL_IME ??
            ""
        ).trim() || null
      )
    case "water_protection":
      return (
        [attrs.VVO_IME, attrs.REZIM_IME]
          .filter((v) => typeof v === "string" && v.trim().length > 0)
          .join(" · ") || null
      )
    case "landslide":
      if (spec.layerId === 4403) {
        const leto = attrs.LETO_TP ? ` (${String(attrs.LETO_TP)})` : ""

        return `${String(attrs.PO_OPIS1 ?? "Plaz")}${leto}`
      }

      return String(attrs.OPIS_GRID ?? "").trim() || null
    case "avalanche":
      return String(attrs.OPIS_NEV ?? "").trim() || null
    case "erosion":
      return String(attrs.OPIS ?? attrs.OZNAKA ?? "").trim() || null
    case "nature":
      return (
        String(attrs.OBMOCJE ?? attrs.IME_ZNAMEN ?? attrs.IME ?? "").trim() ||
        null
      )
    case "heritage":
      return (
        [attrs.IME, attrs.REZIM, attrs.PODREZIM]
          .filter((v) => typeof v === "string" && v.trim().length > 0)
          .join(" · ") || null
      )
    case "water_land":
      return String(attrs.VRSTA_IME ?? attrs.VZ_IME ?? "").trim() || null
    case "agglomeration":
      return String(attrs.AGLO_IME ?? "").trim() || null
  }
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length })
  let nextIdx = 0
  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++
      results[idx] = await fn(items[idx]!)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  )

  return results
}

interface ArcGisFeature {
  attributes?: Record<string, unknown>
  geometry?: {
    rings?: [number, number][][]
    x?: number
    y?: number
  }
}

function extractBboxFromRings(
  rings: readonly [number, number][][]
): [number, number, number, number] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }

  return [minX, minY, maxX, maxY]
}

function estimateOverlapM2(
  parcelBbox: [number, number, number, number],
  parcelAreaM2: number,
  featureRings: readonly [number, number][][] | undefined
): { areaM2: number | null; sharePct: number | null } {
  if (!featureRings || featureRings.length === 0 || parcelAreaM2 <= 0) {
    return { areaM2: null, sharePct: null }
  }
  const fBbox = extractBboxFromRings(featureRings)
  const ixMin = Math.max(parcelBbox[0], fBbox[0])
  const iyMin = Math.max(parcelBbox[1], fBbox[1])
  const ixMax = Math.min(parcelBbox[2], fBbox[2])
  const iyMax = Math.min(parcelBbox[3], fBbox[3])
  if (ixMax <= ixMin || iyMax <= iyMin) {
    return { areaM2: 0, sharePct: 0 }
  }
  const pBoxArea = Math.max(
    1,
    (parcelBbox[2] - parcelBbox[0]) * (parcelBbox[3] - parcelBbox[1])
  )
  const overlapRatio = Math.min(
    1,
    ((ixMax - ixMin) * (iyMax - iyMin)) / pBoxArea
  )
  const outerArea = featureRings[0] ? polygonArea2D(featureRings[0]) : 0
  const rawArea =
    outerArea > 0
      ? Math.min(
          parcelAreaM2,
          Math.round(parcelAreaM2 * overlapRatio * 100) / 100
        )
      : Math.round(parcelAreaM2 * overlapRatio * 100) / 100
  const sharePct = Math.min(
    100,
    Math.round((rawArea / parcelAreaM2) * 10000) / 100
  )

  return { areaM2: rawArea, sharePct }
}

export async function resolveDrsvAndMkHazards(input: {
  geoSql?: GeoSqlClient | null
  parcelEid: string
  parcelAreaM2: number
  parcelRingD96?: [number, number][]
  centroidD96TM: [number, number]
  fetchFn?: typeof fetch
  layers?: readonly GeohubLayerSpec[]
}): Promise<DrsvHazardsResolution> {
  const ttlHours = Math.max(
    1,
    Number(process.env.GEOHUB_DRSV_CACHE_TTL_HOURS ?? 168) || 168
  )
  const timeoutMs = Math.max(
    200,
    Number(process.env.GEOHUB_DRSV_TIMEOUT_MS ?? 2500) || 2500
  )

  if (input.geoSql) {
    type NullableNumeric = string | number | null
    try {
      const cached = await input.geoSql.query<{
        service_layer_key: string
        hazard_domain: HazardDomain
        severity_rank: number
        source_object_id: string | null
        label_sl: string
        intersect_area_m2: NullableNumeric
        intersect_share_pct: NullableNumeric
        nearest_distance_m: NullableNumeric
        attributes_json: Record<string, unknown> | null
      }>(
        `SELECT service_layer_key, hazard_domain, severity_rank,
                source_object_id, label_sl, intersect_area_m2,
                intersect_share_pct, nearest_distance_m, attributes_json
         FROM cadastre.drsv_hazards_cache
         WHERE parcel_eid = $1 AND expires_at > now()
         ORDER BY severity_rank DESC`,
        [input.parcelEid]
      )
      if (cached.rows.length > 0) {
        return {
          status: "ok",
          fromCache: true,
          failedLayers: [],
          items: cached.rows
            .filter((r) => r.service_layer_key !== "__none__")
            .map((r) => ({
              serviceLayerKey: r.service_layer_key,
              domain: r.hazard_domain,
              severityRank: Math.min(
                4,
                Math.max(0, r.severity_rank)
              ) as HazardSeverityRank,
              sourceObjectId: r.source_object_id,
              labelSl: r.label_sl,
              detailSl:
                typeof r.attributes_json?.detailSl === "string"
                  ? r.attributes_json.detailSl
                  : null,
              intersectAreaM2:
                r.intersect_area_m2 !== null
                  ? Number(r.intersect_area_m2)
                  : null,
              intersectSharePct:
                r.intersect_share_pct !== null
                  ? Number(r.intersect_share_pct)
                  : null,
              nearestDistanceM:
                r.nearest_distance_m !== null
                  ? Number(r.nearest_distance_m)
                  : null,
              ocZanNormalized: normalizeOcZan(r.attributes_json?.OC_ZAN),
              attributes: r.attributes_json ?? {},
            })),
        }
      }
    } catch {
      // Cache read failure falls through to local PostGIS hazard tables
    }

    // S62b: Query self-hosted PostGIS hazard tables (< 10 ms, zero upstream dependency)
    try {
      const ringPts =
        input.parcelRingD96 && input.parcelRingD96.length >= 3
          ? input.parcelRingD96
          : [
              [input.centroidD96TM[0] - 5, input.centroidD96TM[1] - 5],
              [input.centroidD96TM[0] + 5, input.centroidD96TM[1] - 5],
              [input.centroidD96TM[0] + 5, input.centroidD96TM[1] + 5],
              [input.centroidD96TM[0] - 5, input.centroidD96TM[1] + 5],
            ]
      const closed =
        ringPts[0]![0] === ringPts.at(-1)![0] &&
        ringPts[0]![1] === ringPts.at(-1)![1]
          ? ringPts
          : [...ringPts, ringPts[0]!]
      const wkt = `POLYGON((${closed.map(([x, y]) => `${(x ?? 0).toFixed(2)} ${(y ?? 0).toFixed(2)}`).join(", ")}))`

      const pgRes = await input.geoSql.query<{
        layer_key: string
        domain: HazardDomain
        label_sl: string
        severity_rank: number
        feature_id: string
      }>(
        `SELECT layer_key, 'flood'::text AS domain, label_sl, severity_rank, feature_id
         FROM cadastre.drsv_flood
         WHERE ST_Intersects(geom, ST_GeomFromText($1, 3794))
         UNION ALL
         SELECT layer_key, 'water_protection'::text AS domain, label_sl, severity_rank, feature_id
         FROM cadastre.drsv_vvo
         WHERE ST_Intersects(geom, ST_GeomFromText($1, 3794))
         UNION ALL
         SELECT layer_key, 'landslide'::text AS domain, label_sl, severity_rank, feature_id
         FROM cadastre.geozs_landslide
         WHERE ST_Intersects(geom, ST_GeomFromText($1, 3794))
         LIMIT 25`,
        [wkt]
      )
      if (pgRes.rows.length > 0) {
        return {
          status: "ok",
          fromCache: true,
          failedLayers: [],
          items: pgRes.rows.map((r) => ({
            serviceLayerKey: r.layer_key,
            domain: r.domain,
            severityRank: Math.min(
              4,
              Math.max(0, Number(r.severity_rank) || 2)
            ) as HazardSeverityRank,
            sourceObjectId: r.feature_id,
            labelSl: r.label_sl,
            detailSl: r.label_sl,
            intersectAreaM2: null,
            intersectSharePct: null,
            nearestDistanceM: 0,
            ocZanNormalized: null,
            attributes: {},
          })),
        }
      }
    } catch {
      // Self-hosted hazard tables not populated yet; fall through to live query
    }
  }

  const doFetch = input.fetchFn ?? fetch
  const layers = input.layers ?? GEOHUB_DRSV_LAYERS
  const parcelBbox = computeParcelBboxD96(
    input.parcelRingD96,
    input.centroidD96TM,
    0
  )
  const failedLayers: string[] = []
  const items: DrsvHazardItem[] = []

  const layerResults = await runWithConcurrency(layers, 6, async (spec) => {
    const queryBbox = computeParcelBboxD96(
      input.parcelRingD96,
      input.centroidD96TM,
      spec.bufferM ?? 0
    )
    const params = new URLSearchParams({
      geometry: queryBbox.join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "3794",
      outSR: "3794",
      spatialRel: "esriSpatialRelIntersects",
      outFields: spec.outFields.join(","),
      returnGeometry: "true",
      resultRecordCount: "10",
      f: "json",
    })
    const url = `${GEOHUB_BASE_URL}/${spec.servicePath}/${String(spec.layerId)}/query?${params.toString()}`

    try {
      const res = await doFetch(url, {
        headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) {
        failedLayers.push(spec.key)

        return []
      }
      const json = (await res.json()) as {
        error?: { code?: number; message?: string }
        features?: ArcGisFeature[]
      }
      if (json.error) {
        failedLayers.push(spec.key)

        return []
      }
      const features = json.features ?? []

      return features.map((f): DrsvHazardItem => {
        const attrs = f.attributes ?? {}
        const ocZan = normalizeOcZan(attrs.OC_ZAN)
        const sourceId =
          attrs.OBJECTID ??
          attrs.ST_ID ??
          attrs.EID ??
          attrs.VVO_ID ??
          attrs.SDF_ID ??
          null
        const detailSl = buildDetailSl(spec, attrs)

        let nearestDistanceM: number | null = null
        let areaM2: number | null = null
        let sharePct: number | null = null

        if (
          typeof f.geometry?.x === "number" &&
          typeof f.geometry?.y === "number"
        ) {
          nearestDistanceM = distanceToParcelM(
            [f.geometry.x, f.geometry.y],
            input.parcelRingD96,
            input.centroidD96TM
          )
        } else if (f.geometry?.rings) {
          const ov = estimateOverlapM2(
            parcelBbox,
            input.parcelAreaM2,
            f.geometry.rings
          )
          areaM2 = ov.areaM2
          sharePct = ov.sharePct
        }

        return {
          serviceLayerKey: spec.key,
          domain: spec.domain,
          severityRank: spec.defaultSeverity,
          sourceObjectId: sourceId !== null ? String(sourceId) : null,
          labelSl: spec.labelSl,
          detailSl,
          intersectAreaM2: areaM2,
          intersectSharePct: sharePct,
          nearestDistanceM,
          ocZanNormalized: ocZan,
          attributes: { ...attrs, detailSl },
        }
      })
    } catch {
      failedLayers.push(spec.key)

      return []
    }
  })

  for (const list of layerResults) {
    items.push(...list)
  }

  const allFailed = layers.length > 0 && failedLayers.length === layers.length

  if (input.geoSql && !allFailed) {
    try {
      await input.geoSql.query(
        `DELETE FROM cadastre.drsv_hazards_cache WHERE parcel_eid = $1`,
        [input.parcelEid]
      )
      if (items.length === 0) {
        await input.geoSql.query(
          `INSERT INTO cadastre.drsv_hazards_cache (
             parcel_eid, service_layer_key, hazard_domain, severity_rank,
             label_sl, expires_at
           )
           VALUES ($1, '__none__', 'flood', 0, 'Brez zaznanih nevarnosti', now() + make_interval(hours => $2))`,
          [input.parcelEid, ttlHours]
        )
      } else {
        for (const item of items) {
          await input.geoSql.query(
            `INSERT INTO cadastre.drsv_hazards_cache (
               parcel_eid, service_layer_key, hazard_domain, severity_rank,
               source_object_id, label_sl, intersect_area_m2,
               intersect_share_pct, nearest_distance_m, attributes_json, expires_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, now() + make_interval(hours => $11))`,
            [
              input.parcelEid,
              item.serviceLayerKey,
              item.domain,
              item.severityRank,
              item.sourceObjectId,
              item.labelSl,
              item.intersectAreaM2,
              item.intersectSharePct,
              item.nearestDistanceM,
              JSON.stringify(item.attributes),
              ttlHours,
            ]
          )
        }
      }
    } catch {
      // Cache write failure is non-fatal
    }
  }

  return {
    status: allFailed ? "vir_nedosegljiv" : "ok",
    fromCache: false,
    items,
    failedLayers,
  }
}
