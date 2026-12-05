import { describe, expect, it, vi } from "vitest"

import { BoundedRouteCache } from "../adapters/route-cache.js"
import type { RouteOutcome } from "../domain/types.js"

describe("BoundedRouteCache (Gate P16)", () => {
  const successOutcome: RouteOutcome = {
    routeKm: 2.5,
    routeMinutes: 5,
    rawDistanceMeters: 2500,
    rawDurationSeconds: 300,
    averageSpeedKmh: 30,
    calibration: "osrm",
    degraded: false,
    providerId: "osrm",
  }

  const degradedOutcome: RouteOutcome = {
    routeKm: 2.5,
    routeMinutes: 5,
    rawDistanceMeters: 2500,
    rawDurationSeconds: 300,
    averageSpeedKmh: 30,
    calibration: "reference_speed",
    degraded: true,
    reason: "circuit_open",
    providerId: "haversine_fallback",
  }

  it("stores and retrieves cached items up to TTL", () => {
    const cache = new BoundedRouteCache({ ttlMs: 1000 })
    cache.set("route-1", successOutcome, 100)

    expect(cache.get("route-1", 500)).toEqual(successOutcome)
    expect(cache.hits).toBe(1)
    expect(cache.misses).toBe(0)

    // Expired item returns null
    expect(cache.get("route-1", 1200)).toBeNull()
    expect(cache.misses).toBe(1)
  })

  it("applies negative TTL (60s default) to degraded outcomes", () => {
    const cache = new BoundedRouteCache({
      ttlMs: 3600000,
      negativeTtlMs: 60000,
    })
    cache.set("route-fail", degradedOutcome, 1000)

    // Still valid at +30s
    expect(cache.get("route-fail", 31000)).toEqual(degradedOutcome)

    // Expired at +70s (well before positive TTL of 1 hour)
    expect(cache.get("route-fail", 71000)).toBeNull()
  })

  it("enforces maxEntries via LRU eviction", () => {
    const cache = new BoundedRouteCache({ maxEntries: 2 })
    cache.set("k1", successOutcome)
    cache.set("k2", successOutcome)

    expect(cache.size).toBe(2)

    // Access k1 to make it most recently used
    cache.get("k1")

    // Adding k3 should evict k2 (oldest LRU)
    cache.set("k3", successOutcome)
    expect(cache.size).toBe(2)
    expect(cache.get("k1")).not.toBeNull()
    expect(cache.get("k2")).toBeNull()
    expect(cache.get("k3")).not.toBeNull()
  })

  it("coalesces concurrent requests for the same key (single-flight)", async () => {
    const cache = new BoundedRouteCache()
    const computeFn = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20))

      return successOutcome
    })

    const [res1, res2, res3] = await Promise.all([
      cache.getOrCompute("coalesce-route", computeFn),
      cache.getOrCompute("coalesce-route", computeFn),
      cache.getOrCompute("coalesce-route", computeFn),
    ])

    expect(res1).toEqual(successOutcome)
    expect(res2).toEqual(successOutcome)
    expect(res3).toEqual(successOutcome)
    expect(computeFn).toHaveBeenCalledTimes(1)
  })
})
