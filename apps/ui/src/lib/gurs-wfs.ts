import {
  d96tmToWgs84,
  wgs84ToD96tm,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"

import { getGeoPool } from "./geo-db"

export interface BuildingSummaryItem {
  stStavbe: string
  yearBuilt: number | null
  floors: number | null
  typeLabel: string | null
  areaM2: number | null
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
}

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const lookupCache = new Map<
  string,
  { expiresAt: number; data: ParcelLookupResult }
>()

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
  geometry?: {
    type?: string
    coordinates?: number[][][] | number[][][][]
  }
}

interface RawWfsGeom {
  type?: string
  coordinates?: number[][][] | number[][][][]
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
  if (lower.includes("neurejena")) return "NEUREJENA"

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

async function fetchWfsJson<T>(url: string): Promise<T[]> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)" },
      signal: AbortSignal.timeout(10_000),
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
        : null

    buildings.push({ stStavbe, yearBuilt, floors, typeLabel, areaM2 })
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

  return { buildings, buildingGeometries }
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

  const { buildings, buildingGeometries } = await fetchBuildingsAround(
    matched.summary.centroidD96TM,
    matched.ringD96,
    [x, y]
  )

  const result: ParcelLookupResult = {
    source: "gurs_wfs",
    parcel: matched.summary,
    buildings,
    parcelGeometry: matched.geo,
    buildingGeometries,
    neighborParcels: parsed.map((item) => item.geo),
  }

  lookupCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: result })

  return result
}

interface WfsParcelDetails {
  summary: ParcelSummaryV1
  buildings: BuildingSummaryItem[]
  parcelGeometry: GeoJsonPolygonFeature
  buildingGeometries: GeoJsonPolygonFeature[]
  neighborParcels: GeoJsonPolygonFeature[]
}

async function fetchWfsParcelDetailsSafe(
  koId: number,
  normalizedSt: string
): Promise<WfsParcelDetails | null> {
  try {
    return await fetchWfsParcelDetails(koId, normalizedSt)
  } catch {
    return null
  }
}

async function fetchWfsParcelDetails(
  koId: number,
  normalizedSt: string
): Promise<WfsParcelDetails | null> {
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

  const [buildingData, neighborRaw] = await Promise.all([
    fetchBuildingsAround(matched.summary.centroidD96TM, matched.ringD96),
    fetchWfsJson<RawWfsParcelFeature>(neighborUrl),
  ])

  const neighborParcels = neighborRaw
    .map(parseParcelFeature)
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map((item) => item.geo)

  return {
    summary: matched.summary,
    buildings: buildingData.buildings,
    parcelGeometry: matched.geo,
    buildingGeometries: buildingData.buildingGeometries,
    neighborParcels,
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
              ? wfsDetails.summary.centroidD96TM
              : [row.centroid_d96_x, row.centroid_d96_y],
            hasUnregisteredExtension: false,
            extensionDeltaPct: 0,
            dofEpoch: "DOF025",
            snapshotDate: today.toISOString().slice(0, 10),
            nrpSplit: nrpRes.rows.map((n) => ({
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
            })),
          },
          buildings: wfsDetails?.buildings ?? [],
          parcelGeometry: wfsDetails?.parcelGeometry ?? null,
          buildingGeometries: wfsDetails?.buildingGeometries ?? [],
          neighborParcels: wfsDetails?.neighborParcels ?? [],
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

  const wfsDetails = await fetchWfsParcelDetails(koId, normalizedSt)
  if (!wfsDetails) return null

  const result: ParcelLookupResult = {
    source: "gurs_wfs",
    parcel: wfsDetails.summary,
    buildings: wfsDetails.buildings,
    parcelGeometry: wfsDetails.parcelGeometry,
    buildingGeometries: wfsDetails.buildingGeometries,
    neighborParcels: wfsDetails.neighborParcels,
  }

  lookupCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: result })

  return result
}
