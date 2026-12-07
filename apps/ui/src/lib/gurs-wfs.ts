import {
  d96tmToWgs84,
  solveRotatedMaxInscribedRect,
  wgs84ToD96tm,
  type InscribedRectResult,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"

import { getGeoPool } from "./geo-db"

export interface BuildingSummaryItem {
  stavbaEid?: string
  stStavbe: string
  yearBuilt: number | null
  floors: number | null
  typeLabel: string | null
  areaM2: number | null
  partsCount?: number | null
}

export interface LinkedParcelItem {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  areaOfficialM2: number
  boundaryStatus: ParcelSummaryV1["boundaryStatus"]
  geometry: GeoJsonPolygonFeature
  ringD96: [number, number][]
}

export interface DejanskaRabaItem {
  label: string
  pct: number
  areaM2: number
}

export interface BonitetaItem {
  boniteta: number
  areaM2: number
}

export interface GeoJsonPolygonFeature {
  type: "Feature"
  id?: number | string
  properties: Record<string, string | number | boolean | null>
  geometry: {
    type: "Polygon"
    coordinates: [number, number][][]
  }
}

export interface ParcelLookupResult {
  source: "postgis" | "gurs_wfs"
  parcel: ParcelSummaryV1
  buildings: BuildingSummaryItem[]
  parcelGeometry: GeoJsonPolygonFeature | null
  buildingGeometries: GeoJsonPolygonFeature[]
  neighborParcels: GeoJsonPolygonFeature[]
  linkedParcels: LinkedParcelItem[]
  totalAreaOfficialM2: number
  totalAreaGeomM2: number
  existingFzPct: number | null
  inscribedRect: InscribedRectResult | null
  dejanskaRaba: DejanskaRabaItem[]
  bonitete: BonitetaItem[]
  parcelRingD96?: [number, number][]
  buildingRingsD96?: [number, number][][]
}

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const lookupCache = new Map<
  string,
  { expiresAt: number; data: ParcelLookupResult }
>()

interface RawWfsGeom {
  type?: string
  coordinates?: number[][][] | number[][][][]
}

interface RawWfsParcelFeature {
  properties?: {
    EID?: string | number
    KO_ID?: number
    NAZIV?: string
    ST_PARCELE?: string
    POVRSINA?: number
    UPRAVNI_STATUSI_NAZIV_SL?: string
    E_CEN?: number
    N_CEN?: number
    RPE_OBCINE_NAZIV?: string
  }
  geometry?: RawWfsGeom | null
}

interface RawWfsBuildingFeature {
  properties?: {
    EID?: string | number
    ST_STAVBE?: number | string
    LETO_IZGRADNJE?: number | null
    STEVILO_ETAZ?: number | null
    TIPI_STAVB_NAZIV_SL?: string | null
    BRUTO_TLORISNA_POVRSINA?: number | null
    E_CEN?: number
    N_CEN?: number
    TLORIS_GEOM?: RawWfsGeom | null
    OBRIS_GEOM?: RawWfsGeom | null
    TEREN_GEOM?: RawWfsGeom | null
  }
}

interface RawStavbeParcelFeature {
  properties?: {
    EID_PARCELA?: string | null
    EID_STAVBA?: string | null
    ST_PARCELE?: string | null
    ST_STAVBE?: number | string | null
    KO_ID?: number | null
  }
}

interface RawDejanskaRabaFeature {
  properties?: {
    DEJANSKE_RABE_NAZIV?: string | null
    DELEZ?: number | null
  }
}

interface RawNamenskaRabaFeature {
  properties?: {
    VRSTA_NAMENSKE_RABE_SIFRA?: number | string | null
    VRSTA_NAMENSKE_RABE_NAZIV_SL?: string | null
    DELEZ?: number | null
  }
}

interface RawBonitetaFeature {
  properties?: {
    BONITETA?: number | null
    POVRSINA?: number | null
  }
}

function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]
    const yi = ring[i]![1]
    const xj = ring[j]![0]
    const yj = ring[j]![1]
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }

  return inside
}

function ringCentroid(ring: [number, number][]): [number, number] {
  let sx = 0
  let sy = 0
  for (const [x, y] of ring) {
    sx += x
    sy += y
  }
  const n = Math.max(1, ring.length)

  return [sx / n, sy / n]
}

function ringAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    sum += x1 * y2 - x2 * y1
  }

  return Math.round(Math.abs(sum) / 2)
}

function extractOuterRingD96(
  geom?: RawWfsGeom | null
): [number, number][] | null {
  if (!geom?.coordinates) return null
  let raw: number[][] | undefined
  if (geom.type === "Polygon") {
    raw = (geom.coordinates as number[][][])[0]
  } else if (geom.type === "MultiPolygon") {
    raw = (geom.coordinates as number[][][][])[0]?.[0]
  }
  if (!raw || raw.length < 3) return null

  return raw
    .filter((pt) => Array.isArray(pt) && pt.length >= 2)
    .map((pt) => [Number(pt[0]), Number(pt[1])])
}

function ringD96ToGeoJsonPolygon(
  ringD96: [number, number][],
  properties: Record<string, string | number | boolean | null>,
  id?: number | string
): GeoJsonPolygonFeature {
  const wgsRing: [number, number][] = ringD96.map(([x, y]) =>
    d96tmToWgs84(x, y)
  )
  if (wgsRing.length > 0) {
    const first = wgsRing[0]!
    const last = wgsRing.at(-1)!
    if (first[0] !== last[0] || first[1] !== last[1]) {
      wgsRing.push([first[0], first[1]])
    }
  }

  return {
    type: "Feature",
    ...(id !== undefined && { id }),
    properties,
    geometry: {
      type: "Polygon",
      coordinates: [wgsRing],
    },
  }
}

function toBoundaryStatus(
  raw?: string | null
): "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN" {
  const lower = (raw ?? "").toLowerCase()
  if (lower.includes("delno")) return "DELNO_UREJENA"
  if (lower === "urejena" || lower.includes("urejena meja")) return "UREJENA"
  if (lower.includes("neurejena") || lower.includes("ni urejena")) {
    return "NEUREJENA"
  }

  return "UNKNOWN"
}

interface ParsedParcelFeature {
  summary: ParcelSummaryV1
  ringD96: [number, number][]
  geo: GeoJsonPolygonFeature
}

function parseParcelFeature(
  feat: RawWfsParcelFeature
): ParsedParcelFeature | null {
  const p = feat.properties
  if (!p?.KO_ID || !p.ST_PARCELE) return null
  const ringD96 = extractOuterRingD96(feat.geometry)
  if (!ringD96) return null

  const koId = Number(p.KO_ID)
  const koName = (p.NAZIV ?? String(koId)).replace(/^\d+\s+/, "").trim()
  const area = Math.round(Number(p.POVRSINA ?? 0))
  const boundaryStatus = toBoundaryStatus(p.UPRAVNI_STATUSI_NAZIV_SL)
  const centroid =
    typeof p.E_CEN === "number" && typeof p.N_CEN === "number"
      ? ([Math.round(p.E_CEN * 100) / 100, Math.round(p.N_CEN * 100) / 100] as [
          number,
          number,
        ])
      : ringCentroid(ringD96)
  const municipality = (p.RPE_OBCINE_NAZIV ?? koName) || "Slovenija"
  const eid = String(p.EID ?? `10010000${String(koId)}00001`)
  const today = new Date()
  const snapshotDate = today.toISOString().slice(0, 10)

  const summary: ParcelSummaryV1 = {
    schemaVersion: "1.0",
    eid,
    koId,
    koName,
    municipality,
    parcelNumber: p.ST_PARCELE,
    areaOfficialM2: area,
    boundaryStatus,
    centroidD96TM: centroid,
    hasUnregisteredExtension: false,
    extensionDeltaPct: 0,
    dofEpoch: "DOF025",
    snapshotDate,
    nrpSplit: [],
  }

  const numericId = Number(eid.slice(-9)) || koId * 10_000 + area
  const geo = ringD96ToGeoJsonPolygon(
    ringD96,
    {
      eid,
      ko: String(koId),
      ko_name: koName,
      municipality,
      st: p.ST_PARCELE,
      area,
      urejena: boundaryStatus === "UREJENA" ? 1 : 0,
    },
    numericId
  )

  return { summary, ringD96, geo }
}

async function fetchWfsJson<T>(url: string, timeoutMs = 8000): Promise<T[]> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return []
    const json = (await res.json()) as { features?: T[] }

    return Array.isArray(json.features) ? json.features : []
  } catch {
    return []
  }
}

async function fetchBuildingsAround(
  centroidD96: [number, number],
  parcelRingD96: [number, number][],
  queryPointD96?: [number, number]
): Promise<{
  buildings: BuildingSummaryItem[]
  buildingGeometries: GeoJsonPolygonFeature[]
  buildingRingsD96: [number, number][][]
}> {
  const [cx, cy] = centroidD96
  const bbox = `${String(cx - 80)},${String(cy - 80)},${String(cx + 80)},${String(cy + 80)},EPSG:3794`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:STAVBE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=25&outputFormat=application/json`

  const rawBuildings = await fetchWfsJson<RawWfsBuildingFeature>(url)
  const buildings: BuildingSummaryItem[] = []
  const buildingGeometries: GeoJsonPolygonFeature[] = []
  const buildingRingsD96: [number, number][][] = []

  for (const feat of rawBuildings) {
    const p = feat.properties
    if (!p) continue
    const geomD96 =
      extractOuterRingD96(p.TLORIS_GEOM) ??
      extractOuterRingD96(p.OBRIS_GEOM) ??
      extractOuterRingD96(p.TEREN_GEOM)
    if (!geomD96) continue

    const bCentroid =
      typeof p.E_CEN === "number" && typeof p.N_CEN === "number"
        ? ([p.E_CEN, p.N_CEN] as [number, number])
        : ringCentroid(geomD96)

    const insideParcel =
      pointInRing(bCentroid[0], bCentroid[1], parcelRingD96) ||
      geomD96.some(([vx, vy]) => pointInRing(vx, vy, parcelRingD96))

    const nearQuery =
      queryPointD96 &&
      Math.hypot(
        bCentroid[0] - queryPointD96[0],
        bCentroid[1] - queryPointD96[1]
      ) <= 18

    if (!insideParcel && !nearQuery) continue

    const stavbaEid = p.EID ? String(p.EID) : undefined
    const stStavbe = String(p.ST_STAVBE ?? "")
    const yearBuilt =
      typeof p.LETO_IZGRADNJE === "number" && p.LETO_IZGRADNJE > 1000
        ? p.LETO_IZGRADNJE
        : null
    const floors =
      typeof p.STEVILO_ETAZ === "number" && p.STEVILO_ETAZ > 0
        ? p.STEVILO_ETAZ
        : null
    const typeLabel = p.TIPI_STAVB_NAZIV_SL ?? null
    const areaM2 =
      typeof p.BRUTO_TLORISNA_POVRSINA === "number"
        ? Math.round(p.BRUTO_TLORISNA_POVRSINA)
        : ringAreaM2(geomD96)

    buildings.push({
      stavbaEid,
      stStavbe,
      yearBuilt,
      floors,
      typeLabel,
      areaM2,
    })
    buildingRingsD96.push(geomD96)
    buildingGeometries.push(
      ringD96ToGeoJsonPolygon(geomD96, {
        kind: "STAVBE",
        st_stavbe: stStavbe,
        year_built: yearBuilt,
        floors,
        type_label: typeLabel,
      })
    )
  }

  return { buildings, buildingGeometries, buildingRingsD96 }
}

async function resolveLinkedParcelsByBuildings(
  primary: ParsedParcelFeature,
  buildings: BuildingSummaryItem[]
): Promise<LinkedParcelItem[]> {
  const baseLinked: LinkedParcelItem = {
    eid: primary.summary.eid,
    koId: primary.summary.koId,
    koName: primary.summary.koName,
    parcelNumber: primary.summary.parcelNumber,
    areaOfficialM2: primary.summary.areaOfficialM2,
    boundaryStatus: primary.summary.boundaryStatus,
    geometry: primary.geo,
    ringD96: primary.ringD96,
  }

  try {
    const spByParcelUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:STAVBE_PARCELE&CQL_FILTER=${encodeURIComponent(`EID_PARCELA='${primary.summary.eid.replaceAll("'", "''")}'`)}` +
      `&count=15&outputFormat=application/json`

    const spRows = await fetchWfsJson<RawStavbeParcelFeature>(
      spByParcelUrl,
      5000
    )
    const stavbaEids = new Set<string>()
    for (const row of spRows) {
      if (row.properties?.EID_STAVBA) {
        stavbaEids.add(String(row.properties.EID_STAVBA))
      }
    }
    for (const b of buildings) {
      if (b.stavbaEid) stavbaEids.add(b.stavbaEid)
    }

    if (stavbaEids.size === 0) return [baseLinked]

    const eidList = [...stavbaEids]
      .slice(0, 6)
      .map((id) => `'${id.replaceAll("'", "''")}'`)
      .join(",")

    const spByStavbaUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:STAVBE_PARCELE&CQL_FILTER=${encodeURIComponent(`EID_STAVBA IN (${eidList})`)}` +
      `&count=30&outputFormat=application/json`

    const allLinks = await fetchWfsJson<RawStavbeParcelFeature>(
      spByStavbaUrl,
      5000
    )
    const otherParcelEids = new Set<string>()
    for (const link of allLinks) {
      const pEid = link.properties?.EID_PARCELA
      if (pEid && String(pEid) !== primary.summary.eid) {
        otherParcelEids.add(String(pEid))
      }
    }

    if (otherParcelEids.size === 0) return [baseLinked]

    const pEidList = [...otherParcelEids]
      .slice(0, 10)
      .map((id) => `'${id.replaceAll("'", "''")}'`)
      .join(",")

    const parcelsUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:PARCELE&CQL_FILTER=${encodeURIComponent(`EID IN (${pEidList})`)}` +
      `&srsName=EPSG:3794&count=10&outputFormat=application/json`

    const rawOthers = await fetchWfsJson<RawWfsParcelFeature>(parcelsUrl, 5000)
    const linked: LinkedParcelItem[] = [baseLinked]
    for (const feat of rawOthers) {
      const parsed = parseParcelFeature(feat)
      if (!parsed || parsed.summary.eid === primary.summary.eid) continue
      linked.push({
        eid: parsed.summary.eid,
        koId: parsed.summary.koId,
        koName: parsed.summary.koName,
        parcelNumber: parsed.summary.parcelNumber,
        areaOfficialM2: parsed.summary.areaOfficialM2,
        boundaryStatus: parsed.summary.boundaryStatus,
        geometry: parsed.geo,
        ringD96: parsed.ringD96,
      })
    }

    return linked
  } catch {
    return [baseLinked]
  }
}

async function fetchParcelOpenEnrichment(
  eid: string,
  areaOfficialM2: number
): Promise<{
  dejanskaRaba: DejanskaRabaItem[]
  nrpSplit: ParcelSummaryV1["nrpSplit"]
  bonitete: BonitetaItem[]
}> {
  const escapedEid = eid.replaceAll("'", "''")
  const drUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE_X_DEJANSKE_RABE&CQL_FILTER=${encodeURIComponent(`EID_PARCELA='${escapedEid}'`)}` +
    `&count=20&outputFormat=application/json`
  const nrpUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE_X_NAMENSKE_RABE&CQL_FILTER=${encodeURIComponent(`EID_PARCELA='${escapedEid}'`)}` +
    `&count=15&outputFormat=application/json`
  const bonUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE_X_BONITETE&CQL_FILTER=${encodeURIComponent(`EID_PARCELA='${escapedEid}'`)}` +
    `&count=10&outputFormat=application/json`

  const [drRaw, nrpRaw, bonRaw] = await Promise.all([
    fetchWfsJson<RawDejanskaRabaFeature>(drUrl, 4500),
    fetchWfsJson<RawNamenskaRabaFeature>(nrpUrl, 4500),
    fetchWfsJson<RawBonitetaFeature>(bonUrl, 4500),
  ])

  const dejanskaRaba: DejanskaRabaItem[] = drRaw
    .map((f) => {
      const label = f.properties?.DEJANSKE_RABE_NAZIV?.trim()
      const pct = Number(f.properties?.DELEZ ?? 0)
      if (!label || pct <= 0) return null

      return {
        label,
        pct: Math.round(pct * 10) / 10,
        areaM2: Math.round((areaOfficialM2 * pct) / 100),
      }
    })
    .filter((item): item is DejanskaRabaItem => item !== null)
    .sort((a, b) => b.pct - a.pct)

  const nrpSplit: ParcelSummaryV1["nrpSplit"] = nrpRaw
    .map((f) => {
      const label = f.properties?.VRSTA_NAMENSKE_RABE_NAZIV_SL?.trim()
      const code = String(f.properties?.VRSTA_NAMENSKE_RABE_SIFRA ?? "NRP")
      const pct = Math.round(Number(f.properties?.DELEZ ?? 0) * 10) / 10
      if (!label || pct <= 0) return null
      const lower = label.toLowerCase()
      const tone = lower.includes("kmetij")
        ? ("agri" as const)
        : lower.includes("gozd")
          ? ("forest" as const)
          : lower.includes("promet") || lower.includes("cest")
            ? ("road" as const)
            : ("residential" as const)

      return { code, label, pct, tone }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.pct - a.pct)

  const bonitete: BonitetaItem[] = bonRaw
    .map((f) => {
      const boniteta = Number(f.properties?.BONITETA ?? 0)
      if (!Number.isFinite(boniteta) || boniteta <= 0) return null
      const areaM2 = Math.round(Number(f.properties?.POVRSINA ?? 0))

      return { boniteta, areaM2 }
    })
    .filter((item): item is BonitetaItem => item !== null)

  return { dejanskaRaba, nrpSplit, bonitete }
}

function ringD96ToMultiPolygonWkt(ringD96: [number, number][]): string {
  const closed = [...ringD96]
  if (closed.length > 0) {
    const first = closed[0]!
    const last = closed.at(-1)!
    if (first[0] !== last[0] || first[1] !== last[1]) {
      closed.push([first[0], first[1]])
    }
  }
  const coords = closed
    .map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(",")

  return `MULTIPOLYGON(((${coords})))`
}

async function persistParcelToPostgis(
  result: ParcelLookupResult,
  ringD96: [number, number][]
): Promise<void> {
  const pool = getGeoPool()
  if (!pool || ringD96.length < 3) return
  try {
    const wkt = ringD96ToMultiPolygonWkt(ringD96)
    const p = result.parcel
    await pool.query(
      `INSERT INTO cadastre.parcels (
         eid, ko_id, ko_name, parcel_number, municipality,
         area_official_m2, area_geom_m2, boundary_status,
         centroid_d96_x, centroid_d96_y, geom
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, ST_GeomFromText($11, 3794))
       ON CONFLICT (eid) DO UPDATE SET
         ko_name = EXCLUDED.ko_name,
         municipality = EXCLUDED.municipality,
         area_official_m2 = EXCLUDED.area_official_m2,
         area_geom_m2 = EXCLUDED.area_geom_m2,
         boundary_status = EXCLUDED.boundary_status,
         centroid_d96_x = EXCLUDED.centroid_d96_x,
         centroid_d96_y = EXCLUDED.centroid_d96_y,
         geom = EXCLUDED.geom`,
      [
        p.eid,
        p.koId,
        p.koName,
        p.parcelNumber,
        p.municipality,
        p.areaOfficialM2,
        ringAreaM2(ringD96),
        p.boundaryStatus,
        p.centroidD96TM[0],
        p.centroidD96TM[1],
        wkt,
      ]
    )

    if (result.inscribedRect) {
      const r = result.inscribedRect
      await pool.query(
        `INSERT INTO cadastre.parcel_geometry (
           parcel_eid, max_inscribed_rect_w_m, max_inscribed_rect_h_m,
           max_inscribed_rect_area_m2, rect_fill_pct, elongation,
           orientation_deg, existing_fz, obstojec_fz_pct
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (parcel_eid) DO UPDATE SET
           max_inscribed_rect_w_m = EXCLUDED.max_inscribed_rect_w_m,
           max_inscribed_rect_h_m = EXCLUDED.max_inscribed_rect_h_m,
           max_inscribed_rect_area_m2 = EXCLUDED.max_inscribed_rect_area_m2,
           rect_fill_pct = EXCLUDED.rect_fill_pct,
           elongation = EXCLUDED.elongation,
           orientation_deg = EXCLUDED.orientation_deg,
           existing_fz = EXCLUDED.existing_fz,
           obstojec_fz_pct = EXCLUDED.obstojec_fz_pct`,
        [
          p.eid,
          r.widthM,
          r.heightM,
          r.areaM2,
          r.rectFillPct,
          r.elongation,
          r.orientationDeg,
          result.existingFzPct !== null ? result.existingFzPct / 100 : null,
          result.existingFzPct,
        ]
      )
    }

    if (p.nrpSplit.length > 0) {
      await pool.query(
        `DELETE FROM cadastre.zoning_nrp WHERE parcel_eid = $1`,
        [p.eid]
      )
      for (const seg of p.nrpSplit) {
        await pool.query(
          `INSERT INTO cadastre.zoning_nrp (parcel_eid, nrp_code, nrp_label, share_pct)
           VALUES ($1, $2, $3, $4)`,
          [p.eid, seg.code, seg.label, seg.pct]
        )
      }
    }
  } catch {
    // Non-fatal write-through cache failure
  }
}

async function enrichAndBuildResult(
  matched: ParsedParcelFeature,
  queryPointD96?: [number, number],
  neighborPool: ParsedParcelFeature[] = []
): Promise<ParcelLookupResult> {
  const [buildingData, enrichment] = await Promise.all([
    fetchBuildingsAround(
      matched.summary.centroidD96TM,
      matched.ringD96,
      queryPointD96
    ),
    fetchParcelOpenEnrichment(
      matched.summary.eid,
      matched.summary.areaOfficialM2
    ),
  ])

  const linkedParcels = await resolveLinkedParcelsByBuildings(
    matched,
    buildingData.buildings
  )

  matched.summary.nrpSplit = enrichment.nrpSplit

  const totalAreaOfficialM2 = linkedParcels.reduce(
    (acc, item) => acc + item.areaOfficialM2,
    0
  )
  const totalAreaGeomM2 = linkedParcels.reduce(
    (acc, item) => acc + ringAreaM2(item.ringD96),
    0
  )
  const totalBuildingFootprintM2 = buildingData.buildingRingsD96.reduce(
    (acc, r) => acc + ringAreaM2(r),
    0
  )
  const existingFzPct =
    totalAreaOfficialM2 > 0 && totalBuildingFootprintM2 > 0
      ? Math.round((totalBuildingFootprintM2 / totalAreaOfficialM2) * 1000) / 10
      : null

  const inscribedRect = solveRotatedMaxInscribedRect(matched.ringD96)

  const result: ParcelLookupResult = {
    source: "gurs_wfs",
    parcel: matched.summary,
    buildings: buildingData.buildings,
    parcelGeometry: matched.geo,
    buildingGeometries: buildingData.buildingGeometries,
    neighborParcels: neighborPool.map((item) => item.geo),
    linkedParcels,
    totalAreaOfficialM2,
    totalAreaGeomM2,
    existingFzPct,
    inscribedRect,
    dejanskaRaba: enrichment.dejanskaRaba,
    bonitete: enrichment.bonitete,
    parcelRingD96: matched.ringD96,
    buildingRingsD96: buildingData.buildingRingsD96,
  }

  void persistParcelToPostgis(result, matched.ringD96)

  return result
}

export async function lookupParcelByCoords(
  lon: number,
  lat: number
): Promise<ParcelLookupResult | null> {
  const key = `coords:${lon.toFixed(5)},${lat.toFixed(5)}`
  const cached = lookupCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const [x, y] = wgs84ToD96tm(lon, lat)
  const bbox = `${String(x - 120)},${String(y - 120)},${String(x + 120)},${String(y + 120)},EPSG:3794`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=45&outputFormat=application/json`

  const rawParcels = await fetchWfsJson<RawWfsParcelFeature>(url)
  const parsed = rawParcels
    .map(parseParcelFeature)
    .filter((item): item is NonNullable<typeof item> => item !== null)

  if (parsed.length === 0) return null

  let matched = parsed.find((item) => pointInRing(x, y, item.ringD96))
  if (!matched) {
    let bestDist = 90
    for (const item of parsed) {
      const dist = Math.hypot(
        item.summary.centroidD96TM[0] - x,
        item.summary.centroidD96TM[1] - y
      )
      if (dist < bestDist) {
        bestDist = dist
        matched = item
      }
    }
  }
  if (!matched) return null

  const result = await enrichAndBuildResult(matched, [x, y], parsed)
  lookupCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: result })

  return result
}

async function fetchWfsParcelDetailsSafe(
  koId: number,
  normalizedSt: string
): Promise<ParcelLookupResult | null> {
  try {
    const escapedSt = normalizedSt.replaceAll("'", "''")
    const cql = `KO_ID=${String(koId)} AND ST_PARCELE='${escapedSt}'`
    const url =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:PARCELE&CQL_FILTER=${encodeURIComponent(cql)}` +
      `&srsName=EPSG:3794&count=1&outputFormat=application/json`

    const rawParcels = await fetchWfsJson<RawWfsParcelFeature>(url)
    const matched = rawParcels
      .map(parseParcelFeature)
      .find((item) => item !== null)
    if (!matched) return null

    const [cx, cy] = matched.summary.centroidD96TM
    const neighborUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(`${String(cx - 100)},${String(cy - 100)},${String(cx + 100)},${String(cy + 100)},EPSG:3794`)}` +
      `&srsName=EPSG:3794&count=35&outputFormat=application/json`

    const neighborRaw = await fetchWfsJson<RawWfsParcelFeature>(neighborUrl)
    const neighborParsed = neighborRaw
      .map(parseParcelFeature)
      .filter((item): item is NonNullable<typeof item> => item !== null)

    return await enrichAndBuildResult(matched, undefined, neighborParsed)
  } catch {
    return null
  }
}

export async function lookupParcelByKoSt(
  koId: number,
  parcelNumber: string
): Promise<ParcelLookupResult | null> {
  const normalizedSt = parcelNumber.includes("/")
    ? parcelNumber
    : parcelNumber.replaceAll("-", "/")
  const key = `kost:${String(koId)}:${normalizedSt}`
  const cached = lookupCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const pool = getGeoPool()
  if (pool) {
    try {
      const res = await pool.query<{
        eid: string
        ko_id: number
        ko_name: string
        parcel_number: string
        municipality: string
        area_official_m2: number
        boundary_status: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
        centroid_d96_x: number
        centroid_d96_y: number
      }>(
        `SELECT eid, ko_id, ko_name, parcel_number, municipality,
                area_official_m2, boundary_status, centroid_d96_x, centroid_d96_y
         FROM cadastre.parcel_public_view
         WHERE ko_id = $1 AND parcel_number = $2
         LIMIT 1`,
        [koId, normalizedSt]
      )
      const row = res.rows[0]
      if (row) {
        const [nrpRes, wfsDetails] = await Promise.all([
          pool.query<{
            nrp_code: string
            nrp_label: string
            share_pct: number
          }>(
            `SELECT nrp_code, nrp_label, share_pct
             FROM cadastre.zoning_nrp
             WHERE parcel_eid = $1
             ORDER BY share_pct DESC`,
            [row.eid]
          ),
          fetchWfsParcelDetailsSafe(koId, normalizedSt),
        ])
        const today = new Date()
        const nrpFromDb = nrpRes.rows.map((n) => ({
          code: n.nrp_code,
          label: n.nrp_label,
          pct: n.share_pct,
          tone: n.nrp_code.startsWith("K")
            ? ("agri" as const)
            : n.nrp_code.startsWith("G")
              ? ("forest" as const)
              : n.nrp_code.startsWith("P")
                ? ("road" as const)
                : ("residential" as const),
        }))
        const result: ParcelLookupResult = {
          source: "postgis",
          parcel: {
            schemaVersion: "1.0",
            eid: row.eid,
            koId: row.ko_id,
            koName: row.ko_name,
            municipality: row.municipality,
            parcelNumber: row.parcel_number,
            areaOfficialM2: row.area_official_m2,
            boundaryStatus: row.boundary_status ?? "UNKNOWN",
            centroidD96TM: wfsDetails
              ? wfsDetails.parcel.centroidD96TM
              : [row.centroid_d96_x, row.centroid_d96_y],
            hasUnregisteredExtension: false,
            extensionDeltaPct: 0,
            dofEpoch: "DOF025",
            snapshotDate: today.toISOString().slice(0, 10),
            nrpSplit:
              nrpFromDb.length > 0
                ? nrpFromDb
                : (wfsDetails?.parcel.nrpSplit ?? []),
          },
          buildings: wfsDetails?.buildings ?? [],
          parcelGeometry: wfsDetails?.parcelGeometry ?? null,
          buildingGeometries: wfsDetails?.buildingGeometries ?? [],
          neighborParcels: wfsDetails?.neighborParcels ?? [],
          linkedParcels: wfsDetails?.linkedParcels ?? [],
          totalAreaOfficialM2:
            wfsDetails?.totalAreaOfficialM2 ?? row.area_official_m2,
          totalAreaGeomM2: wfsDetails?.totalAreaGeomM2 ?? row.area_official_m2,
          existingFzPct: wfsDetails?.existingFzPct ?? null,
          inscribedRect: wfsDetails?.inscribedRect ?? null,
          dejanskaRaba: wfsDetails?.dejanskaRaba ?? [],
          bonitete: wfsDetails?.bonitete ?? [],
          parcelRingD96: wfsDetails?.parcelRingD96,
          buildingRingsD96: wfsDetails?.buildingRingsD96,
        }
        lookupCache.set(key, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          data: result,
        })

        return result
      }
    } catch {
      // Fall through to live GURS WFS
    }
  }

  const wfsDetails = await fetchWfsParcelDetailsSafe(koId, normalizedSt)
  if (!wfsDetails) return null

  lookupCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: wfsDetails,
  })

  return wfsDetails
}

export async function fetchParcelsInViewport(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number
): Promise<GeoJsonPolygonFeature[]> {
  const [minX, minY] = wgs84ToD96tm(minLon, minLat)
  const [maxX, maxY] = wgs84ToD96tm(maxLon, maxLat)
  const spanX = Math.abs(maxX - minX)
  const spanY = Math.abs(maxY - minY)

  if (spanX > 650 || spanY > 650 || spanX < 10 || spanY < 10) {
    return []
  }

  const x1 = Math.min(minX, maxX)
  const y1 = Math.min(minY, maxY)
  const x2 = Math.max(minX, maxX)
  const y2 = Math.max(minY, maxY)

  const pool = getGeoPool()
  if (pool) {
    try {
      const dbRes = await pool.query<{
        eid: string
        ko_id: number
        ko_name: string
        parcel_number: string
        municipality: string
        area_official_m2: number
        boundary_status: string | null
        geojson: string
      }>(
        `SELECT eid, ko_id, ko_name, parcel_number, municipality,
                area_official_m2, boundary_status,
                ST_AsGeoJSON(ST_Transform(geom, 4326)) AS geojson
         FROM cadastre.parcels
         WHERE geom && ST_MakeEnvelope($1, $2, $3, $4, 3794)
           AND ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 3794))
         LIMIT 250`,
        [x1, y1, x2, y2]
      )
      if (dbRes.rows.length >= 12) {
        return dbRes.rows
          .map((r): GeoJsonPolygonFeature | null => {
            try {
              const parsed = JSON.parse(r.geojson) as RawWfsGeom
              const ring = extractOuterRingD96(parsed)
              if (!ring) return null

              return {
                type: "Feature",
                id: Number(r.eid.slice(-9)) || r.ko_id * 10_000,
                properties: {
                  eid: r.eid,
                  ko: String(r.ko_id),
                  ko_name: r.ko_name,
                  municipality: r.municipality,
                  st: r.parcel_number,
                  area: r.area_official_m2,
                  urejena: r.boundary_status === "UREJENA" ? 1 : 0,
                },
                geometry: { type: "Polygon", coordinates: [ring] },
              }
            } catch {
              return null
            }
          })
          .filter((f): f is GeoJsonPolygonFeature => f !== null)
      }
    } catch {
      // Fall through to live GURS WFS
    }
  }

  const bbox = `${String(Math.round(x1))},${String(Math.round(y1))},${String(Math.round(x2))},${String(Math.round(y2))},EPSG:3794`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=250&outputFormat=application/json`

  const rawParcels = await fetchWfsJson<RawWfsParcelFeature>(url, 7000)
  const parsed = rawParcels
    .map(parseParcelFeature)
    .filter((item): item is NonNullable<typeof item> => item !== null)

  return parsed.map((item) => item.geo)
}
