-- Geo Plane Schema Migration (`geopodatki_geo`)
-- EPSG:3794 (D96/TM), PostGIS, pg_trgm, unaccent, btree_gist

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE OR REPLACE FUNCTION public.sl_unaccent(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT lower(unaccent(coalesce(input, '')));
$$;

CREATE SCHEMA IF NOT EXISTS cadastre_meta;
CREATE SCHEMA IF NOT EXISTS cadastre;
CREATE SCHEMA IF NOT EXISTS cadastre_stg;

-- 1. Metadata & Governance Tables (`cadastre_meta`)
CREATE TABLE IF NOT EXISTS cadastre_meta.snapshot_registry (
  snapshot_id     text PRIMARY KEY,
  source          text NOT NULL,
  release_date    date NOT NULL,
  checksum_sha256 text NOT NULL,
  row_counts      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'staged'
                    CHECK (status IN ('staged', 'active', 'archived', 'failed')),
  activated_at    timestamptz
);

CREATE TABLE IF NOT EXISTS cadastre_meta.parcel_redirect (
  id                serial PRIMARY KEY,
  old_ko_id         integer NOT NULL,
  old_parcel_number text NOT NULL,
  new_ko_id         integer NOT NULL,
  new_parcel_number text NOT NULL,
  valid_from        date NOT NULL,
  change_type       text NOT NULL
);
CREATE INDEX IF NOT EXISTS parcel_redirect_old_idx
  ON cadastre_meta.parcel_redirect (old_ko_id, old_parcel_number);

CREATE TABLE IF NOT EXISTS cadastre_meta.parcel_change_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eid           text NOT NULL,
  ko_id         integer NOT NULL,
  parcel_number text NOT NULL,
  change_type   text NOT NULL,
  diff_summary  jsonb NOT NULL DEFAULT '{}'::jsonb,
  detected_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS parcel_change_log_ko_parcel_idx
  ON cadastre_meta.parcel_change_log (ko_id, parcel_number, detected_at DESC);

CREATE TABLE IF NOT EXISTS cadastre_meta.legalization_cutoff (
  id             text PRIMARY KEY,
  statute_ref    text NOT NULL,
  cutoff_date    date NOT NULL,
  filing_horizon date NOT NULL,
  status         text NOT NULL DEFAULT 'proposed'
                   CHECK (status IN ('proposed', 'enacted', 'superseded'))
);

INSERT INTO cadastre_meta.legalization_cutoff (id, statute_ref, cutoff_date, filing_horizon, status)
VALUES
  ('gz1c_existence_2005', 'GZ-1C (EPA 0256-X) Art. 146.a(1)', '2005-01-01', '2030-12-31', 'proposed'),
  ('gz1_permit_presumption_2006', 'GZ-1 Permit Presumption', '2006-01-01', '2030-12-31', 'enacted')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS cadastre_meta.opn_rule (
  rule_id          text PRIMARY KEY,
  municipality_id  text NOT NULL,
  eup_code         text,
  nrp_code         text NOT NULL,
  parameter        text NOT NULL,
  value            text NOT NULL,
  source_act       text NOT NULL,
  citation_text    text,
  citation_locator text,
  confidence       text NOT NULL DEFAULT 'unverified'
                     CHECK (confidence IN ('verbatim', 'derived', 'curated', 'unverified')),
  source_doc       text,
  source_url       text,
  uradni_list_ref  text,
  valid_from       date,
  valid_to         date,
  reviewed_by      text,
  reviewed_at      timestamptz
);
CREATE INDEX IF NOT EXISTS opn_rule_lookup_idx
  ON cadastre_meta.opn_rule (municipality_id, eup_code, nrp_code);

-- 2. Live (`cadastre`) & Staging (`cadastre_stg`) Spatial Tables (EPSG:3794)
CREATE TABLE IF NOT EXISTS cadastre.parcels (
  eid              text PRIMARY KEY,
  ko_id            integer NOT NULL,
  ko_name          text NOT NULL,
  parcel_number    text NOT NULL,
  municipality     text NOT NULL,
  area_official_m2 double precision NOT NULL,
  area_geom_m2     double precision NOT NULL,
  boundary_status  text CHECK (boundary_status IN ('UREJENA', 'NEUREJENA', 'DELNO_UREJENA', 'UNKNOWN')),
  centroid_d96_x   double precision NOT NULL,
  centroid_d96_y   double precision NOT NULL,
  geom             geometry(MultiPolygon, 3794) NOT NULL
);

CREATE TABLE IF NOT EXISTS cadastre.buildings (
  stavba_eid        text PRIMARY KEY,
  parcel_eid        text NOT NULL,
  ko_id             integer NOT NULL,
  building_number   integer,
  year_built        integer,
  footprint_area_m2 double precision,
  geom              geometry(MultiPolygon, 3794) NOT NULL
);

CREATE TABLE IF NOT EXISTS cadastre.building_parts (
  del_stavbe_eid    text PRIMARY KEY,
  stavba_eid        text NOT NULL,
  part_number       integer NOT NULL,
  use_code          text,
  net_floor_area_m2 double precision
);

CREATE TABLE IF NOT EXISTS cadastre.zoning_nrp (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_eid text NOT NULL,
  nrp_code   text NOT NULL,
  nrp_label  text NOT NULL,
  eup_code   text,
  share_pct  double precision NOT NULL,
  geom       geometry(MultiPolygon, 3794)
);

CREATE TABLE IF NOT EXISTS cadastre.restrictions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_eid  text NOT NULL,
  regime_type text NOT NULL,
  regime_code text NOT NULL,
  label       text NOT NULL,
  geom        geometry(MultiPolygon, 3794)
);

CREATE TABLE IF NOT EXISTS cadastre.address_search (
  hs_eid            text PRIMARY KEY,
  parcel_eid        text NOT NULL,
  ko_id             integer NOT NULL,
  parcel_number     text NOT NULL,
  municipality      text NOT NULL,
  settlement        text NOT NULL,
  street            text,
  house_number      text NOT NULL,
  postal_code       text,
  search_text       text NOT NULL,
  search_normalized text GENERATED ALWAYS AS (public.sl_unaccent(search_text)) STORED,
  centroid          geometry(Point, 3794) NOT NULL
);
CREATE INDEX IF NOT EXISTS address_search_trgm_idx
  ON cadastre.address_search USING gin (search_normalized gin_trgm_ops);

CREATE TABLE IF NOT EXISTS cadastre.parcel_geometry (
  parcel_eid                 text PRIMARY KEY,
  max_inscribed_rect_w_m     double precision,
  max_inscribed_rect_h_m     double precision,
  max_inscribed_rect_area_m2 double precision,
  rect_fill_pct              double precision,
  elongation                 double precision,
  orientation_deg            double precision,
  existing_fz                double precision,
  obstojec_fz_pct            double precision
);

CREATE TABLE IF NOT EXISTS cadastre.parcel_terrain (
  parcel_eid text PRIMARY KEY,
  elev_m     double precision,
  slope_deg  double precision,
  aspect     text
);

CREATE TABLE IF NOT EXISTS cadastre.parcel_utility_proximity (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_eid         text NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('road', 'water', 'wastewater', 'electricity', 'gas', 'telecom')),
  nearest_distance_m double precision,
  is_underground     boolean,
  operator           text,
  opuscenost         boolean NOT NULL DEFAULT false CHECK (opuscenost = false)
);

-- Mirror structure into cadastre_stg
CREATE TABLE IF NOT EXISTS cadastre_stg.parcels (LIKE cadastre.parcels INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.buildings (LIKE cadastre.buildings INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.building_parts (LIKE cadastre.building_parts INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.zoning_nrp (LIKE cadastre.zoning_nrp INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.restrictions (LIKE cadastre.restrictions INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.address_search (LIKE cadastre.address_search INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.parcel_geometry (LIKE cadastre.parcel_geometry INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.parcel_terrain (LIKE cadastre.parcel_terrain INCLUDING ALL);
CREATE TABLE IF NOT EXISTS cadastre_stg.parcel_utility_proximity (LIKE cadastre.parcel_utility_proximity INCLUDING ALL);

-- 3. PII-Free Public Projection
CREATE OR REPLACE VIEW cadastre.parcel_public_view AS
SELECT
  p.eid,
  p.ko_id,
  p.ko_name,
  p.parcel_number,
  p.municipality,
  p.area_official_m2,
  p.area_geom_m2,
  p.boundary_status,
  p.centroid_d96_x,
  p.centroid_d96_y,
  g.max_inscribed_rect_w_m,
  g.max_inscribed_rect_h_m,
  g.existing_fz,
  t.elev_m,
  t.slope_deg
FROM cadastre.parcels p
LEFT JOIN cadastre.parcel_geometry g ON g.parcel_eid = p.eid
LEFT JOIN cadastre.parcel_terrain t ON t.parcel_eid = p.eid;

-- 4. Atomic Snapshot Cutover Function (preserves parcel_public_view OIDs)
CREATE OR REPLACE FUNCTION cadastre_meta.activate_snapshot(p_snapshot_id text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_table text;
  v_tables constant text[] := ARRAY[
    'parcels',
    'buildings',
    'building_parts',
    'zoning_nrp',
    'restrictions',
    'address_search',
    'parcel_geometry',
    'parcel_terrain',
    'parcel_utility_proximity'
  ];
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM cadastre_meta.snapshot_registry
    WHERE snapshot_id = p_snapshot_id
      AND status = 'staged'
  ) THEN
    RAISE EXCEPTION 'Snapshot % is not in staged status', p_snapshot_id;
  END IF;

  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE cadastre.%I SET SCHEMA cadastre_stg', v_table);
    EXECUTE format('ALTER TABLE cadastre_stg.%I RENAME TO %I', v_table, v_table || '_prev');
    EXECUTE format('ALTER TABLE cadastre_stg.%I SET SCHEMA cadastre', v_table);
    EXECUTE format('CREATE TABLE cadastre_stg.%I (LIKE cadastre.%I INCLUDING ALL)', v_table, v_table);
    EXECUTE format('DROP TABLE cadastre_stg.%I', v_table || '_prev');
  END LOOP;

  UPDATE cadastre_meta.snapshot_registry
  SET status = 'archived'
  WHERE status = 'active';

  UPDATE cadastre_meta.snapshot_registry
  SET status = 'active',
      activated_at = now()
  WHERE snapshot_id = p_snapshot_id;
END;
$$;
