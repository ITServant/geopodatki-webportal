import type { GeoCoordinate } from "./types.js"

/**
 * Rounds coordinates to ~10m grid (4 decimal places = ~11.1m at equator)
 * for cache keys and GDPR L9 storage minimization.
 */
export function snapToPrivacyGrid(
  coord: GeoCoordinate,
  decimals = 4
): GeoCoordinate {
  const factor = 10 ** decimals

  return {
    lat: Math.round(coord.lat * factor) / factor,
    lng: Math.round(coord.lng * factor) / factor,
  }
}
