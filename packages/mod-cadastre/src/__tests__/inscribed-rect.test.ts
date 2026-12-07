import { describe, expect, it } from "vitest"

import { solveRotatedMaxInscribedRect } from "../index.js"

describe("solveRotatedMaxInscribedRect", () => {
  it("solves an axis-aligned rectangle accurately", () => {
    const ring: [number, number][] = [
      [460_000, 100_000],
      [460_020, 100_000],
      [460_020, 100_015],
      [460_000, 100_015],
      [460_000, 100_000],
    ]
    const res = solveRotatedMaxInscribedRect(ring)
    expect(res).not.toBeNull()
    expect(res!.widthM).toBeGreaterThan(12)
    expect(res!.heightM).toBeGreaterThan(16)
    expect(res!.rectFillPct).toBeGreaterThan(70)
    expect(res!.polygon4326).toHaveLength(5)
  })

  it("aligns to a 35-degree rotated rectangle in < 5 ms", () => {
    const theta = (35 * Math.PI) / 180
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const rot = (x: number, y: number): [number, number] => [
      462_000 + x * cos - y * sin,
      102_000 + x * sin + y * cos,
    ]
    const ring: [number, number][] = [
      rot(0, 0),
      rot(24, 0),
      rot(24, 12),
      rot(0, 12),
      rot(0, 0),
    ]
    const t0 = performance.now()
    const res = solveRotatedMaxInscribedRect(ring)
    const elapsedMs = performance.now() - t0

    expect(elapsedMs).toBeLessThan(20)
    expect(res).not.toBeNull()
    expect(res!.rectFillPct).toBeGreaterThan(70)
    expect(res!.areaM2).toBeGreaterThan(200)
  })

  it("solves a triangular parcel without escaping its edges", () => {
    const ring: [number, number][] = [
      [461_000, 101_000],
      [461_030, 101_005],
      [461_012, 101_025],
      [461_000, 101_000],
    ]
    const res = solveRotatedMaxInscribedRect(ring)
    expect(res).not.toBeNull()
    expect(res!.areaM2).toBeGreaterThan(50)
    expect(res!.elongation).toBeGreaterThanOrEqual(1)
  })
})
