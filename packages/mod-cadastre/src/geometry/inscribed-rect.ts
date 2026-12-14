import { d96tmToWgs84 } from "../tiles/pmtiles-builder.js"

export interface InscribedRectResult {
  polygon4326: [number, number][]
  polygonD96: [number, number][]
  widthM: number
  heightM: number
  areaM2: number
  rectFillPct: number
  elongation: number
  orientationDeg: number
}

function polygonAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    sum += x1 * y2 - x2 * y1
  }

  return Math.abs(sum) / 2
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

function rectInsidePolygon(
  u1: number,
  v1: number,
  u2: number,
  v2: number,
  ring: [number, number][]
): boolean {
  if (u2 - u1 <= 0.1 || v2 - v1 <= 0.1) return false
  const eps = 1e-4
  const iu1 = u1 + eps
  const iu2 = u2 - eps
  const iv1 = v1 + eps
  const iv2 = v2 - eps

  if (
    !pointInRing(iu1, iv1, ring) ||
    !pointInRing(iu2, iv1, ring) ||
    !pointInRing(iu2, iv2, ring) ||
    !pointInRing(iu1, iv2, ring) ||
    !pointInRing((iu1 + iu2) / 2, (iv1 + iv2) / 2, ring)
  ) {
    return false
  }

  const sides: [number, number, number, number][] = [
    [iu1, iv1, iu2, iv1],
    [iu2, iv1, iu2, iv2],
    [iu2, iv2, iu1, iv2],
    [iu1, iv2, iu1, iv1],
  ]

  for (let i = 0; i < ring.length; i++) {
    const [ex1, ey1] = ring[i]!
    const [ex2, ey2] = ring[(i + 1) % ring.length]!
    for (const [sx1, sy1, sx2, sy2] of sides) {
      if (segmentsProperlyIntersect(sx1, sy1, sx2, sy2, ex1, ey1, ex2, ey2)) {
        return false
      }
    }
  }

  return true
}

function horizontalSpanAtV(
  v: number,
  ring: [number, number][]
): [number, number][] {
  const xs: number[] = []
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    if ((y1 <= v && y2 > v) || (y2 <= v && y1 > v)) {
      const x = x1 + ((v - y1) * (x2 - x1)) / (y2 - y1)
      xs.push(x)
    }
  }
  xs.sort((a, b) => a - b)
  const spans: [number, number][] = []
  for (let i = 0; i + 1 < xs.length; i += 2) {
    spans.push([xs[i]!, xs[i + 1]!])
  }

  return spans
}

function collectCandidateAngles(ring: [number, number][]): number[] {
  const baseDegs = [0, 15, 30, 45, 60, 75]
  const angles: number[] = baseDegs.map((d) => (d * Math.PI) / 180)
  const halfPi = Math.PI / 2

  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!
    const [x2, y2] = ring[(i + 1) % ring.length]!
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 1) continue
    let a = Math.atan2(y2 - y1, x2 - x1) % halfPi
    if (a < 0) a += halfPi
    if (angles.every((existing) => Math.abs(existing - a) >= 0.025)) {
      angles.push(a)
      if (angles.length >= 18) break
    }
  }

  return angles
}

interface RectCandidate {
  u1: number
  v1: number
  u2: number
  v2: number
  area: number
}

function subtractSpans(
  spans: [number, number][],
  exclSpans: [number, number][]
): [number, number][] {
  if (exclSpans.length === 0) return spans
  let current = spans
  for (const [e1, e2] of exclSpans) {
    const next: [number, number][] = []
    for (const [s1, s2] of current) {
      if (e2 <= s1 || e1 >= s2) {
        next.push([s1, s2])
      } else {
        if (e1 - s1 > 0.2) next.push([s1, e1])
        if (s2 - e2 > 0.2) next.push([e2, s2])
      }
    }
    current = next
  }

  return current
}

function rectIntersectsExclusion(
  u1: number,
  v1: number,
  u2: number,
  v2: number,
  rotExcl: [number, number][]
): boolean {
  if (rotExcl.length < 3) return false
  for (const [px, py] of rotExcl) {
    if (px > u1 + 0.05 && px < u2 - 0.05 && py > v1 + 0.05 && py < v2 - 0.05) {
      return true
    }
  }
  const samples: [number, number][] = [
    [(u1 + u2) / 2, (v1 + v2) / 2],
    [u1 + 0.05, v1 + 0.05],
    [u2 - 0.05, v1 + 0.05],
    [u2 - 0.05, v2 - 0.05],
    [u1 + 0.05, v2 - 0.05],
    [(u1 + u2) / 2, v1 + 0.05],
    [(u1 + u2) / 2, v2 - 0.05],
    [u1 + 0.05, (v1 + v2) / 2],
    [u2 - 0.05, (v1 + v2) / 2],
  ]

  return samples.some(([u, v]) => pointInRing(u, v, rotExcl))
}

function expandSpanRows(
  startRow: number,
  startU: number,
  endU: number,
  rowVs: number[],
  rowSpans: [number, number][][],
  rotRing: [number, number][],
  rotExcludes: [number, number][][],
  currentBest: RectCandidate | null
): RectCandidate | null {
  let best = currentBest
  let curL = startU
  let curR = endU

  for (let j = startRow + 1; j < rowVs.length; j++) {
    const overlapping = rowSpans[j]!.find(
      ([lu, ru]) => Math.min(curR, ru) - Math.max(curL, lu) > 0.2
    )
    if (!overlapping) break
    curL = Math.max(curL, overlapping[0])
    curR = Math.min(curR, overlapping[1])
    const w = curR - curL
    const h = rowVs[j]! - rowVs[startRow]!
    const candidateArea = w * h
    if (
      (!best || candidateArea > best.area) &&
      rectInsidePolygon(curL, rowVs[startRow]!, curR, rowVs[j]!, rotRing) &&
      rotExcludes.every(
        (ex) =>
          !rectIntersectsExclusion(curL, rowVs[startRow]!, curR, rowVs[j]!, ex)
      )
    ) {
      best = {
        u1: curL,
        v1: rowVs[startRow]!,
        u2: curR,
        v2: rowVs[j]!,
        area: candidateArea,
      }
    }
  }

  return best
}

function findBestRectForAngle(
  ring: [number, number][],
  theta: number,
  excludeRings: [number, number][][] = []
): RectCandidate | null {
  const cos = Math.cos(-theta)
  const sin = Math.sin(-theta)
  const rotateRing = (r: [number, number][]): [number, number][] =>
    r.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos])
  const rotRing = rotateRing(ring)
  const rotExcludes = excludeRings.map(rotateRing)

  let minV = Infinity
  let maxV = -Infinity
  for (const [, v] of rotRing) {
    if (v < minV) minV = v
    if (v > maxV) maxV = v
  }
  const spanV = maxV - minV
  if (spanV <= 0.2) return null

  const rows = 13
  const rowVs: number[] = []
  const rowSpans: [number, number][][] = []
  for (let r = 1; r < rows; r++) {
    const v = minV + (spanV * r) / rows
    rowVs.push(v)
    let spans = horizontalSpanAtV(v, rotRing)
    for (const rotExcl of rotExcludes) {
      spans = subtractSpans(spans, horizontalSpanAtV(v, rotExcl))
    }
    rowSpans.push(spans)
  }

  let best: RectCandidate | null = null
  for (let i = 0; i < rowVs.length; i++) {
    for (const [startU, endU] of rowSpans[i]!) {
      best = expandSpanRows(
        i,
        startU,
        endU,
        rowVs,
        rowSpans,
        rotRing,
        rotExcludes,
        best
      )
    }
  }

  return best
}

/**
 * Pure-TS rotated maximum inscribed rectangle solver in EPSG:3794 metric coordinates.
 * Tests edge-aligned and baseline orientations (`< 5 ms` per parcel).
 */
export function solveRotatedMaxInscribedRect(
  rawRingD96: [number, number][],
  excludeRingsD96: [number, number][][] = []
): InscribedRectResult | null {
  if (rawRingD96.length < 3) return null
  const first = rawRingD96[0]!
  const last = rawRingD96.at(-1)!
  const ring =
    first[0] === last[0] && first[1] === last[1]
      ? rawRingD96.slice(0, -1)
      : rawRingD96
  if (ring.length < 3) return null

  const cleanExcludes = excludeRingsD96
    .map((ex) => {
      if (ex.length < 3) return []
      const f = ex[0]!
      const l = ex.at(-1)!

      return f[0] === l[0] && f[1] === l[1] ? ex.slice(0, -1) : ex
    })
    .filter((ex) => ex.length >= 3)

  const polyArea = polygonAreaM2(ring)
  if (polyArea <= 1) return null

  const angles = collectCandidateAngles(ring)
  let bestGlobal: (RectCandidate & { theta: number }) | null = null

  for (const theta of angles) {
    const candidate = findBestRectForAngle(ring, theta, cleanExcludes)
    if (candidate && (!bestGlobal || candidate.area > bestGlobal.area)) {
      bestGlobal = { theta, ...candidate }
    }
  }

  if (!bestGlobal) return null

  const cos = Math.cos(bestGlobal.theta)
  const sin = Math.sin(bestGlobal.theta)
  const toD96 = (u: number, v: number): [number, number] => [
    Math.round((u * cos - v * sin) * 100) / 100,
    Math.round((u * sin + v * cos) * 100) / 100,
  ]

  const polygonD96: [number, number][] = [
    toD96(bestGlobal.u1, bestGlobal.v1),
    toD96(bestGlobal.u2, bestGlobal.v1),
    toD96(bestGlobal.u2, bestGlobal.v2),
    toD96(bestGlobal.u1, bestGlobal.v2),
    toD96(bestGlobal.u1, bestGlobal.v1),
  ]
  const polygon4326: [number, number][] = polygonD96.map(([x, y]) =>
    d96tmToWgs84(x, y)
  )

  const spanU = bestGlobal.u2 - bestGlobal.u1
  const spanV = bestGlobal.v2 - bestGlobal.v1
  const widthM = Math.round(Math.min(spanU, spanV) * 10) / 10
  const heightM = Math.round(Math.max(spanU, spanV) * 10) / 10
  const areaM2 = Math.round(spanU * spanV * 10) / 10
  const rectFillPct = Math.min(100, Math.round((areaM2 / polyArea) * 1000) / 10)
  const elongation = widthM > 0 ? Math.round((heightM / widthM) * 100) / 100 : 1
  const rawDeg = (bestGlobal.theta * 180) / Math.PI
  const orientationDeg = Math.round((((rawDeg % 180) + 180) % 180) * 10) / 10

  return {
    polygon4326,
    polygonD96,
    widthM,
    heightM,
    areaM2,
    rectFillPct,
    elongation,
    orientationDeg,
  }
}
