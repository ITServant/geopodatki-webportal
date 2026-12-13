import type { SqlExecutor } from "@itservant/core/worker"
import {
  ETN_MIN_SAMPLE_SIZE,
  ETN_SOURCE_LICENSE,
  applyEtnSampleGuard,
} from "@itservant/mod-cadastre"

export interface WorkerLoggerLike {
  info: (msg: string, meta?: Record<string, unknown>) => void
  warn: (msg: string, meta?: Record<string, unknown>) => void
  error?: (msg: string, meta?: Record<string, unknown>) => void
}

/* -------------------------------------------------------------------------- */
/* S48.1 — GURS ETN 3-Year Realized Transaction Medians (CC BY 4.0, n >= 5)   */
/* -------------------------------------------------------------------------- */

export interface EtnTransactionInput {
  municipalityCode: string
  koId: number | null
  propertyType: string
  periodLabel: string
  pricePerM2Eur: number
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0]!
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  const next = sorted[base + 1]
  if (next !== undefined) {
    return sorted[base]! + rest * (next - sorted[base]!)
  }

  return sorted[base]!
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

export function parseEtnTransactionsCsv(
  csvText: string
): EtnTransactionInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = lines[0]!.split(sep).map((h) => h.trim().toLowerCase())
  const idxMuni = headers.findIndex(
    (h) => h.includes("obcina") || h.includes("municipality")
  )
  const idxKo = headers.findIndex(
    (h) => h === "ko_id" || h.includes("sifra_ko")
  )
  const idxType = headers.findIndex(
    (h) => h.includes("vrsta") || h.includes("property_type")
  )
  const idxPeriod = headers.findIndex(
    (h) => h.includes("obdobje") || h.includes("period")
  )
  const idxPrice = headers.findIndex(
    (h) => h.includes("eur_m2") || h.includes("cena_m2")
  )

  const out: EtnTransactionInput[] = []
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(sep).map((c) => c.trim())
    const muni = cols[idxMuni === -1 ? 0 : idxMuni] ?? ""
    const koRaw = cols[idxKo === -1 ? 1 : idxKo] ?? ""
    const propType =
      cols[idxType === -1 ? 2 : idxType] ?? "nezazidano_stavbno_zemljisce"
    const period = cols[idxPeriod === -1 ? 3 : idxPeriod] ?? "2024-2026"
    const priceRaw = Number(
      (cols[idxPrice === -1 ? 4 : idxPrice] ?? "").replace(",", ".")
    )
    if (!muni || !Number.isFinite(priceRaw) || priceRaw <= 0) continue

    const koNum = koRaw ? Number(koRaw) : null
    out.push({
      municipalityCode: muni,
      koId: koNum !== null && Number.isFinite(koNum) ? koNum : null,
      propertyType: propType,
      periodLabel: period,
      pricePerM2Eur: priceRaw,
    })
  }

  return out
}

export async function ingestEtnMarketMedians(opts: {
  geoSql: SqlExecutor
  transactions?: readonly EtnTransactionInput[]
  csvText?: string
  etnCsvUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  groupsProcessed: number
  publishedMedians: number
  suppressedSmallSamples: number
}> {
  let txs = [...(opts.transactions ?? [])]
  if (txs.length === 0 && opts.csvText) {
    txs = parseEtnTransactionsCsv(opts.csvText)
  } else if (txs.length === 0 && opts.etnCsvUrl) {
    const fetchImpl = opts.fetchFn ?? fetch
    const res = await fetchImpl(opts.etnCsvUrl, {
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      throw new Error(`ETN CSV fetch failed with HTTP ${String(res.status)}`)
    }
    txs = parseEtnTransactionsCsv(await res.text())
  }

  const groups = new Map<
    string,
    {
      municipalityCode: string
      koId: number | null
      propertyType: string
      periodLabel: string
      prices: number[]
    }
  >()

  for (const tx of txs) {
    if (!Number.isFinite(tx.pricePerM2Eur) || tx.pricePerM2Eur <= 0) continue
    const key = `${tx.municipalityCode}::${String(tx.koId ?? "null")}::${tx.propertyType}::${tx.periodLabel}`
    let g = groups.get(key)
    if (!g) {
      g = {
        municipalityCode: tx.municipalityCode,
        koId: tx.koId,
        propertyType: tx.propertyType,
        periodLabel: tx.periodLabel,
        prices: [],
      }
      groups.set(key, g)
    }
    g.prices.push(tx.pricePerM2Eur)
  }

  let publishedMedians = 0
  let suppressedSmallSamples = 0

  for (const g of groups.values()) {
    const sorted = [...g.prices].sort((a, b) => a - b)
    const sampleCount = sorted.length
    const guarded = applyEtnSampleGuard({
      municipalityCode: g.municipalityCode,
      koId: g.koId,
      propertyType: g.propertyType,
      periodLabel: g.periodLabel,
      sampleCount,
      medianEurM2: round2(quantile(sorted, 0.5)),
      p25EurM2: round2(quantile(sorted, 0.25)),
      p75EurM2: round2(quantile(sorted, 0.75)),
      sourceLicense: ETN_SOURCE_LICENSE,
    })

    if (guarded.suppressedDueToSmallSample) {
      suppressedSmallSamples += 1
    } else {
      publishedMedians += 1
    }

    await opts.geoSql(
      `INSERT INTO cadastre.etn_market_medians (
         municipality_code, ko_id, property_type, period_label,
         sample_count, median_eur_m2, p25_eur_m2, p75_eur_m2,
         source_license, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
       ON CONFLICT (municipality_code, ko_id, property_type, period_label)
       DO UPDATE SET
         sample_count = EXCLUDED.sample_count,
         median_eur_m2 = EXCLUDED.median_eur_m2,
         p25_eur_m2 = EXCLUDED.p25_eur_m2,
         p75_eur_m2 = EXCLUDED.p75_eur_m2,
         source_license = EXCLUDED.source_license,
         updated_at = now()`,
      [
        guarded.municipalityCode,
        guarded.koId,
        guarded.propertyType,
        guarded.periodLabel,
        guarded.sampleCount,
        guarded.medianEurM2,
        guarded.p25EurM2,
        guarded.p75EurM2,
        guarded.sourceLicense,
      ]
    )
  }

  opts.logger?.info("Completed Wave B ETN market medians ingest", {
    groupsProcessed: groups.size,
    publishedMedians,
    suppressedSmallSamples,
    minSampleGuard: ETN_MIN_SAMPLE_SIZE,
  })

  return {
    groupsProcessed: groups.size,
    publishedMedians,
    suppressedSmallSamples,
  }
}

/* -------------------------------------------------------------------------- */
/* S48.2 — Valhalla / OSRM Walk & Drive Isochrones (Graceful Fallback)        */
/* -------------------------------------------------------------------------- */

export interface LatLonPoint {
  lat: number
  lon: number
}

export interface ParcelAccessibilityTarget {
  parcelEid: string
  origin: LatLonPoint
  school?: LatLonPoint | null
  kindergarten?: LatLonPoint | null
  motorway?: LatLonPoint | null
  healthCenter?: LatLonPoint | null
}

function haversineKm(a: LatLonPoint, b: LatLonPoint): number {
  const R = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const sinDLat = Math.sin(dLat / 2)
  const sinDLon = Math.sin(dLon / 2)
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon

  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

function fallbackMinutes(
  origin: LatLonPoint,
  dest: LatLonPoint | null | undefined,
  mode: "walk" | "drive"
): number | null {
  if (!dest) return null
  const km = haversineKm(origin, dest) * 1.35
  const speedKmh = mode === "walk" ? 4.8 : 55

  return Math.round((km / speedKmh) * 60 * 10) / 10
}

async function queryValhallaTimeMin(
  valhallaUrl: string,
  origin: LatLonPoint,
  dest: LatLonPoint,
  costing: "pedestrian" | "auto",
  fetchImpl: typeof fetch
): Promise<number | null> {
  const res = await fetchImpl(`${valhallaUrl.replace(/\/$/, "")}/route`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      locations: [origin, dest],
      costing,
    }),
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) return null
  const data = (await res.json()) as {
    trip?: { summary?: { time?: number } }
  }
  const sec = data.trip?.summary?.time
  if (typeof sec !== "number" || !Number.isFinite(sec)) return null

  return Math.round((sec / 60) * 10) / 10
}

async function queryOsrmTimeMin(
  osrmUrl: string,
  origin: LatLonPoint,
  dest: LatLonPoint,
  profile: "foot" | "driving",
  fetchImpl: typeof fetch
): Promise<number | null> {
  const coords = `${String(origin.lon)},${String(origin.lat)};${String(dest.lon)},${String(dest.lat)}`
  const res = await fetchImpl(
    `${osrmUrl.replace(/\/$/, "")}/route/v1/${profile}/${coords}?overview=false`,
    { signal: AbortSignal.timeout(4000) }
  )
  if (!res.ok) return null
  const data = (await res.json()) as {
    routes?: { duration?: number }[]
  }
  const sec = data.routes?.[0]?.duration
  if (typeof sec !== "number" || !Number.isFinite(sec)) return null

  return Math.round((sec / 60) * 10) / 10
}

export async function ingestParcelAccessibility(opts: {
  geoSql: SqlExecutor
  targets: readonly ParcelAccessibilityTarget[]
  valhallaUrl?: string
  osrmUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  routerEngineCounts: Record<string, number>
}> {
  const fetchImpl = opts.fetchFn ?? fetch
  const valhallaUrl = opts.valhallaUrl ?? process.env.VALHALLA_URL
  const osrmUrl = opts.osrmUrl ?? process.env.OSRM_URL
  const routerEngineCounts: Record<string, number> = {}

  for (const target of opts.targets) {
    let engineUsed = "haversine_fallback"
    let walkSchoolMin: number | null = null
    let walkKindergartenMin: number | null = null
    let driveMotorwayMin: number | null = null
    let driveHealthCenterMin: number | null = null

    let routingSucceeded = false
    if (valhallaUrl) {
      try {
        const [s, k, m, h] = await Promise.all([
          target.school
            ? queryValhallaTimeMin(
                valhallaUrl,
                target.origin,
                target.school,
                "pedestrian",
                fetchImpl
              )
            : Promise.resolve(null),
          target.kindergarten
            ? queryValhallaTimeMin(
                valhallaUrl,
                target.origin,
                target.kindergarten,
                "pedestrian",
                fetchImpl
              )
            : Promise.resolve(null),
          target.motorway
            ? queryValhallaTimeMin(
                valhallaUrl,
                target.origin,
                target.motorway,
                "auto",
                fetchImpl
              )
            : Promise.resolve(null),
          target.healthCenter
            ? queryValhallaTimeMin(
                valhallaUrl,
                target.origin,
                target.healthCenter,
                "auto",
                fetchImpl
              )
            : Promise.resolve(null),
        ])
        if (s !== null || k !== null || m !== null || h !== null) {
          walkSchoolMin = s
          walkKindergartenMin = k
          driveMotorwayMin = m
          driveHealthCenterMin = h
          engineUsed = "valhalla"
          routingSucceeded = true
        }
      } catch (err) {
        opts.logger?.warn("Valhalla offline or unreachable; falling back", {
          parcelEid: target.parcelEid,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    if (!routingSucceeded && osrmUrl) {
      try {
        const [s, k, m, h] = await Promise.all([
          target.school
            ? queryOsrmTimeMin(
                osrmUrl,
                target.origin,
                target.school,
                "foot",
                fetchImpl
              )
            : Promise.resolve(null),
          target.kindergarten
            ? queryOsrmTimeMin(
                osrmUrl,
                target.origin,
                target.kindergarten,
                "foot",
                fetchImpl
              )
            : Promise.resolve(null),
          target.motorway
            ? queryOsrmTimeMin(
                osrmUrl,
                target.origin,
                target.motorway,
                "driving",
                fetchImpl
              )
            : Promise.resolve(null),
          target.healthCenter
            ? queryOsrmTimeMin(
                osrmUrl,
                target.origin,
                target.healthCenter,
                "driving",
                fetchImpl
              )
            : Promise.resolve(null),
        ])
        if (s !== null || k !== null || m !== null || h !== null) {
          walkSchoolMin = s
          walkKindergartenMin = k
          driveMotorwayMin = m
          driveHealthCenterMin = h
          engineUsed = "osrm"
          routingSucceeded = true
        }
      } catch (err) {
        opts.logger?.warn("OSRM offline or unreachable; falling back", {
          parcelEid: target.parcelEid,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    if (!routingSucceeded) {
      walkSchoolMin = fallbackMinutes(target.origin, target.school, "walk")
      walkKindergartenMin = fallbackMinutes(
        target.origin,
        target.kindergarten,
        "walk"
      )
      driveMotorwayMin = fallbackMinutes(
        target.origin,
        target.motorway,
        "drive"
      )
      driveHealthCenterMin = fallbackMinutes(
        target.origin,
        target.healthCenter,
        "drive"
      )
      engineUsed = "haversine_fallback"
    }

    routerEngineCounts[engineUsed] = (routerEngineCounts[engineUsed] ?? 0) + 1

    await opts.geoSql(
      `INSERT INTO cadastre.parcel_accessibility (
         parcel_eid, walk_school_min, walk_kindergarten_min,
         drive_motorway_min, drive_health_center_min, router_engine, computed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (parcel_eid)
       DO UPDATE SET
         walk_school_min = EXCLUDED.walk_school_min,
         walk_kindergarten_min = EXCLUDED.walk_kindergarten_min,
         drive_motorway_min = EXCLUDED.drive_motorway_min,
         drive_health_center_min = EXCLUDED.drive_health_center_min,
         router_engine = EXCLUDED.router_engine,
         computed_at = now()`,
      [
        target.parcelEid,
        walkSchoolMin,
        walkKindergartenMin,
        driveMotorwayMin,
        driveHealthCenterMin,
        engineUsed,
      ]
    )
  }

  return { processed: opts.targets.length, routerEngineCounts }
}

/* -------------------------------------------------------------------------- */
/* S48.3 — LiDAR / DMR Slope Shares (>15%, >25%) & Roof PV kWp                */
/* -------------------------------------------------------------------------- */

export interface ParcelLidarInput {
  parcelEid: string
  slopeSamplesPct?: readonly number[]
  fallbackSlopeDeg?: number | null
  roofAreaM2?: number | null
  solarIrradianceKwhM2Yr?: number | null
}

export function computeParcelLidarMetrics(input: ParcelLidarInput): {
  slopeGt15Pct: number
  slopeGt25Pct: number
  estimatedRoofPvKwp: number
  solarIrradianceKwhM2Yr: number
} {
  let slopeGt15Pct = 0
  let slopeGt25Pct = 0

  if (input.slopeSamplesPct && input.slopeSamplesPct.length > 0) {
    const n = input.slopeSamplesPct.length
    const gt15 = input.slopeSamplesPct.filter((s) => s > 15).length
    const gt25 = input.slopeSamplesPct.filter((s) => s > 25).length
    slopeGt15Pct = round2((gt15 / n) * 100)
    slopeGt25Pct = round2((gt25 / n) * 100)
  } else if (
    input.fallbackSlopeDeg !== null &&
    input.fallbackSlopeDeg !== undefined
  ) {
    const slopePct = Math.tan((input.fallbackSlopeDeg * Math.PI) / 180) * 100
    slopeGt15Pct = slopePct > 15 ? 100 : 0
    slopeGt25Pct = slopePct > 25 ? 100 : 0
  }

  // Standard 60% usable roof factor × 0.20 kWp/m² PV module density
  const usableRoofM2 = Math.max(0, input.roofAreaM2 ?? 0) * 0.6
  const estimatedRoofPvKwp = round2(usableRoofM2 * 0.2)
  const solarIrradianceKwhM2Yr =
    Math.round((input.solarIrradianceKwhM2Yr ?? 1180) * 10) / 10

  return {
    slopeGt15Pct,
    slopeGt25Pct,
    estimatedRoofPvKwp,
    solarIrradianceKwhM2Yr,
  }
}

export async function ingestParcelLidarSolar(opts: {
  geoSql: SqlExecutor
  parcels: readonly ParcelLidarInput[]
  logger?: WorkerLoggerLike
}): Promise<{ processed: number }> {
  for (const parcel of opts.parcels) {
    const m = computeParcelLidarMetrics(parcel)
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_lidar_solar (
         parcel_eid, slope_gt_15_pct, slope_gt_25_pct,
         estimated_roof_pv_kwp, solar_irradiance_kwh_m2_yr, computed_at
       ) VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (parcel_eid)
       DO UPDATE SET
         slope_gt_15_pct = EXCLUDED.slope_gt_15_pct,
         slope_gt_25_pct = EXCLUDED.slope_gt_25_pct,
         estimated_roof_pv_kwp = EXCLUDED.estimated_roof_pv_kwp,
         solar_irradiance_kwh_m2_yr = EXCLUDED.solar_irradiance_kwh_m2_yr,
         computed_at = now()`,
      [
        parcel.parcelEid,
        m.slopeGt15Pct,
        m.slopeGt25Pct,
        m.estimatedRoofPvKwp,
        m.solarIrradianceKwhM2Yr,
      ]
    )
  }

  opts.logger?.info("Completed Wave B LiDAR/DMR slope & PV ingest", {
    processed: opts.parcels.length,
  })

  return { processed: opts.parcels.length }
}

/* -------------------------------------------------------------------------- */
/* S48.4 — AKOS FTTH Optical Broadband Coverage                               */
/* -------------------------------------------------------------------------- */

export interface AkosTelecomInput {
  parcelEid: string
  ftthAvailable: boolean
  maxDownMbps: number | null
  providerCount: number
  akosSnapshotDate?: string | null
}

export function parseAkosTelecomCsv(csvText: string): AkosTelecomInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = lines[0]!.split(sep).map((h) => h.trim().toLowerCase())
  const idxEid = headers.findIndex((h) => h.includes("eid"))
  const idxFtth = headers.findIndex(
    (h) => h.includes("ftth") || h.includes("optika")
  )
  const idxMbps = headers.findIndex(
    (h) => h.includes("mbps") || h.includes("hitrost")
  )
  const idxProv = headers.findIndex(
    (h) => h.includes("operater") || h.includes("provider")
  )
  const idxDate = headers.findIndex(
    (h) => h.includes("datum") || h.includes("date")
  )

  const out: AkosTelecomInput[] = []
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(sep).map((c) => c.trim())
    const eid = cols[idxEid === -1 ? 0 : idxEid] ?? ""
    if (!eid) continue
    const ftthRaw = (cols[idxFtth === -1 ? 1 : idxFtth] ?? "").toLowerCase()
    const ftthAvailable = ["1", "true", "da", "yes"].includes(ftthRaw)
    const mbpsRaw = Number(cols[idxMbps === -1 ? 2 : idxMbps] ?? "")
    const provRaw = Number(cols[idxProv === -1 ? 3 : idxProv] ?? "0")
    const dateVal = idxDate === -1 ? null : (cols[idxDate] ?? null)

    out.push({
      parcelEid: eid,
      ftthAvailable,
      maxDownMbps:
        Number.isFinite(mbpsRaw) && mbpsRaw > 0 ? Math.round(mbpsRaw) : null,
      providerCount:
        Number.isFinite(provRaw) && provRaw >= 0 ? Math.round(provRaw) : 0,
      akosSnapshotDate: dateVal || null,
    })
  }

  return out
}

export async function ingestAkosTelecomCoverage(opts: {
  geoSql: SqlExecutor
  records?: readonly AkosTelecomInput[]
  csvText?: string
  akosUrl?: string
  snapshotDate?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{ processed: number; ftthAvailableCount: number }> {
  let records = [...(opts.records ?? [])]
  if (records.length === 0 && opts.csvText) {
    records = parseAkosTelecomCsv(opts.csvText)
  } else if (records.length === 0 && opts.akosUrl) {
    const fetchImpl = opts.fetchFn ?? fetch
    const res = await fetchImpl(opts.akosUrl, {
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      throw new Error(`AKOS fetch failed with HTTP ${String(res.status)}`)
    }
    records = parseAkosTelecomCsv(await res.text())
  }

  let ftthAvailableCount = 0
  for (const rec of records) {
    if (rec.ftthAvailable) ftthAvailableCount += 1
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_telecom (
         parcel_eid, ftth_available, max_down_mbps, provider_count,
         akos_snapshot_date, updated_at
       ) VALUES ($1, $2, $3, $4, $5::date, now())
       ON CONFLICT (parcel_eid)
       DO UPDATE SET
         ftth_available = EXCLUDED.ftth_available,
         max_down_mbps = EXCLUDED.max_down_mbps,
         provider_count = EXCLUDED.provider_count,
         akos_snapshot_date = EXCLUDED.akos_snapshot_date,
         updated_at = now()`,
      [
        rec.parcelEid,
        rec.ftthAvailable,
        rec.maxDownMbps,
        rec.providerCount,
        rec.akosSnapshotDate ?? opts.snapshotDate ?? null,
      ]
    )
  }

  opts.logger?.info("Completed Wave B AKOS FTTH coverage ingest", {
    processed: records.length,
    ftthAvailableCount,
  })

  return { processed: records.length, ftthAvailableCount }
}
