import { CircuitBreaker } from "./circuit-breaker.js"
import { calculateHaversineDistanceKm } from "../domain/haversine.js"
import { snapToPrivacyGrid } from "../domain/privacy-grid.js"
import type {
  GeoCoordinate,
  ModGeoConfig,
  RouteOutcome,
  RouteProfileId,
} from "../domain/types.js"

export interface OsrmClientOptions {
  config: ModGeoConfig
  fetchFn?: typeof fetch
  nowFn?: () => number
}

interface OsrmRouteResponse {
  code?: string
  message?: string
  routes?: {
    distance: number
    duration: number
  }[]
}

const DEFAULT_TIMEOUT_MS = 1500
const DEFAULT_CIRCUIT_FAILURES = 5
const DEFAULT_CIRCUIT_OPEN_MS = 30_000
const DEFAULT_FALLBACK_SPEED_KMH = 30

export class OsrmClient {
  private readonly config: ModGeoConfig
  private readonly breaker: CircuitBreaker
  private readonly fetchFn: typeof fetch

  constructor(opts: OsrmClientOptions) {
    this.config = opts.config
    this.fetchFn = opts.fetchFn ?? fetch
    this.breaker = new CircuitBreaker({
      failureThreshold:
        opts.config.circuitBreaker?.failureThreshold ??
        DEFAULT_CIRCUIT_FAILURES,
      openDurationMs:
        opts.config.circuitBreaker?.openDurationMs ?? DEFAULT_CIRCUIT_OPEN_MS,
      now: opts.nowFn,
    })
  }

  private buildDegradedOutcome(
    km: number,
    reason: RouteOutcome["reason"],
    fallbackSpeedKmh: number
  ): RouteOutcome {
    const routeMinutes = Math.max(3, Math.ceil((km / fallbackSpeedKmh) * 60))

    return {
      routeKm: km,
      routeMinutes,
      rawDistanceMeters: Math.round(km * 1000),
      rawDurationSeconds: routeMinutes * 60,
      averageSpeedKmh: fallbackSpeedKmh,
      calibration: "reference_speed",
      degraded: true,
      reason,
      providerId: "haversine-fallback",
    }
  }

  async calculateRoute(
    profileId: RouteProfileId,
    from: GeoCoordinate,
    to: GeoCoordinate
  ): Promise<RouteOutcome> {
    const profile = this.config.profiles[profileId]
    const origin = snapToPrivacyGrid(from)
    const destination = snapToPrivacyGrid(to)
    const haversineKm =
      Math.round(calculateHaversineDistanceKm(origin, destination) * 100) / 100

    if (!profile) {
      return this.buildDegradedOutcome(
        haversineKm,
        "profile_unconfigured",
        DEFAULT_FALLBACK_SPEED_KMH
      )
    }

    if (this.breaker.isOpen(profileId)) {
      return this.buildDegradedOutcome(
        haversineKm,
        "circuit_open",
        profile.referenceSpeedKmh
      )
    }

    const timeoutMs = this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS

    try {
      const url = new URL(
        `/route/v1/${profileId}/${origin.lng},${origin.lat};${destination.lng},${destination.lat}`,
        profile.baseUrl
      )
      url.searchParams.set("overview", "false")

      const res = await this.fetchFn(url.href, {
        signal: AbortSignal.timeout(timeoutMs),
      })

      if (!res.ok) {
        this.breaker.recordFailure(profileId)

        return this.buildDegradedOutcome(
          haversineKm,
          "http_error",
          profile.referenceSpeedKmh
        )
      }

      const data = (await res.json()) as OsrmRouteResponse
      const best = data.routes?.[0]

      if (data.code !== "Ok" || !best) {
        this.breaker.recordFailure(profileId)

        return this.buildDegradedOutcome(
          haversineKm,
          "no_route",
          profile.referenceSpeedKmh
        )
      }

      const rawDistM = best.distance
      const rawDurS = best.duration
      const routeKm = Math.round((rawDistM / 1000) * 100) / 100
      const averageSpeedKmh =
        rawDurS > 0
          ? Math.round((rawDistM / 1000 / (rawDurS / 3600)) * 10) / 10
          : 0

      // Check plausibility (e.g. driving profile receiving walking speed 4.5 km/h)
      if (
        routeKm > 0.5 &&
        (averageSpeedKmh < profile.minPlausibleSpeedKmh ||
          averageSpeedKmh > profile.maxPlausibleSpeedKmh)
      ) {
        this.breaker.recordFailure(profileId)

        return {
          routeKm,
          routeMinutes: Math.max(
            1,
            Math.ceil((routeKm / profile.referenceSpeedKmh) * 60)
          ),
          rawDistanceMeters: rawDistM,
          rawDurationSeconds: rawDurS,
          averageSpeedKmh,
          calibration: "reference_speed",
          degraded: true,
          reason: "implausible_speed",
          providerId: `osrm-${profileId}`,
        }
      }

      this.breaker.recordSuccess(profileId)

      return {
        routeKm,
        routeMinutes: Math.max(1, Math.ceil(rawDurS / 60)),
        rawDistanceMeters: rawDistM,
        rawDurationSeconds: rawDurS,
        averageSpeedKmh,
        calibration: "osrm",
        degraded: false,
        providerId: `osrm-${profileId}`,
      }
    } catch (err: unknown) {
      this.breaker.recordFailure(profileId)

      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")

      return this.buildDegradedOutcome(
        haversineKm,
        isTimeout ? "timeout" : "http_error",
        profile.referenceSpeedKmh
      )
    }
  }
}
