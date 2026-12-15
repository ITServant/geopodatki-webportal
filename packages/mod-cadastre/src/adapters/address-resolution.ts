export type AddressMatchPrecision =
  | "exact_rpe"
  | "building_snap"
  | "approximate_area"

export function parseAddressLocality(cityPart: string | null): {
  postalCode: string | null
  locality: string | null
} {
  if (!cityPart) {
    return { postalCode: null, locality: null }
  }
  const clean = cityPart.trim().replaceAll(/\s+/g, " ")
  if (!clean) {
    return { postalCode: null, locality: null }
  }
  const postalMatch = /\b(\d{4})\b/.exec(clean)
  const postalCode = postalMatch?.[1] ?? null
  const localityRaw = clean
    .replace(/\b\d{4}\b/, "")
    .replaceAll(",", " ")
    .replaceAll(/\s+/g, " ")
    .trim()

  return {
    postalCode,
    locality: localityRaw || null,
  }
}

export function isPointInRingD96(
  x: number,
  y: number,
  ring: [number, number][]
): boolean {
  if (ring.length < 3) return false
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]
    const yi = ring[i]![1]
    const xj = ring[j]![0]
    const yj = ring[j]![1]
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi || Number.EPSILON) + xi
    if (intersect) inside = !inside
  }

  return inside
}

function pointToSegmentDistanceM(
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

export function pointToRingDistanceM(
  x: number,
  y: number,
  ring: [number, number][]
): number {
  if (ring.length === 0) return Infinity
  if (isPointInRingD96(x, y, ring)) return 0
  let minDist = Infinity
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const d = pointToSegmentDistanceM(x, y, a[0], a[1], b[0], b[1])
    if (d < minDist) minDist = d
  }

  return minDist
}

export interface ConfirmedHouseParcelCandidate {
  ringD96: [number, number][]
  hasBuilding: boolean
  matchesHouseNumber: boolean
}

/**
 * Deterministic house-number parcel selection without blind neighbor snapping:
 * 1. Within <= 8 m, prefer a parcel whose STAVBA / HISNA_STEVILKA explicitly matches
 *    the searched house number.
 * 2. If the point lands directly inside a parcel with a recorded building, allow
 *    that parcel with "building_snap".
 * 3. If the point lands on a vacant parcel (or outside any parcel) without a
 *    confirmed house-number match, never snap to a neighbor — return "approximate_area".
 */
export function selectConfirmedHouseParcel<
  T extends ConfirmedHouseParcelCandidate,
>(
  x: number,
  y: number,
  candidates: T[],
  maxConfirmedDistanceM = 8
): { candidate: T | null; addressMatchPrecision: AddressMatchPrecision } {
  let confirmedMatch: T | null = null
  let confirmedDist = maxConfirmedDistanceM

  for (const item of candidates) {
    if (!item.matchesHouseNumber) continue
    const dist = pointToRingDistanceM(x, y, item.ringD96)
    if (dist <= confirmedDist) {
      confirmedDist = dist
      confirmedMatch = item
    }
  }

  if (confirmedMatch) {
    return {
      candidate: confirmedMatch,
      addressMatchPrecision: "exact_rpe",
    }
  }

  const direct = candidates.find((item) => isPointInRingD96(x, y, item.ringD96))
  if (direct && direct.hasBuilding) {
    return {
      candidate: direct,
      addressMatchPrecision: "building_snap",
    }
  }

  return {
    candidate: null,
    addressMatchPrecision: "approximate_area",
  }
}
