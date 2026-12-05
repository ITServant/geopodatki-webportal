import { z } from "zod"

export const GeoCoordinateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})
export type GeoCoordinate = z.infer<typeof GeoCoordinateSchema>

export type RouteProfileId = "driving" | "walking" | "cycling"

export interface RouteProfileConfig {
  id: RouteProfileId
  /** Explicit endpoint serving this compiled OSRM graph (e.g. http://osrm-car:5000) */
  baseUrl: string
  referenceSpeedKmh: number
  minPlausibleSpeedKmh: number
  maxPlausibleSpeedKmh: number
}

export interface ModGeoConfig {
  profiles: Partial<Record<RouteProfileId, RouteProfileConfig>>
  timeoutMs: number // Default: 1500ms on checkout path
  circuitBreaker: {
    failureThreshold: number // Default: 5
    openDurationMs: number // Default: 30_000ms
  }
  privacyGridMeters: number // Default: 10m (~4 decimal places)
}

export type RouteDegradationReason =
  | "timeout"
  | "http_error"
  | "no_route"
  | "implausible_speed"
  | "circuit_open"
  | "profile_unconfigured"

export interface RouteOutcome {
  routeKm: number
  routeMinutes: number
  rawDistanceMeters: number
  rawDurationSeconds: number
  averageSpeedKmh: number
  calibration: "osrm" | "reference_speed"
  degraded: boolean
  reason?: RouteDegradationReason
  providerId: string
}
