import {
  PROVENANCE_MISSING,
  computeAggregateBuildingFzPct,
  d96tmToWgs84,
  parseAddressLocality,
  parseTrailingHouseNumber,
  selectConfirmedHouseParcel,
  solveRotatedMaxInscribedRect,
  wgs84ToD96tm,
  type AddressMatchPrecision,
  type InscribedRectResult,
  type ParcelSummaryV1,
} from "@itservant/mod-cadastre"

import { formatMunicipalityDisplay } from "./format-si"
import { getGeoPool } from "./geo-db"

export { formatMunicipalityDisplay }

export interface BuildingSummaryItem {
  stavbaEid?: string
  stStavbe: string
  yearBuilt: number | null
  floors: number | null
  typeLabel: string | null
  areaM2: number | null
  partsCount?: number | null
}

export interface ParcelRegimesInfo {
  evrdHeritage: string[]
  roadCorridor: string | null
  waterProtectionVvo: string | null
  zgsForestZone: string | null
  mkgpAgriClass: "K1" | "K2" | null
  natura2000: boolean
  floodHazard: string | null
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

export interface TerrainInfo {
  elevM: number | null
  slopeDeg: number | null
  aspect: string | null
}

export interface UtilityProximityItem {
  kind: string
  nearestDistanceM: number | null
  operator: string | null
  opuscenost: false
}

type GeoFeatureId = number | string

export interface GeoJsonPolygonFeature {
  type: "Feature"
  id?: GeoFeatureId
  properties: Record<string, string | number | boolean | null>
  geometry: {
    type: "Polygon"
    coordinates: [number, number][][]
  }
}

export interface ParcelLookupResult {
  source: "postgis" | "gurs_wfs"
  parcel: ParcelSummaryV1
  deepOpnStatus?: "eligible" | "partial" | "ineligible" | "unknown"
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
  terrain: TerrainInfo
  utilities: UtilityProximityItem[]
  regimes?: ParcelRegimesInfo
  parcelRingD96?: [number, number][]
  buildingRingsD96?: [number, number][][]
  addressMatchPrecision?: AddressMatchPrecision
}

export interface LookupByCoordsOptions {
  address?: string | null
  street?: string | null
  housenumber?: string | null
  postalCode?: string | null
  isHouseAddress?: boolean
}

export interface UnconfirmedHouseLookupResult {
  unconfirmedHouseMatch: true
  addressMatchPrecision: "approximate_area"
  lon: number
  lat: number
}

export type CoordsLookupResult =
  | ParcelLookupResult
  | UnconfirmedHouseLookupResult

export function isUnconfirmedHouseLookup(
  value: CoordsLookupResult | null | undefined
): value is UnconfirmedHouseLookupResult {
  return Boolean(
    value &&
    "unconfirmedHouseMatch" in value &&
    value.unconfirmedHouseMatch === true
  )
}

const GURS_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs"
const GURS_RPE_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-rpe/wfs"
const MNVP_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs"
const GERK_REST_URL =
  "https://geohub.gov.si/ags/rest/services/TEMELJNE_VSEBINE/GH_MKGP_GERK_RABA/MapServer/1550/query"
const ZKGJI_WFS_URL = "https://ipi.eprostor.gov.si/wfs-si-gurs-kgi/wfs"
const EVRD_REST_URL =
  "https://geohub.gov.si/ags/rest/services/MK/eVRD_prenos/MapServer/0/query"
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_MEMORY_CACHE_ENTRIES = 500
const lookupCache = new Map<
  string,
  { expiresAt: number; data: ParcelLookupResult }
>()
const municipalityByKoCache = new Map<number, string>()

function normSlKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll("č", "c")
    .replaceAll("š", "s")
    .replaceAll("ž", "z")
    .replaceAll(/\s+/g, " ")
}

const CITY_MUNICIPALITY_NAMES = new Set([
  "ljubljana",
  "maribor",
  "celje",
  "kranj",
  "koper",
  "koper - capodistria",
  "novo mesto",
  "velenje",
  "nova gorica",
  "krsko",
  "ptuj",
  "murska sobota",
  "slovenj gradec",
])

export const ENRICHMENT_CACHE_SCHEMA_VERSION = 4

export function isValidEnrichmentCachePayload(
  payload: ParcelLookupResult | null | undefined
): payload is ParcelLookupResult {
  if (!payload) return false
  const withVer = payload as ParcelLookupResult & {
    cacheSchemaVersion?: number
  }
  if (withVer.cacheSchemaVersion !== ENRICHMENT_CACHE_SCHEMA_VERSION) {
    return false
  }
  const muni = payload.parcel.municipality?.trim() ?? ""
  if (!muni || normSlKey(muni) === normSlKey(payload.parcel.koName ?? "")) {
    return false
  }
  if (/^občina\s+občina/i.test(muni)) {
    return false
  }
  const stripped = muni.replace(/^((mestna\s+)?občina\s+)+/i, "").trim()
  if (
    CITY_MUNICIPALITY_NAMES.has(normSlKey(stripped)) &&
    !/^mestna\s+občina\s+/i.test(muni)
  ) {
    return false
  }

  return true
}

const ZKGJI_OPERATOR_CODE_LABELS: Record<string, string> = {
  "TD ZKGJI": "Telekomunikacijsko omrežje",
  "VD ZKGJI": "Javni vodovod",
  "KN ZKGJI": "Javna kanalizacija",
  "KD ZKGJI": "Javna kanalizacija",
  "EL ZKGJI": "Elektrodistribucijsko omrežje",
  "PL ZKGJI": "Plinovodno omrežje",
  "CD ZKGJI": "Javna cesta",
  "JC ZKGJI": "Javna cesta",
  "TV ZKGJI": "Vročevodno omrežje",
  ZKGJI: "Evidenca GURS ZKGJI",
}

export function formatUtilityOperatorLabel(
  operator: string | null | undefined
): string | null {
  const trimmed = operator?.trim()
  if (!trimmed) return null
  const upper = trimmed.toUpperCase()
  if (Object.hasOwn(ZKGJI_OPERATOR_CODE_LABELS, upper)) {
    return ZKGJI_OPERATOR_CODE_LABELS[upper]!
  }
  if (/^[A-Z]{1,4}\s+ZKGJI$/i.test(trimmed)) {
    return "Javni upravljavec (ZKGJI)"
  }
  // Mask colon-delimited operator IDs (e.g. T2:24352 -> T-2)
  if (/^T-?2(?::\d+)?$/i.test(trimmed)) {
    return "T-2"
  }
  if (/^TELEKOM(?:\s+SLOVENIJE)?(?::\d+)?$/i.test(trimmed)) {
    return "Telekom Slovenije"
  }
  const colonMatch = /^([A-Za-z0-9čšžČŠŽ._\s-]+):\d{2,}$/.exec(trimmed)
  if (colonMatch?.[1]) {
    const cleanName = colonMatch[1].trim()
    if (/^[A-Z]{2,6}[-_]?\d*$/i.test(cleanName)) {
      return "Javni upravljavec"
    }

    return cleanName
  }
  // Hide raw internal ZKGJI / GURS entity codes (e.g. KING..., GJI-12345, 7900, 1509)
  if (
    /^KING[A-Z0-9_-]*$/i.test(trimmed) ||
    /^[A-Z]{2,6}[-_]?\d{3,}$/i.test(trimmed) ||
    /^\d{3,}$/.test(trimmed)
  ) {
    return "Javni upravljavec"
  }

  return trimmed
}

export async function resolveAdministrativeMunicipality(opts: {
  koId: number
  koName: string
  centroidD96: [number, number]
  currentMunicipality?: string | null
}): Promise<string> {
  const cur = opts.currentMunicipality?.trim() ?? ""
  const curWithoutPrefix = cur.replace(/^(mestna\s+)?občina\s+/i, "").trim()
  const koNorm = normSlKey(opts.koName)
  if (
    cur &&
    cur !== "Slovenija" &&
    cur.toLowerCase() !== "ni podatka" &&
    normSlKey(cur) !== koNorm &&
    normSlKey(curWithoutPrefix) !== koNorm
  ) {
    return formatMunicipalityDisplay(cur)
  }

  const memHit = municipalityByKoCache.get(opts.koId)
  if (memHit) return memHit

  const [cx, cy] = opts.centroidD96
  const pool = getGeoPool()
  if (pool) {
    try {
      const eupRes = await pool.query<{
        municipality_name: string
        is_city_municipality: boolean
      }>(
        `SELECT municipality_name, is_city_municipality
         FROM cadastre.opn_eup_zones
         WHERE ST_Intersects(geom, ST_SetSRID(ST_Point($1, $2), 3794))
         LIMIT 1`,
        [cx, cy]
      )
      const eupRow = eupRes.rows[0]
      if (eupRow?.municipality_name) {
        const formatted =
          eupRow.is_city_municipality &&
          !/^(mestna\s+)?občina\s+/i.test(eupRow.municipality_name)
            ? `Mestna občina ${eupRow.municipality_name.trim()}`
            : eupRow.municipality_name.trim()
        municipalityByKoCache.set(opts.koId, formatted)

        return formatted
      }
    } catch {
      // cadastre.opn_eup_zones may not cover this municipality
    }

    try {
      const rpeRes = await pool.query<{ ob_uime: string }>(
        `SELECT ob_uime
         FROM gurs_rpe.obcine
         WHERE ST_Intersects(geom, ST_SetSRID(ST_Point($1, $2), 3794))
         LIMIT 1`,
        [cx, cy]
      )
      const obName = rpeRes.rows[0]?.ob_uime?.trim()
      if (obName) {
        const formatted = formatMunicipalityDisplay(obName)
        municipalityByKoCache.set(opts.koId, formatted)

        return formatted
      }
    } catch {
      // gurs_rpe.obcine may not exist in all environments
    }
  }

  try {
    const bbox = `${String(Math.round(cx - 5))},${String(Math.round(cy - 5))},${String(Math.round(cx + 5))},${String(Math.round(cy + 5))},EPSG:3794`
    const url =
      `${GURS_RPE_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.RPE:OBCINE&bbox=${encodeURIComponent(bbox)}` +
      `&srsName=EPSG:3794&count=3&outputFormat=application/json`
    const rows = await fetchWfsJson<{
      properties?: {
        OB_UIME?: string | null
        NAZIV?: string | null
        OBCINA_NAZIV?: string | null
      }
    }>(url, 3500)
    const props = rows[0]?.properties
    const wfsMuni =
      props?.OB_UIME?.trim() ||
      props?.NAZIV?.trim() ||
      props?.OBCINA_NAZIV?.trim() ||
      ""
    if (wfsMuni) {
      const formatted = formatMunicipalityDisplay(wfsMuni)
      municipalityByKoCache.set(opts.koId, formatted)

      return formatted
    }
  } catch {
    // Non-fatal fallback
  }

  return cur || opts.koName || "Slovenija"
}

function setBoundedCache<T>(
  cacheMap: Map<string, T>,
  key: string,
  value: T,
  maxEntries = MAX_MEMORY_CACHE_ENTRIES
): void {
  if (cacheMap.has(key)) {
    cacheMap.delete(key)
  }
  cacheMap.set(key, value)
  if (cacheMap.size > maxEntries) {
    const oldestKey = cacheMap.keys().next().value
    if (oldestKey !== undefined) {
      cacheMap.delete(oldestKey)
    }
  }
}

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
    ST_STAVBE?: GeoFeatureId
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
    ST_STAVBE?: GeoFeatureId | null
    KO_ID?: number | null
    POVRSINA?: number | null
  }
}

interface RawGpAggFeature {
  properties?: {
    EID_STAVBA?: string | null
    KO_ID?: number | null
    PARCELE_INFO?: string | null
  }
}

interface RawUrejeneMejeFeature {
  properties?: {
    UPRAVNI_STATUSI_NAZIV_SL?: string | null
  }
  geometry?: RawWfsGeom | null
}

interface RawDejanskaRabaFeature {
  properties?: {
    DEJANSKE_RABE_SIFRA?: GeoFeatureId | null
    DEJANSKE_RABE_NAZIV?: string | null
    DELEZ?: number | null
  }
}

interface RawNamenskaRabaFeature {
  properties?: {
    VRSTA_NAMENSKE_RABE_SIFRA?: GeoFeatureId | null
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

interface RawGerkFeature {
  properties?: {
    Z_AVG?: number | null
    NAGIB_AVG?: number | null
    EXP_AVG?: GeoFeatureId | null
  }
}

type ZkgjiStatusValue = boolean | string | number | null

interface RawZkgjiFeature {
  properties?: {
    GJI_TEMATIKE_NAZIV_SL?: string | null
    GJI_TEMATIKE_SIFRA?: string | number | null
    GJI_VRSTE_NAZIV_SL?: string | null
    GJI_PODVRSTE_NAZIV_SL?: string | null
    NAZIV_GJI?: string | null
    ID_UPRAVLJAVCA?: string | null
    GJI_OPUSCENOSTI_SIFRA?: number | null
    GJI_OPUSCENOSTI_NAZIV_SL?: string | null
    VRSTA_OMREZJA?: string | null
    OMREZJE?: string | null
    UPRAVLJAVEC?: string | null
    OPUSCENOST?: ZkgjiStatusValue
    STATUS?: string | null
  }
  geometry?: null | {
    type?: string
    coordinates?: unknown
  }
}

interface RawNrpOpnFeature {
  properties?: {
    NRP_OZN?: string | null
    NRP_OZNAKA?: string | null
    NRP_DOZN?: string | null
    PODROBNA_NRP?: string | null
    VRSTA_NRP?: string | null
    NAMENSKA_RABA?: string | null
    NRP_OPIS?: string | null
    EUP_OZN?: string | null
  }
  geometry?: RawWfsGeom | null
}

interface RawOmejitveFeature {
  properties?: {
    EID_OMEJITEV?: string | null
    OPIS?: string | null
    VIR_OMEJITVE?: string | null
  }
  geometry?: RawWfsGeom | null
}

interface RawPosebniRezimiFeature {
  properties?: {
    POSEBNI_REZIM_ID?: GeoFeatureId | null
    VODOVARSTVENO_OBMOCJE_ID?: GeoFeatureId | null
    GOZDNI_REZERVAT_ID?: GeoFeatureId | null
    VAROVALNI_GOZD_ID?: GeoFeatureId | null
  }
  geometry?: RawWfsGeom | null
}

export function classifyNrpTone(
  code?: string | null,
  label?: string | null
): "residential" | "agri" | "forest" | "road" {
  const c = (code ?? "").trim().toUpperCase()
  const l = (label ?? "").trim().toLowerCase()
  if (c.startsWith("K") || l.includes("kmetij")) return "agri"
  if (c.startsWith("G") || l.includes("gozd")) return "forest"
  if (
    c.startsWith("P") ||
    c.startsWith("C") ||
    l.includes("promet") ||
    l.includes("cest")
  ) {
    return "road"
  }

  return "residential"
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
  id?: GeoFeatureId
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
  const lower = (raw ?? "").toLowerCase().trim()
  if (!lower) return "UNKNOWN"
  if (lower.includes("delno")) return "DELNO_UREJENA"
  if (lower.includes("neurejena") || lower.includes("ni urejena")) {
    return "NEUREJENA"
  }
  if (lower === "urejena" || /\burejena\b/.test(lower)) return "UREJENA"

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
  if (!p?.KO_ID || !p.ST_PARCELE || !p.EID) return null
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
  const eid = String(p.EID).trim()
  if (!eid) return null
  const snapshotDate = PROVENANCE_MISSING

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

async function fetchWfsJson<T>(url: string, timeoutMs = 4000): Promise<T[]> {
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

function parseRawBuilding(
  feat: RawWfsBuildingFeature,
  geomD96: [number, number][]
): BuildingSummaryItem {
  const p = feat.properties!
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
  const geomFootprint = ringAreaM2(geomD96)
  const areaM2 =
    geomFootprint > 0
      ? geomFootprint
      : typeof p.BRUTO_TLORISNA_POVRSINA === "number"
        ? Math.round(p.BRUTO_TLORISNA_POVRSINA)
        : null

  return { stavbaEid, stStavbe, yearBuilt, floors, typeLabel, areaM2 }
}

async function fetchDeliStavbCounts(
  stavbaEids: string[]
): Promise<Map<string, number> | null> {
  const uniqueEids = [...new Set(stavbaEids.filter(Boolean))].slice(0, 12)
  if (uniqueEids.length === 0) return new Map()

  const eidList = uniqueEids
    .map((id) => `'${id.replaceAll("'", "''")}'`)
    .join(",")
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:DELI_STAVB&CQL_FILTER=${encodeURIComponent(`EID_STAVBA IN (${eidList})`)}` +
    `&count=250&outputFormat=application/json`

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      features?: { properties?: { EID_STAVBA?: GeoFeatureId | null } }[]
    }
    const counts = new Map<string, number>()
    for (const eid of uniqueEids) {
      counts.set(eid, 0)
    }
    for (const feat of data.features ?? []) {
      const eid = feat.properties?.EID_STAVBA
      if (eid !== undefined && eid !== null) {
        const key = String(eid)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }

    return counts
  } catch {
    return null
  }
}

async function fetchBuildingsAround(
  centroidD96: [number, number],
  parcelRingD96: [number, number][],
  queryPointD96?: [number, number],
  parcelEid?: string
): Promise<{
  buildings: BuildingSummaryItem[]
  buildingGeometries: GeoJsonPolygonFeature[]
  buildingRingsD96: [number, number][][]
}> {
  const [cx, cy] = centroidD96
  const bbox = `${String(cx - 80)},${String(cy - 80)},${String(cx + 80)},${String(cy + 80)},EPSG:3794`
  const bboxUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:STAVBE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=25&outputFormat=application/json`

  let linkedFeatures: RawWfsBuildingFeature[] = []
  if (parcelEid) {
    const spUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:STAVBE_PARCELE&CQL_FILTER=${encodeURIComponent(`EID_PARCELA='${parcelEid.replaceAll("'", "''")}'`)}` +
      `&count=20&outputFormat=application/json`
    const spRows = await fetchWfsJson<RawStavbeParcelFeature>(spUrl, 3500)
    const linkedStavbaEids = [
      ...new Set(
        spRows
          .map((r) => r.properties?.EID_STAVBA)
          .filter((v): v is string => Boolean(v))
          .map(String)
      ),
    ].slice(0, 12)
    if (linkedStavbaEids.length > 0) {
      const eidList = linkedStavbaEids
        .map((id) => `'${id.replaceAll("'", "''")}'`)
        .join(",")
      const directUrl =
        `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.KN:STAVBE&CQL_FILTER=${encodeURIComponent(`EID IN (${eidList})`)}` +
        `&srsName=EPSG:3794&count=20&outputFormat=application/json`
      linkedFeatures = await fetchWfsJson<RawWfsBuildingFeature>(
        directUrl,
        4000
      )
    }
  }

  const bboxBuildings = await fetchWfsJson<RawWfsBuildingFeature>(bboxUrl)
  const seenBuildingEids = new Set<string>()
  const rawBuildings: RawWfsBuildingFeature[] = []
  for (const feat of [...linkedFeatures, ...bboxBuildings]) {
    const eid = feat.properties?.EID ? String(feat.properties.EID) : null
    if (eid) {
      if (seenBuildingEids.has(eid)) continue
      seenBuildingEids.add(eid)
    }
    rawBuildings.push(feat)
  }

  const linkedEidSet = new Set(
    linkedFeatures
      .map((f) => (f.properties?.EID ? String(f.properties.EID) : null))
      .filter((v): v is string => Boolean(v))
  )

  const insideMatches: {
    item: BuildingSummaryItem
    geomD96: [number, number][]
  }[] = []
  const nearMatches: {
    item: BuildingSummaryItem
    geomD96: [number, number][]
  }[] = []

  for (const feat of rawBuildings) {
    const p = feat.properties
    if (!p) continue
    const geomD96 =
      extractOuterRingD96(p.TEREN_GEOM) ??
      extractOuterRingD96(p.TLORIS_GEOM) ??
      extractOuterRingD96(p.OBRIS_GEOM)
    if (!geomD96) continue

    const bCentroid =
      typeof p.E_CEN === "number" && typeof p.N_CEN === "number"
        ? ([p.E_CEN, p.N_CEN] as [number, number])
        : ringCentroid(geomD96)

    const isLinkedViaSp = Boolean(p.EID && linkedEidSet.has(String(p.EID)))
    const insideParcel =
      isLinkedViaSp ||
      pointInRing(bCentroid[0], bCentroid[1], parcelRingD96) ||
      geomD96.some(([vx, vy]) => pointInRing(vx, vy, parcelRingD96))

    if (insideParcel) {
      insideMatches.push({ item: parseRawBuilding(feat, geomD96), geomD96 })
    } else if (
      queryPointD96 &&
      Math.hypot(
        bCentroid[0] - queryPointD96[0],
        bCentroid[1] - queryPointD96[1]
      ) <= 6
    ) {
      nearMatches.push({ item: parseRawBuilding(feat, geomD96), geomD96 })
    }
  }

  const chosen = insideMatches.length > 0 ? insideMatches : nearMatches
  const stavbaEids = chosen
    .map((c) => c.item.stavbaEid)
    .filter((id): id is string => Boolean(id))
  const partsMap = await fetchDeliStavbCounts(stavbaEids)

  const buildings = chosen.map((c) => ({
    ...c.item,
    partsCount:
      partsMap && c.item.stavbaEid
        ? (partsMap.get(c.item.stavbaEid) ?? 0)
        : null,
  }))
  const buildingRingsD96 = chosen.map((c) => c.geomD96)
  const buildingGeometries = chosen.map((c, idx) => {
    const b = buildings[idx] ?? c.item

    return ringD96ToGeoJsonPolygon(c.geomD96, {
      kind: "STAVBE",
      st_stavbe: b.stStavbe,
      year_built: b.yearBuilt,
      floors: b.floors,
      type_label: b.typeLabel,
      parts_count: b.partsCount ?? null,
    })
  })

  return { buildings, buildingGeometries, buildingRingsD96 }
}

function parseParceleInfoList(raw?: string | null): string[] {
  if (!raw) return []

  return raw
    .split(/[,;]+/)
    .map((part) => part.trim())
    .map((part) => part.replace(/^\d+\s+/, "").trim())
    .filter((part) => /^\d+(?:\/\d+)?$/.test(part))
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
      4500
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
    const gpByStavbaUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:GP_NA_STAVBI_Z_AGG_PARCELAMI&CQL_FILTER=${encodeURIComponent(`EID_STAVBA IN (${eidList})`)}` +
      `&count=15&outputFormat=application/json`

    const [allLinks, gpLinks] = await Promise.all([
      fetchWfsJson<RawStavbeParcelFeature>(spByStavbaUrl, 4500),
      fetchWfsJson<RawGpAggFeature>(gpByStavbaUrl, 4500),
    ])

    const otherParcelEids = new Set<string>()
    for (const link of allLinks) {
      const pEid = link.properties?.EID_PARCELA
      if (pEid && String(pEid) !== primary.summary.eid) {
        otherParcelEids.add(String(pEid))
      }
    }

    const gpExtraNumbers = new Set<string>()
    for (const gp of gpLinks) {
      for (const st of parseParceleInfoList(gp.properties?.PARCELE_INFO)) {
        if (st !== primary.summary.parcelNumber) {
          gpExtraNumbers.add(st)
        }
      }
    }

    const fetchPromises: Promise<RawWfsParcelFeature[]>[] = []
    if (otherParcelEids.size > 0) {
      const pEidList = [...otherParcelEids]
        .slice(0, 10)
        .map((id) => `'${id.replaceAll("'", "''")}'`)
        .join(",")
      const parcelsUrl =
        `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.KN:PARCELE&CQL_FILTER=${encodeURIComponent(`EID IN (${pEidList})`)}` +
        `&srsName=EPSG:3794&count=10&outputFormat=application/json`
      fetchPromises.push(fetchWfsJson<RawWfsParcelFeature>(parcelsUrl, 4500))
    }
    if (gpExtraNumbers.size > 0) {
      const stList = [...gpExtraNumbers]
        .slice(0, 8)
        .map((s) => `'${s.replaceAll("'", "''")}'`)
        .join(",")
      const gpParcelsUrl =
        `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.KN:PARCELE&CQL_FILTER=${encodeURIComponent(`KO_ID=${String(primary.summary.koId)} AND ST_PARCELE IN (${stList})`)}` +
        `&srsName=EPSG:3794&count=8&outputFormat=application/json`
      fetchPromises.push(fetchWfsJson<RawWfsParcelFeature>(gpParcelsUrl, 4500))
    }

    const fetchedBatches = await Promise.all(fetchPromises)
    const linked: LinkedParcelItem[] = [baseLinked]
    const seenEids = new Set<string>([primary.summary.eid])

    for (const rawOthers of fetchedBatches) {
      for (const feat of rawOthers) {
        const parsed = parseParcelFeature(feat)
        if (parsed && !seenEids.has(parsed.summary.eid)) {
          seenEids.add(parsed.summary.eid)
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
      }
    }

    return linked
  } catch {
    return [baseLinked]
  }
}

function ringsRoughlyOverlap(
  a: [number, number][],
  b: [number, number][]
): boolean {
  if (a.length < 3 || b.length < 3) return false
  const bCentroid = ringCentroid(b)
  const aCentroid = ringCentroid(a)
  if (
    pointInRing(bCentroid[0], bCentroid[1], a) ||
    pointInRing(aCentroid[0], aCentroid[1], b)
  ) {
    return true
  }
  if (
    b.some(([x, y]) => pointInRing(x, y, a)) ||
    a.some(([x, y]) => pointInRing(x, y, b))
  ) {
    return true
  }

  return false
}

async function fetchBoundaryStatusFallback(
  centroidD96: [number, number],
  parcelRingD96: [number, number][]
): Promise<ParcelSummaryV1["boundaryStatus"]> {
  const [cx, cy] = centroidD96
  const bbox = `${String(cx - 25)},${String(cy - 25)},${String(cx + 25)},${String(cy + 25)},EPSG:3794`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:UREJENE_MEJE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=10&outputFormat=application/json`
  const rows = await fetchWfsJson<RawUrejeneMejeFeature>(url, 3500)
  for (const row of rows) {
    const parsed = toBoundaryStatus(row.properties?.UPRAVNI_STATUSI_NAZIV_SL)
    if (parsed === "UNKNOWN") continue
    const ring = extractOuterRingD96(row.geometry)
    if (ring) {
      if (ringsRoughlyOverlap(ring, parcelRingD96)) {
        return parsed
      }
    } else if (rows.length === 1) {
      return parsed
    }
  }

  return "UNKNOWN"
}

function formatAspectLabel(
  raw: GeoFeatureId | null | undefined
): string | null {
  if (raw === undefined || raw === null) return null
  const num = Number(raw)
  if (!Number.isFinite(num)) return String(raw)
  const deg = ((Math.round(num) % 360) + 360) % 360
  const dirs = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"]
  const dir = dirs[Math.round(deg / 45) % 8] ?? "S"

  return `${String(deg)}° (${dir})`
}

export async function fetchTerrainFromGerk(
  centroidD96: [number, number]
): Promise<TerrainInfo> {
  const [cx, cy] = centroidD96
  const envelope = `${String(cx - 60)},${String(cy - 60)},${String(cx + 60)},${String(cy + 60)}`
  const url =
    `${GERK_REST_URL}?geometry=${encodeURIComponent(envelope)}` +
    `&geometryType=esriGeometryEnvelope&inSR=3794&spatialRel=esriSpatialRelIntersects` +
    `&outFields=Z_AVG,NAGIB_AVG,EXP_AVG&returnGeometry=false&resultRecordCount=3&f=json`
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return { elevM: null, slopeDeg: null, aspect: null }
    const json = (await res.json()) as {
      features?: { attributes?: RawGerkFeature["properties"] }[]
    }
    const first = json.features?.[0]?.attributes
    if (!first) return { elevM: null, slopeDeg: null, aspect: null }

    const elevM =
      typeof first.Z_AVG === "number" && Number.isFinite(first.Z_AVG)
        ? Math.round(first.Z_AVG)
        : null
    const slopeDeg =
      typeof first.NAGIB_AVG === "number" && Number.isFinite(first.NAGIB_AVG)
        ? Math.round(first.NAGIB_AVG * 10) / 10
        : null

    return { elevM, slopeDeg, aspect: formatAspectLabel(first.EXP_AVG) }
  } catch {
    return { elevM: null, slopeDeg: null, aspect: null }
  }
}

const ZKGJI_TOPIC_CODE_LABELS: Record<string, string> = {
  "1": "Vodovod",
  "2": "Kanalizacija",
  "3": "Elektrika",
  "4": "Plinovod",
  "5": "Vročevod",
  "6": "Telekomunikacije",
  "7": "Javna cesta",
  "8": "Železnica",
  "9": "Naftovod",
  "10": "Javna razsvetljava",
  "11": "Ravnanje z odpadki",
  "12": "Vodna infrastruktura",
}

function normalizeZkgjiLabel(raw: string): string {
  const trimmed = raw.trim().replaceAll(/\s+/g, " ")
  if (!trimmed) return "Komunalni vod"
  const first = trimmed.charAt(0).toLocaleUpperCase("sl-SI")

  return `${first}${trimmed.slice(1)}`
}

export function mapZkgjiKind(
  raw?: string | null,
  fallback?: string | number | null
): string {
  const candidates = [raw, fallback != null ? String(fallback) : null]
    .map((v) => v?.trim() ?? "")
    .filter(Boolean)

  for (const candidate of candidates) {
    const codeLabel = ZKGJI_TOPIC_CODE_LABELS[candidate]
    if (codeLabel) return codeLabel

    const lower = candidate.toLowerCase()
    if (lower.includes("vodovod") || lower.includes("pitn")) return "Vodovod"
    if (lower.includes("kanal") || lower.includes("odpadn")) {
      return "Kanalizacija"
    }
    if (
      lower.includes("elektronsk") ||
      lower.includes("telekom") ||
      lower.includes("komunikac")
    ) {
      return "Telekomunikacije"
    }
    if (lower.includes("razsvetljav")) return "Javna razsvetljava"
    if (lower.includes("elektr")) return "Elektrika"
    if (lower.includes("plin")) return "Plinovod"
    if (
      lower.includes("toplo") ||
      lower.includes("vročevod") ||
      lower.includes("vrocevod") ||
      lower.includes("daljinsk")
    ) {
      return "Vročevod"
    }
    if (lower.includes("naft") || lower.includes("ogljikovod")) {
      return "Naftovod"
    }
    if (lower.includes("železn") || lower.includes("zelezn")) {
      return "Železnica"
    }
    if (lower.includes("odpadk")) return "Ravnanje z odpadki"
    if (lower.includes("cest") || lower.includes("promet")) {
      return "Javna cesta"
    }
    if (lower.includes("parkir")) return "Parkirišče"
    if (lower.includes("letal")) return "Letališče"
    if (lower.includes("vodn")) return "Vodna infrastruktura"
    if (lower.includes("kolesar")) return "Kolesarska pot"
  }

  const descriptive = candidates.find(
    (c) => !/^\d+$/.test(c) && /[a-zA-ZčšžČŠŽ]{3,}/.test(c)
  )
  if (descriptive) {
    return normalizeZkgjiLabel(descriptive)
  }

  return "Komunalni vod"
}

function isActiveZkgjiFeature(
  p?: RawZkgjiFeature["properties"]
): p is NonNullable<RawZkgjiFeature["properties"]> {
  if (!p) return false
  if (
    p.GJI_OPUSCENOSTI_SIFRA !== undefined &&
    p.GJI_OPUSCENOSTI_SIFRA !== null &&
    p.GJI_OPUSCENOSTI_SIFRA !== 1
  ) {
    return false
  }
  const opLabel = (p.GJI_OPUSCENOSTI_NAZIV_SL ?? "").toLowerCase()
  if (opLabel.includes("opuščen") && !opLabel.includes("neopuščen")) {
    return false
  }

  return !(
    p.OPUSCENOST === true ||
    p.OPUSCENOST === "true" ||
    p.OPUSCENOST === 1 ||
    (p.STATUS ?? "").toLowerCase().includes("opušč")
  )
}

function minDistToCoords(
  coords: unknown,
  cx: number,
  cy: number
): number | null {
  if (!Array.isArray(coords) || coords.length === 0) return null
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    return Math.hypot(coords[0] - cx, coords[1] - cy)
  }
  let best: number | null = null
  for (const child of coords) {
    const d = minDistToCoords(child, cx, cy)
    if (d !== null && (best === null || d < best)) {
      best = d
    }
  }

  return best
}

async function fetchUtilitiesFromZkgji(
  centroidD96: [number, number]
): Promise<UtilityProximityItem[]> {
  const [cx, cy] = centroidD96
  const bbox = `${String(cx - 120)},${String(cy - 120)},${String(cx + 120)},${String(cy + 120)},EPSG:3794`
  const url =
    `${ZKGJI_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KGI:LINIJE` +
    `&bbox=${encodeURIComponent(bbox)}&srsName=EPSG:3794&count=250&outputFormat=application/json`

  const rows = await fetchWfsJson<RawZkgjiFeature>(url, 4000)
  const bestByKind = new Map<string, UtilityProximityItem>()

  for (const feat of rows) {
    const p = feat.properties
    if (!isActiveZkgjiFeature(p)) continue
    const rawDist = minDistToCoords(feat.geometry?.coordinates, cx, cy)
    const dist = rawDist !== null ? Math.round(rawDist) : null
    const kind = mapZkgjiKind(
      p.GJI_PODVRSTE_NAZIV_SL ??
        p.GJI_VRSTE_NAZIV_SL ??
        p.GJI_TEMATIKE_NAZIV_SL ??
        p.NAZIV_GJI ??
        p.VRSTA_OMREZJA ??
        p.OMREZJE,
      p.GJI_TEMATIKE_SIFRA
    )
    const prev = bestByKind.get(kind)
    if (
      !prev ||
      (dist !== null &&
        (prev.nearestDistanceM === null || dist < prev.nearestDistanceM))
    ) {
      bestByKind.set(kind, {
        kind,
        nearestDistanceM: dist,
        operator: formatUtilityOperatorLabel(
          p.ID_UPRAVLJAVCA ?? p.UPRAVLJAVEC ?? null
        ),
        opuscenost: false,
      })
    }
  }

  const out: UtilityProximityItem[] = []
  for (const item of bestByKind.values()) {
    out.push(item)
  }

  return out.sort(
    (a, b) => (a.nearestDistanceM ?? 9999) - (b.nearestDistanceM ?? 9999)
  )
}

async function fetchEvrdFeatures(evrdUrl: string): Promise<null | {
  features?: {
    attributes?: {
      EID?: string | null
      ZVRST?: string | null
      VARSTVENI_REZIM?: string | null
    }
  }[]
}> {
  try {
    const r = await fetch(evrdUrl, {
      signal: AbortSignal.timeout(3500),
      headers: { Accept: "application/json" },
    })
    if (!r.ok) return null

    return (await r.json()) as {
      features?: {
        attributes?: {
          EID?: string | null
          ZVRST?: string | null
          VARSTVENI_REZIM?: string | null
        }
      }[]
    }
  } catch {
    return null
  }
}

async function fetchParcelRegimes(
  centroidD96: [number, number],
  parcelRingD96: [number, number][],
  nrpSplit: ParcelSummaryV1["nrpSplit"],
  dejanskaRaba: DejanskaRabaItem[]
): Promise<ParcelRegimesInfo> {
  const xs = parcelRingD96.map(([x]) => x)
  const ys = parcelRingD96.map(([, y]) => y)
  const minX = xs.length > 0 ? Math.min(...xs) : centroidD96[0] - 10
  const maxX = xs.length > 0 ? Math.max(...xs) : centroidD96[0] + 10
  const minY = ys.length > 0 ? Math.min(...ys) : centroidD96[1] - 10
  const maxY = ys.length > 0 ? Math.max(...ys) : centroidD96[1] + 10
  const bbox = `${String(minX)},${String(minY)},${String(maxX)},${String(maxY)},EPSG:3794`

  const omUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:OMEJITVE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=20&outputFormat=application/json`
  const rezUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:POSEBNI_REZIMI&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=20&outputFormat=application/json`
  const evrdUrl =
    `${EVRD_REST_URL}?where=1%3D1` +
    `&geometry=${encodeURIComponent(`${String(minX)},${String(minY)},${String(maxX)},${String(maxY)}`)}` +
    `&geometryType=esriGeometryEnvelope&inSR=3794&spatialRel=esriSpatialRelIntersects` +
    `&outFields=EID,ZVRST,VARSTVENI_REZIM&returnGeometry=false&f=json&resultRecordCount=15`

  const [omRows, rezRows, evrdRes] = await Promise.all([
    fetchWfsJson<RawOmejitveFeature>(omUrl, 3500),
    fetchWfsJson<RawPosebniRezimiFeature>(rezUrl, 3500),
    fetchEvrdFeatures(evrdUrl),
  ])

  const evrdSet = new Set<string>()
  for (const feat of evrdRes?.features ?? []) {
    const zvrst = feat.attributes?.ZVRST?.trim()
    const rezim = feat.attributes?.VARSTVENI_REZIM?.trim()
    const label = [zvrst, rezim].filter(Boolean).join(" — ")
    if (label) evrdSet.add(label)
  }

  let waterProtectionVvo: string | null = null
  let zgsForestZone: string | null = null
  for (const row of rezRows) {
    const ring = extractOuterRingD96(row.geometry)
    if (ring && !ringsRoughlyOverlap(ring, parcelRingD96)) continue
    const p = row.properties
    if (p?.VODOVARSTVENO_OBMOCJE_ID && !waterProtectionVvo) {
      waterProtectionVvo = `VVO ${String(p.VODOVARSTVENO_OBMOCJE_ID)}`
    }
    if (p?.GOZDNI_REZERVAT_ID && !zgsForestZone) {
      zgsForestZone = `Gozdni rezervat ${String(p.GOZDNI_REZERVAT_ID)}`
    } else if (p?.VAROVALNI_GOZD_ID && !zgsForestZone) {
      zgsForestZone = `Varovalni gozd ${String(p.VAROVALNI_GOZD_ID)}`
    }
  }

  let roadCorridor: string | null = null
  let floodHazard: string | null = null
  let natura2000 = false
  for (const row of omRows) {
    const ring = extractOuterRingD96(row.geometry)
    if (ring && !ringsRoughlyOverlap(ring, parcelRingD96)) continue
    const opis = (row.properties?.OPIS ?? "").trim()
    if (!opis) continue
    const low = opis.toLowerCase()
    if (
      (low.includes("cest") || low.includes("varovalni pas")) &&
      !roadCorridor
    ) {
      roadCorridor = opis.slice(0, 120)
    }
    if (low.includes("poplav") && !floodHazard) {
      floodHazard = opis.slice(0, 120)
    }
    if (low.includes("natura")) {
      natura2000 = true
    }
    if (
      (low.includes("vodovarstven") || low.includes("vvo")) &&
      !waterProtectionVvo
    ) {
      waterProtectionVvo = opis.slice(0, 120)
    }
    if (
      (low.includes("kulturn") ||
        low.includes("dediščin") ||
        low.includes("spomenik")) &&
      evrdSet.size === 0
    ) {
      evrdSet.add(opis.slice(0, 120))
    }
  }

  if (!zgsForestZone) {
    const hasForestNrp = nrpSplit.some(
      (n) =>
        n.code.toUpperCase().startsWith("G") ||
        n.label.toLowerCase().includes("gozd")
    )
    const hasForestDr = dejanskaRaba.some((d) =>
      d.label.toLowerCase().includes("gozd")
    )
    if (hasForestNrp || hasForestDr) {
      zgsForestZone = hasForestNrp
        ? "Gozdno zemljišče (NRP G)"
        : "Gozd (dejanska raba)"
    }
  }

  let mkgpAgriClass: "K1" | "K2" | null = null
  for (const n of nrpSplit) {
    const c = n.code.trim().toUpperCase()
    if (c.startsWith("K1")) {
      mkgpAgriClass = "K1"
      break
    }
    if (c.startsWith("K2")) {
      mkgpAgriClass = "K2"
    }
  }

  return {
    evrdHeritage: [...evrdSet].slice(0, 6),
    roadCorridor,
    waterProtectionVvo,
    zgsForestZone,
    mkgpAgriClass,
    natura2000,
    floodHazard,
  }
}

async function fetchParcelOpenEnrichment(
  eid: string,
  areaOfficialM2: number,
  centroidD96: [number, number],
  parcelRingD96: [number, number][]
): Promise<{
  dejanskaRaba: DejanskaRabaItem[]
  nrpSplit: ParcelSummaryV1["nrpSplit"]
  bonitete: BonitetaItem[]
  terrain: TerrainInfo
  utilities: UtilityProximityItem[]
  regimes: ParcelRegimesInfo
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

  const [drRaw, nrpRaw, bonRaw, terrain, utilities] = await Promise.all([
    fetchWfsJson<RawDejanskaRabaFeature>(drUrl, 4000),
    fetchWfsJson<RawNamenskaRabaFeature>(nrpUrl, 4000),
    fetchWfsJson<RawBonitetaFeature>(bonUrl, 4000),
    fetchTerrainFromGerk(centroidD96),
    fetchUtilitiesFromZkgji(centroidD96),
  ])

  const drMap = new Map<
    string,
    { code?: string; label: string; rawPct: number }
  >()
  for (const f of drRaw) {
    const label = f.properties?.DEJANSKE_RABE_NAZIV?.trim()
    const pct = Number(f.properties?.DELEZ ?? 0)
    if (!label || pct <= 0) continue
    const code =
      f.properties?.DEJANSKE_RABE_SIFRA !== undefined &&
      f.properties?.DEJANSKE_RABE_SIFRA !== null
        ? String(f.properties.DEJANSKE_RABE_SIFRA)
        : undefined
    const key = `${code ?? ""}::${label}`
    const prev = drMap.get(key)
    if (prev) {
      prev.rawPct += pct
    } else {
      drMap.set(key, { code, label, rawPct: pct })
    }
  }

  const dejanskaRaba: DejanskaRabaItem[] = Array.from(
    drMap.values(),
    (row) => ({
      code: row.code,
      label: row.label,
      pct: Math.round(row.rawPct * 10) / 10,
      areaM2: Math.round((areaOfficialM2 * row.rawPct) / 100),
    })
  ).sort((a, b) => b.pct - a.pct)

  const nrpSplit: ParcelSummaryV1["nrpSplit"] = nrpRaw
    .map((f) => {
      const label = f.properties?.VRSTA_NAMENSKE_RABE_NAZIV_SL?.trim()
      const code = String(f.properties?.VRSTA_NAMENSKE_RABE_SIFRA ?? "NRP")
      const pct = Math.round(Number(f.properties?.DELEZ ?? 0) * 10) / 10
      if (!label || pct <= 0) return null

      return {
        code,
        label,
        pct,
        tone: classifyNrpTone(code, label),
      }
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

  const regimes = await fetchParcelRegimes(
    centroidD96,
    parcelRingD96,
    nrpSplit,
    dejanskaRaba
  )

  return { dejanskaRaba, nrpSplit, bonitete, terrain, utilities, regimes }
}

export function ringD96ToMultiPolygonWkt(ringD96: [number, number][]): string {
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
  const connectable = pool as {
    connect?: () => Promise<{
      query: NonNullable<typeof pool>["query"]
      release: () => void
    }>
  }
  let txClient: null | {
    query: NonNullable<typeof pool>["query"]
    release: () => void
  } = null
  if (typeof connectable.connect === "function") {
    try {
      txClient = await connectable.connect()
    } catch {
      txClient = null
    }
  }
  const client = txClient ?? pool
  try {
    const wkt = ringD96ToMultiPolygonWkt(ringD96)
    const p = result.parcel
    if (txClient) await client.query("BEGIN")
    const staleRes = await client.query<{ eid: string }>(
      `DELETE FROM cadastre.parcels
       WHERE ko_id = $1 AND parcel_number = $2 AND eid <> $3
       RETURNING eid`,
      [p.koId, p.parcelNumber, p.eid]
    )
    if (staleRes.rows.length > 0) {
      try {
        await client.query(
          `INSERT INTO cadastre_meta.parcel_change_log (ko_id, parcel_number, old_eid, new_eid, change_type)
           SELECT $1, $2, unnest($3::text[]), $4, 'eid_replaced'`,
          [
            p.koId,
            p.parcelNumber,
            staleRes.rows.map((r: { eid: string }) => r.eid),
            p.eid,
          ]
        )
      } catch {
        // Non-fatal change log write failure
      }
    }

    await client.query(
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
    if (txClient) await client.query("COMMIT")

    if (result.inscribedRect || result.existingFzPct !== null) {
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
          r?.widthM ?? null,
          r?.heightM ?? null,
          r?.areaM2 ?? null,
          r?.rectFillPct ?? null,
          r?.elongation ?? null,
          r?.orientationDeg ?? null,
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

    await pool.query(
      `INSERT INTO cadastre.parcel_enrichment_cache (parcel_eid, payload, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (parcel_eid) DO UPDATE SET
         payload = EXCLUDED.payload,
         updated_at = now()`,
      [
        p.eid,
        JSON.stringify({
          ...result,
          source: "postgis",
          cacheSchemaVersion: ENRICHMENT_CACHE_SCHEMA_VERSION,
        }),
      ]
    )
  } catch {
    if (txClient) {
      try {
        await client.query("ROLLBACK")
      } catch {
        // Ignore rollback failure
      }
    }
    // Non-fatal write-through cache failure
  } finally {
    if (txClient) txClient.release()
  }
}

async function enrichAndBuildResult(
  matched: ParsedParcelFeature,
  queryPointD96?: [number, number],
  neighborPool: ParsedParcelFeature[] = []
): Promise<ParcelLookupResult> {
  const [buildingData, enrichment, boundaryFallback, resolvedMunicipality] =
    await Promise.all([
      fetchBuildingsAround(
        matched.summary.centroidD96TM,
        matched.ringD96,
        queryPointD96,
        matched.summary.eid
      ),
      fetchParcelOpenEnrichment(
        matched.summary.eid,
        matched.summary.areaOfficialM2,
        matched.summary.centroidD96TM,
        matched.ringD96
      ),
      matched.summary.boundaryStatus === "UNKNOWN"
        ? fetchBoundaryStatusFallback(
            matched.summary.centroidD96TM,
            matched.ringD96
          )
        : Promise.resolve(matched.summary.boundaryStatus),
      resolveAdministrativeMunicipality({
        koId: matched.summary.koId,
        koName: matched.summary.koName,
        centroidD96: matched.summary.centroidD96TM,
        currentMunicipality: matched.summary.municipality,
      }),
    ])

  if (resolvedMunicipality) {
    matched.summary.municipality = resolvedMunicipality
    matched.geo.properties.municipality = resolvedMunicipality
  }

  if (boundaryFallback !== "UNKNOWN") {
    matched.summary.boundaryStatus = boundaryFallback
  }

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
  const existingFzPct = computeAggregateBuildingFzPct(
    totalBuildingFootprintM2,
    linkedParcels.map((item) => item.areaOfficialM2)
  )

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
    terrain: enrichment.terrain,
    utilities: enrichment.utilities,
    regimes: enrichment.regimes,
    parcelRingD96: matched.ringD96,
    buildingRingsD96: buildingData.buildingRingsD96,
  }

  const kostKey = `kost:${String(matched.summary.koId)}:${matched.summary.parcelNumber}`
  setBoundedCache(lookupCache, kostKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: result,
  })
  void persistParcelToPostgis(result, matched.ringD96)

  return result
}

function normalizeAddressToken(raw: string): string {
  return raw
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .trim()
    .toLowerCase()
}

export async function lookupParcelByCoords(
  lon: number,
  lat: number,
  options?: LookupByCoordsOptions
): Promise<CoordsLookupResult | null> {
  const parsedFromAddress = options?.address
    ? parseTrailingHouseNumber(options.address)
    : null
  const streetRaw =
    options?.street?.trim() || parsedFromAddress?.streetPart || null
  const houseRaw =
    options?.housenumber?.trim() || parsedFromAddress?.houseNumber || null
  const parsedLocality = parseAddressLocality(
    parsedFromAddress?.cityPart ?? null
  )
  const postalCode =
    options?.postalCode?.trim() || parsedLocality.postalCode || null
  const localityNorm = parsedLocality.locality
    ? normalizeAddressToken(parsedLocality.locality)
    : null
  const streetNorm = streetRaw ? normalizeAddressToken(streetRaw) : null
  const houseNorm = houseRaw
    ? normalizeAddressToken(houseRaw).replaceAll(/\s+/g, "")
    : null
  const isHouseLookup = Boolean(options?.isHouseAddress || houseNorm)

  const addrCachePart = isHouseLookup
    ? `:house:${streetNorm ?? ""}:${houseNorm ?? ""}:${postalCode ?? ""}`
    : ""
  const key = `coords:${lon.toFixed(5)},${lat.toFixed(5)}${addrCachePart}`
  const cached = lookupCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data
  }

  const [x, y] = wgs84ToD96tm(lon, lat)
  const pool = getGeoPool()

  if (isHouseLookup && streetNorm && houseNorm) {
    if (pool) {
      try {
        const rpeExact = await pool.query<{
          ko_id: number
          parcel_number: string
        }>(
          `SELECT a.ko_id, a.parcel_number
           FROM cadastre.address_search a
           WHERE translate(lower(COALESCE(a.street, '')), 'čšžćđ', 'cszcd') ILIKE '%' || $1 || '%'
             AND lower(replace(COALESCE(a.house_number, ''), ' ', '')) = $2
             AND ($3::text IS NULL OR a.postal_code = $3 OR a.search_normalized ILIKE '%' || $3 || '%')
             AND ($4::text IS NULL OR a.search_normalized ILIKE '%' || $4 || '%')
           ORDER BY
             (a.postal_code = $3) DESC,
             (translate(lower(COALESCE(a.street, '')), 'čšžćđ', 'cszcd') LIKE $1 || '%') DESC,
             ST_Distance(a.centroid, ST_SetSRID(ST_Point($5, $6), 3794)) ASC
           LIMIT 1`,
          [streetNorm, houseNorm, postalCode, localityNorm, x, y]
        )
        const rpeHit = rpeExact.rows[0]
        if (rpeHit) {
          const res = await lookupParcelByKoSt(
            rpeHit.ko_id,
            rpeHit.parcel_number
          )
          if (res) {
            const exactRes: ParcelLookupResult = {
              ...res,
              addressMatchPrecision: "exact_rpe",
            }
            setBoundedCache(lookupCache, key, {
              expiresAt: Date.now() + CACHE_TTL_MS,
              data: exactRes,
            })

            return exactRes
          }
        }
      } catch {
        // Fall through to WFS / spatial snap guard
      }
    }

    try {
      const addressQuery =
        options?.address?.trim() ||
        [streetRaw, houseRaw, postalCode].filter(Boolean).join(" ")
      const wfsAddrHits = await searchGursWfsAddresses(addressQuery, 5)
      const exactWfsHit = wfsAddrHits.find(
        (item) =>
          item.kind === "house" &&
          item.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ===
            houseNorm &&
          (item.stavbaEid || (item.koId !== null && item.stStavbe))
      )
      if (exactWfsHit) {
        const res = await lookupParcelByStavba({
          stavbaEid: exactWfsHit.stavbaEid,
          koId: exactWfsHit.koId,
          stStavbe: exactWfsHit.stStavbe,
        })
        if (res) {
          const exactRes: ParcelLookupResult = {
            ...res,
            addressMatchPrecision: "exact_rpe",
          }
          setBoundedCache(lookupCache, key, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            data: exactRes,
          })

          return exactRes
        }
      }
    } catch {
      // Fall through to coordinate fallback with Building-Parcel Snap Guard
    }
  }

  if (pool) {
    try {
      // 1. Check GURS RPE house-number point within <= 8 m ONLY if it explicitly matches the searched house number
      if (isHouseLookup && streetNorm && houseNorm) {
        const rpeNear = await pool.query<{
          ko_id: number
          parcel_number: string
        }>(
          `SELECT a.ko_id, a.parcel_number
             FROM cadastre.address_search a
             WHERE a.centroid IS NOT NULL
               AND ST_DWithin(a.centroid, ST_SetSRID(ST_Point($1, $2), 3794), 8)
               AND translate(lower(COALESCE(a.street, '')), 'čšžćđ', 'cszcd') ILIKE '%' || $3 || '%'
               AND lower(replace(COALESCE(a.house_number, ''), ' ', '')) = $4
             ORDER BY ST_Distance(a.centroid, ST_SetSRID(ST_Point($1, $2), 3794)) ASC
             LIMIT 1`,
          [x, y, streetNorm, houseNorm]
        )
        const nearRpeHit = rpeNear.rows[0]
        if (nearRpeHit) {
          const res = await lookupParcelByKoSt(
            nearRpeHit.ko_id,
            nearRpeHit.parcel_number
          )
          if (res) {
            const exactRes: ParcelLookupResult = {
              ...res,
              addressMatchPrecision: "exact_rpe",
            }
            setBoundedCache(lookupCache, key, {
              expiresAt: Date.now() + CACHE_TTL_MS,
              data: exactRes,
            })

            return exactRes
          }
        }
      }

      const dbMatch = await pool.query<{
        ko_id: number
        parcel_number: string
        has_building: boolean
      }>(
        `SELECT p.ko_id, p.parcel_number,
                EXISTS (
                  SELECT 1 FROM cadastre.buildings b WHERE b.parcel_eid = p.eid
                ) AS has_building
         FROM cadastre.parcels p
         WHERE p.geom IS NOT NULL
           AND (
             ST_Contains(p.geom, ST_SetSRID(ST_Point($1, $2), 3794))
             OR ST_DWithin(p.geom, ST_SetSRID(ST_Point($1, $2), 3794), 15)
           )
         ORDER BY ST_Contains(p.geom, ST_SetSRID(ST_Point($1, $2), 3794)) DESC,
                  has_building DESC,
                  ST_Distance(p.geom, ST_SetSRID(ST_Point($1, $2), 3794)) ASC
         LIMIT 1`,
        [x, y]
      )
      const hit = dbMatch.rows[0]

      if (isHouseLookup && (!hit || !hit.has_building)) {
        // Never snap to a neighboring parcel; return approximate_area so UI pans without selecting a parcel
        return {
          unconfirmedHouseMatch: true,
          addressMatchPrecision: "approximate_area",
          lon,
          lat,
        }
      }

      if (hit) {
        const res = await lookupParcelByKoSt(hit.ko_id, hit.parcel_number)
        if (res) {
          const finalRes: ParcelLookupResult = isHouseLookup
            ? { ...res, addressMatchPrecision: "building_snap" }
            : res
          setBoundedCache(lookupCache, key, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            data: finalRes,
          })

          return finalRes
        }
      }

      if (!isHouseLookup) {
        const bldgMatch = await pool.query<{
          ko_id: number
          parcel_number: string
        }>(
          `SELECT p.ko_id, p.parcel_number
           FROM cadastre.buildings b
           JOIN cadastre.parcels p ON p.eid = b.parcel_eid
           WHERE b.geom IS NOT NULL
             AND ST_DWithin(b.geom, ST_SetSRID(ST_Point($1, $2), 3794), 20)
           ORDER BY ST_Distance(b.geom, ST_SetSRID(ST_Point($1, $2), 3794)) ASC
           LIMIT 1`,
          [x, y]
        )
        const bHit = bldgMatch.rows[0]
        if (bHit) {
          const res = await lookupParcelByKoSt(bHit.ko_id, bHit.parcel_number)
          if (res) {
            setBoundedCache(lookupCache, key, {
              expiresAt: Date.now() + CACHE_TTL_MS,
              data: res,
            })

            return res
          }
        }
      }
    } catch {
      // Fall through to live GURS WFS
    }
  }

  const bbox = `${String(x - 60)},${String(y - 60)},${String(x + 60)},${String(y + 60)},EPSG:3794`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(bbox)}` +
    `&srsName=EPSG:3794&count=15&outputFormat=application/json`

  const bldgBbox = `${String(x - 30)},${String(y - 30)},${String(x + 30)},${String(y + 30)},EPSG:3794`
  const bldgUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:STAVBE&bbox=${encodeURIComponent(bldgBbox)}` +
    `&srsName=EPSG:3794&count=25&outputFormat=application/json`

  const hsBbox = `${String(x - 15)},${String(y - 15)},${String(x + 15)},${String(y + 15)},EPSG:3794`
  const hsUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:NASLOVI_HS&bbox=${encodeURIComponent(hsBbox)}` +
    `&srsName=EPSG:3794&count=15&outputFormat=application/json`

  const [rawParcels, rawBuildings, rawNearHs] = await Promise.all([
    fetchWfsJson<RawWfsParcelFeature>(url, 4000),
    isHouseLookup
      ? fetchWfsJson<RawWfsBuildingFeature>(bldgUrl, 3500)
      : Promise.resolve([] as RawWfsBuildingFeature[]),
    isHouseLookup && houseNorm
      ? fetchWfsJson<RawGursNaslovHsFeature>(hsUrl, 2500)
      : Promise.resolve([] as RawGursNaslovHsFeature[]),
  ])

  const parsed = rawParcels
    .map(parseParcelFeature)
    .filter((item): item is NonNullable<typeof item> => item !== null)

  if (parsed.length === 0) {
    if (isHouseLookup) {
      return {
        unconfirmedHouseMatch: true,
        addressMatchPrecision: "approximate_area",
        lon,
        lat,
      }
    }

    return null
  }

  let matched: (typeof parsed)[number] | undefined
  let wfsPrecision: AddressMatchPrecision | undefined

  if (isHouseLookup) {
    const bldgPoints: [number, number][] = []
    for (const b of rawBuildings) {
      const bp = b.properties
      if (
        bp &&
        typeof bp.E_CEN === "number" &&
        typeof bp.N_CEN === "number" &&
        Number.isFinite(bp.E_CEN) &&
        Number.isFinite(bp.N_CEN)
      ) {
        bldgPoints.push([bp.E_CEN, bp.N_CEN])
      }
    }

    const confirmedHsPoints: [number, number][] = []
    if (houseNorm) {
      for (const hs of rawNearHs) {
        const hp = hs.properties
        if (!hp || typeof hp.E !== "number" || typeof hp.N !== "number")
          continue
        const hsNum =
          hp.HS_STEVILKA !== null && hp.HS_STEVILKA !== undefined
            ? String(hp.HS_STEVILKA).trim()
            : ""
        const hsAdd = hp.HS_DODATEK?.trim() ?? ""
        const fullHs = `${hsNum}${hsAdd}`.toLowerCase()
        if (fullHs === houseNorm && Math.hypot(hp.E - x, hp.N - y) <= 8) {
          confirmedHsPoints.push([hp.E, hp.N])
        }
      }
    }

    const candidates = parsed.map((item) => ({
      item,
      ringD96: item.ringD96,
      hasBuilding: bldgPoints.some(([bx, by]) =>
        pointInRing(bx, by, item.ringD96)
      ),
      matchesHouseNumber: confirmedHsPoints.some(([hx, hy]) =>
        pointInRing(hx, hy, item.ringD96)
      ),
    }))
    const snapped = selectConfirmedHouseParcel(x, y, candidates, 8)
    if (
      !snapped.candidate ||
      snapped.addressMatchPrecision === "approximate_area"
    ) {
      return {
        unconfirmedHouseMatch: true,
        addressMatchPrecision: "approximate_area",
        lon,
        lat,
      }
    }
    matched = snapped.candidate.item
    wfsPrecision = snapped.addressMatchPrecision
  } else {
    matched = parsed.find((item) => pointInRing(x, y, item.ringD96))
  }

  if (!matched) {
    if (isHouseLookup) {
      return {
        unconfirmedHouseMatch: true,
        addressMatchPrecision: "approximate_area",
        lon,
        lat,
      }
    }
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
  const finalResult: ParcelLookupResult = wfsPrecision
    ? { ...result, addressMatchPrecision: wfsPrecision }
    : result
  setBoundedCache(lookupCache, key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: finalResult,
  })

  return finalResult
}

async function appendExtraLinkedParcels(
  primaryRes: ParcelLookupResult,
  extraRefs: { koId: number; parcelNumber: string }[]
): Promise<ParcelLookupResult> {
  if (extraRefs.length === 0) return primaryRes

  const existingKeys = new Set(
    primaryRes.linkedParcels.map(
      (lp) => `${String(lp.koId)}|${lp.parcelNumber}`
    )
  )
  existingKeys.add(
    `${String(primaryRes.parcel.koId)}|${primaryRes.parcel.parcelNumber}`
  )

  const missing = extraRefs
    .filter(
      (ref) => !existingKeys.has(`${String(ref.koId)}|${ref.parcelNumber}`)
    )
    .slice(0, 10)
  if (missing.length === 0) return primaryRes

  const extraResults = await Promise.all(
    missing.map(async (ref) => {
      try {
        return await lookupParcelByKoSt(ref.koId, ref.parcelNumber)
      } catch {
        return null
      }
    })
  )

  const mergedLinked = [...primaryRes.linkedParcels]
  for (const extra of extraResults) {
    if (!extra?.parcelGeometry) continue
    const key = `${String(extra.parcel.koId)}|${extra.parcel.parcelNumber}`
    if (existingKeys.has(key)) continue
    existingKeys.add(key)
    mergedLinked.push({
      eid: extra.parcel.eid,
      koId: extra.parcel.koId,
      koName: extra.parcel.koName,
      parcelNumber: extra.parcel.parcelNumber,
      areaOfficialM2: extra.parcel.areaOfficialM2,
      boundaryStatus: extra.parcel.boundaryStatus,
      geometry: extra.parcelGeometry,
      ringD96: extra.parcelRingD96 ?? [],
    })
  }

  return {
    ...primaryRes,
    linkedParcels: mergedLinked,
  }
}

export async function lookupParcelByStavba(opts: {
  stavbaEid?: string | null
  koId?: number | null
  stStavbe?: string | null
}): Promise<ParcelLookupResult | null> {
  const stavbaEid = opts.stavbaEid?.trim() || null
  const koId =
    opts.koId !== null &&
    opts.koId !== undefined &&
    Number.isSafeInteger(opts.koId)
      ? opts.koId
      : null
  const stStavbe = opts.stStavbe?.trim() || null

  const pool = getGeoPool()
  if (pool) {
    try {
      const bpRes = await pool.query<{
        ko_id: number
        parcel_number: string
      }>(
        `SELECT ko_id, parcel_number
         FROM cadastre.building_parcels
         WHERE ($1::text IS NOT NULL AND stavba_eid = $1)
            OR ($2::int IS NOT NULL AND $3::text IS NOT NULL AND ko_id = $2 AND st_stavbe = $3)
         ORDER BY is_primary DESC, overlap_m2 DESC NULLS LAST
         LIMIT 50`,
        [stavbaEid, koId, stStavbe]
      )
      const primaryBp = bpRes.rows[0]
      if (primaryBp) {
        const resByKo = await lookupParcelByKoSt(
          primaryBp.ko_id,
          primaryBp.parcel_number
        )
        if (resByKo) {
          const withLinked = await appendExtraLinkedParcels(
            resByKo,
            bpRes.rows.slice(1).map((r) => ({
              koId: r.ko_id,
              parcelNumber: r.parcel_number,
            }))
          )

          return { ...withLinked, addressMatchPrecision: "exact_rpe" }
        }
      }
    } catch {
      // Fall through to cadastre.buildings / WFS
    }

    try {
      const stNum = stStavbe ? Number(stStavbe) : null
      const res = await pool.query<{ ko_id: number; parcel_number: string }>(
        `SELECT p.ko_id, p.parcel_number
         FROM cadastre.buildings b
         JOIN cadastre.parcels p ON p.eid = b.parcel_eid
         WHERE ($1::text IS NOT NULL AND b.stavba_eid = $1)
            OR ($2::int IS NOT NULL AND $3::int IS NOT NULL AND b.ko_id = $2 AND b.building_number = $3)
         LIMIT 1`,
        [
          stavbaEid,
          koId,
          stNum !== null && Number.isSafeInteger(stNum) ? stNum : null,
        ]
      )
      const hit = res.rows[0]
      if (hit) {
        const resByKo = await lookupParcelByKoSt(hit.ko_id, hit.parcel_number)

        return resByKo
          ? { ...resByKo, addressMatchPrecision: "exact_rpe" }
          : null
      }
    } catch {
      // Fall through to WFS
    }
  }

  // Hardened live GURS WFS fallback:
  // 1. Query SI.GURS.KN:STAVBE_PARCELE sorted by POVRSINA DESC before STAVBE centroid fallback
  if (stavbaEid) {
    const escapedEid = stavbaEid.replaceAll("'", "''")
    const spUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:STAVBE_PARCELE&CQL_FILTER=${encodeURIComponent(`EID_STAVBA='${escapedEid}'`)}` +
      `&count=50&outputFormat=application/json`
    const rows = await fetchWfsJson<RawStavbeParcelFeature>(spUrl, 4000)
    const validRows = rows
      .filter((r) => r.properties?.KO_ID && r.properties.ST_PARCELE)
      .sort(
        (a, b) =>
          Number(b.properties?.POVRSINA ?? 0) -
          Number(a.properties?.POVRSINA ?? 0)
      )
    const primaryRow = validRows[0]
    if (primaryRow?.properties?.KO_ID && primaryRow.properties.ST_PARCELE) {
      const resByKo = await lookupParcelByKoSt(
        primaryRow.properties.KO_ID,
        primaryRow.properties.ST_PARCELE
      )
      if (resByKo) {
        const withLinked = await appendExtraLinkedParcels(
          resByKo,
          validRows.slice(1).map((r) => ({
            koId: r.properties!.KO_ID!,
            parcelNumber: r.properties!.ST_PARCELE!,
          }))
        )

        return { ...withLinked, addressMatchPrecision: "exact_rpe" }
      }
    }
  }

  // 2. Fallback to SI.GURS.KN:STAVBE centroid with tight ±2 m hit-parcel bbox (never ?? parsed[0])
  const cqlParts: string[] = []
  if (stavbaEid) {
    cqlParts.push(`EID_STAVBA='${stavbaEid.replaceAll("'", "''")}'`)
  } else if (koId !== null && stStavbe) {
    cqlParts.push(
      `KO_ID=${String(koId)} AND ST_STAVBE='${stStavbe.replaceAll("'", "''")}'`
    )
  }

  if (cqlParts.length > 0) {
    const stavbeUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:STAVBE&CQL_FILTER=${encodeURIComponent(cqlParts[0]!)}` +
      `&srsName=EPSG:3794&count=1&outputFormat=application/json`
    const stavbeRows = await fetchWfsJson<RawWfsBuildingFeature>(
      stavbeUrl,
      4000
    )
    const bProps = stavbeRows[0]?.properties
    let bx = bProps?.E_CEN
    let by = bProps?.N_CEN
    if (
      (typeof bx !== "number" || typeof by !== "number") &&
      (bProps?.TLORIS_GEOM || bProps?.OBRIS_GEOM)
    ) {
      const ring = extractOuterRingD96(bProps.TLORIS_GEOM ?? bProps.OBRIS_GEOM)
      if (ring && ring.length > 0) {
        bx = ring.reduce((s, p) => s + p[0], 0) / ring.length
        by = ring.reduce((s, p) => s + p[1], 0) / ring.length
      }
    }
    if (
      typeof bx === "number" &&
      typeof by === "number" &&
      Number.isFinite(bx) &&
      Number.isFinite(by)
    ) {
      const hitBbox = `${String(bx - 2)},${String(by - 2)},${String(bx + 2)},${String(by + 2)},EPSG:3794`
      const hitParcelsUrl =
        `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(hitBbox)}` +
        `&srsName=EPSG:3794&count=10&outputFormat=application/json`
      const rawHitParcels = await fetchWfsJson<RawWfsParcelFeature>(
        hitParcelsUrl,
        4000
      )
      const hitParsed = rawHitParcels
        .map(parseParcelFeature)
        .filter((item): item is NonNullable<typeof item> => item !== null)
      const matched = hitParsed.find((item) =>
        pointInRing(bx!, by!, item.ringD96)
      )
      if (matched) {
        const neighborBbox = `${String(bx - 60)},${String(by - 60)},${String(bx + 60)},${String(by + 60)},EPSG:3794`
        const neighborUrl =
          `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
          `&typeNames=SI.GURS.KN:PARCELE&bbox=${encodeURIComponent(neighborBbox)}` +
          `&srsName=EPSG:3794&count=25&outputFormat=application/json`
        const rawNeighbors = await fetchWfsJson<RawWfsParcelFeature>(
          neighborUrl,
          4000
        )
        const neighborParsed = rawNeighbors
          .map(parseParcelFeature)
          .filter((item): item is NonNullable<typeof item> => item !== null)
        const res = await enrichAndBuildResult(
          matched,
          [bx, by],
          neighborParsed
        )

        return { ...res, addressMatchPrecision: "exact_rpe" }
      }
    }
  }

  return null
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

async function queryEnrichmentCacheSafe(
  pool: NonNullable<ReturnType<typeof getGeoPool>>,
  eid: string
): Promise<ParcelLookupResult | null> {
  try {
    const res = await pool.query<{ payload: ParcelLookupResult }>(
      `SELECT payload
       FROM cadastre.parcel_enrichment_cache
       WHERE parcel_eid = $1
         AND updated_at > now() - interval '24 hours'
       LIMIT 1`,
      [eid]
    )

    const payload = res.rows[0]?.payload
    if (!isValidEnrichmentCachePayload(payload)) {
      return null
    }

    return payload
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
        existing_fz: number | null
        elev_m: number | null
        slope_deg: number | null
      }>(
        `SELECT eid, ko_id, ko_name, parcel_number, municipality,
                area_official_m2, boundary_status, centroid_d96_x, centroid_d96_y,
                existing_fz, elev_m, slope_deg
         FROM cadastre.parcel_public_view
         WHERE ko_id = $1 AND parcel_number = $2
         LIMIT 1`,
        [koId, normalizedSt]
      )
      const row = res.rows[0]
      if (row) {
        const cachedPayload = await queryEnrichmentCacheSafe(pool, row.eid)
        if (cachedPayload) {
          const resolvedMuni = await resolveAdministrativeMunicipality({
            koId: row.ko_id,
            koName: row.ko_name,
            centroidD96: [row.centroid_d96_x, row.centroid_d96_y],
            currentMunicipality: cachedPayload.parcel.municipality,
          })
          const reconciled = {
            ...cachedPayload,
            parcel: {
              ...cachedPayload.parcel,
              municipality: resolvedMuni,
              ...(row.boundary_status &&
                row.boundary_status !== "UNKNOWN" && {
                  boundaryStatus: row.boundary_status,
                }),
            },
          }
          setBoundedCache(lookupCache, key, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            data: reconciled,
          })

          return reconciled
        }

        const [nrpRes, geomRes, dbBldgRes] = await Promise.all([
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
          pool.query<{
            max_inscribed_rect_w_m: number | null
            max_inscribed_rect_h_m: number | null
            max_inscribed_rect_area_m2: number | null
            rect_fill_pct: number | null
            elongation: number | null
            orientation_deg: number | null
            geojson_4326: string | null
          }>(
            `SELECT pg.max_inscribed_rect_w_m, pg.max_inscribed_rect_h_m,
                    pg.max_inscribed_rect_area_m2, pg.rect_fill_pct,
                    pg.elongation, pg.orientation_deg,
                    CASE WHEN p.geom IS NOT NULL
                      THEN ST_AsGeoJSON(ST_Transform(p.geom, 4326))
                      ELSE NULL
                    END AS geojson_4326
             FROM cadastre.parcels p
             LEFT JOIN cadastre.parcel_geometry pg ON pg.parcel_eid = p.eid
             WHERE p.eid = $1
             LIMIT 1`,
            [row.eid]
          ),
          pool.query<{
            stavba_eid: string
            building_number: number | null
            year_built: number | null
            footprint_area_m2: number | null
            geojson_4326: string | null
          }>(
            `SELECT DISTINCT b.stavba_eid, b.building_number, b.year_built,
                    b.footprint_area_m2,
                    CASE WHEN b.geom IS NOT NULL
                      THEN ST_AsGeoJSON(ST_Transform(b.geom, 4326))
                      ELSE NULL
                    END AS geojson_4326
             FROM cadastre.buildings b
             LEFT JOIN cadastre.parcels p ON p.eid = $1
             WHERE b.parcel_eid = $1
                OR (b.geom IS NOT NULL AND p.geom IS NOT NULL AND ST_Intersects(b.geom, p.geom))`,
            [row.eid]
          ),
        ])

        const gRow = geomRes.rows[0]
        const inscribedRectFromDb: InscribedRectResult | null =
          gRow &&
          gRow.max_inscribed_rect_w_m !== null &&
          gRow.max_inscribed_rect_h_m !== null &&
          gRow.max_inscribed_rect_area_m2 !== null
            ? {
                polygon4326: [],
                polygonD96: [],
                widthM: gRow.max_inscribed_rect_w_m,
                heightM: gRow.max_inscribed_rect_h_m,
                areaM2: gRow.max_inscribed_rect_area_m2,
                rectFillPct: gRow.rect_fill_pct ?? 0,
                elongation: gRow.elongation ?? 1,
                orientationDeg: gRow.orientation_deg ?? 0,
              }
            : null

        // Hydrate via WFS only once when enrichment cache is missing
        const wfsDetails = await fetchWfsParcelDetailsSafe(koId, normalizedSt)
        if (wfsDetails) {
          const reconciled =
            row.boundary_status && row.boundary_status !== "UNKNOWN"
              ? {
                  ...wfsDetails,
                  parcel: {
                    ...wfsDetails.parcel,
                    boundaryStatus: row.boundary_status,
                  },
                }
              : wfsDetails
          setBoundedCache(lookupCache, key, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            data: reconciled,
          })

          return reconciled
        }

        let parcelGeometryFromDb: GeoJsonPolygonFeature | null = null
        if (gRow?.geojson_4326) {
          try {
            const geom = JSON.parse(gRow.geojson_4326) as {
              type?: string
              coordinates?: [number, number][][]
            }
            if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
              parcelGeometryFromDb = {
                type: "Feature",
                properties: {
                  eid: row.eid,
                  koId: row.ko_id,
                  koName: row.ko_name,
                  municipality: row.municipality,
                  parcelNumber: row.parcel_number,
                  areaOfficialM2: row.area_official_m2,
                  boundaryStatus: row.boundary_status ?? "UNKNOWN",
                },
                geometry: {
                  type: "Polygon",
                  coordinates: geom.coordinates,
                },
              }
            }
          } catch {
            // ignore malformed geojson
          }
        }

        const dbBuildings: BuildingSummaryItem[] = dbBldgRes.rows.map((b) => ({
          stavbaEid: b.stavba_eid,
          stStavbe: b.building_number
            ? String(b.building_number)
            : b.stavba_eid,
          yearBuilt: b.year_built,
          floors: null,
          typeLabel: null,
          areaM2: b.footprint_area_m2,
        }))

        const dbBuildingGeometries: GeoJsonPolygonFeature[] = []
        for (const b of dbBldgRes.rows) {
          if (!b.geojson_4326) continue
          try {
            const geom = JSON.parse(b.geojson_4326) as {
              type?: string
              coordinates?: unknown
            }
            const polyCoords =
              geom.type === "Polygon"
                ? (geom.coordinates as [number, number][][])
                : geom.type === "MultiPolygon" &&
                    Array.isArray(geom.coordinates)
                  ? (geom.coordinates[0] as [number, number][][] | undefined)
                  : undefined
            if (polyCoords) {
              dbBuildingGeometries.push({
                type: "Feature",
                properties: {
                  stavbaEid: b.stavba_eid,
                  stStavbe: b.building_number
                    ? String(b.building_number)
                    : b.stavba_eid,
                },
                geometry: {
                  type: "Polygon",
                  coordinates: polyCoords,
                },
              })
            }
          } catch {
            // ignore
          }
        }

        let linkedParcelsFromDb: LinkedParcelItem[] = []
        let totalAreaFromDb = row.area_official_m2
        if (dbBuildings.length > 0) {
          try {
            const stavbaEids = dbBuildings.map((b) => b.stavbaEid)
            const linkedRes = await pool.query<{
              eid: string
              ko_id: number
              ko_name: string
              parcel_number: string
              area_official_m2: number
              boundary_status:
                | "UREJENA"
                | "NEUREJENA"
                | "DELNO_UREJENA"
                | "UNKNOWN"
                | null
              geojson_4326: string | null
            }>(
              `SELECT DISTINCT p2.eid, p2.ko_id, p2.ko_name, p2.parcel_number,
                      p2.area_official_m2, p2.boundary_status,
                      CASE WHEN p2.geom IS NOT NULL
                        THEN ST_AsGeoJSON(ST_Transform(p2.geom, 4326))
                        ELSE NULL
                      END AS geojson_4326
               FROM cadastre.parcels p2
               JOIN cadastre.buildings b ON b.stavba_eid = ANY($1::text[])
               WHERE p2.eid = $2
                  OR p2.eid = b.parcel_eid
                  OR (b.geom IS NOT NULL AND p2.geom IS NOT NULL AND ST_Intersects(p2.geom, b.geom))`,
              [stavbaEids, row.eid]
            )
            if (linkedRes.rows.length > 0) {
              totalAreaFromDb = linkedRes.rows.reduce(
                (acc, r) => acc + r.area_official_m2,
                0
              )
              linkedParcelsFromDb = linkedRes.rows
                .map((lp): LinkedParcelItem | null => {
                  if (!lp.geojson_4326) return null
                  try {
                    const geom = JSON.parse(lp.geojson_4326) as {
                      type?: string
                      coordinates?: [number, number][][]
                    }
                    if (
                      geom.type !== "Polygon" ||
                      !Array.isArray(geom.coordinates)
                    ) {
                      return null
                    }

                    return {
                      eid: lp.eid,
                      koId: lp.ko_id,
                      koName: lp.ko_name,
                      parcelNumber: lp.parcel_number,
                      areaOfficialM2: lp.area_official_m2,
                      boundaryStatus: lp.boundary_status ?? "UNKNOWN",
                      geometry: {
                        type: "Feature" as const,
                        properties: {
                          eid: lp.eid,
                          koId: lp.ko_id,
                          koName: lp.ko_name,
                          parcelNumber: lp.parcel_number,
                          areaOfficialM2: lp.area_official_m2,
                          boundaryStatus: lp.boundary_status ?? "UNKNOWN",
                        },
                        geometry: {
                          type: "Polygon" as const,
                          coordinates: geom.coordinates,
                        },
                      },
                      ringD96: [] as [number, number][],
                    }
                  } catch {
                    return null
                  }
                })
                .filter((x): x is LinkedParcelItem => x !== null)
            }
          } catch {
            // keep single-parcel fallback
          }
        }

        const totalDbFootprint = dbBuildings.reduce(
          (sum, b) => sum + (b.areaM2 ?? 0),
          0
        )
        const aggregateDbFzPct =
          totalAreaFromDb > 0 && totalDbFootprint > 0
            ? Math.round((totalDbFootprint / totalAreaFromDb) * 1000) / 10
            : row.existing_fz !== null
              ? Math.round(row.existing_fz * 1000) / 10
              : null

        const fallbackResult: ParcelLookupResult = {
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
            centroidD96TM: [row.centroid_d96_x, row.centroid_d96_y],
            hasUnregisteredExtension: false,
            extensionDeltaPct: 0,
            dofEpoch: "DOF025",
            snapshotDate: PROVENANCE_MISSING,
            nrpSplit: nrpRes.rows.map((n) => ({
              code: n.nrp_code,
              label: n.nrp_label,
              pct: n.share_pct,
              tone: classifyNrpTone(n.nrp_code, n.nrp_label),
            })),
          },
          buildings: dbBuildings,
          parcelGeometry: parcelGeometryFromDb,
          buildingGeometries: dbBuildingGeometries,
          neighborParcels: [],
          linkedParcels: linkedParcelsFromDb,
          totalAreaOfficialM2: totalAreaFromDb,
          totalAreaGeomM2: totalAreaFromDb,
          existingFzPct: aggregateDbFzPct,
          inscribedRect: inscribedRectFromDb,
          dejanskaRaba: [],
          bonitete: [],
          terrain: {
            elevM: row.elev_m,
            slopeDeg: row.slope_deg,
            aspect: null,
          },
          utilities: [],
        }
        setBoundedCache(lookupCache, key, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          data: fallbackResult,
        })

        return fallbackResult
      }
    } catch {
      // Fall through to live GURS WFS
    }
  }

  const wfsDetails = await fetchWfsParcelDetailsSafe(koId, normalizedSt)
  if (!wfsDetails) return null

  setBoundedCache(lookupCache, key, {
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

const overlayCache = new Map<
  string,
  { expiresAt: number; features: GeoJsonPolygonFeature[] }
>()

export async function fetchOverlaysInViewport(
  mode: "namenska" | "omejitve",
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number
): Promise<GeoJsonPolygonFeature[]> {
  const [minX, minY] = wgs84ToD96tm(minLon, minLat)
  const [maxX, maxY] = wgs84ToD96tm(maxLon, maxLat)
  const spanX = Math.abs(maxX - minX)
  const spanY = Math.abs(maxY - minY)

  if (spanX > 12000 || spanY > 12000 || spanX < 10 || spanY < 10) {
    return []
  }

  const x1 = Math.round(Math.min(minX, maxX))
  const y1 = Math.round(Math.min(minY, maxY))
  const x2 = Math.round(Math.max(minX, maxX))
  const y2 = Math.round(Math.max(minY, maxY))
  const cacheKey = `${mode}:${String(Math.floor(x1 / 100))},${String(Math.floor(y1 / 100))},${String(Math.ceil(x2 / 100))},${String(Math.ceil(y2 / 100))}`
  const hit = overlayCache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) {
    return hit.features
  }

  const bbox = `${String(x1)},${String(y1)},${String(x2)},${String(y2)},EPSG:3794`
  const features: GeoJsonPolygonFeature[] = []

  if (mode === "namenska") {
    const url =
      `${MNVP_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.MNVP.PA:NRP_OPN&bbox=${encodeURIComponent(bbox)}` +
      `&srsName=EPSG:3794&count=120&outputFormat=application/json`
    const rows = await fetchWfsJson<RawNrpOpnFeature>(url, 6000)
    for (const row of rows) {
      const ring = extractOuterRingD96(row.geometry)
      if (!ring) continue
      const p = row.properties
      const code =
        p?.NRP_OZN?.trim() ||
        p?.NRP_OZNAKA?.trim() ||
        p?.NRP_DOZN?.trim() ||
        p?.PODROBNA_NRP?.trim() ||
        p?.VRSTA_NRP?.trim() ||
        p?.NAMENSKA_RABA?.trim() ||
        "NRP"
      const label =
        p?.NRP_OPIS?.trim() ||
        p?.NAMENSKA_RABA?.trim() ||
        p?.VRSTA_NRP?.trim() ||
        code
      const baseTone = classifyNrpTone(code, label)
      const nrpTone =
        baseTone === "agri"
          ? "agricultural"
          : baseTone === "road"
            ? "mixed"
            : baseTone
      features.push(
        ringD96ToGeoJsonPolygon(ring, {
          overlayKind: "nrp",
          nrp: code,
          nrpCode: code,
          nrpLabel: label,
          nrpTone,
          tone: baseTone,
          label,
          eup: p?.EUP_OZN?.trim() || null,
        })
      )
    }
  } else {
    const omUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:OMEJITVE&bbox=${encodeURIComponent(bbox)}` +
      `&srsName=EPSG:3794&count=80&outputFormat=application/json`
    const rezUrl =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:POSEBNI_REZIMI&bbox=${encodeURIComponent(bbox)}` +
      `&srsName=EPSG:3794&count=80&outputFormat=application/json`
    const evrdUrl =
      `${EVRD_REST_URL}?where=1%3D1` +
      `&geometry=${encodeURIComponent(`${String(x1)},${String(y1)},${String(x2)},${String(y2)}`)}` +
      `&geometryType=esriGeometryEnvelope&inSR=3794&spatialRel=esriSpatialRelIntersects` +
      `&outFields=EID,ZVRST,VARSTVENI_REZIM&outSR=4326&f=geojson&resultRecordCount=80`

    const [omRows, rezRows, evrdRows] = await Promise.all([
      fetchWfsJson<RawOmejitveFeature>(omUrl, 5000),
      fetchWfsJson<RawPosebniRezimiFeature>(rezUrl, 5000),
      fetchWfsJson<{
        properties?: {
          EID?: string | null
          ZVRST?: string | null
          VARSTVENI_REZIM?: string | null
        }
        geometry?: RawWfsGeom | null
      }>(evrdUrl, 4000),
    ])

    for (const row of omRows) {
      const ring = extractOuterRingD96(row.geometry)
      if (!ring) continue
      // Strict PII allow-list: strip OSEBA_ID, UPORABNIK, NASLOV_OBCINE, E_MAIL, TELEFON
      features.push(
        ringD96ToGeoJsonPolygon(ring, {
          overlayKind: "omejitev",
          eid_omejitev: row.properties?.EID_OMEJITEV ?? null,
          opis: row.properties?.OPIS ?? "Katastrska omejitev",
          vir: row.properties?.VIR_OMEJITVE ?? null,
        })
      )
    }

    for (const row of rezRows) {
      const ring = extractOuterRingD96(row.geometry)
      if (!ring) continue
      const p = row.properties
      features.push(
        ringD96ToGeoJsonPolygon(ring, {
          overlayKind: "rezim",
          vvo_id: p?.VODOVARSTVENO_OBMOCJE_ID ?? null,
          gozdni_rezervat_id: p?.GOZDNI_REZERVAT_ID ?? null,
          varovalni_gozd_id: p?.VAROVALNI_GOZD_ID ?? null,
        })
      )
    }

    for (const row of evrdRows) {
      const wgsRing = extractOuterRingD96(row.geometry)
      if (!wgsRing) continue
      features.push({
        type: "Feature",
        properties: {
          overlayKind: "evrd",
          zvrst: row.properties?.ZVRST ?? "Kulturna dediščina",
          rezim: row.properties?.VARSTVENI_REZIM ?? null,
        },
        geometry: { type: "Polygon", coordinates: [wgsRing] },
      })
    }
  }

  setBoundedCache(overlayCache, cacheKey, {
    expiresAt: Date.now() + 60 * 60 * 1000,
    features,
  })

  return features
}

export interface GursWfsAddressHit {
  source: "gurs"
  kind: "house" | "street"
  street: string | null
  housenumber: string | null
  stavbaEid: string | null
  stStavbe: string | null
  koId: number | null
  addressLabel: string
  centroid: [number, number] | null
}

interface RawGursNaslovHsFeature {
  properties?: {
    ULICA_NAZIV?: string | null
    NASELJE_NAZIV?: string | null
    OBCINA_NAZIV?: string | null
    POSTNI_OKOLIS_SIFRA?: GeoFeatureId | null
    POSTNI_OKOLIS_NAZIV?: string | null
    HS_STEVILKA?: GeoFeatureId | null
    HS_DODATEK?: string | null
    E?: number | null
    N?: number | null
    KO_ID?: number | null
    ST_STAVBE?: GeoFeatureId | null
    EID_STAVBA?: string | null
  }
}

interface RawGursRpeUlicaFeature {
  properties?: {
    NAZIV?: string | null
    NAZIV_KRATKO?: string | null
  }
  geometry?: {
    type?: string
    coordinates?: unknown
  }
}

function escapeCqlLiteral(raw: string): string {
  return raw.replaceAll("'", "''").trim()
}

function mapNaslovHsFeature(
  feat: RawGursNaslovHsFeature
): GursWfsAddressHit | null {
  const p = feat.properties
  if (!p) return null
  const street = p.ULICA_NAZIV?.trim() || p.NASELJE_NAZIV?.trim() || null
  if (!street) return null
  const hsNum =
    p.HS_STEVILKA !== null && p.HS_STEVILKA !== undefined
      ? String(p.HS_STEVILKA).trim()
      : ""
  const hsAdd = p.HS_DODATEK?.trim() ?? ""
  const housenumber = hsNum ? `${hsNum}${hsAdd}` : null

  const locality =
    p.POSTNI_OKOLIS_NAZIV?.trim() ||
    p.NASELJE_NAZIV?.trim() ||
    p.OBCINA_NAZIV?.trim() ||
    null
  const postcode =
    p.POSTNI_OKOLIS_SIFRA !== null && p.POSTNI_OKOLIS_SIFRA !== undefined
      ? String(p.POSTNI_OKOLIS_SIFRA).trim()
      : ""
  const line1 = housenumber ? `${street} ${housenumber}` : street
  const line2 = [postcode, locality].filter(Boolean).join(" ").trim()
  const addressLabel = [line1, line2].filter(Boolean).join(", ")

  const centroid =
    typeof p.E === "number" &&
    typeof p.N === "number" &&
    Number.isFinite(p.E) &&
    Number.isFinite(p.N)
      ? d96tmToWgs84(p.E, p.N)
      : null

  return {
    source: "gurs",
    kind: housenumber ? "house" : "street",
    street,
    housenumber,
    stavbaEid: p.EID_STAVBA ? String(p.EID_STAVBA) : null,
    stStavbe:
      p.ST_STAVBE !== null && p.ST_STAVBE !== undefined
        ? String(p.ST_STAVBE)
        : null,
    koId: typeof p.KO_ID === "number" ? p.KO_ID : null,
    addressLabel,
    centroid,
  }
}

export async function searchGursWfsAddresses(
  query: string,
  limit = 8
): Promise<GursWfsAddressHit[]> {
  const clean = query.trim()
  if (clean.length < 2) return []

  const { streetPart, houseNumber, cityPart } = parseTrailingHouseNumber(clean)
  const streetEsc = escapeCqlLiteral(streetPart)
  if (streetEsc.length < 2) return []

  const { postalCode, locality } = parseAddressLocality(cityPart)
  const localityEsc = locality ? escapeCqlLiteral(locality) : ""
  const cityFilterParts: string[] = []
  if (localityEsc.length >= 2) {
    cityFilterParts.push(
      `(NASELJE_NAZIV ILIKE '%${localityEsc}%' OR OBCINA_NAZIV ILIKE '%${localityEsc}%' OR POSTNI_OKOLIS_NAZIV ILIKE '%${localityEsc}%')`
    )
  }
  if (postalCode && !localityEsc) {
    cityFilterParts.push(`POSTNI_OKOLIS_SIFRA=${postalCode}`)
  }
  const cityFilter =
    cityFilterParts.length > 0 ? ` AND ${cityFilterParts.join(" AND ")}` : ""

  if (houseNumber) {
    const hsMatch = /^(\d+)([a-zA-Z]*)$/.exec(houseNumber)
    if (!hsMatch) return []
    const hsNum = hsMatch[1]!
    const hsAdd = hsMatch[2]
      ? ` AND HS_DODATEK ILIKE '${escapeCqlLiteral(hsMatch[2])}'`
      : ""

    const fetchLimit = postalCode ? Math.max(limit * 3, 15) : limit
    const cqlStreet = `ULICA_NAZIV ILIKE '%${streetEsc}%' AND HS_STEVILKA=${hsNum}${hsAdd}${cityFilter}`
    const urlStreet =
      `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
      `&typeNames=SI.GURS.KN:NASLOVI_HS&CQL_FILTER=${encodeURIComponent(cqlStreet)}` +
      `&count=${String(fetchLimit)}&outputFormat=application/json`

    let rows = await fetchWfsJson<RawGursNaslovHsFeature>(urlStreet, 3500)
    if (rows.length === 0) {
      const cqlNaselje = `NASELJE_NAZIV ILIKE '%${streetEsc}%' AND HS_STEVILKA=${hsNum}${hsAdd}${cityFilter}`
      const urlNaselje =
        `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.KN:NASLOVI_HS&CQL_FILTER=${encodeURIComponent(cqlNaselje)}` +
        `&count=${String(fetchLimit)}&outputFormat=application/json`
      rows = await fetchWfsJson<RawGursNaslovHsFeature>(urlNaselje, 3500)
    }
    if (rows.length === 0) {
      const urlRpeHs =
        `${GURS_RPE_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
        `&typeNames=SI.GURS.RPE:HISNE_STEVILKE&CQL_FILTER=${encodeURIComponent(cqlStreet)}` +
        `&srsName=EPSG:3794&count=${String(fetchLimit)}&outputFormat=application/json`
      rows = await fetchWfsJson<RawGursNaslovHsFeature>(urlRpeHs, 3500)
    }

    const mapped = rows
      .map((row) => ({
        row,
        hit: mapNaslovHsFeature(row),
      }))
      .filter(
        (
          entry
        ): entry is { row: RawGursNaslovHsFeature; hit: GursWfsAddressHit } =>
          entry.hit !== null
      )

    const targetAdd = hsMatch[2]?.toLowerCase() ?? ""
    mapped.sort((a, b) => {
      const aPost = String(a.row.properties?.POSTNI_OKOLIS_SIFRA ?? "").trim()
      const bPost = String(b.row.properties?.POSTNI_OKOLIS_SIFRA ?? "").trim()
      const aPostScore = postalCode && aPost === postalCode ? 1 : 0
      const bPostScore = postalCode && bPost === postalCode ? 1 : 0
      if (aPostScore !== bPostScore) return bPostScore - aPostScore

      const aAdd = (a.row.properties?.HS_DODATEK ?? "").trim().toLowerCase()
      const bAdd = (b.row.properties?.HS_DODATEK ?? "").trim().toLowerCase()
      const aAddScore = aAdd === targetAdd ? 1 : 0
      const bAddScore = bAdd === targetAdd ? 1 : 0

      return bAddScore - aAddScore
    })

    return mapped.map((entry) => entry.hit).slice(0, limit)
  }

  const cqlHsStreet = `ULICA_NAZIV ILIKE '%${streetEsc}%'${cityFilter}`
  const urlHsStreet =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:NASLOVI_HS&CQL_FILTER=${encodeURIComponent(cqlHsStreet)}` +
    `&count=${String(Math.min(limit * 3, 24))}&outputFormat=application/json`

  const cqlRpeStreet = `NAZIV ILIKE '%${streetEsc}%'`
  const urlRpeStreet =
    `${GURS_RPE_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.RPE:ULICE&CQL_FILTER=${encodeURIComponent(cqlRpeStreet)}` +
    `&count=${String(limit)}&outputFormat=application/json`

  const [hsRows, rpeRows] = await Promise.all([
    fetchWfsJson<RawGursNaslovHsFeature>(urlHsStreet, 3500),
    fetchWfsJson<RawGursRpeUlicaFeature>(urlRpeStreet, 3500),
  ])

  const out: GursWfsAddressHit[] = []
  const seen = new Set<string>()
  for (const row of hsRows) {
    const mapped = mapNaslovHsFeature(row)
    if (!mapped) continue
    const key = mapped.addressLabel.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(mapped)
    if (out.length >= limit) return out
  }

  for (const row of rpeRows) {
    const naziv = row.properties?.NAZIV?.trim()
    if (!naziv) continue
    const key = naziv.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const coords = row.geometry?.coordinates
    let centroid: [number, number] | null = null
    if (Array.isArray(coords) && Array.isArray(coords[0])) {
      const firstRing = coords[0]
      const firstPt: unknown = Array.isArray(firstRing[0])
        ? firstRing[0]
        : firstRing
      if (
        Array.isArray(firstPt) &&
        typeof firstPt[0] === "number" &&
        typeof firstPt[1] === "number"
      ) {
        centroid = d96tmToWgs84(firstPt[0], firstPt[1])
      }
    }
    out.push({
      source: "gurs",
      kind: "street",
      street: naziv,
      housenumber: null,
      stavbaEid: null,
      stStavbe: null,
      koId: null,
      addressLabel: naziv,
      centroid,
    })
    if (out.length >= limit) break
  }

  return out
}

export interface CachedBuildingRow {
  stavba_eid: string
  parcel_eid: string
  ko_id: number
  building_number: number | null
  year_built: number | null
  footprint_area_m2: number | null
}

export interface CachedUnitRow {
  eid: string
  ko_id: number
  stavba_id: number
  del_stavbe_id: number
  stavba_eid: string | null
  id_znak: string | null
  part_type: string
  floor: number | null
  floor_label: string | null
  area_net_m2: string | null
  area_usable_m2: string | null
  has_elevator: boolean | null
  year_built: number | null
  renovation_roof_year: number | null
  renovation_facade_year: number | null
  renovation_windows_year: number | null
  prostori_completeness: "complete" | "partial" | "none"
  has_lumped_ancillary: boolean
}

function ringToMultiPolygonWkt(ring: [number, number][]): string | null {
  if (ring.length < 3) return null
  const closed =
    ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
      ? ring
      : [...ring, ring[0]!]
  const coordsStr = closed
    .map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`)
    .join(", ")

  return `MULTIPOLYGON(((${coordsStr})))`
}

export async function fetchAndCacheBuildingByKoAndSt(
  pool: null | {
    query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  },
  koId: number,
  stavbaId: number
): Promise<CachedBuildingRow | null> {
  const cql = `KO_ID=${String(koId)} AND ST_STAVBE=${String(stavbaId)}`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:STAVBE&CQL_FILTER=${encodeURIComponent(cql)}` +
    `&srsName=EPSG:3794&count=1&outputFormat=application/json`

  const rows = await fetchWfsJson<RawWfsBuildingFeature>(url, 4000)
  const feat = rows[0]
  if (!feat?.properties) return null

  const p = feat.properties as RawWfsBuildingFeature["properties"] & {
    TEREN_GEOM?: Parameters<typeof extractOuterRingD96>[0]
    TLORIS_GEOM?: Parameters<typeof extractOuterRingD96>[0]
    OBRIS_GEOM?: Parameters<typeof extractOuterRingD96>[0]
  }
  const stavbaEid = p.EID
    ? String(p.EID)
    : `${String(koId)}-${String(stavbaId)}`
  const ringD96 =
    extractOuterRingD96(p.TEREN_GEOM) ??
    extractOuterRingD96(p.TLORIS_GEOM) ??
    extractOuterRingD96(p.OBRIS_GEOM) ??
    extractOuterRingD96(
      (feat as { geometry?: Parameters<typeof extractOuterRingD96>[0] })
        .geometry
    ) ??
    []
  const geomArea = ringD96.length >= 3 ? ringAreaM2(ringD96) : 0
  const footprintAreaM2 =
    geomArea > 0
      ? geomArea
      : typeof p.BRUTO_TLORISNA_POVRSINA === "number" &&
          p.BRUTO_TLORISNA_POVRSINA > 0
        ? Math.round(p.BRUTO_TLORISNA_POVRSINA)
        : null
  const yearBuilt =
    typeof p.LETO_IZGRADNJE === "number" && p.LETO_IZGRADNJE > 1000
      ? p.LETO_IZGRADNJE
      : null

  let parcelEid = ""
  const spUrl =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:STAVBE_PARCELE&CQL_FILTER=${encodeURIComponent(`EID_STAVBA='${stavbaEid.replaceAll("'", "''")}'`)}` +
    `&count=20&outputFormat=application/json`
  const spRows = await fetchWfsJson<RawStavbeParcelFeature>(spUrl, 4000)
  if (spRows[0]?.properties?.EID_PARCELA) {
    parcelEid = String(spRows[0].properties.EID_PARCELA)
  }

  const wkt = ringToMultiPolygonWkt(ringD96)
  if (pool && (wkt || footprintAreaM2 !== null)) {
    try {
      await pool.query(
        `INSERT INTO cadastre.buildings (
           stavba_eid, parcel_eid, ko_id, building_number, year_built, footprint_area_m2, geom
         ) VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::text IS NULL THEN NULL ELSE ST_GeomFromText($7, 3794) END)
         ON CONFLICT (stavba_eid) DO UPDATE SET
           footprint_area_m2 = COALESCE(cadastre.buildings.footprint_area_m2, EXCLUDED.footprint_area_m2),
           geom = COALESCE(cadastre.buildings.geom, EXCLUDED.geom),
           year_built = COALESCE(cadastre.buildings.year_built, EXCLUDED.year_built)`,
        [stavbaEid, parcelEid, koId, stavbaId, yearBuilt, footprintAreaM2, wkt]
      )
    } catch {
      // Best-effort cache write
    }
  }

  return {
    stavba_eid: stavbaEid,
    parcel_eid: parcelEid,
    ko_id: koId,
    building_number: stavbaId,
    year_built: yearBuilt,
    footprint_area_m2: footprintAreaM2,
  }
}

interface RawWfsDelStavbeFeature {
  properties?: {
    EID?: GeoFeatureId | null
    EID_STAVBA?: GeoFeatureId | null
    ID_ZNAK?: string | null
    VRSTA_DELA_STAVBE_NAZIV_SL?: string | null
    DEJANSKA_RABA_DELA_STAVBE_NAZIV_SL?: string | null
    STEVILKA_ETAZE?: number | null
    ETAZA_NAZIV_SL?: string | null
    POVRSINA?: number | null
    NETO_TLORISNA_POVRSINA?: number | null
    UPORABNA_POVRSINA?: number | null
    DVIGALO?: boolean | string | null
    LETO_IZGRADNJE?: number | null
  }
}

export async function fetchAndCacheUnitByKoStDel(
  pool: null | {
    query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
  },
  koId: number,
  stavbaId: number,
  delStavbeId: number
): Promise<CachedUnitRow | null> {
  const cql = `KO_ID=${String(koId)} AND ST_STAVBE=${String(stavbaId)} AND ST_DELA_STAVBE=${String(delStavbeId)}`
  const url =
    `${GURS_WFS_URL}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=SI.GURS.KN:DELI_STAVB&CQL_FILTER=${encodeURIComponent(cql)}` +
    `&count=1&outputFormat=application/json`

  const rows = await fetchWfsJson<RawWfsDelStavbeFeature>(url, 4000)
  const feat = rows[0]
  if (!feat?.properties) return null

  const p = feat.properties
  const eid = p.EID
    ? String(p.EID)
    : `${String(koId)}-${String(stavbaId)}-${String(delStavbeId)}`
  const stavbaEid = p.EID_STAVBA
    ? String(p.EID_STAVBA)
    : `${String(koId)}-${String(stavbaId)}`
  const idZnak = p.ID_ZNAK ? String(p.ID_ZNAK) : null
  const partType = String(
    p.DEJANSKA_RABA_DELA_STAVBE_NAZIV_SL ??
      p.VRSTA_DELA_STAVBE_NAZIV_SL ??
      "Stanovanje"
  )
  const floor = typeof p.STEVILKA_ETAZE === "number" ? p.STEVILKA_ETAZE : null
  const floorLabel = p.ETAZA_NAZIV_SL
    ? String(p.ETAZA_NAZIV_SL)
    : floor !== null
      ? `${String(floor)}. nadstropje`
      : null
  const areaNetNum =
    typeof p.POVRSINA === "number"
      ? p.POVRSINA
      : typeof p.NETO_TLORISNA_POVRSINA === "number"
        ? p.NETO_TLORISNA_POVRSINA
        : null
  const areaUsableNum =
    typeof p.UPORABNA_POVRSINA === "number" ? p.UPORABNA_POVRSINA : areaNetNum
  const areaNetM2 = areaNetNum !== null ? areaNetNum.toFixed(2) : null
  const areaUsableM2 = areaUsableNum !== null ? areaUsableNum.toFixed(2) : null
  const hasElevator =
    p.DVIGALO === true || p.DVIGALO === "DA"
      ? true
      : p.DVIGALO === false || p.DVIGALO === "NE"
        ? false
        : null
  const yearBuilt =
    typeof p.LETO_IZGRADNJE === "number" && p.LETO_IZGRADNJE > 1000
      ? p.LETO_IZGRADNJE
      : null

  if (pool) {
    try {
      await pool.query(
        `INSERT INTO cadastre.deli_stavb (
           eid, ko_id, stavba_id, del_stavbe_id, stavba_eid, id_znak,
           part_type, floor, floor_label, area_net_m2, area_usable_m2,
           has_elevator, year_built, prostori_completeness, has_lumped_ancillary
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'none', false)
         ON CONFLICT (eid) DO NOTHING`,
        [
          eid,
          koId,
          stavbaId,
          delStavbeId,
          stavbaEid,
          idZnak,
          partType,
          floor,
          floorLabel,
          areaNetM2,
          areaUsableM2,
          hasElevator,
          yearBuilt,
        ]
      )
    } catch {
      // Best-effort cache write
    }
  }

  return {
    eid,
    ko_id: koId,
    stavba_id: stavbaId,
    del_stavbe_id: delStavbeId,
    stavba_eid: stavbaEid,
    id_znak: idZnak,
    part_type: partType,
    floor,
    floor_label: floorLabel,
    area_net_m2: areaNetM2,
    area_usable_m2: areaUsableM2,
    has_elevator: hasElevator,
    year_built: yearBuilt,
    renovation_roof_year: null,
    renovation_facade_year: null,
    renovation_windows_year: null,
    prostori_completeness: "none",
    has_lumped_ancillary: false,
  }
}
