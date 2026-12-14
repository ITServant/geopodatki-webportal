export interface GeoPoolLike {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

export type BundleSubjectType = "parcel" | "building" | "unit"

export interface SubjectBundlePayload {
  found: boolean
  negative_cache_hit?: boolean
  advisory_lock_acquired?: boolean
  subject_key: string
  parcel?: {
    eid: string
    ko_id: number
    ko_name: string
    parcel_number: string
    municipality: string
    area_official_m2: number
    area_geom_m2: number
    boundary_status: string | null
    centroid_d96_x: number
    centroid_d96_y: number
    existing_fz: number | null
    elev_m: number | null
    slope_deg: number | null
  }
  nrp?: { nrp_code: string; nrp_label: string; share_pct: number }[]
  buildings?: {
    stavba_eid: string
    building_number?: number | null
    year_built: number | null
    footprint_area_m2: number | null
    parts_count: number
  }[]
  units?: {
    del_stavbe_eid: string
    stavba_eid: string
    part_number?: number | null
    usable_area_m2?: number | null
    floor_number?: number | null
  }[]
  utilities?: {
    kind: string
    nearest_distance_m: number | null
    operator: string | null
  }[]
  regimes?: {
    source: string
    kind: string
    name_sl: string
    severity: string
    legal_ref: string | null
  }[]
  comparables?: {
    ko_id: number
    property_type: string
    median_eur_m2: number
    iqr_eur_m2: number | null
    sample_count: number
  }[]
  terrain?: null | {
    max_inscribed_rect_w_m: number | null
    max_inscribed_rect_h_m: number | null
    max_inscribed_rect_area_m2: number | null
    rect_fill_pct: number | null
    elongation: number | null
    orientation_deg: number | null
  }
  perks?: {
    eiz?: {
      eiz_id: string
      stavba_eid: string | null
      del_stavbe_eid: string | null
      energy_class: string
      heating_demand_kwh_m2a: number | null
      primary_energy_kwh_m2a: number | null
      valid_until: string | null
    }[]
    zces2?: {
      corridor_id: string
      road_category: string
      road_code: string | null
      road_name: string | null
      operator: string
      corridor_width_m: number
      overlaps_parcel: boolean
      distance_m: number
    }[]
    pvgis?: null | {
      coord_key: string
      annual_kwh_per_kwp: number
      optimal_slope_deg: number | null
      optimal_azimuth_deg: number | null
      horizon_used: boolean
    }
    arso_noise?: null | {
      in_coverage: boolean
      contours: {
        noise_source: string
        indicator: string
        db_low: number
        db_high: number | null
      }[]
    }
  }
  dataset_freshness?: {
    dataset_key: string
    source: string
    as_of: string
    cadence_days: number
    row_count: number
  }[]
}

// In-process single-flight deduplication keyed on subject_key
const inFlightBundleLookups = new Map<
  string,
  Promise<SubjectBundlePayload | null>
>()

// In-process 1h negative cache mirror
const negativeLookupCache = new Map<string, number>()
const NEGATIVE_CACHE_TTL_MS = 60 * 60 * 1000

export function isNegativeCachedInMemory(subjectKey: string): boolean {
  const expiresAt = negativeLookupCache.get(subjectKey)
  if (!expiresAt) return false
  if (expiresAt <= Date.now()) {
    negativeLookupCache.delete(subjectKey)

    return false
  }

  return true
}

export async function recordSubjectLookupMiss(
  pool: GeoPoolLike,
  subjectKey: string,
  reason = "not_found"
): Promise<void> {
  negativeLookupCache.set(subjectKey, Date.now() + NEGATIVE_CACHE_TTL_MS)
  try {
    await pool.query(
      `INSERT INTO cadastre.subject_lookup_miss (subject_key, reason, created_at, expires_at)
       VALUES ($1, $2, now(), now() + interval '1 hour')
       ON CONFLICT (subject_key) DO UPDATE SET
         reason = EXCLUDED.reason,
         created_at = now(),
         expires_at = now() + interval '1 hour'`,
      [subjectKey, reason]
    )
  } catch {
    // Best-effort if table not yet migrated
  }
}

/**
 * Phase 1: Resolve subject + parent EID from canonical route key or ko+parcelNumber.
 */
export async function resolveSubjectKeyPhase1(
  pool: GeoPoolLike,
  input:
    | { type: "parcel"; koId: number; parcelNumber: string }
    | { type: "parcel_eid"; eid: string }
    | { type: "building"; eid: string }
    | { type: "unit"; eid: string }
): Promise<
  | { kind: "redirect"; newKoId: number; newParcelNumber: string }
  | {
      kind: "resolved"
      subjectType: BundleSubjectType
      subjectEid: string
      subjectKey: string
    }
  | { kind: "miss"; subjectKey: string }
> {
  if (input.type === "parcel") {
    const missKey = `ko:${String(input.koId)}:${input.parcelNumber}`
    if (isNegativeCachedInMemory(missKey)) {
      return { kind: "miss", subjectKey: missKey }
    }

    const redirectRes = await pool.query<{
      new_ko_id: number
      new_parcel_number: string
    }>(
      `SELECT new_ko_id, new_parcel_number
       FROM cadastre_meta.parcel_redirect
       WHERE old_ko_id = $1 AND old_parcel_number = $2
       ORDER BY valid_from DESC
       LIMIT 1`,
      [input.koId, input.parcelNumber]
    )
    const redirectRow = redirectRes.rows[0]
    if (redirectRow) {
      return {
        kind: "redirect",
        newKoId: redirectRow.new_ko_id,
        newParcelNumber: redirectRow.new_parcel_number,
      }
    }

    const eidRes = await pool.query<{ eid: string }>(
      `SELECT eid FROM cadastre.parcel_public_view
       WHERE ko_id = $1 AND parcel_number = $2
       LIMIT 1`,
      [input.koId, input.parcelNumber]
    )
    const eid = eidRes.rows[0]?.eid
    if (!eid) {
      return { kind: "miss", subjectKey: missKey }
    }

    return {
      kind: "resolved",
      subjectType: "parcel",
      subjectEid: eid,
      subjectKey: `parcel:${eid}`,
    }
  }

  const subjectType: BundleSubjectType =
    input.type === "parcel_eid" ? "parcel" : input.type
  const subjectKey = `${subjectType}:${input.eid}`

  return {
    kind: "resolved",
    subjectType,
    subjectEid: input.eid,
    subjectKey,
  }
}

/**
 * Phase 2: Single-roundtrip PostGIS JSONB bundle query with single-flight deduplication.
 */
export async function fetchSubjectBundleSingleQuery(
  pool: GeoPoolLike,
  subjectType: BundleSubjectType,
  subjectEid: string
): Promise<SubjectBundlePayload | null> {
  const subjectKey = `${subjectType}:${subjectEid}`
  if (isNegativeCachedInMemory(subjectKey)) {
    return {
      found: false,
      negative_cache_hit: true,
      subject_key: subjectKey,
    }
  }

  const existingFlight = inFlightBundleLookups.get(subjectKey)
  if (existingFlight) {
    return existingFlight
  }

  const promise = (async (): Promise<SubjectBundlePayload | null> => {
    try {
      const res = await pool.query<{ bundle: SubjectBundlePayload }>(
        `SELECT cadastre.fn_subject_bundle($1, $2) AS bundle`,
        [subjectType, subjectEid]
      )
      const bundle = res.rows[0]?.bundle ?? null
      if (bundle && !bundle.found) {
        negativeLookupCache.set(subjectKey, Date.now() + NEGATIVE_CACHE_TTL_MS)
      }

      return bundle
    } catch {
      return null
    } finally {
      inFlightBundleLookups.delete(subjectKey)
    }
  })()

  inFlightBundleLookups.set(subjectKey, promise)

  return promise
}
