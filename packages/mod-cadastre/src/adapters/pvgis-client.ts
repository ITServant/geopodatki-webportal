import type { GeoSqlClient } from "./geohub-drsv-client.js"

export const PVGIS_API_BASE_URL = "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc"
export const PVGIS_TIMEOUT_MS = 3000

export interface PvgisSolarYieldResult {
  coordKey: string
  lat: number
  lon: number
  annualKwhPerKwp: number | null
  monthlyKwhPerKwp: number[] | null
  optimalSlopeDeg: number | null
  optimalAzimuthDeg: number | null
  horizonUsed: boolean
  sourceVersion: string
  cached: boolean
  fallbackUsed: boolean
  noteSl: string
}

export function roundPvgisCoordKey(
  lat: number,
  lon: number
): {
  coordKey: string
  latRounded: number
  lonRounded: number
} {
  const latRounded = Math.round(lat * 1000) / 1000
  const lonRounded = Math.round(lon * 1000) / 1000

  return {
    coordKey: `${latRounded.toFixed(3)}_${lonRounded.toFixed(3)}`,
    latRounded,
    lonRounded,
  }
}

interface PvgisApiResponse {
  outputs?: {
    totals?: {
      fixed?: {
        E_y?: number
      }
    }
    monthly?: {
      fixed?: { E_m?: number }[]
    }
  }
  inputs?: {
    mounting_system?: {
      fixed?: {
        slope?: { value?: number }
        azimuth?: { value?: number }
      }
    }
  }
}

/**
 * Fetches EU JRC PVGIS v5.3 terrain-horizon solar yield (kWh/kWp/year) with
 * persistent DB caching keyed by rounded coordinates and a strict 3 s timeout.
 */
export async function fetchPvgisSolarYield(opts: {
  lat: number
  lon: number
  sql?: GeoSqlClient | null
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<PvgisSolarYieldResult> {
  const { coordKey, latRounded, lonRounded } = roundPvgisCoordKey(
    opts.lat,
    opts.lon
  )
  const timeoutMs = Math.min(
    opts.timeoutMs ?? PVGIS_TIMEOUT_MS,
    PVGIS_TIMEOUT_MS
  )

  if (opts.sql) {
    try {
      const cacheRes = await opts.sql.query<{
        annual_kwh_per_kwp: number
        monthly_kwh_per_kwp: number[] | null
        optimal_slope_deg: number | null
        optimal_azimuth_deg: number | null
        horizon_used: boolean
        source_version: string
      }>(
        `SELECT annual_kwh_per_kwp, monthly_kwh_per_kwp,
                optimal_slope_deg, optimal_azimuth_deg,
                horizon_used, source_version
         FROM cadastre.pvgis_solar_cache
         WHERE coord_key = $1 AND expires_at > now()
         LIMIT 1`,
        [coordKey]
      )
      const hit = cacheRes.rows[0]
      if (hit) {
        return {
          coordKey,
          lat: latRounded,
          lon: lonRounded,
          annualKwhPerKwp: hit.annual_kwh_per_kwp,
          monthlyKwhPerKwp: hit.monthly_kwh_per_kwp,
          optimalSlopeDeg: hit.optimal_slope_deg,
          optimalAzimuthDeg: hit.optimal_azimuth_deg,
          horizonUsed: hit.horizon_used,
          sourceVersion: hit.source_version,
          cached: true,
          fallbackUsed: false,
          noteSl: `EU JRC ${hit.source_version} (upoštevan reliefni horizont)`,
        }
      }
    } catch {
      // Cache table unavailable; proceed to HTTP fetch
    }
  }

  const doFetch = opts.fetchImpl ?? fetch
  const url = `${PVGIS_API_BASE_URL}?lat=${String(latRounded)}&lon=${String(lonRounded)}&peakpower=1&loss=14&usehorizon=1&optimalangles=1&outputformat=json`

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let res: Response
    try {
      res = await doFetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      })
    } finally {
      clearTimeout(timer)
    }

    if (!res.ok) {
      throw new Error(`PVGIS HTTP ${String(res.status)}`)
    }

    const payload = (await res.json()) as PvgisApiResponse
    const annual = payload.outputs?.totals?.fixed?.E_y
    if (typeof annual !== "number" || !Number.isFinite(annual)) {
      throw new TypeError("PVGIS missing E_y")
    }

    const monthly = Array.isArray(payload.outputs?.monthly?.fixed)
      ? payload.outputs.monthly.fixed
          .map((m) => m.E_m)
          .filter(
            (v): v is number => typeof v === "number" && Number.isFinite(v)
          )
      : null
    const optimalSlopeDeg =
      payload.inputs?.mounting_system?.fixed?.slope?.value ?? null
    const optimalAzimuthDeg =
      payload.inputs?.mounting_system?.fixed?.azimuth?.value ?? null

    if (opts.sql) {
      try {
        await opts.sql.query(
          `INSERT INTO cadastre.pvgis_solar_cache (
             coord_key, lat, lon, annual_kwh_per_kwp, monthly_kwh_per_kwp,
             optimal_slope_deg, optimal_azimuth_deg, horizon_used, source_version,
             fetched_at, expires_at
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, true, 'PVGIS-5.3', now(), now() + interval '180 days')
           ON CONFLICT (coord_key) DO UPDATE SET
             annual_kwh_per_kwp = EXCLUDED.annual_kwh_per_kwp,
             monthly_kwh_per_kwp = EXCLUDED.monthly_kwh_per_kwp,
             optimal_slope_deg = EXCLUDED.optimal_slope_deg,
             optimal_azimuth_deg = EXCLUDED.optimal_azimuth_deg,
             fetched_at = now(),
             expires_at = now() + interval '180 days'`,
          [
            coordKey,
            latRounded,
            lonRounded,
            annual,
            monthly ? JSON.stringify(monthly) : null,
            optimalSlopeDeg,
            optimalAzimuthDeg,
          ]
        )
      } catch {
        // Best-effort cache write
      }
    }

    return {
      coordKey,
      lat: latRounded,
      lon: lonRounded,
      annualKwhPerKwp: Math.round(annual * 10) / 10,
      monthlyKwhPerKwp: monthly,
      optimalSlopeDeg,
      optimalAzimuthDeg,
      horizonUsed: true,
      sourceVersion: "PVGIS-5.3",
      cached: false,
      fallbackUsed: false,
      noteSl: "EU JRC PVGIS-5.3 (upoštevan reliefni horizont)",
    }
  } catch {
    return {
      coordKey,
      lat: latRounded,
      lon: lonRounded,
      annualKwhPerKwp: null,
      monthlyKwhPerKwp: null,
      optimalSlopeDeg: null,
      optimalAzimuthDeg: null,
      horizonUsed: true,
      sourceVersion: "PVGIS-5.3",
      cached: false,
      fallbackUsed: true,
      noteSl:
        "Podatki PVGIS začasno niso dosegljivi (časovna omejitev 3 s). Sončni potencial ni ocenjen.",
    }
  }
}
