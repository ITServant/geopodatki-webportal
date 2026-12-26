import type { SqlExecutor } from "@itservant/core/worker"

import type { LatLonPoint, WorkerLoggerLike } from "./wave-b-ingest.js"

const GURS_REN_ATTRIBUTION = "GURS EV/REN (GURS — Splošni pogoji, ZMVN-1)"

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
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

/* -------------------------------------------------------------------------- */
/* S50.1 — GURS Vrednotenje REN (Mass Appraisal Reference, CC BY 4.0)         */
/* -------------------------------------------------------------------------- */

export interface GursValuationRenInput {
  eid: string
  koId?: number | null
  parcelNo?: string | null
  valuationZone?: string | null
  generalizedValueEur?: number | null
  valueEurM2?: number | null
  referenceYear?: number | null
  sourceAttribution?: string | null
}

export function parseGursRenCsv(csvText: string): GursValuationRenInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = lines[0]!.split(sep).map((h) => h.trim().toLowerCase())
  const idxEid = headers.findIndex(
    (h) => h === "eid" || h.includes("parcel_eid")
  )
  const idxKo = headers.findIndex(
    (h) => h === "ko_id" || h.includes("sifra_ko")
  )
  const idxParcelNo = headers.findIndex(
    (h) => h === "parcel_no" || h.includes("st_parcele")
  )
  const idxZone = headers.findIndex(
    (h) => h.includes("valuation_zone") || h.includes("vrednostna_cona")
  )
  const idxTotal = headers.findIndex(
    (h) => h.includes("generalized_value") || h.includes("posplosena_vrednost")
  )
  const idxEurM2 = headers.findIndex(
    (h) => h.includes("value_eur_m2") || h.includes("vrednost_m2")
  )
  const idxYear = headers.findIndex(
    (h) => h.includes("reference_year") || h.includes("leto")
  )

  const out: GursValuationRenInput[] = []
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(sep).map((c) => c.trim())
    const eid = cols[idxEid === -1 ? 0 : idxEid] ?? ""
    if (!eid) continue

    const parseOptNum = (idx: number): number | null => {
      if (idx === -1) return null
      const raw = (cols[idx] ?? "").replace(",", ".")
      if (!raw) return null
      const n = Number(raw)

      return Number.isFinite(n) ? n : null
    }

    const koId = parseOptNum(idxKo)
    const refYear = parseOptNum(idxYear)

    out.push({
      eid,
      koId: koId !== null ? Math.trunc(koId) : null,
      parcelNo: idxParcelNo !== -1 ? (cols[idxParcelNo] ?? null) : null,
      valuationZone: idxZone !== -1 ? (cols[idxZone] ?? null) : null,
      generalizedValueEur: parseOptNum(idxTotal),
      valueEurM2: parseOptNum(idxEurM2),
      referenceYear: refYear !== null ? Math.trunc(refYear) : null,
      sourceAttribution: GURS_REN_ATTRIBUTION,
    })
  }

  return out
}

export async function ingestGursValuationRen(opts: {
  geoSql: SqlExecutor
  records?: readonly GursValuationRenInput[]
  csvText?: string
  renUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  offlineFallback: boolean
}> {
  let records = [...(opts.records ?? [])]
  let offlineFallback = false

  if (records.length === 0 && opts.csvText) {
    records = parseGursRenCsv(opts.csvText)
  } else if (records.length === 0 && opts.renUrl) {
    try {
      const fetchImpl = opts.fetchFn ?? fetch
      const res = await fetchImpl(opts.renUrl, {
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) {
        offlineFallback = true
        opts.logger?.warn("GURS REN feed returned non-OK status", {
          status: res.status,
          renUrl: opts.renUrl,
        })
      } else {
        records = parseGursRenCsv(await res.text())
      }
    } catch (err) {
      offlineFallback = true
      opts.logger?.warn("GURS REN feed unavailable; skipping gracefully", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  let processed = 0
  for (const r of records) {
    if (!r.eid) continue
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_valuation_ren (
         eid, ko_id, parcel_no, valuation_zone, generalized_value_eur,
         value_eur_m2, reference_year, source_attribution, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (eid)
       DO UPDATE SET
         ko_id = EXCLUDED.ko_id,
         parcel_no = EXCLUDED.parcel_no,
         valuation_zone = EXCLUDED.valuation_zone,
         generalized_value_eur = EXCLUDED.generalized_value_eur,
         value_eur_m2 = EXCLUDED.value_eur_m2,
         reference_year = EXCLUDED.reference_year,
         source_attribution = EXCLUDED.source_attribution,
         updated_at = now()`,
      [
        r.eid,
        r.koId ?? null,
        r.parcelNo ?? null,
        r.valuationZone ?? null,
        r.generalizedValueEur !== null && r.generalizedValueEur !== undefined
          ? round2(r.generalizedValueEur)
          : null,
        r.valueEurM2 !== null && r.valueEurM2 !== undefined
          ? round2(r.valueEurM2)
          : null,
        r.referenceYear ?? null,
        r.sourceAttribution ?? GURS_REN_ATTRIBUTION,
      ]
    )
    processed += 1
  }

  opts.logger?.info("Completed GURS REN valuation ingest", {
    processed,
    offlineFallback,
  })

  return { processed, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S50.2 — GURS RPE / BC_CESTE Direct Public Road Frontage                    */
/* -------------------------------------------------------------------------- */

export type PublicRoadCategory =
  | "drzavna_cesta"
  | "obcinska_cesta"
  | "nekategorizirana"
  | "brez_neposrednega_stika"

export interface PublicRoadFrontageInput {
  eid: string
  directPublicRoadFrontageM?: number | null
  roadCategory?: PublicRoadCategory | null
  roadName?: string | null
  nearestPublicRoadM?: number | null
}

function resolveRoadCategory(
  input: PublicRoadFrontageInput
): PublicRoadCategory {
  if (input.roadCategory) return input.roadCategory
  const frontage = input.directPublicRoadFrontageM ?? 0
  if (frontage > 0) return "obcinska_cesta"

  return "brez_neposrednega_stika"
}

export async function computePublicRoadFrontage(opts: {
  geoSql: SqlExecutor
  targets?: readonly PublicRoadFrontageInput[]
  rpeWfsUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  noDirectContactCount: number
  offlineFallback: boolean
}> {
  const targets = [...(opts.targets ?? [])]
  let offlineFallback = false

  if (targets.length === 0 && opts.rpeWfsUrl) {
    try {
      const fetchImpl = opts.fetchFn ?? fetch
      const res = await fetchImpl(opts.rpeWfsUrl, {
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) {
        offlineFallback = true
        opts.logger?.warn("GURS RPE / BC_CESTE feed returned non-OK status", {
          status: res.status,
        })
      } else {
        const json = (await res.json()) as {
          features?: { properties?: Record<string, unknown> }[]
        }
        for (const f of json.features ?? []) {
          const p = f.properties ?? {}
          const eid = String(p.eid ?? p.EID ?? "").trim()
          if (!eid) continue
          const frontage =
            typeof p.frontage_m === "number" ? p.frontage_m : null
          const nearest =
            typeof p.nearest_road_m === "number" ? p.nearest_road_m : null
          const catRaw = String(p.road_category ?? "").trim()
          const validCategories: readonly PublicRoadCategory[] = [
            "drzavna_cesta",
            "obcinska_cesta",
            "nekategorizirana",
            "brez_neposrednega_stika",
          ]
          const roadCategory: PublicRoadCategory | null =
            validCategories.includes(catRaw as PublicRoadCategory)
              ? (catRaw as PublicRoadCategory)
              : null
          targets.push({
            eid,
            directPublicRoadFrontageM: frontage,
            roadCategory,
            roadName: typeof p.road_name === "string" ? p.road_name : null,
            nearestPublicRoadM: nearest,
          })
        }
      }
    } catch (err) {
      offlineFallback = true
      opts.logger?.warn("GURS RPE / BC_CESTE feed unavailable; skipping", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  let processed = 0
  let noDirectContactCount = 0

  for (const t of targets) {
    if (!t.eid) continue
    const category = resolveRoadCategory(t)
    const frontageM =
      t.directPublicRoadFrontageM !== null &&
      t.directPublicRoadFrontageM !== undefined
        ? round2(Math.max(0, t.directPublicRoadFrontageM))
        : category === "brez_neposrednega_stika"
          ? 0
          : null
    const nearestM =
      t.nearestPublicRoadM !== null && t.nearestPublicRoadM !== undefined
        ? round2(Math.max(0, t.nearestPublicRoadM))
        : frontageM !== null && frontageM > 0
          ? 0
          : null

    if (category === "brez_neposrednega_stika") {
      noDirectContactCount += 1
    }

    await opts.geoSql(
      `INSERT INTO cadastre.parcel_road_access (
         eid, direct_public_road_frontage_m, road_category,
         road_name, nearest_public_road_m, updated_at
       ) VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (eid)
       DO UPDATE SET
         direct_public_road_frontage_m = EXCLUDED.direct_public_road_frontage_m,
         road_category = EXCLUDED.road_category,
         road_name = EXCLUDED.road_name,
         nearest_public_road_m = EXCLUDED.nearest_public_road_m,
         updated_at = now()`,
      [t.eid, frontageM, category, t.roadName ?? null, nearestM]
    )
    processed += 1
  }

  opts.logger?.info("Completed GURS RPE public road frontage compute", {
    processed,
    noDirectContactCount,
    offlineFallback,
  })

  return { processed, noDirectContactCount, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S50.3 — NAP GTFS Transit Accessibility                                     */
/* -------------------------------------------------------------------------- */

export type GtfsTransitMode = "bus" | "rail" | "bus_rail"

export interface GtfsStopInput {
  stopName: string
  lat: number
  lon: number
  mode: "bus" | "rail"
  dailyDepartures: number
}

export interface GtfsTransitTarget {
  parcelEid: string
  origin: LatLonPoint
  nearestTransitStopName?: string | null
  transitMode?: GtfsTransitMode | null
  transitWalkMin?: number | null
  dailyDepartures?: number | null
}

export function parseGtfsStopsCsv(csvText: string): GtfsStopInput[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const sep = lines[0]!.includes(";") ? ";" : ","
  const headers = lines[0]!.split(sep).map((h) => h.trim().toLowerCase())
  const idxName = headers.findIndex(
    (h) => h.includes("stop_name") || h === "name"
  )
  const idxLat = headers.findIndex((h) => h.includes("stop_lat") || h === "lat")
  const idxLon = headers.findIndex((h) => h.includes("stop_lon") || h === "lon")
  const idxMode = headers.findIndex(
    (h) => h.includes("mode") || h.includes("route_type")
  )
  const idxDep = headers.findIndex(
    (h) => h.includes("daily_departures") || h.includes("departures")
  )

  const out: GtfsStopInput[] = []
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(sep).map((c) => c.trim())
    const stopName = cols[idxName === -1 ? 0 : idxName] ?? ""
    const lat = Number(
      (cols[idxLat === -1 ? 1 : idxLat] ?? "").replace(",", ".")
    )
    const lon = Number(
      (cols[idxLon === -1 ? 2 : idxLon] ?? "").replace(",", ".")
    )
    if (!stopName || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

    const rawMode = (idxMode !== -1 ? (cols[idxMode] ?? "") : "").toLowerCase()
    const mode: "bus" | "rail" =
      rawMode === "rail" || rawMode === "2" ? "rail" : "bus"
    const depRaw = idxDep !== -1 ? Number(cols[idxDep] ?? 0) : 0

    out.push({
      stopName,
      lat,
      lon,
      mode,
      dailyDepartures:
        Number.isFinite(depRaw) && depRaw > 0 ? Math.round(depRaw) : 0,
    })
  }

  return out
}

export async function ingestNapGtfsTransit(opts: {
  geoSql: SqlExecutor
  targets?: readonly GtfsTransitTarget[]
  stops?: readonly GtfsStopInput[]
  gtfsCsvText?: string
  gtfsStopsUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  offlineFallback: boolean
}> {
  let stops = [...(opts.stops ?? [])]
  let offlineFallback = false

  if (stops.length === 0 && opts.gtfsCsvText) {
    stops = parseGtfsStopsCsv(opts.gtfsCsvText)
  } else if (stops.length === 0 && opts.gtfsStopsUrl) {
    try {
      const fetchImpl = opts.fetchFn ?? fetch
      const res = await fetchImpl(opts.gtfsStopsUrl, {
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) {
        offlineFallback = true
        opts.logger?.warn("NAP GTFS feed returned non-OK status", {
          status: res.status,
        })
      } else {
        stops = parseGtfsStopsCsv(await res.text())
      }
    } catch (err) {
      offlineFallback = true
      opts.logger?.warn("NAP GTFS feed unavailable; skipping gracefully", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const targets = opts.targets ?? []
  let processed = 0

  for (const t of targets) {
    if (!t.parcelEid) continue

    let stopName = t.nearestTransitStopName ?? null
    let transitMode: GtfsTransitMode | null = t.transitMode ?? null
    let walkMin = t.transitWalkMin ?? null
    let dailyDepartures = t.dailyDepartures ?? null

    if (stops.length > 0 && walkMin === null) {
      const ranked = stops
        .map((s) => ({
          stop: s,
          distKm: haversineKm(t.origin, { lat: s.lat, lon: s.lon }),
        }))
        .sort((a, b) => a.distKm - b.distKm)

      const nearest = ranked[0]
      if (nearest) {
        stopName = nearest.stop.stopName
        walkMin = round1(Math.max(1, ((nearest.distKm * 1.25) / 4.5) * 60))
        const nearbyWithinWindow = ranked.filter(
          (r) => r.distKm <= Math.max(nearest.distKm * 1.5, 0.5)
        )
        const hasBus = nearbyWithinWindow.some((r) => r.stop.mode === "bus")
        const hasRail = nearbyWithinWindow.some((r) => r.stop.mode === "rail")
        transitMode = hasBus && hasRail ? "bus_rail" : nearest.stop.mode
        dailyDepartures = nearbyWithinWindow.reduce(
          (acc, r) => acc + r.stop.dailyDepartures,
          0
        )
      }
    }

    if (stopName === null && walkMin === null && dailyDepartures === null) {
      continue
    }

    await opts.geoSql(
      `INSERT INTO cadastre.parcel_accessibility (
         parcel_eid, nearest_transit_stop_name, transit_mode,
         transit_walk_min, daily_departures, computed_at
       ) VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (parcel_eid)
       DO UPDATE SET
         nearest_transit_stop_name = EXCLUDED.nearest_transit_stop_name,
         transit_mode = EXCLUDED.transit_mode,
         transit_walk_min = EXCLUDED.transit_walk_min,
         daily_departures = EXCLUDED.daily_departures,
         computed_at = now()`,
      [t.parcelEid, stopName, transitMode, walkMin, dailyDepartures]
    )
    processed += 1
  }

  opts.logger?.info("Completed NAP GTFS transit ingest", {
    processed,
    offlineFallback,
  })

  return { processed, offlineFallback }
}

/* -------------------------------------------------------------------------- */
/* S50.4 — MNVP eProstor OPPN / DPN Spatial Acts                              */
/* -------------------------------------------------------------------------- */

export interface MnvpSpatialActInput {
  eid: string
  actType: "OPPN" | "DPN"
  actCode: string
  actTitle: string
  status: string
  municipalityCode?: string | null
  intersectSharePct?: number | null
  uradniListRef?: string | null
}

export async function ingestMnvpOppnDpn(opts: {
  geoSql: SqlExecutor
  records?: readonly MnvpSpatialActInput[]
  mnvpWfsUrl?: string
  fetchFn?: typeof fetch
  logger?: WorkerLoggerLike
}): Promise<{
  processed: number
  offlineFallback: boolean
}> {
  const records = [...(opts.records ?? [])]
  let offlineFallback = false

  if (records.length === 0 && opts.mnvpWfsUrl) {
    try {
      const fetchImpl = opts.fetchFn ?? fetch
      const res = await fetchImpl(opts.mnvpWfsUrl, {
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) {
        offlineFallback = true
        opts.logger?.warn(
          "MNVP eProstor OPPN/DPN feed returned non-OK status",
          {
            status: res.status,
          }
        )
      } else {
        const json = (await res.json()) as {
          features?: { properties?: Record<string, unknown> }[]
        }
        for (const f of json.features ?? []) {
          const p = f.properties ?? {}
          const eid = String(p.eid ?? p.EID ?? "").trim()
          const actTypeRaw = String(
            p.act_type ?? p.VRSTA_AKTA ?? ""
          ).toUpperCase()
          const actType =
            actTypeRaw === "DPN" ? "DPN" : actTypeRaw === "OPPN" ? "OPPN" : null
          const actCode = String(p.act_code ?? p.ID_AKTA ?? "").trim()
          const actTitle = String(p.act_title ?? p.IME_AKTA ?? "").trim()
          if (!eid || !actType || !actCode || !actTitle) continue

          records.push({
            eid,
            actType,
            actCode,
            actTitle,
            status: String(p.status ?? p.STATUS ?? "veljaven").trim(),
            municipalityCode:
              typeof p.municipality_code === "string"
                ? p.municipality_code
                : null,
            intersectSharePct:
              typeof p.intersect_share_pct === "number"
                ? p.intersect_share_pct
                : null,
            uradniListRef:
              typeof p.uradni_list_ref === "string" ? p.uradni_list_ref : null,
          })
        }
      }
    } catch (err) {
      offlineFallback = true
      opts.logger?.warn("MNVP eProstor OPPN/DPN feed unavailable; skipping", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  let processed = 0
  for (const r of records) {
    if (!r.eid || !r.actCode || !r.actTitle) continue
    await opts.geoSql(
      `INSERT INTO cadastre.parcel_spatial_acts (
         eid, act_type, act_code, act_title, status,
         municipality_code, intersect_share_pct, uradni_list_ref, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (eid, act_type, act_code)
       DO UPDATE SET
         act_title = EXCLUDED.act_title,
         status = EXCLUDED.status,
         municipality_code = EXCLUDED.municipality_code,
         intersect_share_pct = EXCLUDED.intersect_share_pct,
         uradni_list_ref = EXCLUDED.uradni_list_ref,
         updated_at = now()`,
      [
        r.eid,
        r.actType,
        r.actCode,
        r.actTitle,
        r.status,
        r.municipalityCode ?? null,
        r.intersectSharePct !== null && r.intersectSharePct !== undefined
          ? round2(r.intersectSharePct)
          : null,
        r.uradniListRef ?? null,
      ]
    )
    processed += 1
  }

  opts.logger?.info("Completed MNVP eProstor OPPN/DPN ingest", {
    processed,
    offlineFallback,
  })

  return { processed, offlineFallback }
}
