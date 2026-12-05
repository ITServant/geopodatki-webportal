/* eslint-disable unicorn/consistent-function-scoping */
import { describe, expect, it } from "vitest"

import { OsrmClient } from "../client/osrm-client.js"
import { snapToPrivacyGrid } from "../domain/privacy-grid.js"
import type { GeoCoordinate, ModGeoConfig } from "../domain/types.js"

describe("Gate P8 — mod-geo Domain, Privacy Grid & OSRM Chaos Suite", () => {
  const defaultOrigin: GeoCoordinate = { lat: 46.056946, lng: 14.505751 } // Ljubljana Center
  const defaultDestination: GeoCoordinate = { lat: 46.068721, lng: 14.512345 } // ~1.5km north

  const testConfig: ModGeoConfig = {
    profiles: {
      driving: {
        id: "driving",
        baseUrl: "http://osrm-car:5000",
        referenceSpeedKmh: 30,
        minPlausibleSpeedKmh: 10,
        maxPlausibleSpeedKmh: 140,
      },
      walking: {
        id: "walking",
        baseUrl: "http://osrm-foot:5000",
        referenceSpeedKmh: 4.5,
        minPlausibleSpeedKmh: 1.5,
        maxPlausibleSpeedKmh: 12,
      },
    },
    timeoutMs: 1500,
    circuitBreaker: {
      failureThreshold: 5,
      openDurationMs: 30_000,
    },
    privacyGridMeters: 10,
  }

  describe("Privacy Grid", () => {
    it("snaps coordinates to 4 decimal places (~10m grid)", () => {
      const snapped = snapToPrivacyGrid({ lat: 46.056946, lng: 14.505751 })
      expect(snapped.lat).toBe(46.0569)
      expect(snapped.lng).toBe(14.5058)
    })
  })

  describe("Happy Path Routing", () => {
    it("returns calibrated OSRM outcome on 200 OK response", async () => {
      const mockFetch = async () =>
        Response.json(
          {
            code: "Ok",
            routes: [
              {
                distance: 2400, // 2.4 km
                duration: 288, // 4.8 min -> 30 km/h
              },
            ],
          },
          { status: 200 }
        )

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
      })

      const outcome = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(outcome.degraded).toBe(false)
      expect(outcome.calibration).toBe("osrm")
      expect(outcome.routeKm).toBe(2.4)
      expect(outcome.routeMinutes).toBe(5) // Math.ceil(288 / 60)
      expect(outcome.averageSpeedKmh).toBe(30)
      expect(outcome.providerId).toBe("osrm-driving")
    })
  })

  describe("Fault Scenario Matrix (Gate P8 6 Chaos Scenarios)", () => {
    it("Scenario 1: Handles HTTP 500 with degraded outcome and reason 'http_error'", async () => {
      const mockFetch = async () =>
        new Response("Internal Server Error", { status: 500 })

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
      })

      const outcome = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(outcome.degraded).toBe(true)
      expect(outcome.reason).toBe("http_error")
      expect(outcome.calibration).toBe("reference_speed")
      expect(outcome.routeKm).toBeGreaterThan(0)
      expect(outcome.routeMinutes).toBeGreaterThanOrEqual(3)
    })

    it("Scenario 2: Handles timeout with degraded outcome and reason 'timeout'", async () => {
      const mockFetch = async () => {
        throw new DOMException(
          "The operation was aborted due to timeout",
          "TimeoutError"
        )
      }

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
      })

      const outcome = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(outcome.degraded).toBe(true)
      expect(outcome.reason).toBe("timeout")
      expect(outcome.calibration).toBe("reference_speed")
      expect(outcome.providerId).toBe("haversine-fallback")
    })

    it("Scenario 3: Detects implausible pedestrian speed (4.5 km/h on driving graph)", async () => {
      // 2 km route in 1600 seconds = ~4.5 km/h (walking speed returned by wrongly-bound OSRM container)
      const mockFetch = async () =>
        Response.json(
          {
            code: "Ok",
            routes: [{ distance: 2000, duration: 1600 }],
          },
          { status: 200 }
        )

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
      })

      const outcome = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(outcome.degraded).toBe(true)
      expect(outcome.reason).toBe("implausible_speed")
      expect(outcome.calibration).toBe("reference_speed")
      // Driving profile reference speed is 30 km/h: 2 km -> ceil(2/30 * 60) = 4 min (instead of 27 min)
      expect(outcome.routeMinutes).toBe(4)
    })

    it("Scenario 4: Handles sub-30s / zero-distance route cleanly", async () => {
      const mockFetch = async () =>
        Response.json(
          {
            code: "Ok",
            routes: [{ distance: 15, duration: 4 }], // 15 meters, 4 seconds
          },
          { status: 200 }
        )

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
      })

      const outcome = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultOrigin
      )
      expect(outcome.degraded).toBe(false)
      expect(outcome.routeMinutes).toBe(1) // at least 1 minute floor
      expect(outcome.routeKm).toBe(0.02)
    })

    it("Scenario 5: Opens circuit breaker on 5th consecutive failure and fast-fails for 30s", async () => {
      let virtualNow = 1_000_000
      let fetchCallCount = 0

      const mockFetch = async () => {
        fetchCallCount += 1

        return new Response("Service Unavailable", { status: 503 })
      }

      const client = new OsrmClient({
        config: testConfig,
        fetchFn: mockFetch as unknown as typeof fetch,
        nowFn: () => virtualNow,
      })

      // Fail 4 times -> still closed
      for (let i = 0; i < 4; i++) {
        const res = await client.calculateRoute(
          "driving",
          defaultOrigin,
          defaultDestination
        )
        expect(res.reason).toBe("http_error")
      }
      expect(fetchCallCount).toBe(4)

      // 5th failure -> circuit transitions to OPEN
      const fifthRes = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(fifthRes.reason).toBe("http_error")
      expect(fetchCallCount).toBe(5)

      // 6th call -> fast fails without calling fetch
      const sixthRes = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(sixthRes.degraded).toBe(true)
      expect(sixthRes.reason).toBe("circuit_open")
      expect(fetchCallCount).toBe(5) // mockFetch was NOT called!

      // Fast-forward virtual time past 30,000ms open window
      virtualNow += 31_000

      // Now probe call (half_open) executes fetch
      const probeRes = await client.calculateRoute(
        "driving",
        defaultOrigin,
        defaultDestination
      )
      expect(fetchCallCount).toBe(6) // mockFetch was called
      expect(probeRes.reason).toBe("http_error")
    })

    it("Scenario 6: Fast-fails with reason 'profile_unconfigured' when profile is missing", async () => {
      const client = new OsrmClient({
        config: testConfig,
      })

      const outcome = await client.calculateRoute(
        "cycling", // not configured in testConfig
        defaultOrigin,
        defaultDestination
      )
      expect(outcome.degraded).toBe(true)
      expect(outcome.reason).toBe("profile_unconfigured")
      expect(outcome.calibration).toBe("reference_speed")
      expect(outcome.routeKm).toBeGreaterThan(0)
    })
  })
})
