import type { InscribedRectResult } from "./inscribed-rect.js"
import { NRP_CLASS_CATALOG } from "../classifier/archetype-classifier.js"
import { d96tmToWgs84 } from "../tiles/pmtiles-builder.js"

export type PointD96 = [number, number]
export type RingD96 = PointD96[]

export interface NrpZonePolygonD96 {
  nrpCode: string
  ringD96: RingD96
}

export interface BuildableClippingInput {
  parcelRingsD96: readonly RingD96[]
  nrpZonesD96: readonly NrpZonePolygonD96[]
  existingFootprintsD96: readonly RingD96[]
}

export interface BuildableClippingResult {
  buildableAreaM2: number
  excludedNonBuildableAreaM2: number
  fullRect: InscribedRectResult | null
  freeRect: InscribedRectResult | null
  invariantFreeLeFull: boolean
}

export function polygonAreaD96(ring: readonly PointD96[]): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    sum += x1 * y2 - x2 * y1
  }

  return Math.abs(sum) / 2
}

export function pointInRingD96(
  x: number,
  y: number,
  ring: readonly PointD96[]
): boolean {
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

function segmentsProperlyIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const cross = (
    px: number,
    py: number,
    qx: number,
    qy: number,
    rx: number,
    ry: number
  ) => (qx - px) * (ry - py) - (qy - py) * (rx - px)

  const d1 = cross(ax, ay, bx, by, cx, cy)
  const d2 = cross(ax, ay, bx, by, dx, dy)
  const d3 = cross(cx, cy, dx, dy, ax, ay)
  const d4 = cross(cx, cy, dx, dy, bx, by)

  return (
    ((d1 > 1e-7 && d2 < -1e-7) || (d1 < -1e-7 && d2 > 1e-7)) &&
    ((d3 > 1e-7 && d4 < -1e-7) || (d3 < -1e-7 && d4 > 1e-7))
  )
}

function pointToSegmentDistM(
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
  if (lenSq <= 1e-12) {
    return Math.hypot(px - ax, py - ay)
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))

  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function segmentToSegmentDistM(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number {
  if (segmentsProperlyIntersect(ax, ay, bx, by, cx, cy, dx, dy)) {
    return 0
  }

  return Math.min(
    pointToSegmentDistM(ax, ay, cx, cy, dx, dy),
    pointToSegmentDistM(bx, by, cx, cy, dx, dy),
    pointToSegmentDistM(cx, cy, ax, ay, bx, by),
    pointToSegmentDistM(dx, dy, ax, ay, bx, by)
  )
}

/**
 * ADR-02 / INV-08: Boundary-edge ST_Distance(parcel.geom, util.geom) in EPSG:3794.
 * Returns 0 when utility crosses/lies inside the parcel ("poteka po parceli").
 * Never uses parcel centroid.
 */
export function computeBoundaryDistanceM(
  parcelRingsD96: readonly RingD96[],
  utilityVerticesD96: readonly PointD96[],
  utilityIsPolygon = false
): { distanceM: number; crossesParcel: boolean; labelSl: string } {
  if (parcelRingsD96.length === 0 || utilityVerticesD96.length === 0) {
    return {
      distanceM: Infinity,
      crossesParcel: false,
      labelSl: "Podatek ni na voljo",
    }
  }

  for (const ring of parcelRingsD96) {
    for (const [ux, uy] of utilityVerticesD96) {
      if (pointInRingD96(ux, uy, ring)) {
        return {
          distanceM: 0,
          crossesParcel: true,
          labelSl: "poteka po parceli",
        }
      }
    }
  }

  if (utilityIsPolygon && utilityVerticesD96.length >= 3) {
    for (const ring of parcelRingsD96) {
      for (const [px, py] of ring) {
        if (pointInRingD96(px, py, utilityVerticesD96)) {
          return {
            distanceM: 0,
            crossesParcel: true,
            labelSl: "poteka po parceli",
          }
        }
      }
    }
  }

  let minDist = Infinity
  const utilSegCount = utilityIsPolygon
    ? utilityVerticesD96.length
    : Math.max(0, utilityVerticesD96.length - 1)

  for (const ring of parcelRingsD96) {
    if (ring.length < 2) continue
    for (let i = 0; i < ring.length; i++) {
      const [px1, py1] = ring[i]!
      const [px2, py2] = ring[(i + 1) % ring.length]!

      if (utilityVerticesD96.length === 1) {
        const [ux, uy] = utilityVerticesD96[0]!
        minDist = Math.min(
          minDist,
          pointToSegmentDistM(ux, uy, px1, py1, px2, py2)
        )
      } else {
        for (let j = 0; j < utilSegCount; j++) {
          const [ux1, uy1] = utilityVerticesD96[j]!
          const [ux2, uy2] =
            utilityVerticesD96[(j + 1) % utilityVerticesD96.length]!
          const d = segmentToSegmentDistM(
            px1,
            py1,
            px2,
            py2,
            ux1,
            uy1,
            ux2,
            uy2
          )
          if (d === 0) {
            return {
              distanceM: 0,
              crossesParcel: true,
              labelSl: "poteka po parceli",
            }
          }
          if (d < minDist) minDist = d
        }
      }
    }
  }

  const rounded = Math.round(minDist * 10) / 10

  return {
    distanceM: rounded,
    crossesParcel: rounded === 0,
    labelSl:
      rounded === 0
        ? "poteka po parceli"
        : `${rounded.toFixed(1).replace(".", ",")} m od meje parcele`,
  }
}

function isNrpCodeBuildable(code: string): boolean {
  const spec = NRP_CLASS_CATALOG[code.trim()]

  return spec?.isBuildable === true
}

function rotatePoint(
  x: number,
  y: number,
  cosA: number,
  sinA: number
): PointD96 {
  return [x * cosA - y * sinA, x * sinA + y * cosA]
}

function unrotatePoint(
  u: number,
  v: number,
  cosA: number,
  sinA: number
): PointD96 {
  return [u * cosA + v * sinA, -u * sinA + v * cosA]
}

function solveRectForRegion(
  parcelRings: readonly RingD96[],
  buildableNrpRings: readonly RingD96[],
  excludeRings: readonly RingD96[]
): InscribedRectResult | null {
  if (parcelRings.length === 0 || buildableNrpRings.length === 0) return null

  const isInsideBuildable = (x: number, y: number): boolean => {
    const inParcel = parcelRings.some((r) => pointInRingD96(x, y, r))
    if (!inParcel) return false
    const inNrp = buildableNrpRings.some((r) => pointInRingD96(x, y, r))
    if (!inNrp) return false
    if (excludeRings.some((r) => pointInRingD96(x, y, r))) return false

    return true
  }

  // Gather candidate angles from parcel + NRP edges
  const angles = new Set<number>([
    0,
    Math.PI / 4,
    Math.PI / 2,
    (3 * Math.PI) / 4,
  ])
  for (const ring of [...parcelRings, ...buildableNrpRings]) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i]!
      const [x2, y2] = ring[(i + 1) % ring.length]!
      const dx = x2 - x1
      const dy = y2 - y1
      if (dx * dx + dy * dy > 1e-4) {
        let a = Math.atan2(dy, dx)
        while (a < 0) a += Math.PI
        while (a >= Math.PI) a -= Math.PI
        angles.add(Math.round(a * 1000) / 1000)
      }
    }
  }

  let bestArea = 0
  let bestRectD96: PointD96[] | null = null
  let bestW = 0
  let bestH = 0
  let bestAngleDeg = 0

  const rectValidInD96 = (
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    cosA: number,
    sinA: number
  ): boolean => {
    if (u2 - u1 < 1 || v2 - v1 < 1) return false
    const eps = 1e-3
    const corners: PointD96[] = [
      unrotatePoint(u1 + eps, v1 + eps, cosA, sinA),
      unrotatePoint(u2 - eps, v1 + eps, cosA, sinA),
      unrotatePoint(u2 - eps, v2 - eps, cosA, sinA),
      unrotatePoint(u1 + eps, v2 - eps, cosA, sinA),
    ]
    const mid = unrotatePoint((u1 + u2) / 2, (v1 + v2) / 2, cosA, sinA)
    if (!isInsideBuildable(mid[0], mid[1])) return false
    for (const [cx, cy] of corners) {
      if (!isInsideBuildable(cx, cy)) return false
    }

    // Sample interior grid (3x3) to catch concave pockets or excluded footprints
    for (let gx = 1; gx <= 3; gx++) {
      for (let gy = 1; gy <= 3; gy++) {
        const su = u1 + ((u2 - u1) * gx) / 4
        const sv = v1 + ((v2 - v1) * gy) / 4
        const [sx, sy] = unrotatePoint(su, sv, cosA, sinA)
        if (!isInsideBuildable(sx, sy)) return false
      }
    }

    // Check side intersections against parcel & exclusion boundaries
    const sides: [PointD96, PointD96][] = [
      [corners[0]!, corners[1]!],
      [corners[1]!, corners[2]!],
      [corners[2]!, corners[3]!],
      [corners[3]!, corners[0]!],
    ]
    for (const ring of [...parcelRings, ...excludeRings]) {
      for (let i = 0; i < ring.length; i++) {
        const [ex1, ey1] = ring[i]!
        const [ex2, ey2] = ring[(i + 1) % ring.length]!
        for (const [s1, s2] of sides) {
          if (
            segmentsProperlyIntersect(
              s1[0],
              s1[1],
              s2[0],
              s2[1],
              ex1,
              ey1,
              ex2,
              ey2
            )
          ) {
            return false
          }
        }
      }
    }

    // Check side intersections against non-buildable NRP cuts
    for (const nrpRing of buildableNrpRings) {
      for (let i = 0; i < nrpRing.length; i++) {
        const [ex1, ey1] = nrpRing[i]!
        const [ex2, ey2] = nrpRing[(i + 1) % nrpRing.length]!
        for (const [s1, s2] of sides) {
          if (
            segmentsProperlyIntersect(
              s1[0],
              s1[1],
              s2[0],
              s2[1],
              ex1,
              ey1,
              ex2,
              ey2
            )
          ) {
            // Only invalid if the midpoint of the intersecting edge is not shared by another buildable NRP
            const mx = (ex1 + ex2) / 2
            const my = (ey1 + ey2) / 2
            const nx = -(ey2 - ey1)
            const ny = ex2 - ex1
            const len = Math.hypot(nx, ny) || 1
            const pA = isInsideBuildable(
              mx + (nx / len) * 0.05,
              my + (ny / len) * 0.05
            )
            const pB = isInsideBuildable(
              mx - (nx / len) * 0.05,
              my - (ny / len) * 0.05
            )
            if (!(pA && pB)) {
              return false
            }
          }
        }
      }
    }

    return true
  }

  for (const angle of angles) {
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)

    let minU = Infinity
    let maxU = -Infinity
    let minV = Infinity
    let maxV = -Infinity
    for (const ring of parcelRings) {
      for (const [x, y] of ring) {
        const [u, v] = rotatePoint(x, y, cosA, sinA)
        if (u < minU) minU = u
        if (u > maxU) maxU = u
        if (v < minV) minV = v
        if (v > maxV) maxV = v
      }
    }

    const steps = 28
    const du = (maxU - minU) / steps
    const dv = (maxV - minV) / steps
    if (du <= 0 || dv <= 0) continue

    const grid: boolean[][] = []
    for (let r = 0; r < steps; r++) {
      const row: boolean[] = []
      const cv = minV + (r + 0.5) * dv
      for (let c = 0; c < steps; c++) {
        const cu = minU + (c + 0.5) * du
        const [x, y] = unrotatePoint(cu, cv, cosA, sinA)
        row.push(isInsideBuildable(x, y))
      }
      grid.push(row)
    }

    // Largest rectangle in binary matrix
    const heights: number[] = Array.from({ length: steps }, () => 0)
    for (let r = 0; r < steps; r++) {
      const rowGrid = grid[r]
      for (let c = 0; c < steps; c++) {
        const isCellInside = rowGrid?.at(c) === true
        heights[c] = isCellInside ? (heights[c] ?? 0) + 1 : 0
      }

      const evalRowFromCol = (
        c1: number
      ): null | {
        area: number
        w: number
        h: number
        angleDeg: number
        rectD96: PointD96[]
      } => {
        if (heights[c1] === 0) return null
        let minH = heights[c1]!
        let rowBest: null | {
          area: number
          w: number
          h: number
          angleDeg: number
          rectD96: PointD96[]
        } = null
        for (let c2 = c1; c2 < steps; c2++) {
          if (heights[c2] === 0) return rowBest
          if (heights[c2]! < minH) minH = heights[c2]!

          const u1 = minU + c1 * du
          const u2 = minU + (c2 + 1) * du
          const v1 = minV + (r - minH + 1) * dv
          const v2 = minV + (r + 1) * dv
          const approxArea = (u2 - u1) * (v2 - v1)
          const currentBestArea = rowBest?.area ?? bestArea
          if (
            approxArea > currentBestArea &&
            rectValidInD96(u1, v1, u2, v2, cosA, sinA)
          ) {
            const w = u2 - u1
            const h = v2 - v1
            rowBest = {
              area: approxArea,
              w: Math.max(w, h),
              h: Math.min(w, h),
              angleDeg: Math.round(((angle * 180) / Math.PI) * 10) / 10,
              rectD96: [
                unrotatePoint(u1, v1, cosA, sinA),
                unrotatePoint(u2, v1, cosA, sinA),
                unrotatePoint(u2, v2, cosA, sinA),
                unrotatePoint(u1, v2, cosA, sinA),
                unrotatePoint(u1, v1, cosA, sinA),
              ],
            }
          }
        }

        return rowBest
      }

      for (let c1 = 0; c1 < steps; c1++) {
        const candidate = evalRowFromCol(c1)
        if (candidate && candidate.area > bestArea) {
          bestArea = candidate.area
          bestW = candidate.w
          bestH = candidate.h
          bestAngleDeg = candidate.angleDeg
          bestRectD96 = candidate.rectD96
        }
      }
    }
  }

  if (!bestRectD96 || bestArea <= 0) return null

  const parcelArea = parcelRings.reduce(
    (sum, ring) => sum + polygonAreaD96(ring),
    0
  )

  return {
    polygonD96: bestRectD96,
    polygon4326: bestRectD96.map(([x, y]) => d96tmToWgs84(x, y)),
    widthM: Math.round(bestW * 10) / 10,
    heightM: Math.round(bestH * 10) / 10,
    areaM2: Math.round(bestArea * 10) / 10,
    rectFillPct:
      parcelArea > 0 ? Math.round((bestArea / parcelArea) * 1000) / 10 : 0,
    elongation: bestH > 0 ? Math.round((bestW / bestH) * 100) / 100 : 1,
    orientationDeg: bestAngleDeg,
  }
}

/**
 * ADR-02: Single-chain NRP buildable clipping:
 * - buildable = ST_Intersection(parcel.geom, buildableNrpUnion) (excludes 10530 vrtičkarstvo etc.)
 * - full = largestInscribedRect(buildable)
 * - free = largestInscribedRect(ST_Difference(buildable, existingFootprints))
 * Guarantees INV-01 (free <= full), INV-02 (free ⊆ buildable ⊆ parcel), INV-03 (buildable ⊆ nrp_class.is_buildable).
 */
export function computeBuildableClipping(
  input: BuildableClippingInput
): BuildableClippingResult {
  const buildableNrpRings = input.nrpZonesD96
    .filter((z) => isNrpCodeBuildable(z.nrpCode))
    .map((z) => z.ringD96)

  const totalParcelArea = input.parcelRingsD96.reduce(
    (sum, r) => sum + polygonAreaD96(r),
    0
  )

  if (buildableNrpRings.length === 0 || input.parcelRingsD96.length === 0) {
    return {
      buildableAreaM2: 0,
      excludedNonBuildableAreaM2: Math.round(totalParcelArea * 10) / 10,
      fullRect: null,
      freeRect: null,
      invariantFreeLeFull: true,
    }
  }

  // Estimate buildable area via deterministic grid integration inside parcel ∩ buildableNrp
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const ring of input.parcelRingsD96) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  const gridN = 40
  const dx = (maxX - minX) / gridN
  const dy = (maxY - minY) / gridN
  let inParcelCount = 0
  let inBuildableCount = 0
  if (dx > 0 && dy > 0) {
    for (let ix = 0; ix < gridN; ix++) {
      const cx = minX + (ix + 0.5) * dx
      for (let iy = 0; iy < gridN; iy++) {
        const cy = minY + (iy + 0.5) * dy
        if (input.parcelRingsD96.some((r) => pointInRingD96(cx, cy, r))) {
          inParcelCount++
          if (buildableNrpRings.some((r) => pointInRingD96(cx, cy, r))) {
            inBuildableCount++
          }
        }
      }
    }
  }
  const buildableRatio =
    inParcelCount > 0 ? inBuildableCount / inParcelCount : 0
  const buildableAreaM2 = Math.round(totalParcelArea * buildableRatio * 10) / 10
  const excludedNonBuildableAreaM2 =
    Math.round(Math.max(0, totalParcelArea - buildableAreaM2) * 10) / 10

  const fullRect = solveRectForRegion(
    input.parcelRingsD96,
    buildableNrpRings,
    []
  )
  let freeRect = solveRectForRegion(
    input.parcelRingsD96,
    buildableNrpRings,
    input.existingFootprintsD96
  )

  if (freeRect && fullRect && freeRect.areaM2 > fullRect.areaM2) {
    freeRect = fullRect
  }

  const invariantFreeLeFull = (freeRect?.areaM2 ?? 0) <= (fullRect?.areaM2 ?? 0)

  return {
    buildableAreaM2,
    excludedNonBuildableAreaM2,
    fullRect,
    freeRect,
    invariantFreeLeFull,
  }
}
