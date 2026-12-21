import type { GeoParcelFound } from "./analiza-export-gate"
import {
  computeParcelSnapshotBbox,
  PDF_MAP_ASPECT_RATIO,
  type ParcelBboxD96,
} from "./dof-parcel-snapshot"
import { getGeoPool } from "./geo-db"

export interface ZkgjiVectorFeature {
  kind: string
  coordsD96: [number, number][][]
}

export interface HazardVectorPolygon {
  domain: string
  ringsD96: [number, number][][]
}

export interface AtlasLayerSnapshots {
  bbox: ParcelBboxD96 | null
  nrpPngBytes: Uint8Array | null
  drsvPngBytes: Uint8Array | null
  drsvExtraPngBytes?: Uint8Array[]
  regimesPngBytes: Uint8Array | null
  regimesExtraPngBytes?: Uint8Array[]
  zkgjiPngBytes: Uint8Array | null
  zkgjiFeatures?: ZkgjiVectorFeature[]
  hazardPolygons?: HazardVectorPolygon[]
}

const SNAPSHOT_TIMEOUT_MS = 4500
const ATLAS_WIDTH_PX = 1024
const ATLAS_HEIGHT_PX = 800
const ZKGJI_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kgi/wfs"
const ZKGJI_CACHE_TTL_MS = 5 * 60 * 1000
const zkgjiVectorCache = new Map<
  string,
  { expiresAt: number; features: ZkgjiVectorFeature[] }
>()

function pointInRing2D(
  x: number,
  y: number,
  ring: [number, number][]
): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]
    const yi = ring[i]![1]
    const xj = ring[j]![0]
    const yj = ring[j]![1]
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi
    if (intersect) inside = !inside
  }

  return inside
}

function pointToSegmentDistM(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-12) {
    return Math.hypot(p[0] - a[0], p[1] - a[1])
  }
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq)
  )

  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

function segmentsIntersect2D(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): boolean {
  const ccw = (
    p1: [number, number],
    p2: [number, number],
    p3: [number, number]
  ) => (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0])

  return (
    ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2)
  )
}

function computeMinRingToLineDistM(
  ring: [number, number][],
  line: [number, number][]
): number {
  if (ring.length < 3 || line.length === 0) return Infinity
  for (const pt of line) {
    if (pointInRing2D(pt[0], pt[1], ring)) return 0
  }
  let minDist = Infinity
  for (let i = 0; i < line.length - 1; i++) {
    const l1 = line[i]!
    const l2 = line[i + 1]!
    for (let r = 0; r < ring.length; r++) {
      const r1 = ring[r]!
      const r2 = ring[(r + 1) % ring.length]!
      if (segmentsIntersect2D(l1, l2, r1, r2)) return 0
      minDist = Math.min(
        minDist,
        pointToSegmentDistM(l1, r1, r2),
        pointToSegmentDistM(l2, r1, r2),
        pointToSegmentDistM(r1, l1, l2)
      )
    }
  }

  return minDist
}

export function computeMinPolygonToPolylinesDistM(
  rings: [number, number][][],
  features: ZkgjiVectorFeature[],
  kind: string
): number | null {
  const matching = features.filter((f) => f.kind === kind)
  if (matching.length === 0 || rings.length === 0) return null

  let minDist = Infinity
  for (const feat of matching) {
    for (const line of feat.coordsD96) {
      for (const ring of rings) {
        minDist = Math.min(minDist, computeMinRingToLineDistM(ring, line))
        if (minDist === 0) return 0
      }
    }
  }

  return Number.isFinite(minDist) ? minDist : null
}

function isPng(buf: Uint8Array): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  )
}

async function fetchPngWithTimeout(url: string): Promise<Uint8Array | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, SNAPSHOT_TIMEOUT_MS)

  try {
    const headers: Record<string, string> = {
      "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
      accept: "image/png,image/*;q=0.8",
    }
    if (url.includes("geohub.gov.si")) {
      headers.referer = "https://geohub.gov.si/portal/home/"
    }
    const res = await fetch(url, {
      signal: controller.signal,
      headers,
    })
    if (!res.ok) return null
    const ct = (res.headers.get("content-type") ?? "").toLowerCase()
    if (ct && !ct.includes("image/png") && !ct.includes("octet-stream")) {
      return null
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (!isPng(bytes)) return null
    // Empty transparent 1024x800 PNGs from ArcGIS MapServer / WMS compress to ~5.1 KB
    if (bytes.byteLength < 5500) return null

    return bytes
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function classifyZkgjiKind(raw: string | null | undefined): string {
  const s = (raw ?? "").toLowerCase()
  if (s.includes("vodovod") || s.includes("voda")) return "water"
  if (s.includes("kanaliz") || s.includes("odpadn")) return "wastewater"
  if (s.includes("elektr")) return "electricity"
  if (s.includes("cest") || s.includes("promet")) return "road"
  if (s.includes("plin")) return "gas"
  if (s.includes("toplot") || s.includes("vročevod")) return "district_heating"
  if (s.includes("komunik") || s.includes("telekom")) return "telecom"

  return "other"
}

function extractLineStrings(geometry: unknown): [number, number][][] {
  if (!geometry || typeof geometry !== "object") return []
  const g = geometry as { type?: string; coordinates?: unknown }
  if (g.type === "LineString" && Array.isArray(g.coordinates)) {
    const pts = g.coordinates
      .filter(
        (pt): pt is [number, number] =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(Number(pt[0])) &&
          Number.isFinite(Number(pt[1]))
      )
      .map((pt): [number, number] => [Number(pt[0]), Number(pt[1])])

    return pts.length >= 2 ? [pts] : []
  }
  if (g.type === "MultiLineString" && Array.isArray(g.coordinates)) {
    return g.coordinates
      .filter((line): line is unknown[] => Array.isArray(line))
      .map((line) =>
        line
          .filter(
            (pt): pt is [number, number] =>
              Array.isArray(pt) &&
              pt.length >= 2 &&
              Number.isFinite(Number(pt[0])) &&
              Number.isFinite(Number(pt[1]))
          )
          .map((pt): [number, number] => [Number(pt[0]), Number(pt[1])])
      )
      .filter((pts) => pts.length >= 2)
  }

  return []
}

async function fetchZkgjiVectorLines(
  bbox: ParcelBboxD96
): Promise<ZkgjiVectorFeature[]> {
  const bboxParam = `${bbox.minX.toFixed(2)},${bbox.minY.toFixed(2)},${bbox.maxX.toFixed(2)},${bbox.maxY.toFixed(2)},EPSG:3794`
  const url =
    `${ZKGJI_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KGI:LINIJE` +
    `&bbox=${encodeURIComponent(bboxParam)}&srsName=EPSG:3794&count=80&outputFormat=application/json`

  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, SNAPSHOT_TIMEOUT_MS)

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
        accept: "application/json",
      },
    })
    if (!res.ok) return []
    const data = (await res.json()) as {
      features?: {
        geometry?: unknown
        properties?: {
          GJI_TEMATIKE_NAZIV_SL?: string | null
          VRSTA_OMREZJA?: string | null
          OMREZJE?: string | null
          OPUSCENOST?: string | boolean | null
        }
      }[]
    }
    const features = data.features ?? []
    const out: ZkgjiVectorFeature[] = []
    for (const f of features) {
      const p = f.properties
      if (p?.OPUSCENOST === true || p?.OPUSCENOST === "DA") continue
      const lines = extractLineStrings(f.geometry)
      if (lines.length === 0) continue
      const kind = classifyZkgjiKind(
        p?.GJI_TEMATIKE_NAZIV_SL ?? p?.VRSTA_OMREZJA ?? p?.OMREZJE
      )
      out.push({ kind, coordsD96: lines })
    }

    return out
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchZkgjiVectorLinesForSummary(
  summary: GeoParcelFound
): Promise<ZkgjiVectorFeature[]> {
  const bbox = computeParcelSnapshotBbox(summary, 0.35, PDF_MAP_ASPECT_RATIO)
  if (!bbox) return []
  const cacheKey = summary.linkedParcels?.length
    ? `${summary.eid}:${summary.parcelNumber}`
    : summary.eid
  const cached = zkgjiVectorCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.features
  }
  if (zkgjiVectorCache.size >= 200) {
    const oldest = zkgjiVectorCache.keys().next().value
    if (oldest !== undefined) zkgjiVectorCache.delete(oldest)
  }
  const features = await fetchZkgjiVectorLines(bbox)
  zkgjiVectorCache.set(cacheKey, {
    expiresAt: Date.now() + ZKGJI_CACHE_TTL_MS,
    features,
  })

  return features
}

export function extractZkgjiUtilityDistances(
  summary: GeoParcelFound,
  features: ZkgjiVectorFeature[]
): {
  kind:
    | "road"
    | "water"
    | "wastewater"
    | "electricity"
    | "gas"
    | "district_heating"
    | "telecom"
  nearestDistanceM: number
  operator: string | null
}[] {
  const rings = (
    summary.linkedParcels?.length
      ? summary.linkedParcels.map((lp) => lp.ringD96)
      : [summary.parcelRingD96]
  ).filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)

  if (rings.length === 0 || features.length === 0) return []

  const kinds = [
    "road",
    "water",
    "wastewater",
    "electricity",
    "gas",
    "district_heating",
    "telecom",
  ] as const

  const out: {
    kind: (typeof kinds)[number]
    nearestDistanceM: number
    operator: string | null
  }[] = []
  for (const kind of kinds) {
    const dist = computeMinPolygonToPolylinesDistM(rings, features, kind)
    if (dist !== null) {
      out.push({
        kind,
        nearestDistanceM: Math.round(dist * 10) / 10,
        operator: "GURS ZKGJI",
      })
    }
  }

  return out
}

export async function fetchAtlasLayerSnapshots(
  summary: GeoParcelFound
): Promise<AtlasLayerSnapshots> {
  const bbox = computeParcelSnapshotBbox(summary, 0.35, PDF_MAP_ASPECT_RATIO)
  if (!bbox) {
    return {
      bbox: null,
      nrpPngBytes: null,
      drsvPngBytes: null,
      regimesPngBytes: null,
      zkgjiPngBytes: null,
      zkgjiFeatures: [],
    }
  }

  const bboxParam = [
    bbox.minX.toFixed(2),
    bbox.minY.toFixed(2),
    bbox.maxX.toFixed(2),
    bbox.maxY.toFixed(2),
  ].join(",")
  const encodedBbox = encodeURIComponent(bboxParam)
  const sizeParam = `${String(ATLAS_WIDTH_PX)},${String(ATLAS_HEIGHT_PX)}`

  const nrpUrl =
    `https://ipi.eprostor.gov.si/wms-si-mnvp-pa/wms` +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap` +
    `&LAYERS=SI.MNVP.PA:NRP_OPN,SI.MNVP.PA:EUP_OPN` +
    `&STYLES=&FORMAT=image/png&TRANSPARENT=true` +
    `&SRS=EPSG:3794&WIDTH=${String(ATLAS_WIDTH_PX)}&HEIGHT=${String(ATLAS_HEIGHT_PX)}&BBOX=${encodedBbox}`

  const drsvFloodUrl = `https://geohub.gov.si/ags/rest/services/DRSV/Opozorilna_KP_new/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=${sizeParam}&format=png32&transparent=true&f=image&layers=show:4016,4017,4018,4019,4028,4029`
  const drsvVvoUrl = `https://geohub.gov.si/ags/rest/services/DRSV/Varstvo_voda/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=${sizeParam}&format=png32&transparent=true&f=image&layers=show:5360,5361,5362`
  const geozsUrl = `https://geohub.gov.si/ags/rest/services/DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=${sizeParam}&format=png32&transparent=true&f=image&layers=show:4403`

  const regimesEvrdUrl = `https://geohub.gov.si/ags/rest/services/MK/ISKD_EVRD/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=${sizeParam}&format=png32&transparent=true&f=image&layers=show:3319`
  const regimesZonUrl = `https://geohub.gov.si/ags/rest/services/DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=${sizeParam}&format=png32&transparent=true&f=image`

  const zkgjiUrl =
    `https://ipi.eprostor.gov.si/wms-si-gurs-kgi/wms` +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap` +
    `&LAYERS=SI.GURS.KGI:LINIJE_VODOVOD_G,SI.GURS.KGI:LINIJE_KANALIZACIJA_G,SI.GURS.KGI:LINIJE_ELEKTRICNA_ENERGIJA_G,SI.GURS.KGI:LINIJE_CESTE_G,SI.GURS.KGI:LINIJE_ZEMELJSKI_PLIN_G` +
    `&STYLES=&FORMAT=image/png&TRANSPARENT=true` +
    `&SRS=EPSG:3794&WIDTH=${String(ATLAS_WIDTH_PX)}&HEIGHT=${String(ATLAS_HEIGHT_PX)}&BBOX=${encodedBbox}`

  const [
    nrpPngBytes,
    drsvFloodPng,
    drsvVvoPng,
    geozsPng,
    regimesEvrdPng,
    regimesZonPng,
    zkgjiPngBytes,
    zkgjiFeatures,
    hazardPolygons,
  ] = await Promise.all([
    fetchPngWithTimeout(nrpUrl),
    fetchPngWithTimeout(drsvFloodUrl),
    fetchPngWithTimeout(drsvVvoUrl),
    fetchPngWithTimeout(geozsUrl),
    fetchPngWithTimeout(regimesEvrdUrl),
    fetchPngWithTimeout(regimesZonUrl),
    fetchPngWithTimeout(zkgjiUrl),
    fetchZkgjiVectorLinesForSummary(summary),
    (async (): Promise<HazardVectorPolygon[]> => {
      const pool = getGeoPool()
      if (!pool) return []
      try {
        const res = await pool.query<{ domain: string; gj: string }>(
          `SELECT 'flood'::text AS domain, ST_AsGeoJSON(geom) AS gj
           FROM cadastre.drsv_flood
           WHERE ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 3794))
           UNION ALL
           SELECT 'vvo'::text AS domain, ST_AsGeoJSON(geom) AS gj
           FROM cadastre.drsv_vvo
           WHERE ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 3794))
           UNION ALL
           SELECT 'landslide'::text AS domain, ST_AsGeoJSON(geom) AS gj
           FROM cadastre.geozs_landslide
           WHERE ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 3794))
           UNION ALL
           SELECT 'zces2'::text AS domain, ST_AsGeoJSON(geom) AS gj
           FROM cadastre.zces2_road_corridors
           WHERE ST_Intersects(geom, ST_MakeEnvelope($1, $2, $3, $4, 3794))
           LIMIT 60`,
          [bbox.minX, bbox.minY, bbox.maxX, bbox.maxY]
        )
        const out: HazardVectorPolygon[] = []
        for (const r of res.rows) {
          const g = JSON.parse(r.gj) as {
            type?: string
            coordinates?: unknown
          }
          const rings: [number, number][][] = []
          if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
            const outer = g.coordinates[0] as [number, number][] | undefined
            if (outer && outer.length >= 3) rings.push(outer)
          } else if (
            g.type === "MultiPolygon" &&
            Array.isArray(g.coordinates)
          ) {
            for (const poly of g.coordinates as unknown[][]) {
              const outer = poly[0] as [number, number][] | undefined
              if (outer && outer.length >= 3) rings.push(outer)
            }
          }
          if (rings.length > 0) out.push({ domain: r.domain, ringsD96: rings })
        }

        return out
      } catch {
        return []
      }
    })(),
  ])

  const drsvLayers = [drsvVvoPng, drsvFloodPng, geozsPng].filter(
    (b): b is Uint8Array => b !== null
  )
  const regimesLayers = [drsvVvoPng, regimesZonPng, regimesEvrdPng].filter(
    (b): b is Uint8Array => b !== null
  )

  return {
    bbox,
    nrpPngBytes,
    drsvPngBytes: drsvLayers[0] ?? null,
    drsvExtraPngBytes: drsvLayers.slice(1),
    regimesPngBytes: regimesLayers[0] ?? null,
    regimesExtraPngBytes: regimesLayers.slice(1),
    zkgjiPngBytes,
    zkgjiFeatures,
    hazardPolygons,
  }
}
