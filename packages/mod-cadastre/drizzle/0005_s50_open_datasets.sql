-- S50 High-ROI Open Datasets: GURS Vrednotenje REN, Direct Public Road Frontage, NAP GTFS Transit & MNVP OPPN/DPN

-- 1. GURS Vrednotenje REN (množično vrednotenje nepremičnin, CC BY 4.0)
CREATE TABLE IF NOT EXISTS cadastre.parcel_valuation_ren (
  eid text PRIMARY KEY,
  ko_id integer,
  parcel_no text,
  valuation_zone text,
  generalized_value_eur numeric(14, 2),
  value_eur_m2 numeric(10, 2),
  reference_year integer,
  source_attribution text NOT NULL DEFAULT 'GURS REN (CC BY 4.0)',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS parcel_valuation_ren_ko_parcel_idx
  ON cadastre.parcel_valuation_ren (ko_id, parcel_no);

-- 2. GURS RPE / BC_CESTE Direct Public Road Frontage & Category
CREATE TABLE IF NOT EXISTS cadastre.parcel_road_access (
  eid text PRIMARY KEY,
  direct_public_road_frontage_m numeric(10, 2),
  road_category text NOT NULL CHECK (
    road_category IN (
      'drzavna_cesta',
      'obcinska_cesta',
      'nekategorizirana',
      'brez_neposrednega_stika'
    )
  ),
  road_name text,
  nearest_public_road_m numeric(10, 2),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Extend cadastre.parcel_accessibility with NAP GTFS Transit metrics
ALTER TABLE cadastre.parcel_accessibility
  ADD COLUMN IF NOT EXISTS nearest_transit_stop_name text,
  ADD COLUMN IF NOT EXISTS transit_mode text CHECK (
    transit_mode IS NULL OR transit_mode IN ('bus', 'rail', 'bus_rail')
  ),
  ADD COLUMN IF NOT EXISTS transit_walk_min numeric(6, 1),
  ADD COLUMN IF NOT EXISTS daily_departures integer;

-- 4. MNVP eProstor Spatial Acts (OPPN / DPN)
CREATE TABLE IF NOT EXISTS cadastre.parcel_spatial_acts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eid text NOT NULL,
  act_type text NOT NULL CHECK (act_type IN ('OPPN', 'DPN')),
  act_code text NOT NULL,
  act_title text NOT NULL,
  status text NOT NULL,
  municipality_code text,
  intersect_share_pct numeric(5, 2),
  uradni_list_ref text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (eid, act_type, act_code)
);

CREATE INDEX IF NOT EXISTS parcel_spatial_acts_eid_idx
  ON cadastre.parcel_spatial_acts (eid);
