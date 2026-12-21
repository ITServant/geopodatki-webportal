export type OverlaySwatchKind = "line" | "box"

export interface MapOverlayStyle {
  key: string
  labelSl: string
  rgb: readonly [number, number, number]
  swatch: OverlaySwatchKind
}

/**
 * Single source of truth for Karta 1–4 vector overlay RGB colors and legend labels.
 * Imported by both vector drawing and graphical swatch legends in layout-engine.ts
 * so drawn colors and legend swatches can never drift apart.
 */
export const MAP_OVERLAY_STYLES = {
  parcelPhoto: {
    key: "parcel_photo",
    labelSl: "Meja parcele",
    rgb: [0.98, 0.82, 0.2],
    swatch: "line",
  },
  building: {
    key: "building",
    labelSl: "Obstoječe stavbe",
    rgb: [0.18, 0.22, 0.28],
    swatch: "box",
  },
  inscribedRect: {
    key: "inscribed_rect",
    labelSl: "Včrtani okvir",
    rgb: [0.09, 0.52, 0.3],
    swatch: "box",
  },
  regimeHalo: {
    key: "regime_halo",
    labelSl: "Ovoj varstvenih režimov",
    rgb: [0.85, 0.38, 0.08],
    swatch: "line",
  },
  zkgji: {
    water: {
      key: "water",
      labelSl: "Vodovod",
      rgb: [0.1, 0.45, 0.82],
      swatch: "line",
    },
    wastewater: {
      key: "wastewater",
      labelSl: "Kanalizacija",
      rgb: [0.48, 0.3, 0.16],
      swatch: "line",
    },
    electricity: {
      key: "electricity",
      labelSl: "Elektrika",
      rgb: [0.8, 0.16, 0.16],
      swatch: "line",
    },
    gas: {
      key: "gas",
      labelSl: "Plinovod",
      rgb: [0.82, 0.62, 0.08],
      swatch: "line",
    },
    district_heating: {
      key: "district_heating",
      labelSl: "Daljinsko ogrevanje",
      rgb: [0.76, 0.18, 0.32],
      swatch: "line",
    },
    telecom: {
      key: "telecom",
      labelSl: "TK / optika",
      rgb: [0.5, 0.25, 0.72],
      swatch: "line",
    },
    road: {
      key: "road",
      labelSl: "Ceste",
      rgb: [0.35, 0.38, 0.42],
      swatch: "line",
    },
    /** Matches the bright-green utility line style rendered by SI.GURS.KGI:LINIJE_* WMS on Karta 3. */
    kgi_green: {
      key: "kgi_green",
      labelSl: "ZKGJI vodi (plinovod / ostalo)",
      rgb: [0.13, 0.68, 0.29],
      swatch: "line",
    },
  },
  hazards: {
    flood: {
      key: "flood",
      labelSl: "Poplavna območja (DRSV)",
      rgb: [0.15, 0.39, 0.92],
      swatch: "box",
    },
    vvo: {
      key: "vvo",
      labelSl: "VVO (DRSV)",
      rgb: [0.05, 0.58, 0.53],
      swatch: "box",
    },
    landslide: {
      key: "landslide",
      labelSl: "Plazovi (GeoZS)",
      rgb: [0.55, 0.36, 0.96],
      swatch: "box",
    },
    zces2: {
      key: "zces2",
      labelSl: "Cestni pas (ZCes-2)",
      rgb: [0.85, 0.46, 0.08],
      swatch: "box",
    },
  },
} as const

export function getParcelAccentStyle(
  accentRgb: [number, number, number]
): MapOverlayStyle {
  return {
    key: "parcel",
    labelSl: "Meja parcele",
    rgb: accentRgb,
    swatch: "line",
  }
}
