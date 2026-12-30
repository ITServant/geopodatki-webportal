export interface CanonicalFzParcelInput {
  areaOfficialM2: number
  existingFz?: number | null
  existingFzPct?: number | null
  buildingFootprintM2?: number | null
  buildings?: readonly {
    stavbaEid?: string | null
    stStavbe?: string | null
    areaM2?: number | null
    footprintAreaM2?: number | null
  }[]
}

export interface CanonicalFzResult {
  totalAreaM2: number
  buildingFootprintM2: number
  fzRatio: number | null
  fzPct: number | null
}

/**
 * Single canonical FZ calculation shared across Map merge drawer, Free PDF,
 * and /analiza. Computes `sum(deduplicated_building_footprint_m2) / sum(parcel_area_m2)`.
 */
export function computeCanonicalMergedFz(
  parcels: readonly CanonicalFzParcelInput[]
): CanonicalFzResult {
  let totalAreaM2 = 0
  let footprintFromParcelRatios = 0
  let hasAnyParcelRatio = false

  const dedupedBuildings = new Map<string, number>()

  for (const p of parcels) {
    const area =
      Number.isFinite(p.areaOfficialM2) && p.areaOfficialM2 > 0
        ? p.areaOfficialM2
        : 0
    totalAreaM2 += area

    const ratio =
      p.existingFz !== null &&
      p.existingFz !== undefined &&
      Number.isFinite(p.existingFz)
        ? p.existingFz
        : p.existingFzPct !== null &&
            p.existingFzPct !== undefined &&
            Number.isFinite(p.existingFzPct)
          ? p.existingFzPct / 100
          : null

    if (ratio !== null && ratio >= 0 && area > 0) {
      footprintFromParcelRatios += ratio * area
      hasAnyParcelRatio = true
    } else if (
      p.buildingFootprintM2 !== null &&
      p.buildingFootprintM2 !== undefined &&
      Number.isFinite(p.buildingFootprintM2) &&
      p.buildingFootprintM2 > 0
    ) {
      footprintFromParcelRatios += p.buildingFootprintM2
      hasAnyParcelRatio = true
    }

    for (const b of p.buildings ?? []) {
      const bArea = b.footprintAreaM2 ?? b.areaM2 ?? 0
      if (Number.isFinite(bArea) && bArea > 0) {
        const key = b.stavbaEid?.trim()
          ? `eid:${b.stavbaEid.trim()}`
          : `st:${(b.stStavbe ?? "").trim()}:${String(Math.round(bArea))}`
        if (!dedupedBuildings.has(key)) {
          dedupedBuildings.set(key, bArea)
        }
      }
    }
  }

  if (totalAreaM2 <= 0) {
    return {
      totalAreaM2: 0,
      buildingFootprintM2: 0,
      fzRatio: null,
      fzPct: null,
    }
  }

  let dedupedBuildingsArea = 0
  for (const area of dedupedBuildings.values()) {
    dedupedBuildingsArea += area
  }

  const buildingFootprintM2 =
    hasAnyParcelRatio && footprintFromParcelRatios > 0
      ? Math.max(footprintFromParcelRatios, dedupedBuildingsArea)
      : dedupedBuildingsArea

  if (buildingFootprintM2 <= 0 && !hasAnyParcelRatio) {
    return {
      totalAreaM2,
      buildingFootprintM2: 0,
      fzRatio: null,
      fzPct: null,
    }
  }

  const fzRatio = buildingFootprintM2 / totalAreaM2
  const fzPct = Math.round(fzRatio * 1000) / 10

  return {
    totalAreaM2,
    buildingFootprintM2,
    fzRatio,
    fzPct,
  }
}
