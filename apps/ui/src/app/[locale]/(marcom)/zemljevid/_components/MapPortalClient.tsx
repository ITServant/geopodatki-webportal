"use client"

import {
  computeCanonicalMergedFz,
  formatBoundaryStatusLabelSl,
  type AddressMatchPrecision,
  type InscribedRectResult,
  type ParcelSummaryV1,
  wgs84ToD96tm,
} from "@itservant/mod-cadastre"
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Combine,
  Compass,
  Droplets,
  FileText,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Route,
  Ruler,
  ShieldCheck,
  Star,
  X,
  Zap,
} from "lucide-react"
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
  Marker as MapLibreMarker,
} from "maplibre-gl"
import dynamic from "next/dynamic"
import { useSearchParams } from "next/navigation"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import type { BuildingUnitsPayload } from "@/components/map/BuildingUnitSelectorModal"
import {
  AddressOmnibox,
  type OmniboxSuggestion,
} from "@/components/search/AddressOmnibox"
import { TermHint } from "@/components/ui/TermHint"
import { trackUmamiEvent } from "@/lib/analytics"
import { authClient } from "@/lib/auth-client"
import {
  formatAreaGroupedNbspM2,
  formatBuildingsCountSl,
  formatDecimalSI,
  formatEur,
  formatMunicipalityDisplay,
  formatParcelsCountSl,
} from "@/lib/format-si"
import type {
  BuildingSummaryItem,
  DejanskaRabaItem,
  GeoJsonPolygonFeature,
  LinkedParcelItem,
  ParcelLookupResult,
  ParcelRegimesInfo,
  UtilityProximityItem,
} from "@/lib/gurs-wfs"
import { Link } from "@/lib/navigation"

import { LivingParcelStack } from "./LivingParcelStack"
import {
  applyMapMode,
  applyMapThemeTokens,
  buildOpenMapTilesStyle,
  type MapMode,
  readMapThemeTokens,
  SLOVENIA_BOUNDS,
  toWgs84,
} from "./map-style"
import { MapLayerLegend } from "./MapLayerLegend"
import type { MapLibreRuntime } from "./MapLibreLoader"

const MapLibreLoader = dynamic(
  async () => (await import("./MapLibreLoader")).MapLibreLoader,
  { ssr: false }
)

const BuildingUnitSelectorModal = dynamic(
  async () =>
    (await import("@/components/map/BuildingUnitSelectorModal"))
      .BuildingUnitSelectorModal,
  { ssr: false }
)

function subscribeDesktopMedia(cb: () => void) {
  const mq = window.matchMedia("(min-width: 768px)")
  mq.addEventListener("change", cb)

  return () => mq.removeEventListener("change", cb)
}

function getDesktopMediaSnapshot() {
  return window.matchMedia("(min-width: 768px)").matches
}

function getDesktopMediaServerSnapshot() {
  return false
}

interface PendingLocation {
  label: string
  coords: [number, number] | null
  isStreetOnly?: boolean
  streetBase?: string
  street?: string | null
  settlement?: string | null
  postalCode?: string | null
}

function syncUrlState(params: {
  q?: string | null
  ko?: number | null
  st?: string | null
  parcels?: string[] | null
  coords?: [number, number] | null
}): void {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  for (const k of ["q", "ko", "st", "parcels", "lat", "lon"]) {
    url.searchParams.delete(k)
  }
  if (params.q) url.searchParams.set("q", params.q)
  if (params.ko !== null && params.ko !== undefined) {
    url.searchParams.set("ko", String(params.ko))
  }
  if (params.st) url.searchParams.set("st", params.st)
  if (params.parcels && params.parcels.length >= 2) {
    url.searchParams.set(
      "parcels",
      params.parcels.map((s) => s.replaceAll("/", "-")).join(",")
    )
  }
  if (params.coords) {
    const [lon, lat] = toWgs84(params.coords)
    url.searchParams.set("lon", lon.toFixed(6))
    url.searchParams.set("lat", lat.toFixed(6))
  }
  window.history.replaceState(null, "", url.href)
}

interface HoveredParcelInfo {
  st: string
  area: number
  x: number
  y: number
}

interface MergedParcelItem {
  id: number | string
  ko: string
  st: string
  area: number
  areaGeom?: number
  existingFzPct?: number | null
  buildingFootprintM2?: number
  buildings?: {
    stavbaEid?: string | null
    stStavbe?: string | null
    areaM2?: number | null
  }[]
  geometry?: GeoJsonPolygonFeature | null
}

interface PilotExampleItem {
  title: string
  subtitle: string
  koId: number
  parcelNumber: string
  parcel: ParcelSummaryV1
}

const PILOT_EXAMPLES: PilotExampleItem[] = [
  {
    title: "1723/699 · Ljubljana Vič",
    subtitle: "k.o. Vič (1723) · 494 m² · urejena meja",
    koId: 1723,
    parcelNumber: "699",
    parcel: {
      schemaVersion: "1.0",
      eid: "100100000277540800",
      koId: 1723,
      koName: "Vič",
      municipality: "Ljubljana",
      parcelNumber: "699",
      areaOfficialM2: 494,
      boundaryStatus: "UREJENA",
      centroidD96TM: [459_889.03, 100_607.03],
      hasUnregisteredExtension: false,
      extensionDeltaPct: 0,
      dofEpoch: "DOF025",
      snapshotDate: "2026-12-01",
      nrpSplit: [
        {
          code: "SSse",
          label: "Stanovanjsko zemljišče",
          pct: 100,
          tone: "residential",
        },
      ],
    },
  },
  {
    title: "2606/100-7 · Koper Semedela",
    subtitle: "k.o. Semedela (2606) · 483 m² · urejena meja",
    koId: 2606,
    parcelNumber: "100/7",
    parcel: {
      schemaVersion: "1.0",
      eid: "100100000323504255",
      koId: 2606,
      koName: "Semedela",
      municipality: "Koper",
      parcelNumber: "100/7",
      areaOfficialM2: 483,
      boundaryStatus: "UREJENA",
      centroidD96TM: [398_791.68, 45_795.31],
      hasUnregisteredExtension: false,
      extensionDeltaPct: 0,
      dofEpoch: "DOF025",
      snapshotDate: "2026-12-01",
      nrpSplit: [
        {
          code: "SSse",
          label: "Stanovanjsko zemljišče",
          pct: 100,
          tone: "residential",
        },
      ],
    },
  },
]

interface DrawerParcelItem {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
}

const RECENT_PARCELS_KEY = "gp_recent_parcels_v1"
const WORKSPACE_PARCELS_KEY = "gp_workspace_parcels_v1"

const MAP_MODES: { id: MapMode; label: string }[] = [
  { id: "kataster", label: "Kataster" },
  { id: "ortofoto", label: "Letalski posnetek" },
  { id: "namenska", label: "Namenska raba" },
  { id: "omejitve", label: "Omejitve" },
]

type DrsvOverlayId = "flood" | "vvo" | "landslide" | "seismic"

const DRSV_OVERLAYS: {
  id: DrsvOverlayId
  label: string
  sourceLayer: "drsv_flood" | "drsv_vvo" | "geozs_landslide" | "arso_seismic"
  tileUrl: string
  swatch: string
}[] = [
  {
    id: "flood",
    label: "Poplavna nevarnost DRSV",
    sourceLayer: "drsv_flood",
    tileUrl:
      "/api/layers/overlay?layer=drsv_flood&bbox={bbox-epsg-3857}&width=512&height=512",
    swatch: "#2563EB",
  },
  {
    id: "vvo",
    label: "Vodovarstvena območja VVO",
    sourceLayer: "drsv_vvo",
    tileUrl:
      "/api/layers/overlay?layer=drsv_vvo&bbox={bbox-epsg-3857}&width=512&height=512",
    swatch: "#0D9488",
  },
  {
    id: "landslide",
    label: "Plazovitost GeoZS",
    sourceLayer: "geozs_landslide",
    tileUrl:
      "/api/layers/overlay?layer=geozs_landslide&bbox={bbox-epsg-3857}&width=512&height=512",
    swatch: "#8B5CF6",
  },
  {
    id: "seismic",
    label: "Potresna nevarnost (ARSO)",
    sourceLayer: "arso_seismic",
    tileUrl:
      "/api/layers/overlay?layer=arso_seismic&bbox={bbox-epsg-3857}&width=512&height=512",
    swatch: "#EF4444",
  },
]

let hazardsPmtilesAvailable: boolean | null = null
async function checkHazardsPmtiles(): Promise<boolean> {
  if (hazardsPmtilesAvailable !== null) return hazardsPmtilesAvailable
  try {
    const res = await fetch("/api/tiles/hazards.pmtiles", { method: "HEAD" })
    hazardsPmtilesAvailable = res.ok
  } catch {
    hazardsPmtilesAvailable = false
  }

  return hazardsPmtilesAvailable
}

let pmtilesRegistered = false

function ensurePmtilesProtocol(runtime: MapLibreRuntime): void {
  if (pmtilesRegistered || typeof window === "undefined") return
  try {
    runtime.setWorkerUrl("/maplibre-gl-worker.mjs")
    const protocol = new runtime.Protocol()
    runtime.addProtocol("pmtiles", protocol.tile)
    pmtilesRegistered = true
  } catch {
    // Protocol already registered in HMR
  }
}

function toApproxD96(lon: number, lat: number): [number, number] {
  return wgs84ToD96tm(lon, lat)
}

function findSampleParcel(
  koId: number,
  parcelNumber: string
): ParcelSummaryV1 | null {
  const normalized = parcelNumber.includes("/")
    ? parcelNumber
    : parcelNumber.replaceAll("-", "/")

  const fromExample = PILOT_EXAMPLES.find(
    (ex) =>
      ex.koId === koId &&
      (ex.parcelNumber === parcelNumber || ex.parcelNumber === normalized)
  )

  return fromExample?.parcel ?? null
}

function formatSelectedParcelsCount(count: number): string {
  const mod100 = count % 100
  if (mod100 === 1) return `${String(count)} parcela`
  if (mod100 === 2) return `${String(count)} parceli`
  if (mod100 === 3 || mod100 === 4) return `${String(count)} parcele`
  const mod10 = count % 10
  if (mod10 === 1 && mod100 !== 11) return `${String(count)} parcela`
  if (mod10 === 2 && mod100 !== 12) return `${String(count)} parceli`
  if ((mod10 === 3 || mod10 === 4) && mod100 !== 13 && mod100 !== 14) {
    return `${String(count)} parcele`
  }

  return `${String(count)} parcel`
}

function buildBuildabilitySummary(parcel: ParcelSummaryV1): string {
  if (parcel.nrpSplit.length === 0) {
    return "Namenska raba: podatek se še preverja v občinskem aktu"
  }

  return parcel.nrpSplit
    .map((seg) => {
      const pctStr = formatDecimalSI(
        seg.pct,
        Number.isSafeInteger(seg.pct) ? 0 : 1
      )
      if (seg.code.startsWith("S")) {
        return `${pctStr} % stavbno zemljišče`
      }
      if (seg.code.startsWith("K")) {
        return `${pctStr} % kmetijsko`
      }
      if (seg.code.startsWith("G")) {
        return `${pctStr} % gozdno`
      }

      return `${pctStr} % ${seg.label.toLowerCase()}`
    })
    .join(" · ")
}

async function fetchStreetHouseChips(
  streetBase: string,
  coords: [number, number] | null,
  signal?: AbortSignal
): Promise<OmniboxSuggestion[]> {
  const params = new URLSearchParams({ q: streetBase, limit: "10" })
  if (coords) {
    params.set("lon", String(coords[0]))
    params.set("lat", String(coords[1]))
    params.set("maxDistKm", "5")
  }
  const res = await fetch(`/api/search/suggest?${params.toString()}`, {
    signal,
  })
  if (!res.ok) return []
  const data = (await res.json()) as { suggestions?: OmniboxSuggestion[] }
  const seenNums = new Set<string>()
  const chips: OmniboxSuggestion[] = []
  for (const item of data.suggestions ?? []) {
    const hn = item.housenumber?.trim()
    if (!hn || seenNums.has(hn)) continue
    seenNums.add(hn)
    chips.push(item)
    if (chips.length >= 6) break
  }

  return chips
}

function updateActiveParcelGeo(
  map: MapLibreMap | null,
  parcelGeo: GeoJsonPolygonFeature | null,
  buildingGeos: GeoJsonPolygonFeature[],
  neighborGeos: GeoJsonPolygonFeature[],
  linkedParcels: LinkedParcelItem[] = []
): void {
  if (!map) return
  const activeSrc = map.getSource("active-parcel-geo") as
    | GeoJSONSource
    | undefined
  if (activeSrc) {
    const features: GeoJsonPolygonFeature[] = []
    if (linkedParcels.length > 0) {
      for (const lp of linkedParcels) {
        features.push({
          ...lp.geometry,
          properties: { ...lp.geometry.properties, layerKind: "parcel" },
        })
      }
    } else if (parcelGeo) {
      features.push({
        ...parcelGeo,
        properties: { ...parcelGeo.properties, layerKind: "parcel" },
      })
    }
    for (const b of buildingGeos) {
      features.push({
        ...b,
        properties: { ...b.properties, layerKind: "building" },
      })
    }
    activeSrc.setData({
      type: "FeatureCollection",
      features,
    } as unknown as Parameters<GeoJSONSource["setData"]>[0])
  }
  const neighborSrc = map.getSource("live-neighbors-geo") as
    | GeoJSONSource
    | undefined
  if (neighborSrc && neighborGeos.length > 0) {
    neighborSrc.setData({
      type: "FeatureCollection",
      features: neighborGeos,
    } as unknown as Parameters<GeoJSONSource["setData"]>[0])
  }
}

function pointInWgsRing(
  lon: number,
  lat: number,
  ring: [number, number][]
): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]
    const yi = ring[i]![1]
    const xj = ring[j]![0]
    const yj = ring[j]![1]
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }

  return inside
}

function distToSegmentDeg(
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

function computeParcelBboxCenter(geo: GeoJsonPolygonFeature): [number, number] {
  const ring = geo.geometry.coordinates[0] ?? []
  if (ring.length === 0) return [14.505751, 46.056946]
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of ring) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

function computeMinEdgeDist(
  gx: number,
  gy: number,
  ring: [number, number][]
): number {
  let minEdgeDist = Infinity
  for (let k = 0; k < ring.length - 1; k++) {
    const d = distToSegmentDeg(
      gx,
      gy,
      ring[k]![0],
      ring[k]![1],
      ring[k + 1]![0],
      ring[k + 1]![1]
    )
    if (d < minEdgeDist) minEdgeDist = d
  }

  return minEdgeDist
}

function computeRingBounds(ring: [number, number][]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of ring) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  return { minX, minY, maxX, maxY }
}

function findInscribedCenter(
  ring: [number, number][],
  minX: number,
  minY: number,
  spanX: number,
  spanY: number
) {
  let bestX = minX + spanX / 2
  let bestY = minY + spanY / 2
  let bestDist = 0
  const steps = 9

  for (let ix = 1; ix < steps; ix++) {
    const gx = minX + (spanX * ix) / steps
    for (let iy = 1; iy < steps; iy++) {
      const gy = minY + (spanY * iy) / steps
      if (pointInWgsRing(gx, gy, ring)) {
        const minEdgeDist = computeMinEdgeDist(gx, gy, ring)
        if (minEdgeDist > bestDist) {
          bestDist = minEdgeDist
          bestX = gx
          bestY = gy
        }
      }
    }
  }

  return { bestX, bestY, bestDist }
}

function computeInscribedBoxRing(
  geo: GeoJsonPolygonFeature
): [number, number][] | null {
  const ring = geo.geometry.coordinates[0] ?? []
  if (ring.length < 3) return null

  const { minX, minY, maxX, maxY } = computeRingBounds(ring)
  const spanX = maxX - minX
  const spanY = maxY - minY
  if (spanX <= 0 || spanY <= 0) return null

  const { bestX, bestY, bestDist } = findInscribedCenter(
    ring,
    minX,
    minY,
    spanX,
    spanY
  )

  let rx = bestDist > 0 ? bestDist * 0.55 : spanX * 0.2
  let ry = bestDist > 0 ? bestDist * 0.55 : spanY * 0.2
  rx = Math.min(rx, spanX * 0.3)
  ry = Math.min(ry, spanY * 0.3)

  for (let attempt = 0; attempt < 5; attempt++) {
    const allInside =
      pointInWgsRing(bestX - rx, bestY - ry, ring) &&
      pointInWgsRing(bestX + rx, bestY - ry, ring) &&
      pointInWgsRing(bestX + rx, bestY + ry, ring) &&
      pointInWgsRing(bestX - rx, bestY + ry, ring)
    if (allInside) break
    rx *= 0.65
    ry *= 0.65
  }

  return [
    [bestX - rx, bestY - ry],
    [bestX + rx, bestY - ry],
    [bestX + rx, bestY + ry],
    [bestX - rx, bestY + ry],
    [bestX - rx, bestY - ry],
  ]
}

function updateSelectedSketch(
  map: MapLibreMap | null,
  parcelGeometry: GeoJsonPolygonFeature | null,
  centroidD96: [number, number] | null,
  inscribedRect?: InscribedRectResult | null
): void {
  if (!map) return
  const src = map.getSource("selected-sketch") as GeoJSONSource | undefined
  if (!src) return
  const inscribedRing =
    inscribedRect?.polygon4326 && inscribedRect.polygon4326.length >= 4
      ? inscribedRect.polygon4326
      : parcelGeometry
        ? computeInscribedBoxRing(parcelGeometry)
        : null

  let ring: [number, number][] | null = inscribedRing
  if (!ring && centroidD96) {
    const [lon, lat] = toWgs84(centroidD96)
    const dx = 0.00009
    const dy = 0.00006
    ring = [
      [lon - dx, lat - dy],
      [lon + dx, lat - dy],
      [lon + dx, lat + dy],
      [lon - dx, lat + dy],
      [lon - dx, lat - dy],
    ]
  }

  if (!ring) {
    src.setData({ type: "FeatureCollection", features: [] })

    return
  }

  src.setData({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { label: "Zazidljivi okvir" },
        geometry: {
          type: "Polygon",
          coordinates: [ring],
        },
      },
    ],
  })
}

export function MapPortalClient({
  dofArchiveEnabled: _dofArchiveEnabled,
  bundlePriceEur = 19.9,
  deepOpnPriceEur = 39.9,
  dxfPriceEur = 9.9,
}: {
  readonly dofArchiveEnabled: boolean
  readonly showIntroBanner?: boolean
  readonly bundlePriceEur?: number
  readonly deepOpnPriceEur?: number
  readonly dxfPriceEur?: number
}) {
  const searchParams = useSearchParams()
  const { data: authSession } = authClient.useSession()
  const isDesktop = useSyncExternalStore(
    subscribeDesktopMedia,
    getDesktopMediaSnapshot,
    getDesktopMediaServerSnapshot
  )
  const [userRequestedMap, setUserRequestedMap] = useState(false)
  const shouldMountMap = isDesktop || userRequestedMap
  const [mapRuntime, setMapRuntime] = useState<MapLibreRuntime | null>(null)
  const mapRuntimeRef = useRef<MapLibreRuntime | null>(null)
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const hoveredIdRef = useRef<number | string | null>(null)
  const selectedIdsRef = useRef<Set<number | string>>(new Set())

  const handleMapRuntimeReady = useCallback((runtime: MapLibreRuntime) => {
    mapRuntimeRef.current = runtime
    setMapRuntime(runtime)
  }, [])

  const initialQuery = searchParams.get("q") ?? ""
  const initialKo = Number(searchParams.get("ko") ?? "")
  const initialSt = searchParams.get("st") ?? ""
  const initialParcelsRaw = searchParams.get("parcels") ?? ""
  const initialParcels = initialParcelsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.includes("/") ? s : s.replaceAll("-", "/")))
    .slice(0, 5)
  const initialLat = Number(searchParams.get("lat") ?? "")
  const initialLon = Number(searchParams.get("lon") ?? "")
  const hasExplicitCoords =
    Number.isFinite(initialLon) &&
    Number.isFinite(initialLat) &&
    initialLon !== 0 &&
    initialLat !== 0
  const initialSample =
    Number.isSafeInteger(initialKo) && initialSt
      ? findSampleParcel(initialKo, initialSt)
      : null

  const [isMapMoving, setIsMapMoving] = useState(false)
  const [isPreparingPdf, setIsPreparingPdf] = useState(false)
  const [isNavigatingPovzetek, setIsNavigatingPovzetek] = useState(false)
  const [isNavigatingAnaliza, setIsNavigatingAnaliza] = useState(false)
  const [mapMode, setMapMode] = useState<MapMode>("kataster")

  const downloadPdfWithProgress = async (url: string, filename: string) => {
    if (isPreparingPdf) return
    setIsPreparingPdf(true)
    try {
      const res = await fetch(url)
      if (!res.ok) {
        window.open(url, "_blank", "noopener,noreferrer")

        return
      }
      const blob = await res.blob()
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = objectUrl
      anchor.download = filename
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => {
        URL.revokeObjectURL(objectUrl)
      }, 4000)
    } catch {
      window.open(url, "_blank", "noopener,noreferrer")
    } finally {
      setIsPreparingPdf(false)
    }
  }
  const [activeDrsvOverlays, setActiveDrsvOverlays] = useState<
    Record<DrsvOverlayId, boolean>
  >({
    flood: false,
    vvo: false,
    landslide: false,
    seismic: false,
  })
  const [extraLayersOpen, setExtraLayersOpen] = useState(false)
  const extraLayersRef = useRef<HTMLDivElement | null>(null)
  const [mergeMode, setMergeMode] = useState(false)
  const [pmtilesFallbackActive, setPmtilesFallbackActive] = useState(false)
  const [overlayUpstreamError, setOverlayUpstreamError] = useState(false)

  useEffect(() => {
    if (!extraLayersOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (
        extraLayersRef.current &&
        !extraLayersRef.current.contains(e.target as Node)
      ) {
        setExtraLayersOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExtraLayersOpen(false)
      }
    }
    document.addEventListener("mousedown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("mousedown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [extraLayersOpen])

  const toggleDrsvOverlay = (id: DrsvOverlayId) => {
    setActiveDrsvOverlays((prev) => {
      switch (id) {
        case "flood":
          return { ...prev, flood: !prev.flood }
        case "vvo":
          return { ...prev, vvo: !prev.vvo }
        case "landslide":
          return { ...prev, landslide: !prev.landslide }
        case "seismic":
          return { ...prev, seismic: !prev.seismic }
      }
    })
  }

  const isDrsvActive = (id: DrsvOverlayId): boolean => {
    switch (id) {
      case "flood":
        return activeDrsvOverlays.flood
      case "vvo":
        return activeDrsvOverlays.vvo
      case "landslide":
        return activeDrsvOverlays.landslide
      case "seismic":
        return activeDrsvOverlays.seismic
    }
  }
  const [mergedParcels, setMergedParcels] = useState<MergedParcelItem[]>([])
  const [hoveredParcel, setHoveredParcel] = useState<HoveredParcelInfo | null>(
    null
  )
  const [matchedParcel, setMatchedParcel] = useState<ParcelSummaryV1 | null>(
    initialSample
  )
  const [matchedDeepOpnStatus, setMatchedDeepOpnStatus] = useState<
    "eligible" | "partial" | "ineligible" | "unknown"
  >("unknown")
  const [matchedBuildings, setMatchedBuildings] = useState<
    BuildingSummaryItem[] | null
  >(null)
  const [addressMatchPrecision, setAddressMatchPrecision] =
    useState<AddressMatchPrecision | null>(null)
  const [unitSelectorData, setUnitSelectorData] =
    useState<BuildingUnitsPayload | null>(null)
  const [matchedLinkedParcels, setMatchedLinkedParcels] = useState<
    LinkedParcelItem[]
  >([])
  const [matchedInscribedRect, setMatchedInscribedRect] =
    useState<InscribedRectResult | null>(null)
  const [_matchedDejanskaRaba, setMatchedDejanskaRaba] = useState<
    DejanskaRabaItem[]
  >([])
  const [matchedUtilities, setMatchedUtilities] = useState<
    UtilityProximityItem[]
  >([])
  const [matchedRegimes, setMatchedRegimes] =
    useState<ParcelRegimesInfo | null>(null)
  const [matchedBonitete, setMatchedBonitete] = useState<
    ParcelLookupResult["bonitete"]
  >([])
  const [matchedTerrain, setMatchedTerrain] = useState<
    ParcelLookupResult["terrain"] | null
  >(null)
  const [recentParcels, setRecentParcels] = useState<DrawerParcelItem[]>([])
  const [favoriteParcels, setFavoriteParcels] = useState<DrawerParcelItem[]>([])

  useEffect(() => {
    const hydrateFromStorage = () => {
      try {
        const rawRecent = window.localStorage.getItem(RECENT_PARCELS_KEY)
        if (rawRecent) {
          const parsed = JSON.parse(rawRecent) as DrawerParcelItem[]
          if (Array.isArray(parsed)) {
            setRecentParcels(parsed.slice(0, 5))
          }
        }
      } catch {
        // Ignore malformed localStorage
      }
      try {
        const rawFav = window.localStorage.getItem(WORKSPACE_PARCELS_KEY)
        if (rawFav) {
          const parsed = JSON.parse(rawFav) as {
            eid?: string
            koId?: number
            koName?: string
            parcelNumber?: string
            municipality?: string
            areaOfficialM2?: number
            favourite?: boolean
          }[]
          if (Array.isArray(parsed)) {
            setFavoriteParcels(
              parsed
                .filter(
                  (x) => x.koId && x.parcelNumber && x.favourite !== false
                )
                .map((x) => ({
                  eid: x.eid ?? `${String(x.koId)}-${x.parcelNumber}`,
                  koId: Number(x.koId),
                  koName: x.koName ?? "",
                  parcelNumber: String(x.parcelNumber),
                  municipality: x.municipality ?? "",
                  areaOfficialM2: Number(x.areaOfficialM2 ?? 0),
                }))
            )
          }
        }
      } catch {
        // Ignore malformed localStorage
      }
    }

    queueMicrotask(hydrateFromStorage)
  }, [])
  const [drawerListTab, setDrawerListTab] = useState<"recent" | "favorites">(
    "recent"
  )
  const [matchedTotalAreaM2, setMatchedTotalAreaM2] = useState<number | null>(
    null
  )
  const [matchedExistingFzPct, setMatchedExistingFzPct] = useState<
    number | null
  >(null)
  const [showCombinedParcels, setShowCombinedParcels] = useState(false)
  const [showMergedSummary, setShowMergedSummary] = useState(false)
  const [savedMergedGroup, setSavedMergedGroup] = useState(false)
  const lookupAbortRef = useRef<AbortController | null>(null)
  const lookupSeqRef = useRef(0)
  const mapModeRef = useRef<MapMode>(mapMode)
  const [pendingLocation, setPendingLocation] =
    useState<PendingLocation | null>(() => {
      if (initialSample) return null
      if (initialQuery || hasExplicitCoords) {
        return {
          label: initialQuery || "Izbrana lokacija",
          coords: hasExplicitCoords ? toWgs84([initialLon, initialLat]) : null,
        }
      }

      return null
    })
  const [sheetState, setSheetState] = useState<"peek" | "expanded" | "closed">(
    initialSample ||
      initialQuery ||
      hasExplicitCoords ||
      (Number.isSafeInteger(initialKo) && Boolean(initialSt))
      ? "peek"
      : "closed"
  )
  const [selectedSkuFromUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null
    const params = new URLSearchParams(window.location.search)

    return params.get("sku")
  })
  const [houseNumberInput, setHouseNumberInput] = useState("")
  const [houseSearchBusy, setHouseSearchBusy] = useState(false)
  const [isResolvingParcel, setIsResolvingParcel] = useState(false)
  const [hoveredPilotEid, setHoveredPilotEid] = useState<string | null>(null)
  const overviewMarkersRef = useRef<
    Map<string, { marker: MapLibreMarker; el: HTMLButtonElement }>
  >(new Map())
  const [houseSearchError, setHouseSearchError] = useState<string | null>(null)
  const [streetHouseChips, setStreetHouseChips] = useState<OmniboxSuggestion[]>(
    []
  )

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(WORKSPACE_PARCELS_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as DrawerParcelItem[]
      if (Array.isArray(parsed) && parsed.length > 0) {
        queueMicrotask(() => {
          setFavoriteParcels(parsed)
        })
      }
    } catch {
      // Ignore storage errors
    }
  }, [])

  useEffect(() => {
    if (!authSession?.user) return
    let active = true
    async function syncSavedParcels() {
      try {
        const r = await fetch("/api/account/saved-parcels")
        if (!r.ok || !active) return
        const payload = (await r.json()) as {
          items?: {
            parcelEid: string
            koId: number
            koName: string | null
            parcelNumber: string
            municipality: string | null
            areaM2: number | null
          }[]
        }
        const serverItems = (payload.items ?? []).map((it) => ({
          eid: it.parcelEid,
          koId: it.koId,
          koName: it.koName ?? "",
          parcelNumber: it.parcelNumber,
          municipality: it.municipality ?? "",
          areaOfficialM2: it.areaM2 ?? 0,
        }))
        const serverKeys = new Set(
          serverItems.map((it) => `${String(it.koId)}:${it.parcelNumber}`)
        )
        const toUpload = favoriteParcels.filter(
          (it) => !serverKeys.has(`${String(it.koId)}:${it.parcelNumber}`)
        )
        if (toUpload.length > 0) {
          await fetch("/api/account/saved-parcels", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              items: toUpload.map((it) => ({
                parcelEid: it.eid,
                koId: it.koId,
                koName: it.koName,
                parcelNumber: it.parcelNumber,
                municipality: it.municipality,
                areaM2: it.areaOfficialM2,
              })),
            }),
          })
        }
        if (active) {
          const merged = [...serverItems, ...toUpload]
          setFavoriteParcels(merged)
          try {
            window.localStorage.setItem(
              WORKSPACE_PARCELS_KEY,
              JSON.stringify(
                merged.map((it) => ({
                  ...it,
                  favourite: true,
                  rejected: false,
                  askingPriceEur: "",
                  listingUrl: "",
                  selectedForCompare: false,
                  selectedForMerge: false,
                }))
              )
            )
          } catch {
            // Ignore storage errors
          }
        }
      } catch {
        // Ignore network errors for guest/offline users
      }
    }
    syncSavedParcels()

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession?.user])

  const recordRecentParcel = useCallback((parcel: ParcelSummaryV1) => {
    const entry: DrawerParcelItem = {
      eid: parcel.eid,
      koId: parcel.koId,
      koName: parcel.koName,
      parcelNumber: parcel.parcelNumber,
      municipality: parcel.municipality,
      areaOfficialM2: parcel.areaOfficialM2,
    }
    setRecentParcels((prev) => {
      const next = [
        entry,
        ...prev.filter(
          (p) =>
            !(p.koId === entry.koId && p.parcelNumber === entry.parcelNumber)
        ),
      ].slice(0, 5)
      try {
        window.localStorage.setItem(RECENT_PARCELS_KEY, JSON.stringify(next))
      } catch {
        // Ignore
      }

      return next
    })
  }, [])

  const toggleFavoriteParcel = useCallback(
    (parcel: ParcelSummaryV1) => {
      const exists = favoriteParcels.some(
        (p) => p.koId === parcel.koId && p.parcelNumber === parcel.parcelNumber
      )
      setFavoriteParcels((prev) => {
        const next = exists
          ? prev.filter(
              (p) =>
                !(
                  p.koId === parcel.koId &&
                  p.parcelNumber === parcel.parcelNumber
                )
            )
          : [
              {
                eid: parcel.eid,
                koId: parcel.koId,
                koName: parcel.koName,
                parcelNumber: parcel.parcelNumber,
                municipality: parcel.municipality,
                areaOfficialM2: parcel.areaOfficialM2,
              },
              ...prev,
            ]
        try {
          const existingRaw = window.localStorage.getItem(WORKSPACE_PARCELS_KEY)
          const existingList = existingRaw
            ? (JSON.parse(existingRaw) as Record<string, unknown>[])
            : []
          const filtered = existingList.filter(
            (x) =>
              !(
                Number(x.koId) === parcel.koId &&
                String(x.parcelNumber) === parcel.parcelNumber
              )
          )
          const updatedStorage = exists
            ? filtered
            : [
                {
                  eid: parcel.eid,
                  koId: parcel.koId,
                  koName: parcel.koName,
                  parcelNumber: parcel.parcelNumber,
                  municipality: parcel.municipality,
                  areaOfficialM2: parcel.areaOfficialM2,
                  favourite: true,
                  rejected: false,
                  askingPriceEur: "",
                  listingUrl: "",
                  selectedForCompare: false,
                  selectedForMerge: false,
                },
                ...filtered,
              ]
          window.localStorage.setItem(
            WORKSPACE_PARCELS_KEY,
            JSON.stringify(updatedStorage)
          )
        } catch {
          // Ignore
        }

        return next
      })

      const syncRemote = async () => {
        try {
          const res = exists
            ? await fetch("/api/account/saved-parcels", {
                method: "DELETE",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  koId: parcel.koId,
                  parcelNumber: parcel.parcelNumber,
                }),
              })
            : await fetch("/api/account/saved-parcels", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  parcelEid: parcel.eid,
                  koId: parcel.koId,
                  koName: parcel.koName,
                  parcelNumber: parcel.parcelNumber,
                  municipality: parcel.municipality,
                  areaM2: parcel.areaOfficialM2,
                }),
              })
          if (!res.ok && res.status !== 401) {
            let errorText = ""
            try {
              errorText = await res.text()
            } catch {
              // Ignore body read error
            }
            console.warn("[saved-parcels] sync failed:", res.status, errorText)
          }
        } catch {
          // Ignore for guest/offline users
        }
      }
      syncRemote()
    },
    [favoriteParcels]
  )
  const [searchInputQuery, setSearchInputQuery] = useState(initialQuery)
  const houseInputRef = useRef<HTMLInputElement | null>(null)
  const houseLookupAbortRef = useRef<AbortController | null>(null)
  const houseLookupSeqRef = useRef(0)
  const pendingGeoRef = useRef<ParcelLookupResult | null>(null)
  const initialMountRef = useRef({
    initialKo,
    initialSt,
    initialParcels,
    initialLon,
    initialLat,
    initialQuery,
    hasExplicitCoords,
    initialSample,
  })

  const mergeModeRef = useRef(mergeMode)
  useEffect(() => {
    mergeModeRef.current = mergeMode
  }, [mergeMode])

  useEffect(() => {
    if (mergedParcels.length < 2) return
    const primary = mergedParcels[0]
    if (!primary) return
    const koNum = Number(primary.ko)
    const firstGeom = primary.geometry
    const coords = firstGeom ? computeParcelBboxCenter(firstGeom) : null
    syncUrlState({
      ko: Number.isSafeInteger(koNum) ? koNum : null,
      st: primary.st,
      parcels: mergedParcels.map((p) => p.st),
      coords,
    })
  }, [mergedParcels])

  const syncSelectedFeatureStates = useCallback((ids: (number | string)[]) => {
    const map = mapRef.current
    if (!map) return
    for (const oldId of selectedIdsRef.current) {
      map.setFeatureState(
        { source: "kn_parcels", sourceLayer: "parcels", id: oldId },
        { selected: false }
      )
    }
    const nextSet = new Set<number | string>(ids)
    for (const id of nextSet) {
      map.setFeatureState(
        { source: "kn_parcels", sourceLayer: "parcels", id },
        { selected: true }
      )
    }
    selectedIdsRef.current = nextSet
  }, [])

  const flyToCoordinates = useCallback(
    (coords: [number, number], zoom = 16.5) => {
      const map = mapRef.current
      if (!map) return
      const [lon, lat] = toWgs84(coords)
      map.flyTo({
        center: [lon, lat],
        zoom: Math.max(map.getZoom(), zoom),
        duration: 750,
        essential: true,
      })
    },
    []
  )

  const lookupAndHighlightParcel = useCallback(
    async (
      query:
        | {
            ko: number
            st: string
            preserveLabel?: string
            suppressNotFoundError?: boolean
          }
        | {
            lon: number
            lat: number
            address?: string
            street?: string
            housenumber?: string
            isHouse?: boolean
            preserveLabel?: string
            suppressNotFoundError?: boolean
          }
        | {
            stavbaEid?: string
            ko?: number
            stStavbe?: string
            preserveLabel?: string
            suppressNotFoundError?: boolean
          }
    ): Promise<ParcelLookupResult | null> => {
      const startedAt = Date.now()
      let resolvedOk = false
      setIsResolvingParcel(true)
      const seq = ++lookupSeqRef.current
      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort()
      }
      lookupAbortRef.current = new AbortController()

      try {
        const params = new URLSearchParams()
        if ("st" in query) {
          params.set("ko", String(query.ko))
          params.set("st", query.st)
        } else if ("lon" in query) {
          params.set("lon", String(query.lon))
          params.set("lat", String(query.lat))
          if (query.address) params.set("address", query.address)
          if (query.street) params.set("street", query.street)
          if (query.housenumber) params.set("housenumber", query.housenumber)
          if (query.isHouse) params.set("isHouse", "1")
        } else {
          if (query.stavbaEid) params.set("stavbaEid", query.stavbaEid)
          if (query.ko !== undefined) params.set("ko", String(query.ko))
          if (query.stStavbe) params.set("stStavbe", query.stStavbe)
        }
        const res = await fetch(`/api/parcels/lookup?${params.toString()}`, {
          signal: lookupAbortRef.current.signal,
        })
        if (!res.ok) {
          if (seq === lookupSeqRef.current && !query.suppressNotFoundError) {
            trackUmamiEvent("search_no_results", { type: "parcel" })
            setHouseSearchError(
              "Na izbrani točki parcela ni bila najdena — kliknite parcelo na zemljevidu."
            )
          }

          return null
        }
        if (seq !== lookupSeqRef.current) return null
        const searchSource: "map" | "address" | "parcel" =
          "st" in query ? "parcel" : "lon" in query ? "address" : "map"
        trackUmamiEvent("parcel_search", { search_source: searchSource })
        const rawPayload = (await res.json()) as
          | ParcelLookupResult
          | {
              unconfirmedHouseMatch: true
              addressMatchPrecision: "approximate_area"
              lon: number
              lat: number
            }
        if (
          "unconfirmedHouseMatch" in rawPayload &&
          rawPayload.unconfirmedHouseMatch
        ) {
          setMatchedParcel(null)
          setMatchedDeepOpnStatus("unknown")
          setMatchedBuildings(null)
          setAddressMatchPrecision("approximate_area")
          updateActiveParcelGeo(mapRef.current, null, [], [])
          flyToCoordinates([rawPayload.lon, rawPayload.lat], 17.5)
          setHouseSearchError(
            "Točne parcelne povezave za hišno številko ni bilo mogoče samodejno potrditi — kliknite ustrezno parcelo na zemljevidu."
          )

          return null
        }
        resolvedOk = true
        const data = rawPayload as ParcelLookupResult
        setMatchedParcel(data.parcel)
        setMatchedDeepOpnStatus(data.deepOpnStatus ?? "unknown")
        setMatchedBuildings(data.buildings)
        setAddressMatchPrecision(data.addressMatchPrecision ?? null)
        const firstBldg = data.buildings[0]
        if (firstBldg?.stStavbe || firstBldg?.stavbaEid) {
          const bldgEid =
            firstBldg.stavbaEid ||
            `${String(data.parcel.koId)}-${String(firstBldg.stStavbe)}`
          try {
            const unitsRes = await fetch(
              `/api/buildings/${encodeURIComponent(bldgEid)}/units`,
              { signal: lookupAbortRef.current.signal }
            )
            if (unitsRes.ok) {
              const payload = (await unitsRes.json()) as BuildingUnitsPayload
              if (payload.building.unitsCount >= 2) {
                setUnitSelectorData(payload)
              }
            }
          } catch {
            // Non-blocking unit selector check
          }
        }
        setMatchedLinkedParcels(data.linkedParcels ?? [])
        setMatchedInscribedRect(data.inscribedRect ?? null)
        setMatchedDejanskaRaba(data.dejanskaRaba ?? [])
        setMatchedUtilities(data.utilities ?? [])
        setMatchedRegimes(data.regimes ?? null)
        setMatchedBonitete(data.bonitete ?? [])
        setMatchedTerrain(data.terrain ?? null)
        setMatchedTotalAreaM2(data.totalAreaOfficialM2 ?? null)
        setMatchedExistingFzPct(data.existingFzPct ?? null)
        recordRecentParcel(data.parcel)
        setShowCombinedParcels(false)
        setPendingLocation(null)
        setHouseSearchError(null)
        if (!query.preserveLabel) {
          setSearchInputQuery(
            `${data.parcel.koName} (${String(data.parcel.koId)}), parcela ${data.parcel.parcelNumber}`
          )
        }
        pendingGeoRef.current = data
        updateSelectedSketch(
          mapRef.current,
          data.parcelGeometry,
          data.parcel.centroidD96TM,
          data.inscribedRect
        )
        updateActiveParcelGeo(
          mapRef.current,
          data.parcelGeometry,
          data.buildingGeometries,
          data.neighborParcels,
          data.linkedParcels
        )
        if (mapRef.current) {
          const targetWgsForFly = data.parcelGeometry
            ? computeParcelBboxCenter(data.parcelGeometry)
            : toWgs84(data.parcel.centroidD96TM)
          flyToCoordinates(targetWgsForFly, 16.5)
        }
        const targetWgs = data.parcelGeometry
          ? computeParcelBboxCenter(data.parcelGeometry)
          : toWgs84(data.parcel.centroidD96TM)
        syncUrlState({
          ko: data.parcel.koId,
          st: data.parcel.parcelNumber,
          coords: targetWgs,
        })
        setSheetState("peek")

        return data
      } catch {
        return null
      } finally {
        if (resolvedOk) {
          const elapsed = Date.now() - startedAt
          if (elapsed < 350) {
            await new Promise((r) => setTimeout(r, 350 - elapsed))
          }
        }
        if (seq === lookupSeqRef.current) {
          setIsResolvingParcel(false)
        }
      }
    },
    [flyToCoordinates]
  )

  const selectSampleParcel = useCallback(
    (parcel: ParcelSummaryV1, coords?: [number, number] | null) => {
      setMatchedParcel(parcel)
      setMatchedDeepOpnStatus("unknown")
      setMatchedBuildings(null)
      setMatchedLinkedParcels([])
      setMatchedInscribedRect(null)
      setMatchedDejanskaRaba([])
      setMatchedUtilities([])
      setMatchedTotalAreaM2(null)
      setMatchedExistingFzPct(null)
      setShowCombinedParcels(false)
      setPendingLocation(null)
      setHouseSearchError(null)
      setSearchInputQuery(
        `${parcel.koName} (${String(parcel.koId)}), parcela ${parcel.parcelNumber}`
      )
      const targetCoords = coords ?? toWgs84(parcel.centroidD96TM)
      flyToCoordinates(targetCoords, 17.4)
      updateSelectedSketch(mapRef.current, null, parcel.centroidD96TM)
      syncUrlState({
        ko: parcel.koId,
        st: parcel.parcelNumber,
        coords: targetCoords,
      })
      setSheetState("peek")
    },
    [flyToCoordinates]
  )

  const handleSelectPilotExample = useCallback(
    async (ex: PilotExampleItem) => {
      setHouseSearchError(null)
      setPendingLocation(null)
      setSearchInputQuery(
        `${ex.parcel.koName} (${String(ex.koId)}), parcela ${ex.parcelNumber}`
      )
      setSheetState("peek")
      setIsResolvingParcel(true)
      try {
        const resolved = await lookupAndHighlightParcel({
          ko: ex.koId,
          st: ex.parcelNumber,
        })
        if (!resolved) {
          selectSampleParcel(ex.parcel)
        }
      } finally {
        setIsResolvingParcel(false)
      }
    },
    [lookupAndHighlightParcel, selectSampleParcel]
  )

  const resolveKoStSuggestion = useCallback(
    async (
      koId: number,
      parcelNumber: string,
      addressLabel: string,
      centroid: [number, number] | null
    ) => {
      setIsResolvingParcel(true)
      try {
        const resolved = await lookupAndHighlightParcel({
          ko: koId,
          st: parcelNumber,
          preserveLabel: addressLabel,
        })
        if (resolved) return
        const sample = findSampleParcel(koId, parcelNumber)
        if (sample) {
          selectSampleParcel(sample, centroid)
        }
      } finally {
        setIsResolvingParcel(false)
      }
    },
    [lookupAndHighlightParcel, selectSampleParcel]
  )

  const handleSelectSuggestion = useCallback(
    (item: OmniboxSuggestion) => {
      trackUmamiEvent("parcel_selected", {
        search_source:
          item.koId !== null && item.parcelNumber ? "parcel" : "address",
      })
      setHouseSearchError(null)
      setSearchInputQuery(item.addressLabel)
      const isStreetOnly =
        (item.kind === "street" || item.kind === "settlement") &&
        !item.housenumber?.trim()
      if (item.centroid) {
        flyToCoordinates(item.centroid, isStreetOnly ? 16.2 : 17.2)
      }
      if (item.koId !== null && item.parcelNumber) {
        setSheetState("peek")
        void resolveKoStSuggestion(
          item.koId,
          item.parcelNumber,
          item.addressLabel,
          item.centroid
        )

        return
      }
      const isHouse = item.kind === "house" || Boolean(item.housenumber?.trim())

      if (isHouse && item.centroid) {
        const [lon, lat] = toWgs84(item.centroid)
        setMatchedParcel(null)
        setMatchedDeepOpnStatus("unknown")
        setMatchedBuildings(null)
        setIsResolvingParcel(true)
        setPendingLocation({
          label: item.addressLabel,
          coords: [lon, lat],
          isStreetOnly: false,
        })
        syncUrlState({
          q: item.addressLabel,
          coords: [lon, lat],
        })
        setSheetState("peek")
        async function resolveHouseParcel() {
          const hasStavbaFallback = Boolean(
            item.stavbaEid || (item.koId !== null && item.stStavbe)
          )
          try {
            let lookupResult: ParcelLookupResult | null = hasStavbaFallback
              ? await lookupAndHighlightParcel({
                  stavbaEid: item.stavbaEid ?? undefined,
                  ko: item.koId ?? undefined,
                  stStavbe: item.stStavbe ?? undefined,
                  preserveLabel: item.addressLabel,
                  suppressNotFoundError: true,
                })
              : null
            if (!lookupResult) {
              lookupResult = await lookupAndHighlightParcel({
                lon,
                lat,
                address: item.addressLabel,
                street: item.street ?? undefined,
                housenumber: item.housenumber ?? undefined,
                isHouse: true,
                preserveLabel: item.addressLabel,
              })
            }
            const fallbackBldgEid =
              item.stavbaEid ||
              (item.koId !== null && item.stStavbe
                ? `${String(item.koId)}-${String(item.stStavbe)}`
                : null)
            if (
              fallbackBldgEid &&
              (!lookupResult || lookupResult.buildings.length === 0)
            ) {
              try {
                const unitsRes = await fetch(
                  `/api/buildings/${encodeURIComponent(fallbackBldgEid)}/units`
                )
                if (unitsRes.ok) {
                  const payload =
                    (await unitsRes.json()) as BuildingUnitsPayload
                  if (payload.building.unitsCount >= 2) {
                    setUnitSelectorData(payload)
                  }
                }
              } catch {
                // Non-blocking unit selector check
              }
            }
          } finally {
            setIsResolvingParcel(false)
          }
        }
        resolveHouseParcel()

        return
      }

      updateSelectedSketch(mapRef.current, null, null)
      updateActiveParcelGeo(mapRef.current, null, [], [])
      setMatchedParcel(null)
      setMatchedDeepOpnStatus("unknown")
      setMatchedBuildings(null)
      const streetBase =
        item.street || item.addressLabel.split(",", 1)[0]?.trim() || ""
      setHouseNumberInput("")
      setPendingLocation({
        label: item.addressLabel,
        coords: item.centroid ? toWgs84(item.centroid) : null,
        isStreetOnly,
        streetBase,
        street: item.street ?? null,
        settlement: item.settlement ?? null,
        postalCode: item.postalCode ?? null,
      })
      syncUrlState({
        q: item.addressLabel,
        ko: item.koId,
        st: item.parcelNumber,
        coords: item.centroid,
      })
      setSheetState("peek")
      if (isStreetOnly) {
        requestAnimationFrame(() => {
          houseInputRef.current?.focus()
        })
      } else if (item.centroid) {
        const [lon, lat] = toWgs84(item.centroid)
        void lookupAndHighlightParcel({
          lon,
          lat,
          preserveLabel: item.addressLabel,
        })
      }
    },
    [flyToCoordinates, lookupAndHighlightParcel, resolveKoStSuggestion]
  )

  const handleHouseNumberLookup = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      const num = houseNumberInput.trim()
      const base = pendingLocation?.streetBase?.trim()
      if (!num || (!base && !pendingLocation?.settlement)) return
      houseLookupAbortRef.current?.abort()
      const controller = new AbortController()
      houseLookupAbortRef.current = controller
      const seq = ++houseLookupSeqRef.current
      setHouseSearchBusy(true)
      setHouseSearchError(null)
      try {
        const params = new URLSearchParams({
          housenumber: num,
          limit: "10",
        })
        if (pendingLocation?.street) {
          params.set("street", pendingLocation.street)
        }
        if (pendingLocation?.settlement) {
          params.set("settlement", pendingLocation.settlement)
        }
        if (pendingLocation?.postalCode) {
          params.set("postalCode", pendingLocation.postalCode)
        }
        if (!pendingLocation?.street && !pendingLocation?.settlement && base) {
          params.set("street", base)
        }
        const res = await fetch(`/api/search/suggest?${params.toString()}`, {
          signal: controller.signal,
        })
        let matchedSuggestion: OmniboxSuggestion | undefined
        if (res.ok) {
          const data = (await res.json()) as {
            suggestions?: OmniboxSuggestion[]
          }
          const enteredHouseNorm = num.replaceAll(/\s+/g, "").toLowerCase()
          matchedSuggestion = (data.suggestions ?? []).find(
            (candidate) =>
              candidate.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ===
              enteredHouseNorm
          )
        }
        if (seq === houseLookupSeqRef.current) {
          if (matchedSuggestion) {
            handleSelectSuggestion(matchedSuggestion)
          } else {
            trackUmamiEvent("search_no_results", { type: "address" })
            setHouseSearchError(
              `Hišna številka ${num} na tej lokaciji ni bila najdena — preverite številko ali kliknite neposredno na parcelo.`
            )
          }
        }
      } catch {
        if (controller.signal.aborted || seq !== houseLookupSeqRef.current) {
          return
        }
        setHouseSearchError(
          `Hišna številka ${num} na tej lokaciji ni bila najdena — preverite številko ali kliknite neposredno na parcelo.`
        )
      } finally {
        if (seq === houseLookupSeqRef.current) {
          setHouseSearchBusy(false)
        }
      }
    },
    [handleSelectSuggestion, houseNumberInput, pendingLocation]
  )

  const resetToWelcome = useCallback(() => {
    lookupSeqRef.current += 1
    lookupAbortRef.current?.abort()
    setIsResolvingParcel(false)
    setMatchedParcel(null)
    setMatchedDeepOpnStatus("unknown")
    setMatchedBuildings(null)
    setAddressMatchPrecision(null)
    setMatchedLinkedParcels([])
    setMatchedInscribedRect(null)
    setMatchedDejanskaRaba([])
    setMatchedUtilities([])
    setMatchedTotalAreaM2(null)
    setMatchedExistingFzPct(null)
    setShowCombinedParcels(false)
    setPendingLocation(null)
    setHouseSearchError(null)
    setStreetHouseChips([])
    setSearchInputQuery("")
    setMergedParcels([])
    setShowMergedSummary(false)
    syncSelectedFeatureStates([])
    updateSelectedSketch(mapRef.current, null, null)
    updateActiveParcelGeo(mapRef.current, null, [], [])
    syncUrlState({})
    setSheetState("closed")
    mapRef.current?.fitBounds(SLOVENIA_BOUNDS, { padding: 28 })
  }, [syncSelectedFeatureStates])

  useEffect(() => {
    const onReset = () => {
      resetToWelcome()
    }
    window.addEventListener("gp:reset-map", onReset)

    return () => {
      window.removeEventListener("gp:reset-map", onReset)
    }
  }, [resetToWelcome])

  useEffect(() => {
    const streetBase = pendingLocation?.streetBase?.trim()
    if (!pendingLocation?.isStreetOnly || !streetBase) {
      return
    }
    const timer = setTimeout(() => {
      houseInputRef.current?.focus()
    }, 60)

    let cancelled = false
    const chipsController = new AbortController()

    const loadChips = async () => {
      try {
        const chips = await fetchStreetHouseChips(
          streetBase,
          pendingLocation.coords,
          chipsController.signal
        )
        if (!cancelled) setStreetHouseChips(chips)
      } catch {
        if (!cancelled && !chipsController.signal.aborted) {
          setStreetHouseChips([])
        }
      }
    }

    loadChips()

    return () => {
      cancelled = true
      chipsController.abort()
      houseLookupAbortRef.current?.abort()
      clearTimeout(timer)
    }
  }, [pendingLocation])

  useEffect(() => {
    mapModeRef.current = mapMode
    const map = mapRef.current
    if (!map) return
    applyMapMode(map, mapMode)
    if (
      (mapMode !== "namenska" && mapMode !== "omejitve") ||
      map.getZoom() < 13
    ) {
      return
    }
    const controller = new AbortController()
    const b = map.getBounds()
    const bboxParam = `${b.getWest().toFixed(6)},${b.getSouth().toFixed(6)},${b.getEast().toFixed(6)},${b.getNorth().toFixed(6)}`
    void (async () => {
      try {
        const res = await fetch(
          `/api/overlays/viewport?mode=${mapMode}&bbox=${bboxParam}`,
          { signal: controller.signal }
        )
        if (!res.ok) return
        const fc = (await res.json()) as { features?: GeoJsonPolygonFeature[] }
        const overlaySrc = map.getSource("live-overlays-geo") as
          | GeoJSONSource
          | undefined
        if (overlaySrc && fc.features) {
          overlaySrc.setData(
            fc as unknown as Parameters<GeoJSONSource["setData"]>[0]
          )
        }
      } catch {
        // Aborted or offline
      }
    })()

    return () => {
      controller.abort()
    }
  }, [mapMode])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    let cancelled = false
    const probeController = new AbortController()
    const syncDrsvLayers = async () => {
      if (!map.isStyleLoaded()) return
      const activeOverlays = DRSV_OVERLAYS.filter(
        (o) => activeDrsvOverlays[o.id]
      )
      const anyActive = activeOverlays.length > 0
      const useVectorPmtiles =
        anyActive && !pmtilesFallbackActive
          ? await checkHazardsPmtiles()
          : false
      if (!useVectorPmtiles && anyActive && !pmtilesFallbackActive) {
        setPmtilesFallbackActive(true)
      }
      if (!anyActive) {
        setOverlayUpstreamError(false)
      }
      if (!cancelled && map.isStyleLoaded()) {
        if (useVectorPmtiles && !map.getSource("hazards-pmtiles")) {
          map.addSource("hazards-pmtiles", {
            type: "vector",
            url: `pmtiles://${window.location.origin}/api/tiles/hazards.pmtiles`,
          })
        }

        for (const overlay of DRSV_OVERLAYS) {
          const isActive = activeDrsvOverlays[overlay.id]
          const fillLyrId = `drsv-${overlay.id}-fill`
          const lineLyrId = `drsv-${overlay.id}-line`

          if (useVectorPmtiles && map.getSource("hazards-pmtiles")) {
            if (!map.getLayer(fillLyrId) && isActive) {
              const fillColor =
                overlay.sourceLayer === "arso_seismic"
                  ? ([
                      "match",
                      ["get", "severity"],
                      1,
                      "#FEF9C3",
                      2,
                      "#FDE047",
                      3,
                      "#FB923C",
                      4,
                      "#EF4444",
                      5,
                      "#991B1B",
                      "#FDE047",
                    ] as unknown as string)
                  : overlay.sourceLayer === "geozs_landslide"
                    ? ([
                        "match",
                        ["get", "severity"],
                        1,
                        "#E9D5FF",
                        2,
                        "#C084FC",
                        3,
                        "#9333EA",
                        4,
                        "#581C87",
                        "#9333EA",
                      ] as unknown as string)
                    : overlay.swatch

              map.addLayer({
                id: fillLyrId,
                type: "fill",
                source: "hazards-pmtiles",
                "source-layer": overlay.sourceLayer,
                paint: {
                  "fill-color": fillColor,
                  "fill-opacity":
                    overlay.sourceLayer === "arso_seismic" ? 0.34 : 0.28,
                },
              })
            }
            const skipZoneBorder =
              overlay.sourceLayer === "arso_seismic" ||
              overlay.sourceLayer === "geozs_landslide"
            if (!skipZoneBorder && !map.getLayer(lineLyrId) && isActive) {
              map.addLayer({
                id: lineLyrId,
                type: "line",
                source: "hazards-pmtiles",
                "source-layer": overlay.sourceLayer,
                paint: {
                  "line-color": overlay.swatch,
                  "line-width": 1.4,
                  "line-opacity": 0.85,
                },
              })
            }
            if (skipZoneBorder && map.getLayer(lineLyrId)) {
              map.removeLayer(lineLyrId)
            }
            if (map.getLayer(fillLyrId)) {
              map.setLayoutProperty(
                fillLyrId,
                "visibility",
                isActive ? "visible" : "none"
              )
            }
            if (map.getLayer(lineLyrId)) {
              map.setLayoutProperty(
                lineLyrId,
                "visibility",
                isActive ? "visible" : "none"
              )
            }
            continue
          }

          if (map.getLayer(fillLyrId)) {
            map.setLayoutProperty(fillLyrId, "visibility", "none")
          }
          if (map.getLayer(lineLyrId)) {
            map.setLayoutProperty(lineLyrId, "visibility", "none")
          }

          const rasterSrcId = `drsv-${overlay.id}-src`
          const rasterLyrId = `drsv-${overlay.id}-lyr`

          if (!map.getSource(rasterSrcId) && isActive) {
            map.addSource(rasterSrcId, {
              type: "raster",
              tiles: [overlay.tileUrl],
              tileSize: 512,
            })
          }
          if (!map.getLayer(rasterLyrId) && map.getSource(rasterSrcId)) {
            map.addLayer({
              id: rasterLyrId,
              type: "raster",
              source: rasterSrcId,
              paint: { "raster-opacity": 0.65 },
            })
          }
          if (map.getLayer(rasterLyrId)) {
            map.setLayoutProperty(
              rasterLyrId,
              "visibility",
              isActive ? "visible" : "none"
            )
          }
        }

        if (!useVectorPmtiles && activeOverlays[0]) {
          try {
            const probeRes = await fetch(
              `/api/layers/overlay?layer=${encodeURIComponent(activeOverlays[0].sourceLayer)}&bbox=1600000,5750000,1620000,5770000&width=128&height=128`,
              { signal: probeController.signal }
            )
            if (!cancelled) {
              setOverlayUpstreamError(
                probeRes.headers.get("x-overlay-status") === "upstream-error"
              )
            }
          } catch {
            if (!cancelled) {
              setOverlayUpstreamError(true)
            }
          }
        }
      }
    }

    const onStyleData = () => {
      void syncDrsvLayers()
    }
    void syncDrsvLayers()
    map.on("styledata", onStyleData)

    return () => {
      cancelled = true
      probeController.abort()
      map.off("styledata", onStyleData)
    }
  }, [activeDrsvOverlays, mapRuntime, mapMode, pmtilesFallbackActive])

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container || mapRef.current || !mapRuntime) return

    ensurePmtilesProtocol(mapRuntime)

    const tilesBaseUrl = process.env.NEXT_PUBLIC_TILES_BASE_URL?.trim()
    const glyphsUrl = process.env.NEXT_PUBLIC_MAP_GLYPHS_URL?.trim()
    const tokens = readMapThemeTokens()

    const init = initialMountRef.current
    const isTouchOrMobile =
      window.matchMedia("(pointer: coarse)").matches ||
      window.matchMedia("(max-width: 767px)").matches
    const map = new mapRuntime.Map({
      container,
      style: buildOpenMapTilesStyle(tilesBaseUrl, glyphsUrl, tokens),
      cooperativeGestures: isTouchOrMobile,
      locale: {
        "CooperativeGesturesHandler.MobileHelpText":
          "Uporabite dva prsta za premik zemljevida",
        ...(isTouchOrMobile
          ? {
              "CooperativeGesturesHandler.WindowsHelpText": "",
              "CooperativeGesturesHandler.MacHelpText": "",
            }
          : {
              "CooperativeGesturesHandler.WindowsHelpText":
                "Uporabite Ctrl + kolešček za povečavo zemljevida",
              "CooperativeGesturesHandler.MacHelpText":
                "Uporabite ⌘ + kolešček za povečavo zemljevida",
            }),
      },
      ...(init.hasExplicitCoords
        ? { center: toWgs84([init.initialLon, init.initialLat]), zoom: 16.8 }
        : init.initialSample
          ? { center: toWgs84(init.initialSample.centroidD96TM), zoom: 16.5 }
          : { bounds: SLOVENIA_BOUNDS, fitBoundsOptions: { padding: 28 } }),
    })

    map.on("error", (ev: unknown) => {
      const errEv = ev as { sourceId?: string; error?: { message?: string } }
      if (
        errEv?.sourceId === "hazards-pmtiles" ||
        errEv?.error?.message?.includes("hazards.pmtiles")
      ) {
        hazardsPmtilesAvailable = false
        setPmtilesFallbackActive(true)
      }
    })
    let viewportTimer: ReturnType<typeof setTimeout> | null = null
    let viewportAbort: AbortController | null = null

    map.on("movestart", () => {
      setIsMapMoving(true)
    })
    map.on("moveend", () => {
      setIsMapMoving(false)
      if (viewportTimer) clearTimeout(viewportTimer)
      const zoom = map.getZoom()
      const activeMode = mapModeRef.current
      if (
        zoom < 15.8 &&
        !(
          zoom >= 13 &&
          (activeMode === "namenska" || activeMode === "omejitve")
        )
      ) {
        return
      }
      viewportTimer = setTimeout(() => {
        if (viewportAbort) viewportAbort.abort()
        viewportAbort = new AbortController()
        const b = map.getBounds()
        const bboxParam = `${b.getWest().toFixed(6)},${b.getSouth().toFixed(6)},${b.getEast().toFixed(6)},${b.getNorth().toFixed(6)}`
        const signal = viewportAbort.signal
        void (async () => {
          try {
            const syncParcels = async () => {
              const r = await fetch(`/api/parcels/viewport?bbox=${bboxParam}`, {
                signal,
              })
              if (!r.ok) return
              const fc = (await r.json()) as null | {
                features?: GeoJsonPolygonFeature[]
              }
              if (!fc?.features || fc.features.length === 0) return
              const neighborSrc = map.getSource("live-neighbors-geo") as
                | GeoJSONSource
                | undefined
              if (neighborSrc) {
                neighborSrc.setData(
                  fc as unknown as Parameters<GeoJSONSource["setData"]>[0]
                )
              }
            }
            const syncOverlays = async () => {
              const r = await fetch(
                `/api/overlays/viewport?mode=${activeMode}&bbox=${bboxParam}`,
                { signal }
              )
              if (!r.ok) return
              const fc = (await r.json()) as null | {
                features?: GeoJsonPolygonFeature[]
              }
              if (!fc?.features) return
              const overlaySrc = map.getSource("live-overlays-geo") as
                | GeoJSONSource
                | undefined
              if (overlaySrc) {
                overlaySrc.setData(
                  fc as unknown as Parameters<GeoJSONSource["setData"]>[0]
                )
              }
            }
            const tasks: Promise<void>[] = []
            if (zoom >= 15.8) tasks.push(syncParcels())
            if (
              zoom >= 14 &&
              (activeMode === "namenska" || activeMode === "omejitve")
            ) {
              tasks.push(syncOverlays())
            }
            await Promise.all(tasks)
          } catch {
            // Aborted or offline
          }
        })()
      }, 250)
    })

    // 60 FPS GPU hover highlight via setFeatureState (zero DB queries)
    const hoverLayers = [
      "kn-parcels-fill",
      "live-neighbors-fill",
      "live-parcel-fill",
      "live-buildings-fill",
    ]
    for (const layerId of hoverLayers) {
      map.on("mousemove", layerId, (e: MapMouseEvent) => {
        map.getCanvas().style.cursor = "pointer"
        if (
          layerId !== "kn-parcels-fill" &&
          layerId !== "live-neighbors-fill"
        ) {
          return
        }
        const feat = map.queryRenderedFeatures(e.point, {
          layers: [layerId],
        })[0]
        if (!feat) return
        if (layerId === "kn-parcels-fill") {
          const fId = feat.id ?? feat.properties?.id
          if (fId !== undefined && hoveredIdRef.current !== fId) {
            if (hoveredIdRef.current !== null) {
              map.setFeatureState(
                {
                  source: "kn_parcels",
                  sourceLayer: "parcels",
                  id: hoveredIdRef.current,
                },
                { hover: false }
              )
            }
            hoveredIdRef.current = fId
            map.setFeatureState(
              { source: "kn_parcels", sourceLayer: "parcels", id: fId },
              { hover: true }
            )
          }
        }
        setHoveredParcel({
          st: String(feat.properties?.st ?? ""),
          area: Number(feat.properties?.area ?? 0),
          x: e.point.x,
          y: e.point.y,
        })
      })

      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = ""
        if (layerId === "kn-parcels-fill" && hoveredIdRef.current !== null) {
          map.setFeatureState(
            {
              source: "kn_parcels",
              sourceLayer: "parcels",
              id: hoveredIdRef.current,
            },
            { hover: false }
          )
          hoveredIdRef.current = null
        }
        setHoveredParcel(null)
      })
    }

    map.on("click", (e: MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["kn-parcels-fill", "live-neighbors-fill", "live-parcel-fill"],
      })
      const first = features[0]
      const fId = first?.id ?? first?.properties?.id
      const koProp = Number(first?.properties?.ko)
      const stProp = String(first?.properties?.st ?? "")
      const areaProp = Number(first?.properties?.area ?? 0)

      if (mergeModeRef.current) {
        const toggleMergedItem = (item: MergedParcelItem) => {
          setMergedParcels((prev) => {
            const exists = prev.some(
              (p) => p.ko === item.ko && p.st === item.st
            )
            const next = exists
              ? prev.filter((p) => !(p.ko === item.ko && p.st === item.st))
              : prev.length >= 5
                ? prev
                : [...prev, item]

            const numericIds = next
              .map((n) => n.id)
              .filter((id): id is number => typeof id === "number")
            syncSelectedFeatureStates(numericIds)

            const activeGeo = next
              .map((n) => n.geometry)
              .find((g): g is GeoJsonPolygonFeature => Boolean(g))
            updateActiveParcelGeo(
              map,
              activeGeo ?? null,
              [],
              [],
              next
                .filter((n) => n.geometry)
                .map((n) => ({
                  eid: String(n.id),
                  koId: Number(n.ko),
                  koName: n.ko,
                  parcelNumber: n.st,
                  areaOfficialM2: n.area,
                  boundaryStatus: "UNKNOWN",
                  geometry: n.geometry!,
                  ringD96: [],
                }))
            )

            return next
          })
        }

        if (Number.isSafeInteger(koProp) && stProp) {
          const itemId = fId ?? `${String(koProp)}:${stProp}`
          setShowMergedSummary(true)
          setSheetState("peek")
          setIsResolvingParcel(true)
          toggleMergedItem({
            id: itemId,
            ko: String(koProp),
            st: stProp,
            area: areaProp,
          })
          void (async () => {
            try {
              const r = await fetch(
                `/api/parcels/lookup?ko=${String(koProp)}&st=${encodeURIComponent(stProp)}`
              )
              if (!r.ok) return
              const data = (await r.json()) as ParcelLookupResult
              const bArea =
                data.existingFzPct !== null && data.existingFzPct !== undefined
                  ? (data.existingFzPct / 100) * data.parcel.areaOfficialM2
                  : (data.buildings ?? []).reduce(
                      (acc, b) => acc + (b.areaM2 ?? 0),
                      0
                    )
              setMergedParcels((prev) => {
                const updated = prev.map((p) =>
                  p.ko === String(koProp) && p.st === stProp
                    ? {
                        ...p,
                        area: data.parcel.areaOfficialM2,
                        areaGeom: data.totalAreaGeomM2,
                        existingFzPct: data.existingFzPct,
                        buildings: data.buildings,
                        buildingFootprintM2: bArea,
                        geometry: data.parcelGeometry,
                      }
                    : p
                )
                const linkedForMap = updated
                  .filter((n) => n.geometry)
                  .map((n) => ({
                    eid: String(n.id),
                    koId: Number(n.ko),
                    koName: n.ko,
                    parcelNumber: n.st,
                    areaOfficialM2: n.area,
                    boundaryStatus: "UNKNOWN" as const,
                    geometry: n.geometry!,
                    ringD96: [],
                  }))
                updateActiveParcelGeo(
                  map,
                  linkedForMap[0]?.geometry ?? null,
                  [],
                  [],
                  linkedForMap
                )

                return updated
              })
            } catch {
              // Ignore lookup failure in merge mode
            } finally {
              setIsResolvingParcel(false)
            }
          })()
        } else {
          setShowMergedSummary(true)
          setSheetState("peek")
          setIsResolvingParcel(true)
          void (async () => {
            try {
              const r = await fetch(
                `/api/parcels/lookup?lon=${String(e.lngLat.lng)}&lat=${String(e.lngLat.lat)}`
              )
              if (!r.ok) return
              const data = (await r.json()) as ParcelLookupResult
              const bArea =
                data.existingFzPct !== null && data.existingFzPct !== undefined
                  ? (data.existingFzPct / 100) * data.parcel.areaOfficialM2
                  : (data.buildings ?? []).reduce(
                      (acc, b) => acc + (b.areaM2 ?? 0),
                      0
                    )
              toggleMergedItem({
                id: data.parcel.eid,
                ko: String(data.parcel.koId),
                st: data.parcel.parcelNumber,
                area: data.parcel.areaOfficialM2,
                areaGeom: data.totalAreaGeomM2,
                existingFzPct: data.existingFzPct,
                buildings: data.buildings,
                buildingFootprintM2: bArea,
                geometry: data.parcelGeometry,
              })
            } catch {
              // Ignore empty click in merge mode
            } finally {
              setIsResolvingParcel(false)
            }
          })()
        }

        return
      }

      if (Number.isSafeInteger(koProp) && stProp) {
        if (first?.layer?.id === "kn-parcels-fill" && fId !== undefined) {
          syncSelectedFeatureStates([fId])
        }
        const dynamicParcel: ParcelSummaryV1 = {
          schemaVersion: "1.0",
          eid: String(
            first?.properties?.eid ?? `10010000${String(koProp)}00001`
          ),
          koId: koProp,
          koName: String(first?.properties?.ko_name ?? String(koProp)),
          municipality: String(first?.properties?.municipality ?? "Slovenija"),
          parcelNumber: stProp,
          areaOfficialM2: areaProp,
          boundaryStatus:
            first?.properties?.urejena === 1 ||
            first?.properties?.urejena === true
              ? "UREJENA"
              : first?.properties?.urejena === 0 ||
                  first?.properties?.urejena === false
                ? "NEUREJENA"
                : "UNKNOWN",
          centroidD96TM: toApproxD96(e.lngLat.lng, e.lngLat.lat),
          hasUnregisteredExtension: false,
          extensionDeltaPct: 0,
          dofEpoch: "DOF025",
          snapshotDate: "2026-12-01",
          nrpSplit: [],
        }
        setMatchedParcel(dynamicParcel)
        setMatchedDeepOpnStatus("unknown")
        setMatchedBuildings(null)
        setMatchedLinkedParcels([])
        setMatchedInscribedRect(null)
        setMatchedDejanskaRaba([])
        setMatchedUtilities([])
        setMatchedTotalAreaM2(null)
        setMatchedExistingFzPct(null)
        setIsNavigatingPovzetek(false)
        setShowCombinedParcels(false)
        setPendingLocation(null)
        setHouseSearchError(null)
        setSearchInputQuery(
          `${dynamicParcel.koName} (${String(dynamicParcel.koId)}), parcela ${dynamicParcel.parcelNumber}`
        )
        syncUrlState({
          ko: dynamicParcel.koId,
          st: dynamicParcel.parcelNumber,
          coords: [e.lngLat.lng, e.lngLat.lat],
        })
        setSheetState("peek")
        void lookupAndHighlightParcel({
          ko: koProp,
          st: stProp,
        })

        return
      }

      syncSelectedFeatureStates([])
      updateSelectedSketch(map, null, null)
      setMatchedParcel(null)
      setMatchedDeepOpnStatus("unknown")
      setMatchedBuildings(null)
      setMatchedLinkedParcels([])
      setMatchedInscribedRect(null)
      setMatchedDejanskaRaba([])
      setMatchedUtilities([])
      setMatchedTotalAreaM2(null)
      setMatchedExistingFzPct(null)
      setShowCombinedParcels(false)
      setPendingLocation({
        label: "Izbrana točka na zemljevidu",
        coords: [e.lngLat.lng, e.lngLat.lat],
      })
      syncUrlState({
        q: "Izbrana točka na zemljevidu",
        coords: [e.lngLat.lng, e.lngLat.lat],
      })
      setSheetState("peek")
      void lookupAndHighlightParcel({
        lon: e.lngLat.lng,
        lat: e.lngLat.lat,
      })
    })

    mapRef.current = map

    map.once("load", () => {
      applyMapMode(map, mapModeRef.current)
      const pending = pendingGeoRef.current
      if (pending) {
        updateSelectedSketch(
          map,
          pending.parcelGeometry,
          pending.parcel.centroidD96TM,
          pending.inscribedRect
        )
        updateActiveParcelGeo(
          map,
          pending.parcelGeometry,
          pending.buildingGeometries,
          pending.neighborParcels,
          pending.linkedParcels
        )
        const target = pending.parcelGeometry
          ? computeParcelBboxCenter(pending.parcelGeometry)
          : pending.parcel.centroidD96TM
        flyToCoordinates(target, 17.4)
      }
    })
    map.on("styledata", () => {
      applyMapMode(map, mapModeRef.current)
    })

    const initTimer = setTimeout(() => {
      if (Number.isSafeInteger(init.initialKo) && init.initialSt) {
        const normalizedPrimary = init.initialSt.includes("/")
          ? init.initialSt
          : init.initialSt.replaceAll("-", "/")
        const mergedList = Array.from(
          new Set([normalizedPrimary, ...init.initialParcels])
        ).slice(0, 5)

        if (mergedList.length >= 2) {
          setMergeMode(true)
          setShowMergedSummary(true)
          setSheetState("peek")
          void (async () => {
            try {
              const results = await Promise.all(
                mergedList.map(async (st) => {
                  const res = await fetch(
                    `/api/parcels/lookup?ko=${String(init.initialKo)}&st=${encodeURIComponent(st)}`
                  )
                  if (!res.ok) return null

                  return (await res.json()) as ParcelLookupResult
                })
              )
              const found = results.filter(
                (r): r is ParcelLookupResult => r !== null
              )
              const primaryRes = found[0]
              if (!primaryRes) return

              const items: MergedParcelItem[] = found.map((r) => ({
                id: r.parcel.eid,
                ko: String(r.parcel.koId),
                st: r.parcel.parcelNumber,
                area: r.parcel.areaOfficialM2,
                areaGeom: r.parcel.areaOfficialM2,
                buildingFootprintM2:
                  r.existingFzPct !== null
                    ? Math.round(
                        (r.existingFzPct / 100) * r.parcel.areaOfficialM2
                      )
                    : 0,
                geometry: r.parcelGeometry,
              }))
              const linkedForMap = found
                .filter((r) => r.parcelGeometry)
                .map((r) => ({
                  eid: String(r.parcel.eid),
                  koId: r.parcel.koId,
                  koName: r.parcel.koName,
                  parcelNumber: r.parcel.parcelNumber,
                  areaOfficialM2: r.parcel.areaOfficialM2,
                  boundaryStatus: r.parcel.boundaryStatus,
                  geometry: r.parcelGeometry!,
                  ringD96: [] as [number, number][],
                }))
              const combinedBuildings = found.flatMap(
                (r) => r.buildingGeometries
              )

              const totalMergeAreaM2 = items.reduce(
                (acc, item) => acc + item.area,
                0
              )
              const dedupedBuildingFootprints = new Map<string, number>()
              for (const res of found) {
                for (const b of res.buildings) {
                  if (b.areaM2 && b.areaM2 > 0) {
                    const key =
                      b.stavbaEid || `${String(res.parcel.koId)}-${b.stStavbe}`
                    if (!dedupedBuildingFootprints.has(key)) {
                      dedupedBuildingFootprints.set(key, b.areaM2)
                    }
                  }
                }
              }
              const aggregateBuildingFootprintM2 = Array.from(
                dedupedBuildingFootprints.values()
              ).reduce((sum, a) => sum + a, 0)
              const aggregateFzPct =
                totalMergeAreaM2 > 0 && aggregateBuildingFootprintM2 > 0
                  ? Math.round(
                      (aggregateBuildingFootprintM2 / totalMergeAreaM2) * 1000
                    ) / 10
                  : (primaryRes.existingFzPct ?? null)

              setMergedParcels(items)
              setMatchedParcel(primaryRes.parcel)
              setMatchedDeepOpnStatus(primaryRes.deepOpnStatus ?? "unknown")
              setMatchedBuildings(primaryRes.buildings)
              setMatchedLinkedParcels(linkedForMap)
              setMatchedInscribedRect(primaryRes.inscribedRect ?? null)
              setMatchedDejanskaRaba(primaryRes.dejanskaRaba ?? [])
              setMatchedUtilities(primaryRes.utilities ?? [])
              setMatchedTotalAreaM2(totalMergeAreaM2)
              setMatchedExistingFzPct(aggregateFzPct)
              setSearchInputQuery(
                `${primaryRes.parcel.koName} (${String(primaryRes.parcel.koId)}), parcela ${primaryRes.parcel.parcelNumber}`
              )

              const hydratedPrimary: ParcelLookupResult = {
                ...primaryRes,
                buildingGeometries: combinedBuildings,
                linkedParcels: linkedForMap,
              }
              pendingGeoRef.current = hydratedPrimary
              if (mapRef.current) {
                updateSelectedSketch(
                  mapRef.current,
                  primaryRes.parcelGeometry,
                  primaryRes.parcel.centroidD96TM,
                  primaryRes.inscribedRect
                )
                updateActiveParcelGeo(
                  mapRef.current,
                  primaryRes.parcelGeometry,
                  combinedBuildings,
                  primaryRes.neighborParcels,
                  linkedForMap
                )
                const target = primaryRes.parcelGeometry
                  ? computeParcelBboxCenter(primaryRes.parcelGeometry)
                  : toWgs84(primaryRes.parcel.centroidD96TM)
                flyToCoordinates(target, 17.2)
              }
            } catch {
              // Fallback to single lookup
              void lookupAndHighlightParcel({
                ko: init.initialKo,
                st: init.initialSt,
                preserveLabel: init.initialSt,
              })
            }
          })()
        } else {
          void lookupAndHighlightParcel({
            ko: init.initialKo,
            st: init.initialSt,
            preserveLabel: init.initialSt,
          })
        }
      } else if (init.hasExplicitCoords && !init.initialSample) {
        const [wgsLon, wgsLat] = toWgs84([init.initialLon, init.initialLat])
        void lookupAndHighlightParcel({
          lon: wgsLon,
          lat: wgsLat,
          address: init.initialQuery || undefined,
          preserveLabel: init.initialQuery || undefined,
        })
      } else if (init.initialQuery && !init.initialSample) {
        const queryText = init.initialQuery.trim()
        if (queryText.length >= 2) {
          void (async () => {
            try {
              const res = await fetch(
                `/api/search/suggest?q=${encodeURIComponent(queryText)}&limit=5`
              )
              if (!res.ok) return
              const data = (await res.json()) as {
                suggestions?: OmniboxSuggestion[]
              }
              const list = data.suggestions ?? []
              const best =
                list.find(
                  (s) =>
                    (s.kind === "house" || Boolean(s.housenumber)) && s.centroid
                ) ??
                list.find(
                  (s) =>
                    s.kind === "parcel" &&
                    s.koId !== null &&
                    Boolean(s.parcelNumber)
                ) ??
                list.find((s) => s.centroid)
              if (!best) return

              if (
                best.kind === "parcel" &&
                best.koId !== null &&
                best.parcelNumber
              ) {
                void lookupAndHighlightParcel({
                  ko: best.koId,
                  st: best.parcelNumber,
                  preserveLabel: best.addressLabel || queryText,
                })

                return
              }

              if (best.centroid) {
                const [wgsLon, wgsLat] = toWgs84(best.centroid)
                setPendingLocation({
                  label: best.addressLabel || queryText,
                  coords: [wgsLon, wgsLat],
                  isStreetOnly: best.kind === "street" && !best.housenumber,
                  streetBase:
                    best.street ||
                    best.addressLabel.split(",", 1)[0]?.trim() ||
                    "",
                  street: best.street ?? null,
                  settlement: best.settlement ?? null,
                  postalCode: best.postalCode ?? null,
                })
                flyToCoordinates([wgsLon, wgsLat], 17.2)
                if (best.stavbaEid || (best.koId !== null && best.stStavbe)) {
                  const hit = await lookupAndHighlightParcel({
                    stavbaEid: best.stavbaEid ?? undefined,
                    ko: best.koId ?? undefined,
                    stStavbe: best.stStavbe ?? undefined,
                    preserveLabel: best.addressLabel || queryText,
                    suppressNotFoundError: true,
                  })
                  if (hit) return
                }
                void lookupAndHighlightParcel({
                  lon: wgsLon,
                  lat: wgsLat,
                  address: best.addressLabel || queryText,
                  street: best.street ?? undefined,
                  housenumber: best.housenumber ?? undefined,
                  isHouse: best.kind === "house" || Boolean(best.housenumber),
                  preserveLabel: best.addressLabel || queryText,
                })
              }
            } catch {
              // Non-fatal: keep pendingLocation card visible
            }
          })()
        }
      }
    }, 0)

    const observer = new MutationObserver(() => {
      if (!mapRef.current) return
      applyMapThemeTokens(mapRef.current, readMapThemeTokens())
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })

    return () => {
      clearTimeout(initTimer)
      if (viewportTimer) clearTimeout(viewportTimer)
      if (viewportAbort) viewportAbort.abort()
      observer.disconnect()
      for (const entry of overviewMarkersRef.current.values()) {
        entry.marker.remove()
      }
      overviewMarkersRef.current.clear()
      map.remove()
      mapRef.current = null
    }
  }, [
    flyToCoordinates,
    lookupAndHighlightParcel,
    mapRuntime,
    selectSampleParcel,
    syncSelectedFeatureStates,
  ])

  useEffect(() => {
    const map = mapRef.current
    const markers = overviewMarkersRef.current
    for (const entry of markers.values()) {
      entry.marker.remove()
    }
    markers.clear()

    if (
      !map ||
      !mapRuntimeRef.current ||
      matchedParcel !== null ||
      pendingLocation !== null ||
      isResolvingParcel
    ) {
      return
    }

    const shortLabels: Record<string, string> = {
      "100100000277540800": "Ljubljana Vič",
      "100100000315210900": "Šentvid – Vižmarje",
      "100100000604120300": "Koper – Semedela",
    }

    for (const ex of PILOT_EXAMPLES) {
      const [lon, lat] = toWgs84(ex.parcel.centroidD96TM)
      const btn = document.createElement("button")
      btn.type = "button"
      btn.dataset.pilotEid = ex.parcel.eid
      btn.className =
        "gp-overview-pin inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-accent)] bg-[var(--gp-surface)]/95 px-2.5 py-1 text-xs font-semibold text-[var(--gp-ink)] shadow-md backdrop-blur-sm transition hover:scale-105"
      btn.setAttribute("aria-label", ex.title)

      const dot = document.createElement("span")
      dot.className = "font-mono text-sm leading-none text-[var(--gp-accent)]"
      dot.textContent = "◎"

      const lbl = document.createElement("span")
      lbl.textContent =
        shortLabels[ex.parcel.eid] ??
        ex.title.split("—", 1)[0]?.trim() ??
        ex.title

      btn.append(dot, lbl)
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation()
        void handleSelectPilotExample(ex)
      })
      btn.addEventListener("mouseenter", () => {
        setHoveredPilotEid(ex.parcel.eid)
      })
      btn.addEventListener("mouseleave", () => {
        setHoveredPilotEid((prev) => (prev === ex.parcel.eid ? null : prev))
      })

      const marker = new mapRuntimeRef.current.Marker({
        element: btn,
        anchor: "center",
      })
      marker.setLngLat([lon, lat]).addTo(map)
      markers.set(ex.parcel.eid, { marker, el: btn })
    }
  }, [
    handleSelectPilotExample,
    isResolvingParcel,
    mapRuntime,
    matchedParcel,
    pendingLocation,
  ])

  useEffect(() => {
    for (const [eid, entry] of overviewMarkersRef.current.entries()) {
      const active = hoveredPilotEid === eid
      entry.el.style.transform = active ? "scale(1.08)" : ""
      entry.el.style.borderColor = active
        ? "var(--gp-accent-strong)"
        : "var(--gp-accent)"
      entry.el.style.boxShadow = active
        ? "0 0 0 3px color-mix(in srgb, var(--gp-accent) 28%, transparent)"
        : ""
    }
  }, [hoveredPilotEid])

  const renderInspectorContent = () => {
    if (showMergedSummary && (mergedParcels.length > 0 || isResolvingParcel)) {
      const canonicalFz = computeCanonicalMergedFz(
        mergedParcels.map((p) => ({
          areaOfficialM2: p.area,
          existingFzPct: p.existingFzPct,
          buildingFootprintM2: p.buildingFootprintM2,
          buildings: p.buildings,
        }))
      )
      const sumOfficial = canonicalFz.totalAreaM2
      const sumBuildings = canonicalFz.buildingFootprintM2
      const combinedFzPct = canonicalFz.fzPct

      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setShowMergedSummary(false)
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Nazaj
          </button>

          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
              Združene parcele (
              {formatSelectedParcelsCount(mergedParcels.length)})
            </h2>
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Skupni pregled izbranih sosednjih parcel
            </p>
          </div>

          {isResolvingParcel ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-xl border border-[var(--gp-accent)]/40 bg-[var(--gp-bg)] px-3 py-2 text-xs font-semibold text-[var(--gp-ink)]"
            >
              <span
                className="h-2 w-2 animate-pulse rounded-full bg-[var(--gp-accent)]"
                aria-hidden="true"
              />
              Pridobivam podatke GURS...
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5 text-sm">
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
              <p className="text-xs text-[var(--gp-ink-muted)]">
                Skupna površina
              </p>
              <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                {formatAreaGroupedNbspM2(sumOfficial)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
              <p className="text-xs text-[var(--gp-ink-muted)]">Obstoječi FZ</p>
              <p className="gp-num mt-1 text-sm font-semibold text-[var(--gp-ink)]">
                {sumBuildings > 0
                  ? `${formatAreaGroupedNbspM2(sumBuildings)}${
                      combinedFzPct !== null
                        ? ` · FZ ${formatDecimalSI(combinedFzPct, 1)} %`
                        : ""
                    }`
                  : "Brez stavb"}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
              Izbrane parcele
            </p>
            <div className="flex flex-wrap gap-1.5">
              {mergedParcels.map((mp) => (
                <span
                  key={`${mp.ko}:${mp.st}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink)]"
                >
                  <span className="gp-num">
                    k.o. {mp.ko} · {mp.st} ({formatAreaGroupedNbspM2(mp.area)})
                  </span>
                  <button
                    type="button"
                    aria-label={`Odstrani parcelo ${mp.st}`}
                    onClick={() => {
                      setMergedParcels((prev) => {
                        const next = prev.filter(
                          (item) => !(item.ko === mp.ko && item.st === mp.st)
                        )
                        const linkedForMap = next
                          .filter((n) => n.geometry)
                          .map((n) => ({
                            eid: String(n.id),
                            koId: Number(n.ko),
                            koName: n.ko,
                            parcelNumber: n.st,
                            areaOfficialM2: n.area,
                            boundaryStatus: "UNKNOWN" as const,
                            geometry: n.geometry!,
                            ringD96: [],
                          }))
                        updateActiveParcelGeo(
                          mapRef.current,
                          linkedForMap[0]?.geometry ?? null,
                          [],
                          [],
                          linkedForMap
                        )
                        if (next.length === 0) setShowMergedSummary(false)

                        return next
                      })
                    }}
                    className="rounded-full p-0.5 text-[var(--gp-ink-muted)] hover:text-[var(--gp-accent)]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {mergedParcels.length >= 2
            ? (() => {
                const primary = mergedParcels[0]!
                const primarySlug = encodeURIComponent(
                  primary.st.replaceAll("/", "-")
                )
                const slugList = mergedParcels
                  .map((mp) => mp.st.replaceAll("/", "-"))
                  .join(",")
                const parcelsQuery = `?parcels=${encodeURIComponent(slugList)}`
                const povzetekHref = `/povzetek/${primary.ko}/${primarySlug}${parcelsQuery}`
                const pdfHref = `/povzetek/${primary.ko}/${primarySlug}/pdf${parcelsQuery}`
                const skuSuffix = selectedSkuFromUrl
                  ? `&sku=${encodeURIComponent(selectedSkuFromUrl)}`
                  : ""
                const analizaHref = `/analiza/${primary.ko}/${primarySlug}${parcelsQuery}${skuSuffix}`
                const izracunHref = `/izracun?areaM2=${String(Math.round(sumOfficial))}`

                return (
                  <div className="space-y-2 border-t border-[var(--gp-line)] pt-3">
                    <Link
                      href={povzetekHref}
                      onClick={() => {
                        setIsNavigatingPovzetek(true)
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                    >
                      {isNavigatingPovzetek ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          Odpiram povzetek...
                        </>
                      ) : (
                        "Poglejte skupni povzetek (brezplačno)"
                      )}
                    </Link>
                    <a
                      href={pdfHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                    >
                      Prenesite skupni PDF (brezplačno)
                    </a>
                    <Link
                      href={analizaHref}
                      onClick={() => {
                        setIsNavigatingAnaliza(true)
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--gp-accent-strong)] px-3.5 py-2.5 text-center text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                    >
                      {isNavigatingAnaliza ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          Pripravljam naročilo...
                        </>
                      ) : (
                        "Naročite skupni načrt in poročilo (gradbena parcela)"
                      )}
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const raw = localStorage.getItem(
                            "gp_workspace_parcels_v1"
                          )
                          const existing = raw
                            ? (JSON.parse(raw) as Record<string, unknown>[])
                            : []
                          const next = [...existing]
                          for (const mp of mergedParcels) {
                            const idx = next.findIndex(
                              (item) =>
                                Number(item.koId) === Number(mp.ko) &&
                                String(item.parcelNumber) === mp.st
                            )
                            const record = {
                              eid: String(mp.id),
                              koId: Number(mp.ko),
                              koName: mp.ko,
                              parcelNumber: mp.st,
                              municipality: "Slovenija",
                              areaOfficialM2: mp.area,
                              favourite: true,
                              rejected: false,
                              askingPriceEur: "",
                              listingUrl: "",
                              selectedForCompare: true,
                              selectedForMerge: true,
                            }
                            if (idx !== -1) {
                              next[idx] = { ...next[idx], ...record }
                            } else {
                              next.push(record)
                            }
                          }
                          localStorage.setItem(
                            "gp_workspace_parcels_v1",
                            JSON.stringify(next)
                          )
                          const nowDate = new Date()
                          localStorage.setItem(
                            "gp_workspace_merged_groups_v1",
                            JSON.stringify([
                              {
                                ko: primary.ko,
                                parcels: mergedParcels.map((m) => m.st),
                                areaM2: Math.round(sumOfficial),
                                savedAt: nowDate.toISOString(),
                              },
                            ])
                          )
                          setSavedMergedGroup(true)
                        } catch {
                          // ignore storage errors
                        }
                      }}
                      className="flex w-full items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                    >
                      Shrani kot gradbeno parcelo v Moje parcele
                    </button>
                    {savedMergedGroup ? (
                      <Link
                        href="/moje/parcele"
                        className="block text-center text-xs font-semibold text-[var(--gp-accent)] hover:underline"
                      >
                        Shranjeno. Odprite Moje parcele →
                      </Link>
                    ) : null}
                    <Link
                      href={izracunHref}
                      className="flex w-full items-center justify-center rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                    >
                      Izračunaj donosnost
                    </Link>
                  </div>
                )
              })()
            : null}
        </div>
      )
    }

    if (matchedParcel) {
      const isUrejena = matchedParcel.boundaryStatus === "UREJENA"
      const isOpnSupported =
        matchedDeepOpnStatus === "eligible" ||
        matchedDeepOpnStatus === "partial"
      const urlParcelSlug = matchedParcel.parcelNumber.replaceAll("/", "-")
      const povzetekHref = `/povzetek/${String(matchedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}`
      const pdfHref = `${povzetekHref}/pdf`
      const skuQuery = selectedSkuFromUrl
        ? `?sku=${encodeURIComponent(selectedSkuFromUrl)}`
        : ""
      const analizaHref = `/analiza/${String(matchedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}${skuQuery}`

      return (
        <div className="w-full max-w-full min-w-0 space-y-4 overflow-x-hidden">
          <div>
            <button
              type="button"
              onClick={resetToWelcome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Nazaj na iskalnik
            </button>
          </div>

          <div className="w-full min-w-0 space-y-1">
            <h2 className="text-lg font-semibold tracking-tight break-words text-[var(--gp-ink)]">
              Parcela{" "}
              <span className="gp-num">{matchedParcel.parcelNumber}</span>
            </h2>
            <p className="text-xs leading-relaxed break-words text-[var(--gp-ink-muted)]">
              {formatMunicipalityDisplay(matchedParcel.municipality)} · k.o.{" "}
              {matchedParcel.koName} ({String(matchedParcel.koId)})
            </p>
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5">
            <span
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor: isUrejena
                  ? "var(--gp-status-ok)"
                  : "var(--gp-status-warn)",
                color: "var(--gp-status-contrast)",
              }}
            >
              {isUrejena ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {formatBoundaryStatusLabelSl(matchedParcel.boundaryStatus)}
            </span>

            {isOpnSupported ? (
              <Link
                href={`/analiza/${String(matchedParcel.koId)}/${encodeURIComponent(urlParcelSlug)}?sku=bundle_deep_opn`}
                data-testid="opn-supported-badge"
                title="Odpri globinski OPN / EUP paket za to parcelo"
                className="gp-badge-positive-solid inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition hover:opacity-90"
              >
                ✓ OPN / EUP podprt
              </Link>
            ) : null}

            {(() => {
              const isSaved = favoriteParcels.some(
                (p) =>
                  p.koId === matchedParcel.koId &&
                  p.parcelNumber === matchedParcel.parcelNumber
              )

              return (
                <button
                  type="button"
                  aria-label={
                    isSaved ? "Odstrani iz shranjenih parcel" : "Shrani parcelo"
                  }
                  aria-pressed={isSaved}
                  onClick={() => toggleFavoriteParcel(matchedParcel)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                    isSaved
                      ? "border-[var(--gp-accent)] bg-[var(--gp-accent)]/15 text-[var(--gp-accent)]"
                      : "border-[var(--gp-line-control)] bg-[var(--gp-surface)] text-[var(--gp-ink)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                  }`}
                >
                  <Star
                    className={`h-3.5 w-3.5 ${isSaved ? "fill-current" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{isSaved ? "Shranjeno" : "Shrani parcelo"}</span>
                </button>
              )
            })()}

            <button
              type="button"
              onClick={() => {
                const seeded: MergedParcelItem = {
                  id: Number.isFinite(Number(matchedParcel.eid))
                    ? Number(matchedParcel.eid)
                    : matchedParcel.eid,
                  ko: String(matchedParcel.koId),
                  st: matchedParcel.parcelNumber,
                  area: matchedParcel.areaOfficialM2,
                  buildingFootprintM2:
                    matchedBuildings?.reduce(
                      (acc, b) => acc + (b.areaM2 ?? 0),
                      0
                    ) ?? 0,
                }
                setMergedParcels([seeded])
                setMergeMode(true)
                setShowMergedSummary(true)
                setSheetState("peek")
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
            >
              <Combine className="h-3 w-3" aria-hidden="true" />+ Združi s
              sosednjo parcelo
            </button>
            <button
              type="button"
              onClick={resetToWelcome}
              className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
            >
              Novo iskanje
            </button>
          </div>

          {matchedLinkedParcels.length > 1 ? (
            <div className="flex w-full max-w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-accent)]/30 bg-[var(--gp-surface)] px-3 py-2 text-xs text-[var(--gp-ink)]">
              <span className="min-w-0 break-words">
                Stavbišče obsega{" "}
                <span className="font-semibold">
                  {formatParcelsCountSl(matchedLinkedParcels.length)}
                </span>{" "}
                ({matchedLinkedParcels.map((p) => p.parcelNumber).join(", ")}) ·
                Skupaj{" "}
                <span className="gp-num font-semibold">
                  {formatAreaGroupedNbspM2(
                    matchedTotalAreaM2 ??
                      matchedLinkedParcels.reduce(
                        (acc, p) => acc + p.areaOfficialM2,
                        0
                      )
                  )}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = !showCombinedParcels
                  setShowCombinedParcels(next)
                  if (next && mapRef.current) {
                    const allPts = matchedLinkedParcels.flatMap(
                      (lp) => lp.geometry.geometry.coordinates[0] ?? []
                    )
                    if (allPts.length > 0) {
                      const bounds = computeRingBounds(allPts)
                      mapRef.current.fitBounds(
                        [
                          [bounds.minX, bounds.minY],
                          [bounds.maxX, bounds.maxY],
                        ],
                        { padding: 64, maxZoom: 18 }
                      )
                    }
                  }
                }}
                className="rounded-lg border border-[var(--gp-accent)] bg-[var(--gp-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gp-accent)] transition hover:bg-[var(--gp-accent)] hover:text-[var(--gp-accent-contrast)]"
              >
                {showCombinedParcels
                  ? "Samo glavna parcela"
                  : "Prikaži kot celoto"}
              </button>
            </div>
          ) : null}

          {/* Plain-language homeowner answer cards */}
          <div className="grid w-full min-w-0 grid-cols-2 gap-2.5 text-sm">
            <div className="min-w-0 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 break-words">
              <p className="flex items-center gap-1.5 text-xs text-[var(--gp-ink-muted)]">
                <Ruler
                  className="h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  {showCombinedParcels
                    ? "Skupna površina"
                    : "Velikost zemljišča"}
                </span>
              </p>
              <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                {formatAreaGroupedNbspM2(
                  showCombinedParcels && matchedTotalAreaM2
                    ? matchedTotalAreaM2
                    : matchedParcel.areaOfficialM2
                )}
              </p>
              {showCombinedParcels && matchedExistingFzPct !== null ? (
                <p className="gp-num mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
                  Obstoječi <TermHint term="FZ">FZ</TermHint>:{" "}
                  {formatDecimalSI(matchedExistingFzPct, 1)} %
                </p>
              ) : null}
            </div>
            <div className="min-w-0 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 break-words">
              <p className="flex items-center gap-1.5 text-xs text-[var(--gp-ink-muted)]">
                <Building2
                  className="h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <span className="min-w-0">Stavbe na parceli</span>
              </p>
              <p className="mt-1 text-sm font-semibold text-[var(--gp-ink)]">
                {matchedBuildings === null
                  ? "Evidentirano v katastru"
                  : matchedBuildings.length === 0
                    ? "Brez evidentiranih stavb"
                    : matchedBuildings.length === 1
                      ? `1 stavba${matchedBuildings[0]?.yearBuilt ? ` (leto ${String(matchedBuildings[0].yearBuilt)})` : ""}`
                      : `${formatBuildingsCountSl(matchedBuildings.length)} na parceli`}
              </p>
              {addressMatchPrecision === "approximate_area" &&
              matchedBuildings?.length === 0 ? (
                <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  Točne parcelne povezave za hišno številko ni bilo mogoče
                  samodejno potrditi — kliknite ustrezno parcelo na zemljevidu.
                </p>
              ) : addressMatchPrecision === "building_snap" ? (
                <p className="mt-1 text-[11px] text-[var(--gp-ink-muted)]">
                  Potrjeno na parcelo z evidentirano stavbo.
                </p>
              ) : null}
            </div>
          </div>

          {/* Land-use (NRP) & existing lot coverage (FZ) bars */}
          <div className="w-full min-w-0 space-y-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 break-words">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="font-semibold text-[var(--gp-ink)]">
                  Namenska raba (NRP)
                </span>
                <span
                  className={
                    matchedParcel.nrpSplit.length > 0
                      ? "font-medium text-[var(--gp-status-ok)]"
                      : "font-medium text-[var(--gp-ink-muted)]"
                  }
                >
                  {buildBuildabilitySummary(matchedParcel)}
                </span>
              </div>
              {matchedParcel.nrpSplit.length > 0 ? (
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
                  {matchedParcel.nrpSplit.map((seg, idx) => (
                    <div
                      key={seg.code}
                      style={{
                        width: `${String(seg.pct)}%`,
                        backgroundColor:
                          idx === 0
                            ? "var(--gp-status-ok)"
                            : "var(--gp-line-control)",
                      }}
                    />
                  ))}
                </div>
              ) : null}
            </div>

            {matchedExistingFzPct !== null ? (
              <div className="space-y-1.5 border-t border-[var(--gp-line)] pt-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-[var(--gp-ink)]">
                    Obstoječa zazidanost (<TermHint term="FZ">FZ</TermHint>)
                  </span>
                  <span className="gp-num font-medium text-[var(--gp-ink-muted)]">
                    {formatDecimalSI(matchedExistingFzPct, 1)} %
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
                  <div
                    style={{
                      width: `${String(Math.min(100, Math.max(0, matchedExistingFzPct)))}%`,
                      backgroundColor: "var(--gp-accent)",
                    }}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {matchedInscribedRect ? (
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3.5 py-2.5 text-xs text-[var(--gp-ink-muted)]">
              Največji včrtani pravokotnik:{" "}
              <span className="gp-num font-semibold text-[var(--gp-ink)]">
                {formatDecimalSI(matchedInscribedRect.widthM, 1)} m ×{" "}
                {formatDecimalSI(matchedInscribedRect.heightM, 1)} m (
                {formatDecimalSI(matchedInscribedRect.areaM2, 1)} m²)
              </span>
              {matchedParcel.areaOfficialM2 > 0
                ? ` · ${formatDecimalSI(Math.min(100, (matchedInscribedRect.areaM2 / matchedParcel.areaOfficialM2) * 100), 1)} % površine zemljišča`
                : null}
            </div>
          ) : null}

          {/* Utilities proximity — compact 2-column chip grid */}
          {(() => {
            const nearbyCount = matchedUtilities.filter(
              (u) => !u.opuscenost
            ).length

            return (
              <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                <p className="text-xs font-semibold text-[var(--gp-ink)]">
                  Komunalni vodi ({String(nearbyCount)}/7 v bližini)
                </p>
                {matchedUtilities.length > 0 ? (
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {matchedUtilities.map((u) => (
                      <span
                        key={u.kind}
                        className={`inline-flex min-w-0 items-center gap-1.5 truncate rounded-lg px-2 py-1 font-medium ${
                          u.opuscenost
                            ? "border border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink-muted)]"
                            : "gp-chip-positive-soft"
                        }`}
                        title={`${u.kind} (${u.opuscenost ? "Ni zaznano" : "Zaznano v bližini"})`}
                      >
                        {u.kind === "Vodovod" ? (
                          <Droplets
                            className={`h-3 w-3 shrink-0 ${u.opuscenost ? "text-[var(--gp-ink-muted)]" : "text-[var(--gp-positive-soft-fg)]"}`}
                            aria-hidden="true"
                          />
                        ) : u.kind === "Elektrika" ? (
                          <Zap
                            className={`h-3 w-3 shrink-0 ${u.opuscenost ? "text-[var(--gp-ink-muted)]" : "text-[var(--gp-positive-soft-fg)]"}`}
                            aria-hidden="true"
                          />
                        ) : (
                          <Route
                            className={`h-3 w-3 shrink-0 ${u.opuscenost ? "text-[var(--gp-ink-muted)]" : "text-[var(--gp-positive-soft-fg)]"}`}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{u.kind}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--gp-ink-muted)]">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-1 font-medium">
                      <Droplets
                        className="h-3 w-3 shrink-0 text-[var(--gp-status-ok)]"
                        aria-hidden="true"
                      />
                      Vodovod
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-1 font-medium">
                      <Zap
                        className="h-3 w-3 shrink-0 text-[var(--gp-status-ok)]"
                        aria-hidden="true"
                      />
                      Elektrika
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-1 font-medium">
                      <Route
                        className="h-3 w-3 shrink-0 text-[var(--gp-status-ok)]"
                        aria-hidden="true"
                      />
                      Javna cesta
                    </span>
                  </div>
                )}
              </div>
            )
          })()}

          {/* Free Presence Summary Badges (regimes + elevation + boniteta) */}
          {(() => {
            const detectedRegimeCount = matchedRegimes
              ? [
                  Boolean(matchedRegimes.floodHazard) &&
                    matchedRegimes.floodHazard !== "ni_poplav",
                  Boolean(matchedRegimes.waterProtectionVvo),
                  matchedRegimes.evrdHeritage.length > 0,
                  matchedRegimes.natura2000,
                  Boolean(matchedRegimes.zgsForestZone),
                  Boolean(matchedRegimes.mkgpAgriClass),
                  Boolean(matchedRegimes.roadCorridor),
                ].filter(Boolean).length
              : 0

            return (
              <div className="flex w-full max-w-full min-w-0 flex-wrap gap-2 text-xs">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 font-medium text-[var(--gp-ink)]">
                  Zaznani varstveni režimi:{" "}
                  <span className="gp-num font-semibold">
                    {String(detectedRegimeCount)}
                  </span>
                </span>
                {matchedTerrain?.elevM !== null &&
                matchedTerrain?.elevM !== undefined ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 font-medium text-[var(--gp-ink)]">
                    Nadmorska višina:{" "}
                    <span className="gp-num font-semibold">
                      {formatDecimalSI(matchedTerrain.elevM, 0)} m
                    </span>
                  </span>
                ) : null}
                {matchedTerrain?.slopeDeg !== null &&
                matchedTerrain?.slopeDeg !== undefined ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 font-medium text-[var(--gp-ink)]">
                    Naklon terena:{" "}
                    <span className="gp-num font-semibold">
                      {formatDecimalSI(matchedTerrain.slopeDeg, 1)} °
                    </span>
                  </span>
                ) : null}
                {matchedBonitete.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 font-medium text-[var(--gp-ink)]">
                    <TermHint term="Boniteta">Boniteta</TermHint>:{" "}
                    <span className="gp-num font-semibold">
                      {String(matchedBonitete[0]?.boniteta ?? "")} / 100
                    </span>
                  </span>
                ) : null}
              </div>
            )
          })()}

          {/* Collapsible Expert Details */}
          <details className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-3.5 py-2.5 text-xs">
            <summary className="cursor-pointer font-semibold text-[var(--gp-ink)]">
              Podrobnosti za strokovnjake
            </summary>
            <div className="mt-2 space-y-1 font-mono text-[var(--gp-ink-muted)]">
              <p>
                k.o. {String(matchedParcel.koId)} · EID {matchedParcel.eid}
              </p>
              <p>
                <TermHint term="NRP" className="font-sans">
                  NRP
                </TermHint>
                :{" "}
                {matchedParcel.nrpSplit.length > 0
                  ? matchedParcel.nrpSplit
                      .map(
                        (s) =>
                          `${s.code}${s.label ? ` · ${s.label}` : ""} (${formatDecimalSI(s.pct, Number.isSafeInteger(s.pct) ? 0 : 1)} %)`
                      )
                      .join(", ")
                  : "V preverjanju (občinski akt)"}
              </p>
              <p className="gp-num">
                D96/TM (EPSG:3794):{" "}
                <span className="whitespace-nowrap">
                  E {formatDecimalSI(matchedParcel.centroidD96TM[0], 2)}
                </span>{" "}
                ·{" "}
                <span className="whitespace-nowrap">
                  N {formatDecimalSI(matchedParcel.centroidD96TM[1], 2)}
                </span>
              </p>
            </div>
          </details>

          {/* Consolidated CTA Hierarchy (above-the-fold) */}
          <div className="flex flex-col gap-2">
            <Link
              href={analizaHref}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-center text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              {isOpnSupported
                ? "Odpri analizo in OPN →"
                : "Odpri podrobno analizo →"}
            </Link>
            <div
              className={
                matchedBuildings?.[0]?.stStavbe
                  ? "grid grid-cols-2 gap-2"
                  : "grid grid-cols-1 gap-2"
              }
            >
              <button
                type="button"
                onClick={() => {
                  void downloadPdfWithProgress(
                    pdfHref,
                    `povzetek-${String(matchedParcel.koId)}-${urlParcelSlug}.pdf`
                  )
                }}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)]"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isPreparingPdf ? "Pripravljam ..." : "Brezplačni PDF"}
                </span>
              </button>
              {matchedBuildings?.[0]?.stStavbe ? (
                <Link
                  href={`/stavba/${String(matchedParcel.koId)}/${String(matchedBuildings[0].stStavbe)}`}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-center text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-bg)]"
                >
                  <Building2
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">Profil stavbe</span>
                </Link>
              ) : null}
            </div>
            <div className="flex items-center justify-center pt-0.5">
              <button
                type="button"
                onClick={() => {
                  trackUmamiEvent("free_report_download", {
                    source: "map",
                    type: "sample_pdf",
                  })
                  void downloadPdfWithProgress(
                    "/api/sample-pdf",
                    "primer-porocila-geopodatki.pdf"
                  )
                }}
                className="inline-flex text-xs font-medium text-[var(--gp-ink-muted)] underline-offset-4 hover:text-[var(--gp-ink)] hover:underline"
              >
                {isPreparingPdf
                  ? "Pripravljam dokument ..."
                  : "Primer poročila (PDF)"}
              </button>
            </div>
          </div>

          {/* Curiosity-Gap Value Card (no blur boxes) */}
          <div className="w-full max-w-full min-w-0 space-y-2.5 overflow-x-hidden rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] p-3.5">
            <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold break-words text-[var(--gp-ink)]">
              <Lock
                className="h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                Kaj vključuje polno poročilo in CAD načrt?
              </span>
            </p>
            <ul className="w-full min-w-0 space-y-1 text-xs text-[var(--gp-ink-muted)]">
              {isOpnSupported ? (
                <>
                  <li className="flex min-w-0 items-start gap-1.5">
                    <ShieldCheck
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 break-words">
                      Izračuni <TermHint term="FZ">FZ</TermHint>,{" "}
                      <TermHint term="FI">FI</TermHint>,{" "}
                      <TermHint term="BTP">BTP</TermHint> in največja zazidljiva
                      površina po <TermHint term="OPN">OPN</TermHint>
                    </span>
                  </li>
                  <li className="flex min-w-0 items-start gap-1.5">
                    <ShieldCheck
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 break-words">
                      Dobesedni citati členov odloka za{" "}
                      <TermHint term="EUP">EUP</TermHint> ter seznam
                      mnenjedajalcev
                    </span>
                  </li>
                </>
              ) : (
                <li className="flex min-w-0 items-start gap-1.5">
                  <ShieldCheck
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 break-words">
                    Pregled namenske rabe, varstvenih režimov in seznam
                    mnenjedajalcev
                  </span>
                </li>
              )}
              <li className="flex min-w-0 items-start gap-1.5">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 break-words">
                  Preverjanje legalizacije po{" "}
                  <TermHint term="GZ-1 / GZ-1C">GZ-1 / GZ-1C</TermHint> ter
                  izvoz DXF in GPKG (EPSG:3794)
                </span>
              </li>
            </ul>
            {isOpnSupported ? (
              <p className="border-border bg-muted/40 text-foreground rounded-lg border px-2.5 py-1.5 text-[11px] font-medium break-words">
                Za to mestno občino so na voljo preverjeni parametri odloka (OPN
                / EUP) — globinska analiza in CAD paket{" "}
                <span className="gp-num font-semibold">
                  {formatEur(deepOpnPriceEur)}
                </span>
                .
              </p>
            ) : null}
            <p className="gp-num text-[11px] font-medium break-words text-[var(--gp-ink-muted)]">
              Za projektante: CAD paket od {formatEur(dxfPriceEur)} · celoten
              paket {formatEur(bundlePriceEur)}
              {isOpnSupported
                ? ` · globinski OPN / EUP ${formatEur(deepOpnPriceEur)}`
                : ""}
            </p>
          </div>
        </div>
      )
    }

    if (isResolvingParcel && !matchedParcel) {
      return (
        <div className="space-y-4 py-2" aria-live="polite">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--gp-ink)]">
            <svg
              viewBox="0 0 28 28"
              className="h-6 w-6 shrink-0 animate-pulse text-[var(--gp-accent)]"
              aria-hidden="true"
            >
              <circle
                cx="14"
                cy="14"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <circle cx="14" cy="14" r="3" fill="currentColor" />
              <line
                x1="14"
                y1="1"
                x2="14"
                y2="6"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <line
                x1="14"
                y1="22"
                x2="14"
                y2="27"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <line
                x1="1"
                y1="14"
                x2="6"
                y2="14"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <line
                x1="22"
                y1="14"
                x2="27"
                y2="14"
                stroke="currentColor"
                strokeWidth="1.5"
              />
            </svg>
            Pridobivamo podatke o parceli...
          </div>
          <div className="space-y-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
            <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--gp-surface-muted)]" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--gp-surface-muted)]" />
            <div className="grid grid-cols-2 gap-2 pt-2">
              <div className="h-12 animate-pulse rounded-lg bg-[var(--gp-surface-muted)]" />
              <div className="h-12 animate-pulse rounded-lg bg-[var(--gp-surface-muted)]" />
            </div>
          </div>
        </div>
      )
    }

    if (pendingLocation) {
      const d96 = pendingLocation.coords
        ? toApproxD96(pendingLocation.coords[0], pendingLocation.coords[1])
        : null

      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={resetToWelcome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Nazaj na iskalnik
            </button>
            <button
              type="button"
              onClick={resetToWelcome}
              className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
            >
              Novo iskanje
            </button>
          </div>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gp-accent)]">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Izbrana lokacija
            </p>
            <h2 className="text-base font-semibold tracking-tight text-[var(--gp-ink)]">
              {pendingLocation.label}
            </h2>
          </div>

          {pendingLocation.coords ? (
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--gp-surface-muted)] p-3 text-xs">
              <div>
                <p className="text-[var(--gp-ink-muted)]">Koordinate (WGS84)</p>
                <p className="gp-num mt-0.5 font-mono font-semibold text-[var(--gp-ink)]">
                  {formatDecimalSI(pendingLocation.coords[1], 5)}°,{" "}
                  {formatDecimalSI(pendingLocation.coords[0], 5)}°
                </p>
              </div>
              {d96 ? (
                <div>
                  <p className="text-[var(--gp-ink-muted)]">
                    Državni koordinatni sistem
                  </p>
                  <p className="gp-num mt-0.5 font-mono font-semibold text-[var(--gp-ink)]">
                    E {formatDecimalSI(d96[0], 2)} · N{" "}
                    {formatDecimalSI(d96[1], 2)}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-sm text-[var(--gp-ink-muted)]">
            {isResolvingParcel
              ? "Iščemo ustrezno parcelo za izbrano lokacijo…"
              : pendingLocation.isStreetOnly
                ? "Dodajte hišno številko v zgornjem polju pod iskalnikom ali kliknite neposredno na parcelo na zemljevidu."
                : "Kliknite na katero koli parcelo na zemljevidu za ogled katastrskih podatkov."}
          </div>

          {!isResolvingParcel && !pendingLocation.coords ? (
            <div className="flex flex-col gap-2">
              {PILOT_EXAMPLES.slice(0, 2).map((ex) => (
                <button
                  key={ex.parcel.eid}
                  type="button"
                  onClick={() => {
                    void handleSelectPilotExample(ex)
                  }}
                  className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-left transition hover:border-[var(--gp-accent)]"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--gp-ink)]">
                      {ex.title}
                    </p>
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      {ex.subtitle}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--gp-accent)]">
                    Odpri
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )
    }

    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--gp-ink)]">
            Preverite parcelo, hišo ali stanovanje po naslovu
          </h1>
          <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
            Vpišite naslov ali kliknite na zemljišče na zemljevidu. Takoj in
            brez prijave vidite meje, ali je zemljišče zazidljivo, kaj stoji na
            njem in kakšne so omejitve.
          </p>
        </div>

        <LivingParcelStack />
        <div className="text-right">
          <Link
            href="/kako-deluje"
            className="text-xs font-medium text-[var(--gp-ink-muted)] underline-offset-4 transition hover:text-[var(--gp-accent)] hover:underline"
          >
            Kako deluje →
          </Link>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--gp-ink-muted)] uppercase">
            Primeri z vsemi podatki
          </p>
          <div className="grid gap-2">
            {PILOT_EXAMPLES.map((ex) => {
              const isHighlighted = hoveredPilotEid === ex.parcel.eid

              return (
                <button
                  key={ex.parcel.eid}
                  type="button"
                  onMouseEnter={() => {
                    setHoveredPilotEid(ex.parcel.eid)
                  }}
                  onMouseLeave={() => {
                    setHoveredPilotEid((prev) =>
                      prev === ex.parcel.eid ? null : prev
                    )
                  }}
                  onClick={() => {
                    void handleSelectPilotExample(ex)
                  }}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                    isHighlighted
                      ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)]"
                      : "border-[var(--gp-line)] bg-[var(--gp-surface)] hover:border-[var(--gp-accent)]"
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--gp-ink)]">
                      {ex.title}
                    </p>
                    <p className="gp-num text-xs text-[var(--gp-ink-muted)]">
                      {ex.subtitle}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--gp-accent)]">
                    Prikaži
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Compact Dual-Tab Switcher: Nazadnje ogledano / Priljubljene */}
        <div className="space-y-2 border-t border-[var(--gp-line)] pt-3">
          <div
            role="tablist"
            aria-label="Hitri dostop do parcel"
            className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-1 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={drawerListTab === "recent"}
              onClick={() => setDrawerListTab("recent")}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                drawerListTab === "recent"
                  ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              }`}
            >
              Nazadnje ogledano ({String(recentParcels.length)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerListTab === "favorites"}
              onClick={() => setDrawerListTab("favorites")}
              className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                drawerListTab === "favorites"
                  ? "bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-sm"
                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
              }`}
            >
              Priljubljene ({String(favoriteParcels.length)})
            </button>
          </div>

          {(() => {
            const list =
              drawerListTab === "recent" ? recentParcels : favoriteParcels
            if (list.length === 0) {
              return (
                <p className="rounded-xl border border-dashed border-[var(--gp-line)] px-3 py-2.5 text-xs text-[var(--gp-ink-muted)]">
                  {drawerListTab === "recent"
                    ? "Tukaj se prikaže zadnjih 5 ogledanih parcel."
                    : "Shranite parcelo s klikom na zvezdico v pregledu parcele."}
                </p>
              )
            }

            return (
              <div className="grid gap-1.5">
                {list.slice(0, 5).map((item) => (
                  <button
                    key={`${String(item.koId)}-${item.parcelNumber}`}
                    type="button"
                    onClick={() => {
                      void lookupAndHighlightParcel({
                        ko: item.koId,
                        st: item.parcelNumber,
                      })
                    }}
                    className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2 text-left text-xs transition hover:border-[var(--gp-accent)]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--gp-ink)]">
                        {item.koId}/{item.parcelNumber} ·{" "}
                        {item.municipality
                          ? formatMunicipalityDisplay(item.municipality)
                          : item.koName}
                      </p>
                      <p className="gp-num truncate text-[11px] text-[var(--gp-ink-muted)]">
                        {item.koName} ·{" "}
                        {item.areaOfficialM2 > 0
                          ? formatAreaGroupedNbspM2(item.areaOfficialM2)
                          : "Parcela"}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold text-[var(--gp-accent)]">
                      Odpri
                    </span>
                  </button>
                ))}
              </div>
            )
          })()}
        </div>

        {/* Honest Free-Tier Trust Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--gp-line)] pt-3 text-xs text-[var(--gp-ink)]/90">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck
              className="h-3.5 w-3.5 text-[var(--gp-status-ok)]"
              aria-hidden="true"
            />
            Brez prijave
          </span>
          <span className="inline-flex items-center gap-1.5">
            <FileText
              className="h-3.5 w-3.5 text-[var(--gp-status-ok)]"
              aria-hidden="true"
            />
            Brezplačen PDF povzetek
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Compass
              className="h-3.5 w-3.5 text-[var(--gp-status-ok)]"
              aria-hidden="true"
            />
            Uradni podatki GURS
          </span>
        </div>
      </div>
    )
  }

  const renderHouseNumberSubBar = () => {
    if (!pendingLocation?.isStreetOnly || !pendingLocation.streetBase) {
      return null
    }

    return (
      <form
        data-testid="inline-house-bar"
        onSubmit={(e) => {
          void handleHouseNumberLookup(e)
        }}
        className="mt-2.5 w-full min-w-0 space-y-2 rounded-xl border border-[var(--gp-accent)]/40 bg-[var(--gp-surface-muted)] p-3"
      >
        <label className="block w-full min-w-0 text-xs font-semibold break-words text-[var(--gp-ink)]">
          Dodajte hišno številko za ulico {pendingLocation.streetBase}:
          <div className="mt-1.5 flex w-full min-w-0 gap-2">
            <input
              ref={houseInputRef}
              type="text"
              value={houseNumberInput}
              onChange={(e) => {
                setHouseNumberInput(e.target.value)
              }}
              placeholder="Npr. 1, 5, 12 ali 17"
              className="min-w-0 flex-1 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-1.5 text-sm text-[var(--gp-ink)]"
            />
            <button
              type="submit"
              disabled={houseSearchBusy}
              className="shrink-0 rounded-lg bg-[var(--gp-accent-strong)] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)] disabled:opacity-60"
            >
              {houseSearchBusy ? "Iščemo..." : "Poišči"}
            </button>
          </div>
        </label>
        {streetHouseChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--gp-ink-muted)]">
              Predlogi:
            </span>
            {streetHouseChips.map((chip) => (
              <button
                key={`${chip.addressLabel}-${String(chip.housenumber ?? "")}`}
                type="button"
                onClick={() => {
                  handleSelectSuggestion(chip)
                }}
                className="gp-num rounded-md border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
              >
                {chip.housenumber}
              </button>
            ))}
          </div>
        ) : null}
        {houseSearchError ? (
          <p
            role="status"
            className="text-xs leading-relaxed text-[var(--gp-status-warn)]"
          >
            {houseSearchError}
          </p>
        ) : null}
      </form>
    )
  }

  return (
    <div
      data-map-moving={isMapMoving ? "true" : "false"}
      className="flex w-full flex-col bg-[var(--gp-bg)] text-[var(--gp-ink)] md:h-dvh md:overflow-hidden"
    >
      <MarcomHeader />

      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Desktop Left Drawer (400px) */}
        <aside
          aria-label="Iskalnik in pregled zemljišča"
          className="hidden md:flex md:w-[400px] md:shrink-0 md:flex-col md:border-r md:border-[var(--gp-line)] md:bg-[var(--gp-surface)]"
        >
          <div className="relative z-30 border-b border-[var(--gp-line)] p-4">
            <AddressOmnibox
              mode="map"
              initialQuery={searchInputQuery}
              onSelectSuggestion={handleSelectSuggestion}
              onSubmitQuery={(q) => {
                setMatchedParcel(null)
                setMatchedDeepOpnStatus("unknown")
                setMatchedBuildings(null)
                setHouseSearchError(null)
                setSearchInputQuery(q)
                setPendingLocation({ label: q, coords: null })
                setSheetState("peek")
              }}
            />
            {renderHouseNumberSubBar()}
          </div>
          <div className="flex-1 overflow-y-auto p-5">
            {renderInspectorContent()}
          </div>
        </aside>

        {/* Map Canvas */}
        <main
          className={`relative flex flex-1 flex-col overflow-hidden md:min-h-0 ${
            shouldMountMap
              ? "h-[72dvh] max-h-[640px] min-h-[420px] md:h-auto md:max-h-none md:min-h-0"
              : "min-h-[540px]"
          }`}
        >
          {shouldMountMap && <MapLibreLoader onReady={handleMapRuntimeReady} />}
          <div
            ref={mapContainerRef}
            role="region"
            className={`absolute inset-0 h-full w-full overflow-hidden ${
              shouldMountMap ? "" : "pointer-events-none"
            }`}
            aria-label="Interaktivni katastrski zemljevid Slovenije"
          />
          {!shouldMountMap && (
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 bg-[var(--gp-bg)] px-6 pt-20 pb-10 text-center md:hidden">
              <div className="max-w-sm space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm">
                <h1 className="text-lg font-bold tracking-tight text-[var(--gp-ink)]">
                  Katastrski zemljevid Slovenije
                </h1>
                <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  Takojšen vpogled v parcele, stavbe, stanovanja, namensko rabo
                  OPN/OPPN, varstvene režime, zakonite predkupne pravice in
                  tržne cene ETN.
                </p>
                <button
                  type="button"
                  onClick={() => setUserRequestedMap(true)}
                  className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[var(--gp-accent)]"
                >
                  <Layers className="h-4 w-4" aria-hidden="true" />
                  Prikaži interaktivni zemljevid
                </button>
              </div>
            </div>
          )}

          {/* Top Map Overlay Stack (responsive flex-col prevents 110-125% zoom collisions) */}
          <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex max-w-full min-w-0 flex-col gap-2">
            {/* Top Map Toolbar: 4 Mode Pills + Multi-Parcel Merge */}
            <div className="flex w-full max-w-full min-w-0 flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
              <div className="pointer-events-auto w-full min-w-0 md:hidden">
                <AddressOmnibox
                  mode="map"
                  initialQuery={searchInputQuery}
                  onSelectSuggestion={handleSelectSuggestion}
                  onSubmitQuery={(q) => {
                    setMatchedParcel(null)
                    setMatchedDeepOpnStatus("unknown")
                    setMatchedBuildings(null)
                    setHouseSearchError(null)
                    setSearchInputQuery(q)
                    setPendingLocation({ label: q, coords: null })
                    setSheetState("peek")
                  }}
                />
                {renderHouseNumberSubBar()}
              </div>

              {shouldMountMap ? (
                <>
                  <div className="no-scrollbar flex w-full max-w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto md:w-auto md:flex-wrap md:overflow-visible">
                    <div
                      role="group"
                      aria-label="Sloji zemljevida"
                      className={`gp-map-overlay pointer-events-auto inline-flex shrink-0 flex-nowrap items-center gap-1 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-1 shadow-sm ${
                        isMapMoving ? "" : "backdrop-blur-md"
                      }`}
                    >
                      <Layers
                        className="mx-1.5 h-4 w-4 shrink-0 text-[var(--gp-ink-muted)]"
                        aria-hidden="true"
                      />
                      {MAP_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          aria-pressed={mapMode === m.id}
                          onClick={() => {
                            setMapMode(m.id)
                          }}
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition ${
                            mapMode === m.id
                              ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                              : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      aria-pressed={mergeMode}
                      onClick={() => {
                        if (mergeMode) {
                          setMergeMode(false)
                          setShowMergedSummary(false)
                          setMergedParcels([])
                          syncSelectedFeatureStates([])
                        } else {
                          if (matchedParcel) {
                            const seeded: MergedParcelItem = {
                              id: Number.isFinite(Number(matchedParcel.eid))
                                ? Number(matchedParcel.eid)
                                : matchedParcel.eid,
                              ko: String(matchedParcel.koId),
                              st: matchedParcel.parcelNumber,
                              area: matchedParcel.areaOfficialM2,
                              buildingFootprintM2:
                                matchedBuildings?.reduce(
                                  (acc, b) => acc + (b.areaM2 ?? 0),
                                  0
                                ) ?? 0,
                            }
                            setMergedParcels([seeded])
                            setShowMergedSummary(true)
                            setSheetState("peek")
                          }
                          setMergeMode(true)
                        }
                      }}
                      className={`pointer-events-auto inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shadow-sm transition ${
                        mergeMode
                          ? "border-[var(--gp-accent-strong)] bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                          : "gp-map-overlay border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                      }`}
                    >
                      <Combine
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      Združi parcele
                    </button>
                  </div>

                  <div
                    ref={extraLayersRef}
                    className="gp-map-overlay pointer-events-auto relative flex w-fit max-w-full min-w-0 items-center gap-1 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-1 shadow-sm"
                  >
                    <div className="no-scrollbar flex max-w-full min-w-0 flex-nowrap items-center gap-1 overflow-x-auto sm:max-w-none">
                      {DRSV_OVERLAYS.slice(0, 2).map((ov) => {
                        const active = isDrsvActive(ov.id)

                        return (
                          <button
                            key={ov.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              toggleDrsvOverlay(ov.id)
                            }}
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition ${
                              active
                                ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                                : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                            }`}
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: ov.swatch }}
                              aria-hidden="true"
                            />
                            {ov.label}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      aria-expanded={extraLayersOpen}
                      onClick={() => {
                        setExtraLayersOpen((prev) => !prev)
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        activeDrsvOverlays.landslide ||
                        activeDrsvOverlays.seismic
                          ? "bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                          : "text-[var(--gp-ink)] hover:bg-[var(--gp-surface-muted)]"
                      }`}
                    >
                      Dodatni sloji
                      {(activeDrsvOverlays.landslide ? 1 : 0) +
                        (activeDrsvOverlays.seismic ? 1 : 0) >
                      0 ? (
                        <span className="py-0.2 rounded-full bg-white/20 px-1.5 text-[10px]">
                          {(activeDrsvOverlays.landslide ? 1 : 0) +
                            (activeDrsvOverlays.seismic ? 1 : 0)}
                        </span>
                      ) : null}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          extraLayersOpen ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {extraLayersOpen ? (
                      <div className="absolute top-full left-0 z-40 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-2 shadow-lg md:right-0 md:left-auto">
                        {DRSV_OVERLAYS.slice(2).map((ov) => {
                          const active = isDrsvActive(ov.id)

                          return (
                            <button
                              key={ov.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                toggleDrsvOverlay(ov.id)
                              }}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                                active
                                  ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                                  : "text-[var(--gp-ink)] hover:bg-[var(--gp-surface-muted)]"
                              }`}
                            >
                              <span className="inline-flex min-w-0 items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                                  style={{ backgroundColor: ov.swatch }}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{ov.label}</span>
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] leading-none font-semibold ${
                                  active
                                    ? "bg-white/20 text-[var(--gp-accent-contrast)]"
                                    : "border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
                                }`}
                              >
                                {active ? "Vklopljeno" : "Izklopljeno"}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>

            {/* Secondary Overlay Row: Floating Hint, Merge Banner, Loading Status */}
            {shouldMountMap ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {matchedParcel === null &&
                pendingLocation === null &&
                !isResolvingParcel ? (
                  <div className="hidden rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)]/90 px-4 py-1.5 text-xs font-medium text-[var(--gp-ink)] shadow-sm backdrop-blur-md md:block">
                    Kliknite parcelo na zemljevidu za brezplačen vpogled
                  </div>
                ) : null}

                {mergeMode ? (
                  <div className="gp-map-overlay pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[var(--gp-accent)]/40 bg-[var(--gp-surface)]/95 px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-ink)] shadow-md backdrop-blur-md">
                    <Combine
                      className="h-3.5 w-3.5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <span>
                      Kliknite sosednje parcele za združitev (
                      {String(mergedParcels.length)}/5)
                    </span>
                  </div>
                ) : null}

                {pmtilesFallbackActive &&
                DRSV_OVERLAYS.some((o) => activeDrsvOverlays[o.id]) ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="gp-map-overlay inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-[var(--gp-surface)]/95 px-3.5 py-1.5 text-xs font-medium text-[var(--gp-ink)] shadow-sm backdrop-blur-md"
                  >
                    <span
                      className="h-2 w-2 rounded-full bg-amber-500"
                      aria-hidden="true"
                    />
                    Vektorski sloji začasno preklopili na rezervni vir
                  </div>
                ) : null}

                {overlayUpstreamError &&
                DRSV_OVERLAYS.some((o) => activeDrsvOverlays[o.id]) ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="gp-map-overlay inline-flex items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)]/95 px-3.5 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] shadow-sm backdrop-blur-md"
                  >
                    <span
                      className="h-2 w-2 rounded-full bg-[var(--gp-ink-muted)]"
                      aria-hidden="true"
                    />
                    Izbrani zunanji sloj je trenutno nedosegljiv
                  </div>
                ) : null}

                {isResolvingParcel || isPreparingPdf ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="gp-map-overlay inline-flex items-center gap-2 rounded-full border border-[var(--gp-accent)]/40 bg-[var(--gp-surface)]/95 px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-ink)] shadow-md backdrop-blur-md"
                  >
                    <span
                      className="h-2 w-2 animate-pulse rounded-full bg-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    {isPreparingPdf
                      ? "Pripravljam dokument ..."
                      : "Pridobivam podatke GURS..."}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Bottom HUD Row: guarantees Odprite pregled, Legenda slojev, and MapLibre attribution (i) never overlap */}
          {shouldMountMap ? (
            <div className="pointer-events-none absolute right-3 bottom-11 left-3 z-20 flex flex-wrap-reverse items-end justify-between gap-2 sm:right-4 sm:bottom-12 sm:left-4 md:justify-end">
              {sheetState === "closed" ? (
                <button
                  type="button"
                  onClick={() => {
                    setSheetState("peek")
                  }}
                  className="pointer-events-auto inline-flex min-h-[44px] max-w-full shrink-0 items-center gap-2 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-2 text-sm font-semibold text-[var(--gp-ink)] shadow-lg md:hidden"
                >
                  <ChevronUp
                    className="h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <span className="truncate">Odprite pregled</span>
                </button>
              ) : (
                <span className="hidden md:block" aria-hidden="true" />
              )}

              <MapLayerLegend
                mapMode={mapMode}
                activeDrsvOverlays={activeDrsvOverlays}
                hiddenOnMobile={sheetState !== "closed"}
                embedded
              />
            </div>
          ) : null}

          {/* Floating GPU Hover Pill (zero DB queries) */}
          {hoveredParcel ? (
            <div
              className="pointer-events-none absolute z-30 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink)] shadow-md"
              style={{
                left: `${String(Math.min(hoveredParcel.x + 14, 700))}px`,
                top: `${String(Math.max(hoveredParcel.y - 34, 60))}px`,
              }}
            >
              Parcela{" "}
              <span className="gp-num font-bold">{hoveredParcel.st}</span>
              {hoveredParcel.area > 0 ? (
                <span className="gp-num text-[var(--gp-ink-muted)]">
                  {" "}
                  · {formatAreaGroupedNbspM2(hoveredParcel.area)}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Redundant bottom-right merge bar removed so it never overlaps Legenda slojev */}

          {/* Mobile 3-State Bottom Sheet */}
          {sheetState !== "closed" ? (
            <aside
              aria-label="Mobilni pregled parcele"
              className={`gp-sheet fixed inset-x-0 bottom-0 z-40 flex w-full max-w-full min-w-0 flex-col overflow-x-hidden rounded-t-3xl border-t border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-2xl transition-all md:hidden ${
                sheetState === "expanded" ? "max-h-[80dvh]" : "max-h-[46dvh]"
              }`}
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
              <div className="flex items-center justify-between border-b border-[var(--gp-line)] px-4 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setSheetState((prev) =>
                      prev === "expanded" ? "peek" : "expanded"
                    )
                  }}
                  aria-label={
                    sheetState === "expanded"
                      ? "Strni kartico"
                      : "Razširi kartico"
                  }
                  className="flex flex-1 items-center justify-center gap-1.5 py-1 text-xs font-medium text-[var(--gp-ink-muted)]"
                >
                  <span className="h-1 w-10 rounded-full bg-[var(--gp-line-control)]/40" />
                  {sheetState === "expanded" ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSheetState("closed")
                  }}
                  aria-label="Zapri pregled"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="w-full max-w-full min-w-0 overflow-x-hidden overflow-y-auto p-4">
                {renderInspectorContent()}
              </div>
            </aside>
          ) : null}
        </main>
      </div>
      {unitSelectorData ? (
        <BuildingUnitSelectorModal
          data={unitSelectorData}
          onClose={() => setUnitSelectorData(null)}
        />
      ) : null}
    </div>
  )
}
