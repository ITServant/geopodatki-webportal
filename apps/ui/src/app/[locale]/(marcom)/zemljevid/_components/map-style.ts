import { d96tmToWgs84 } from "@itservant/mod-cadastre"
import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl"

export type MapMode = "kataster" | "ortofoto" | "namenska" | "omejitve"

export const SLOVENIA_BOUNDS: [[number, number], [number, number]] = [
  [13.38, 45.42],
  [16.61, 46.88],
]

export interface MapThemeTokens {
  bg: string
  surface: string
  surfaceMuted: string
  line: string
  lineControl: string
  accent: string
  statusOk: string
  statusWarn: string
  parcelFill: string
  nrpResidential: string
  nrpAgri: string
  nrpRoad: string
  water: string
  waterway: string
  forest: string
  farmland: string
  park: string
  residential: string
  roadMotorway: string
  roadPrimary: string
  roadSecondary: string
  roadMinor: string
  roadPath: string
  boundary: string
  labelInk: string
  labelHalo: string
  buildingFill: string
}

function readToken(name: string): string {
  if (typeof window === "undefined") return ""

  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim()
}

export function readMapThemeTokens(): MapThemeTokens {
  return {
    bg: readToken("--gp-bg"),
    surface: readToken("--gp-surface"),
    surfaceMuted: readToken("--gp-surface-muted"),
    line: readToken("--gp-line"),
    lineControl: readToken("--gp-line-control"),
    accent: readToken("--gp-accent"),
    statusOk: readToken("--gp-status-ok"),
    statusWarn: readToken("--gp-status-warn"),
    parcelFill: readToken("--gp-map-parcel-fill"),
    nrpResidential: readToken("--gp-map-nrp-residential"),
    nrpAgri: readToken("--gp-map-nrp-agri"),
    nrpRoad: readToken("--gp-map-nrp-road"),
    water: readToken("--gp-map-water"),
    waterway: readToken("--gp-map-waterway"),
    forest: readToken("--gp-map-forest"),
    farmland: readToken("--gp-map-farmland"),
    park: readToken("--gp-map-park"),
    residential: readToken("--gp-map-residential"),
    roadMotorway: readToken("--gp-map-road-motorway"),
    roadPrimary: readToken("--gp-map-road-primary"),
    roadSecondary: readToken("--gp-map-road-secondary"),
    roadMinor: readToken("--gp-map-road-minor"),
    roadPath: readToken("--gp-map-road-path"),
    boundary: readToken("--gp-map-boundary"),
    labelInk: readToken("--gp-map-label-ink"),
    labelHalo: readToken("--gp-map-label-halo"),
    buildingFill: readToken("--gp-map-building-fill"),
  }
}

/**
 * Convert D96/TM (EPSG:3794) coordinates to exact WGS84 [lon, lat].
 */
export function toWgs84(coords: [number, number]): [number, number] {
  const [x, y] = coords
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) {
    return [x, y]
  }

  return d96tmToWgs84(x, y)
}

function resolvePmtilesUrl(
  tilesBaseUrl: string | undefined,
  archiveName: string
): string {
  const cleanBase = tilesBaseUrl?.replace(/\/$/, "")
  const sameOriginProxy =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/tiles/${archiveName}`
      : `/api/tiles/${archiveName}`
  const useDirectPublicUrl = Boolean(
    cleanBase &&
    (cleanBase.startsWith("https://") ||
      (typeof window !== "undefined" &&
        cleanBase.startsWith(window.location.origin)))
  )

  return useDirectPublicUrl
    ? `pmtiles://${cleanBase}/${archiveName}`
    : `pmtiles://${sameOriginProxy}`
}

const SLOVENIA_OUTLINE_COORDS: [number, number][] = [
  [13.48, 46.52],
  [13.72, 46.52],
  [14.55, 46.46],
  [15.02, 46.63],
  [15.66, 46.69],
  [16.25, 46.87],
  [16.59, 46.47],
  [16.17, 46.32],
  [15.68, 45.88],
  [15.32, 45.47],
  [14.84, 45.47],
  [14.42, 45.55],
  [13.6, 45.48],
  [13.59, 45.6],
  [13.92, 45.77],
  [13.56, 46],
  [13.43, 46.29],
  [13.48, 46.52],
]

export function buildOpenMapTilesStyle(
  tilesBaseUrl: string | undefined,
  glyphsUrl: string | undefined,
  tokens: MapThemeTokens
): StyleSpecification {
  const sources: StyleSpecification["sources"] = {
    "slovenia-fallback": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { name: "Slovenija" },
            geometry: {
              type: "Polygon",
              coordinates: [SLOVENIA_OUTLINE_COORDS],
            },
          },
        ],
      },
    },
    "selected-sketch": {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    "active-parcel-geo": {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    "live-neighbors-geo": {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    "live-overlays-geo": {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    openmaptiles: {
      type: "vector",
      url: resolvePmtilesUrl(tilesBaseUrl, "slovenia.pmtiles"),
    },
    kn_parcels: {
      type: "vector",
      url: resolvePmtilesUrl(tilesBaseUrl, "kn_parcels.pmtiles"),
    },
    dof025: {
      type: "raster",
      tiles: [
        typeof window !== "undefined"
          ? `${window.location.origin}/api/tiles/dof025?bbox={bbox-epsg-3857}`
          : "/api/tiles/dof025?bbox={bbox-epsg-3857}",
      ],
      tileSize: 512,
      minzoom: 12,
      maxzoom: 20,
    },
  }

  const layers: StyleSpecification["layers"] = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": tokens.bg },
    },
    {
      id: "slovenia-fallback-fill",
      type: "fill",
      source: "slovenia-fallback",
      paint: { "fill-color": tokens.surfaceMuted, "fill-opacity": 0.35 },
    },
    {
      id: "slovenia-fallback-line",
      type: "line",
      source: "slovenia-fallback",
      paint: {
        "line-color": tokens.boundary,
        "line-width": 1.2,
        "line-dasharray": [4, 2],
      },
    },
    {
      id: "omt-landcover-wood",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["in", "class", "wood", "forest"],
      paint: { "fill-color": tokens.forest, "fill-opacity": 0.75 },
    },
    {
      id: "omt-landcover-grass",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["in", "class", "grass", "farmland", "wetland"],
      paint: { "fill-color": tokens.farmland, "fill-opacity": 0.6 },
    },
    {
      id: "omt-landuse-farmland",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", "class", "farmland", "meadow", "grass", "orchard"],
      paint: { "fill-color": tokens.farmland, "fill-opacity": 0.8 },
    },
    {
      id: "omt-landuse-forest",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", "class", "wood", "forest"],
      paint: { "fill-color": tokens.forest, "fill-opacity": 0.85 },
    },
    {
      id: "omt-landuse-residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", "class", "residential", "suburb", "neighbourhood"],
      paint: { "fill-color": tokens.residential, "fill-opacity": 0.8 },
    },
    {
      id: "omt-park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      paint: { "fill-color": tokens.park, "fill-opacity": 0.7 },
    },
    {
      id: "omt-water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      paint: { "fill-color": tokens.water },
    },
    {
      id: "omt-waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      paint: {
        "line-color": tokens.waterway,
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 14, 2.2],
      },
    },
    {
      id: "dof025-raster",
      type: "raster",
      source: "dof025",
      minzoom: 12,
      maxzoom: 20,
      layout: { visibility: "none" },
      paint: {
        "raster-opacity": 0.94,
        "raster-brightness-max": 0.94,
        "raster-fade-duration": 120,
      },
    },
    {
      id: "omt-building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-color": tokens.buildingFill,
        "fill-outline-color": tokens.line,
      },
    },
    {
      id: "omt-road-path",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 13,
      filter: ["in", "class", "path", "track"],
      paint: {
        "line-color": tokens.roadPath,
        "line-width": 1,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: "omt-road-minor",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 12,
      filter: ["in", "class", "minor", "service", "residential"],
      paint: {
        "line-color": tokens.roadMinor,
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.8, 16, 4],
      },
    },
    {
      id: "omt-road-tertiary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 10,
      filter: ["==", "class", "tertiary"],
      paint: {
        "line-color": tokens.roadSecondary,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 5],
      },
    },
    {
      id: "omt-road-secondary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 9,
      filter: ["==", "class", "secondary"],
      paint: {
        "line-color": tokens.roadSecondary,
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 16, 6],
      },
    },
    {
      id: "omt-road-primary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 7,
      filter: ["in", "class", "primary", "trunk"],
      paint: {
        "line-color": tokens.roadPrimary,
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1.2, 16, 7],
      },
    },
    {
      id: "omt-road-motorway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["==", "class", "motorway"],
      paint: {
        "line-color": tokens.roadMotorway,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.4, 15, 6.5],
      },
    },
    {
      id: "omt-boundary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      paint: {
        "line-color": tokens.boundary,
        "line-width": 1.2,
        "line-dasharray": [4, 2],
      },
    },
    {
      id: "kn-parcels-nrp",
      type: "fill",
      source: "kn_parcels",
      "source-layer": "parcels",
      minzoom: 13,
      layout: { visibility: "none" },
      paint: {
        "fill-color": [
          "match",
          ["get", "nrp"],
          "SS",
          tokens.nrpResidential,
          "SSse",
          tokens.nrpResidential,
          "SSe",
          tokens.nrpResidential,
          "SK",
          tokens.nrpResidential,
          "K1",
          tokens.nrpAgri,
          "K2",
          tokens.nrpAgri,
          "G",
          tokens.forest,
          "CU",
          tokens.nrpRoad,
          "CD",
          tokens.nrpRoad,
          "PC",
          tokens.nrpRoad,
          tokens.nrpRoad,
        ],
        "fill-opacity": 0.28,
      },
    },
    {
      id: "kn-parcels-omejitve",
      type: "line",
      source: "kn_parcels",
      "source-layer": "parcels",
      minzoom: 13,
      layout: { visibility: "none" },
      filter: ["==", ["get", "urejena"], 0],
      paint: {
        "line-color": tokens.statusWarn,
        "line-width": 2.4,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "kn-parcels-fill",
      type: "fill",
      source: "kn_parcels",
      "source-layer": "parcels",
      minzoom: 13,
      paint: {
        "fill-color": [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          tokens.accent,
          ["boolean", ["feature-state", "hover"], false],
          tokens.accent,
          tokens.parcelFill,
        ],
        "fill-opacity": [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          0.18,
          ["boolean", ["feature-state", "hover"], false],
          0.18,
          0.08,
        ],
      },
    },
    {
      id: "live-neighbors-fill",
      type: "fill",
      source: "live-neighbors-geo",
      paint: {
        "fill-color": tokens.parcelFill,
        "fill-opacity": 0.06,
      },
    },
    {
      id: "live-overlays-nrp-fill",
      type: "fill",
      source: "live-overlays-geo",
      minzoom: 13,
      filter: ["==", ["get", "overlayKind"], "nrp"],
      layout: { visibility: "none" },
      paint: {
        "fill-color": [
          "match",
          ["coalesce", ["get", "nrpTone"], ["get", "tone"], "residential"],
          "agricultural",
          tokens.nrpAgri,
          "agri",
          tokens.nrpAgri,
          "forest",
          tokens.forest,
          "mixed",
          tokens.nrpRoad,
          "road",
          tokens.nrpRoad,
          tokens.nrpResidential,
        ],
        "fill-opacity": 0.32,
      },
    },
    {
      id: "live-overlays-nrp-outline",
      type: "line",
      source: "live-overlays-geo",
      minzoom: 13,
      filter: ["==", ["get", "overlayKind"], "nrp"],
      layout: { visibility: "none" },
      paint: {
        "line-color": [
          "match",
          ["coalesce", ["get", "nrpTone"], ["get", "tone"], "residential"],
          "agricultural",
          tokens.nrpAgri,
          "agri",
          tokens.nrpAgri,
          "forest",
          tokens.forest,
          "mixed",
          tokens.nrpRoad,
          "road",
          tokens.nrpRoad,
          tokens.nrpResidential,
        ],
        "line-width": 1.4,
        "line-opacity": 0.72,
      },
    },
    {
      id: "kn-parcels-outline",
      type: "line",
      source: "kn_parcels",
      "source-layer": "parcels",
      minzoom: 13,
      paint: {
        "line-color": [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          tokens.accent,
          ["boolean", ["feature-state", "hover"], false],
          tokens.accent,
          tokens.lineControl,
        ],
        "line-width": [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          2.5,
          ["boolean", ["feature-state", "hover"], false],
          2.5,
          1.5,
        ],
      },
    },
    {
      id: "kn-buildings-fill",
      type: "fill",
      source: "kn_parcels",
      "source-layer": "buildings",
      minzoom: 14,
      filter: ["==", ["get", "kind"], "STAVBE"],
      paint: {
        "fill-color": tokens.buildingFill,
        "fill-outline-color": tokens.lineControl,
      },
    },
    {
      id: "kn-buildings-obris",
      type: "line",
      source: "kn_parcels",
      "source-layer": "buildings",
      minzoom: 14,
      filter: ["==", ["get", "kind"], "STAVBE_OBRIS"],
      paint: {
        "line-color": tokens.accent,
        "line-width": 1.6,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "sketch-max-rect-fill",
      type: "fill",
      source: "selected-sketch",
      paint: {
        "fill-color": tokens.statusOk,
        "fill-opacity": 0.18,
      },
    },
    {
      id: "sketch-max-rect-line",
      type: "line",
      source: "selected-sketch",
      paint: {
        "line-color": tokens.statusOk,
        "line-width": 2,
        "line-dasharray": [4, 2],
      },
    },
    {
      id: "live-neighbors-outline",
      type: "line",
      source: "live-neighbors-geo",
      paint: {
        "line-color": tokens.lineControl,
        "line-width": 1.5,
      },
    },
    {
      id: "live-neighbors-omejitve",
      type: "line",
      source: "live-neighbors-geo",
      filter: ["==", ["get", "urejena"], 0],
      layout: { visibility: "none" },
      paint: {
        "line-color": tokens.statusWarn,
        "line-width": 1.6,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: "live-overlays-omejitve",
      type: "line",
      source: "live-overlays-geo",
      filter: [
        "all",
        ["!=", ["get", "overlayKind"], "nrp"],
        ["!=", ["get", "overlayKind"], "evrd"],
      ],
      layout: { visibility: "none" },
      paint: {
        "line-color": tokens.statusWarn,
        "line-width": 2,
        "line-dasharray": [3, 2],
      },
    },
    {
      id: "live-overlays-evrd-fill",
      type: "fill",
      source: "live-overlays-geo",
      filter: ["==", ["get", "overlayKind"], "evrd"],
      layout: { visibility: "none" },
      paint: {
        "fill-color": tokens.accent,
        "fill-opacity": 0.14,
      },
    },
    {
      id: "live-overlays-evrd-outline",
      type: "line",
      source: "live-overlays-geo",
      filter: ["==", ["get", "overlayKind"], "evrd"],
      layout: { visibility: "none" },
      paint: {
        "line-color": tokens.accent,
        "line-width": 1.8,
        "line-dasharray": [4, 2],
      },
    },
    {
      id: "live-parcel-fill",
      type: "fill",
      source: "active-parcel-geo",
      filter: ["==", ["get", "layerKind"], "parcel"],
      paint: {
        "fill-color": tokens.accent,
        "fill-opacity": 0.16,
      },
    },
    {
      id: "live-parcel-outline",
      type: "line",
      source: "active-parcel-geo",
      filter: ["==", ["get", "layerKind"], "parcel"],
      paint: {
        "line-color": tokens.accent,
        "line-width": 2.5,
      },
    },
    {
      id: "live-buildings-fill",
      type: "fill",
      source: "active-parcel-geo",
      filter: ["==", ["get", "layerKind"], "building"],
      paint: {
        "fill-color": tokens.buildingFill,
        "fill-opacity": 0.78,
      },
    },
    {
      id: "live-buildings-outline",
      type: "line",
      source: "active-parcel-geo",
      filter: ["==", ["get", "layerKind"], "building"],
      paint: {
        "line-color": tokens.accent,
        "line-width": 1.8,
      },
    },
  ]

  if (glyphsUrl) {
    layers.push(
      {
        id: "kn-parcels-labels",
        type: "symbol",
        source: "kn_parcels",
        "source-layer": "label_point",
        minzoom: 15,
        layout: {
          "text-field": ["get", "st"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
        },
        paint: {
          "text-color": tokens.labelInk,
          "text-halo-color": tokens.labelHalo,
          "text-halo-width": 1.4,
        },
      },
      {
        id: "omt-road-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": [
            "coalesce",
            ["get", "name:latin"],
            ["get", "name:sl"],
            ["get", "name"],
          ],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
        },
        paint: {
          "text-color": tokens.labelInk,
          "text-halo-color": tokens.labelHalo,
          "text-halo-width": 1.2,
        },
      },
      {
        id: "omt-place-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        filter: ["in", "class", "city", "town", "village", "suburb", "hamlet"],
        layout: {
          "text-field": [
            "coalesce",
            ["get", "name:latin"],
            ["get", "name:sl"],
            ["get", "name"],
          ],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["match", ["get", "class"], "city", 15, "town", 13, 11],
        },
        paint: {
          "text-color": tokens.labelInk,
          "text-halo-color": tokens.labelHalo,
          "text-halo-width": 1.5,
        },
      }
    )
  }

  const style: StyleSpecification = {
    version: 8,
    sources,
    layers,
  }
  if (glyphsUrl) {
    style.glyphs = glyphsUrl
  }

  return style
}

export function applyMapMode(map: MapLibreMap, mode: MapMode): void {
  const vis = (show: boolean) => (show ? "visible" : "none")
  const pairs: [string, boolean][] = [
    ["dof025-raster", mode === "ortofoto"],
    ["kn-parcels-fill", mode !== "namenska"],
    ["live-neighbors-fill", mode !== "namenska"],
    ["kn-parcels-nrp", mode === "namenska"],
    ["live-overlays-nrp-fill", mode === "namenska"],
    ["live-overlays-nrp-outline", mode === "namenska"],
    ["kn-parcels-omejitve", mode === "omejitve"],
    ["live-neighbors-omejitve", mode === "omejitve"],
    ["live-overlays-omejitve", mode === "omejitve"],
    ["live-overlays-evrd-fill", mode === "omejitve"],
    ["live-overlays-evrd-outline", mode === "omejitve"],
  ]
  for (const [layerId, show] of pairs) {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, "visibility", vis(show))
    }
  }
}

export function applyMapThemeTokens(
  map: MapLibreMap,
  tokens: MapThemeTokens
): void {
  const isDark =
    typeof document !== "undefined" &&
    document.documentElement.dataset.theme === "dark"
  if (map.getLayer("dof025-raster")) {
    map.setPaintProperty(
      "dof025-raster",
      "raster-brightness-max",
      isDark ? 0.68 : 0.94
    )
    map.setPaintProperty(
      "dof025-raster",
      "raster-saturation",
      isDark ? -0.25 : 0
    )
  }

  const updates: [
    string,
    (
      | "background-color"
      | "fill-color"
      | "line-color"
      | "text-color"
      | "text-halo-color"
    ),
    string,
  ][] = [
    ["background", "background-color", tokens.bg],
    ["slovenia-fallback-fill", "fill-color", tokens.surfaceMuted],
    ["slovenia-fallback-line", "line-color", tokens.boundary],
    ["omt-landcover-wood", "fill-color", tokens.forest],
    ["omt-landcover-grass", "fill-color", tokens.farmland],
    ["omt-landuse-farmland", "fill-color", tokens.farmland],
    ["omt-landuse-forest", "fill-color", tokens.forest],
    ["omt-landuse-residential", "fill-color", tokens.residential],
    ["omt-park", "fill-color", tokens.park],
    ["omt-water", "fill-color", tokens.water],
    ["omt-waterway", "line-color", tokens.waterway],
    ["omt-building", "fill-color", tokens.buildingFill],
    ["omt-road-path", "line-color", tokens.roadPath],
    ["omt-road-minor", "line-color", tokens.roadMinor],
    ["omt-road-tertiary", "line-color", tokens.roadSecondary],
    ["omt-road-secondary", "line-color", tokens.roadSecondary],
    ["omt-road-primary", "line-color", tokens.roadPrimary],
    ["omt-road-motorway", "line-color", tokens.roadMotorway],
    ["omt-boundary", "line-color", tokens.boundary],
    ["kn-parcels-omejitve", "line-color", tokens.statusWarn],
    ["kn-buildings-fill", "fill-color", tokens.buildingFill],
    ["kn-buildings-obris", "line-color", tokens.accent],
    ["sketch-max-rect-fill", "fill-color", tokens.statusOk],
    ["sketch-max-rect-line", "line-color", tokens.statusOk],
    ["live-neighbors-fill", "fill-color", tokens.parcelFill],
    ["live-neighbors-outline", "line-color", tokens.lineControl],
    ["live-parcel-fill", "fill-color", tokens.accent],
    ["live-parcel-outline", "line-color", tokens.accent],
    ["live-buildings-fill", "fill-color", tokens.buildingFill],
    ["live-buildings-outline", "line-color", tokens.accent],
    ["kn-parcels-labels", "text-color", tokens.labelInk],
    ["kn-parcels-labels", "text-halo-color", tokens.labelHalo],
    ["omt-road-labels", "text-color", tokens.labelInk],
    ["omt-road-labels", "text-halo-color", tokens.labelHalo],
    ["omt-place-labels", "text-color", tokens.labelInk],
    ["omt-place-labels", "text-halo-color", tokens.labelHalo],
  ]

  for (const [layerId, prop, value] of updates) {
    if (value && map.getLayer(layerId)) {
      map.setPaintProperty(layerId, prop, value)
    }
  }
}
