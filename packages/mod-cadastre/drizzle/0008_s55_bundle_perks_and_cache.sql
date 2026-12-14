-- Sprint S55: 4 Final Data Perks, Negative Cache, and Single-Roundtrip Subject Bundle (cadastre.fn_subject_bundle)

-- 1. MOPE EIz (Energetske izkaznice)
CREATE TABLE IF NOT EXISTS cadastre.mope_eiz (
  eiz_id                  text PRIMARY KEY,
  ko_id                   integer NOT NULL,
  stavba_num              integer NOT NULL,
  del_stavbe_num          integer,
  stavba_eid              text,
  del_stavbe_eid          text,
  energy_class            text NOT NULL,
  heating_demand_kwh_m2a  double precision,
  primary_energy_kwh_m2a  double precision,
  co2_kg_m2a              double precision,
  eiz_type                text,
  issued_at               date,
  valid_until             date,
  as_of                   date NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS mope_eiz_ko_stavba_del_idx
  ON cadastre.mope_eiz (ko_id, stavba_num, del_stavbe_num);
CREATE INDEX IF NOT EXISTS mope_eiz_stavba_eid_idx
  ON cadastre.mope_eiz (stavba_eid);
CREATE INDEX IF NOT EXISTS mope_eiz_del_stavbe_eid_idx
  ON cadastre.mope_eiz (del_stavbe_eid);

-- 2. DRSI / DARS ZCes-2 Road Protection Corridors
CREATE TABLE IF NOT EXISTS cadastre.zces2_road_corridors (
  corridor_id       text PRIMARY KEY,
  road_category     text NOT NULL,
  road_code         text,
  road_name         text,
  operator          text NOT NULL,
  corridor_width_m  integer NOT NULL,
  geom              geometry(MultiPolygon, 3794) NOT NULL,
  as_of             date NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS zces2_road_corridors_geom_gix
  ON cadastre.zces2_road_corridors USING GIST (geom);

-- 3. EU JRC PVGIS v5.3 Cached Horizon Solar Yield
CREATE TABLE IF NOT EXISTS cadastre.pvgis_solar_cache (
  coord_key            text PRIMARY KEY,
  lat                  double precision NOT NULL,
  lon                  double precision NOT NULL,
  annual_kwh_per_kwp   double precision NOT NULL,
  monthly_kwh_per_kwp  jsonb,
  optimal_slope_deg    double precision,
  optimal_azimuth_deg  double precision,
  horizon_used         boolean NOT NULL DEFAULT true,
  source_version       text NOT NULL DEFAULT 'PVGIS-5.3',
  fetched_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL DEFAULT (now() + interval '180 days')
);

-- 4. ARSO L_den / L_night Strategic Noise Maps & Explicit Coverage Boundary
CREATE TABLE IF NOT EXISTS cadastre.arso_noise_contours (
  contour_id    text PRIMARY KEY,
  noise_source  text NOT NULL,
  indicator     text NOT NULL,
  db_low        integer NOT NULL,
  db_high       integer,
  geom          geometry(MultiPolygon, 3794) NOT NULL,
  as_of         date NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS arso_noise_contours_geom_gix
  ON cadastre.arso_noise_contours USING GIST (geom);

CREATE TABLE IF NOT EXISTS cadastre.arso_noise_coverage (
  coverage_id   text PRIMARY KEY,
  zone_name     text NOT NULL,
  geom          geometry(MultiPolygon, 3794) NOT NULL
);

CREATE INDEX IF NOT EXISTS arso_noise_coverage_geom_gix
  ON cadastre.arso_noise_coverage USING GIST (geom);

-- 5. Negative Cache (1h TTL) for Subject Lookup Misses
CREATE TABLE IF NOT EXISTS cadastre.subject_lookup_miss (
  subject_key   text PRIMARY KEY,
  reason        text NOT NULL DEFAULT 'not_found',
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL DEFAULT (now() + interval '1 hour')
);

CREATE INDEX IF NOT EXISTS subject_lookup_miss_expires_idx
  ON cadastre.subject_lookup_miss (expires_at);

-- 6. Single-Roundtrip PostGIS JSONB Subject Bundle
CREATE OR REPLACE FUNCTION cadastre.fn_subject_bundle(
  p_subject_type text,
  p_subject_eid text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_subject_key text := p_subject_type || ':' || p_subject_eid;
  v_lock_ok boolean;
  v_miss_hit boolean := false;
  v_parcel_eid text;
  v_stavba_eid text;
  v_parcel jsonb;
  v_buildings jsonb;
  v_units jsonb;
  v_nrp jsonb;
  v_utilities jsonb;
  v_regimes jsonb;
  v_comparables jsonb;
  v_terrain jsonb;
  v_eiz jsonb;
  v_zces2 jsonb;
  v_pvgis jsonb;
  v_arso_noise jsonb;
  v_freshness jsonb;
  v_parcel_geom geometry;
  v_ko_id integer;
  v_cx double precision;
  v_cy double precision;
BEGIN
  v_lock_ok := pg_try_advisory_xact_lock(hashtext('subject_bundle:' || v_subject_key));

  SELECT EXISTS (
    SELECT 1
    FROM cadastre.subject_lookup_miss m
    WHERE m.subject_key = v_subject_key
      AND m.expires_at > now()
  ) INTO v_miss_hit;

  IF v_miss_hit THEN
    RETURN jsonb_build_object(
      'found', false,
      'negative_cache_hit', true,
      'advisory_lock_acquired', v_lock_ok,
      'subject_key', v_subject_key
    );
  END IF;

  IF p_subject_type = 'parcel' THEN
    v_parcel_eid := p_subject_eid;
  ELSIF p_subject_type = 'building' THEN
    v_stavba_eid := p_subject_eid;
    SELECT b.parcel_eid INTO v_parcel_eid
    FROM cadastre.buildings b
    WHERE b.stavba_eid = p_subject_eid
    LIMIT 1;
  ELSIF p_subject_type = 'unit' THEN
    SELECT bp.stavba_eid, b.parcel_eid
    INTO v_stavba_eid, v_parcel_eid
    FROM cadastre.building_parts bp
    JOIN cadastre.buildings b ON b.stavba_eid = bp.stavba_eid
    WHERE bp.del_stavbe_eid = p_subject_eid
    LIMIT 1;
  END IF;

  IF v_parcel_eid IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'negative_cache_hit', false,
      'advisory_lock_acquired', v_lock_ok,
      'subject_key', v_subject_key
    );
  END IF;

  SELECT
    jsonb_build_object(
      'eid', p.eid,
      'ko_id', p.ko_id,
      'ko_name', p.ko_name,
      'parcel_number', p.parcel_number,
      'municipality', p.municipality,
      'area_official_m2', p.area_official_m2,
      'area_geom_m2', p.area_geom_m2,
      'boundary_status', p.boundary_status,
      'centroid_d96_x', p.centroid_d96_x,
      'centroid_d96_y', p.centroid_d96_y,
      'existing_fz', p.existing_fz,
      'elev_m', p.elev_m,
      'slope_deg', p.slope_deg
    ),
    p.geom,
    p.ko_id,
    p.centroid_d96_x,
    p.centroid_d96_y
  INTO v_parcel, v_parcel_geom, v_ko_id, v_cx, v_cy
  FROM cadastre.parcel_public_view p
  WHERE p.eid = v_parcel_eid
  LIMIT 1;

  IF v_parcel IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'negative_cache_hit', false,
      'advisory_lock_acquired', v_lock_ok,
      'subject_key', v_subject_key
    );
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'nrp_code', z.nrp_code,
    'nrp_label', z.nrp_label,
    'share_pct', z.share_pct
  ) ORDER BY z.share_pct DESC), '[]'::jsonb)
  INTO v_nrp
  FROM cadastre.zoning_nrp z
  WHERE z.parcel_eid = v_parcel_eid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'stavba_eid', b.stavba_eid,
    'building_number', b.building_number,
    'year_built', b.year_built,
    'footprint_area_m2', b.footprint_area_m2,
    'parts_count', COALESCE((SELECT COUNT(*)::int FROM cadastre.building_parts bp WHERE bp.stavba_eid = b.stavba_eid), 0)
  )), '[]'::jsonb)
  INTO v_buildings
  FROM cadastre.buildings b
  WHERE b.parcel_eid = v_parcel_eid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'del_stavbe_eid', bp.del_stavbe_eid,
    'stavba_eid', bp.stavba_eid,
    'part_number', bp.part_number,
    'usable_area_m2', bp.usable_area_m2,
    'floor_number', bp.floor_number
  )), '[]'::jsonb)
  INTO v_units
  FROM cadastre.building_parts bp
  JOIN cadastre.buildings b ON b.stavba_eid = bp.stavba_eid
  WHERE b.parcel_eid = v_parcel_eid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'kind', u.kind,
    'nearest_distance_m', u.nearest_distance_m,
    'operator', u.operator
  ) ORDER BY u.nearest_distance_m ASC NULLS LAST), '[]'::jsonb)
  INTO v_utilities
  FROM cadastre.parcel_utility_proximity u
  WHERE u.parcel_eid = v_parcel_eid
    AND u.opuscenost = false;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'source', r.source,
    'kind', r.kind,
    'name_sl', r.name_sl,
    'severity', r.severity,
    'legal_ref', r.legal_ref
  )), '[]'::jsonb)
  INTO v_regimes
  FROM cadastre.protection_regimes r
  WHERE v_parcel_geom IS NOT NULL AND ST_Intersects(r.geom, v_parcel_geom);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ko_id', e.ko_id,
    'property_type', e.property_type,
    'median_eur_m2', e.median_eur_m2,
    'iqr_eur_m2', e.iqr_eur_m2,
    'sample_count', e.sample_count
  )), '[]'::jsonb)
  INTO v_comparables
  FROM cadastre.etn_market_medians e
  WHERE e.ko_id = v_ko_id;

  SELECT to_jsonb(g.*)
  INTO v_terrain
  FROM cadastre.parcel_geometry g
  WHERE g.parcel_eid = v_parcel_eid
  LIMIT 1;

  -- S55 Perk 1: MOPE EIz
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'eiz_id', e.eiz_id,
    'stavba_eid', e.stavba_eid,
    'del_stavbe_eid', e.del_stavbe_eid,
    'energy_class', e.energy_class,
    'heating_demand_kwh_m2a', e.heating_demand_kwh_m2a,
    'primary_energy_kwh_m2a', e.primary_energy_kwh_m2a,
    'valid_until', e.valid_until
  )), '[]'::jsonb)
  INTO v_eiz
  FROM cadastre.mope_eiz e
  WHERE e.ko_id = v_ko_id
    AND (
      e.stavba_eid IN (SELECT b.stavba_eid FROM cadastre.buildings b WHERE b.parcel_eid = v_parcel_eid)
      OR (v_stavba_eid IS NOT NULL AND e.stavba_eid = v_stavba_eid)
      OR (p_subject_type = 'unit' AND e.del_stavbe_eid = p_subject_eid)
    );

  -- S55 Perk 2: DRSI / DARS ZCes-2 Road Protection Corridors
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'corridor_id', rc.corridor_id,
    'road_category', rc.road_category,
    'road_code', rc.road_code,
    'road_name', rc.road_name,
    'operator', rc.operator,
    'corridor_width_m', rc.corridor_width_m,
    'overlaps_parcel', ST_Intersects(rc.geom, v_parcel_geom),
    'distance_m', ROUND(ST_Distance(rc.geom, v_parcel_geom)::numeric, 2)
  ) ORDER BY ST_Distance(rc.geom, v_parcel_geom) ASC), '[]'::jsonb)
  INTO v_zces2
  FROM cadastre.zces2_road_corridors rc
  WHERE v_parcel_geom IS NOT NULL
    AND ST_DWithin(rc.geom, v_parcel_geom, 100);

  -- S55 Perk 3: PVGIS cached solar yield
  SELECT to_jsonb(pv.*)
  INTO v_pvgis
  FROM cadastre.pvgis_solar_cache pv
  WHERE pv.expires_at > now()
  ORDER BY ((pv.lat - v_cy) * (pv.lat - v_cy) + (pv.lon - v_cx) * (pv.lon - v_cx)) ASC
  LIMIT 1;

  -- S55 Perk 4: ARSO L_den / L_night Strategic Noise Maps with explicit coverage check
  SELECT jsonb_build_object(
    'in_coverage', EXISTS (
      SELECT 1 FROM cadastre.arso_noise_coverage cov
      WHERE v_parcel_geom IS NOT NULL AND ST_Intersects(cov.geom, v_parcel_geom)
    ),
    'contours', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'noise_source', nc.noise_source,
        'indicator', nc.indicator,
        'db_low', nc.db_low,
        'db_high', nc.db_high
      ) ORDER BY nc.db_low DESC)
      FROM cadastre.arso_noise_contours nc
      WHERE v_parcel_geom IS NOT NULL AND ST_Intersects(nc.geom, v_parcel_geom)
    ), '[]'::jsonb)
  )
  INTO v_arso_noise;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'dataset_key', ds.dataset_key,
    'source', ds.source,
    'as_of', ds.as_of,
    'cadence_days', ds.cadence_days,
    'row_count', ds.row_count
  )), '[]'::jsonb)
  INTO v_freshness
  FROM cadastre.dataset_snapshot ds;

  RETURN jsonb_build_object(
    'found', true,
    'negative_cache_hit', false,
    'advisory_lock_acquired', v_lock_ok,
    'subject_key', v_subject_key,
    'parcel', v_parcel,
    'nrp', v_nrp,
    'buildings', v_buildings,
    'units', v_units,
    'utilities', v_utilities,
    'regimes', v_regimes,
    'comparables', v_comparables,
    'terrain', v_terrain,
    'perks', jsonb_build_object(
      'eiz', v_eiz,
      'zces2', v_zces2,
      'pvgis', v_pvgis,
      'arso_noise', v_arso_noise
    ),
    'dataset_freshness', v_freshness
  );
END;
$$;
