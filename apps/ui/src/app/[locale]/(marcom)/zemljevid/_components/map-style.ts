import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl"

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
 * Convert D96/TM (EPSG:3794) coordinates to approximate WGS84 [lon, lat]
 * when a suggestion centroid comes from GURS D96/TM rather than Photon WGS84.
 */
export function toWgs84(coords: [number, number]): [number, number] {
  const [x, y] = coords
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) {
    return [x, y]
  }
  const lon = 15 + (x - 500_000) / 77_300
  const lat = 46.05 + (y - 101_000) / 111_150

  return [lon, lat]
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
  const sampleFeatures = PRIMER_PRIKAZA_PARCELS.map((p, idx) => {
    const [lon, lat] = toWgs84(p.centroidD96TM)

    return {
      type: "Feature" as const,
      id: idx + 1,
      properties: {
        ko: String(p.koId),
        st: p.parcelNumber,
      },
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [lon - 0.0012, lat - 0.0008],
            [lon + 0.0012, lat - 0.0008],
            [lon + 0.0012, lat + 0.0008],
            [lon - 0.0012, lat + 0.0008],
            [lon - 0.0012, lat - 0.0008],
          ],
        ],
      },
    }
  })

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
    "sample-parcels": {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: sampleFeatures,
      },
    },
  }

  const cleanBase = tilesBaseUrl?.replace(/\/$/, "")
  const sameOriginProxy =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/tiles/slovenia.pmtiles`
      : "/api/tiles/slovenia.pmtiles"
  const useDirectPublicUrl = Boolean(
    cleanBase &&
    (cleanBase.startsWith("https://") ||
      (typeof window !== "undefined" &&
        cleanBase.startsWith(window.location.origin)))
  )
  const vectorUrl = useDirectPublicUrl
    ? `pmtiles://${cleanBase}/slovenia.pmtiles`
    : `pmtiles://${sameOriginProxy}`

  sources.openmaptiles = {
    type: "vector",
    url: vectorUrl,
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
      paint: { "fill-color": tokens.surfaceMuted, "fill-opacity": 0.4 },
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
      id: "parcels-fill",
      type: "fill",
      source: "sample-parcels",
      paint: {
        "fill-color": tokens.surface,
        "fill-opacity": 0.2,
      },
    },
    {
      id: "parcels-outline",
      type: "line",
      source: "sample-parcels",
      paint: {
        "line-color": tokens.lineControl,
        "line-width": 1.5,
      },
    },
    {
      id: "parcel-selected",
      type: "line",
      source: "sample-parcels",
      paint: {
        "line-color": tokens.accent,
        "line-width": 2.5,
      },
    },
  ]

  if (glyphsUrl) {
    layers.push(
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

type MapColorPaintProp =
  | "background-color"
  | "fill-color"
  | "fill-outline-color"
  | "line-color"
  | "text-color"
  | "text-halo-color"

export function applyMapThemeTokens(
  map: MapLibreMap,
  tokens: MapThemeTokens
): void {
  const updates: [string, MapColorPaintProp, string][] = [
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
    ["omt-building", "fill-outline-color", tokens.line],
    ["omt-road-path", "line-color", tokens.roadPath],
    ["omt-road-minor", "line-color", tokens.roadMinor],
    ["omt-road-tertiary", "line-color", tokens.roadSecondary],
    ["omt-road-secondary", "line-color", tokens.roadSecondary],
    ["omt-road-primary", "line-color", tokens.roadPrimary],
    ["omt-road-motorway", "line-color", tokens.roadMotorway],
    ["omt-boundary", "line-color", tokens.boundary],
    ["parcels-fill", "fill-color", tokens.surface],
    ["parcels-outline", "line-color", tokens.lineControl],
    ["parcel-selected", "line-color", tokens.accent],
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
