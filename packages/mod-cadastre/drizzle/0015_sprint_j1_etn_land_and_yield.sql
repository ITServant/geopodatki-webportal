-- Sprint J1: Additive ETN land sales table, municipality/KO lookup, and yield/trend columns
-- Reuses existing cadastre.etn_sales, cadastre.etn_rentals, and cadastre.etn_market_medians.
-- Zero destructive changes. Safe to run idempotently against geopodatki_geo.

-- 1. Separate bucket for GURS ETN land deals (ZEMLJISCA CSV) so land €/m² never
--    pollutes apartment / house medians in cadastre.etn_sales.
CREATE TABLE IF NOT EXISTS cadastre.etn_land_sales (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_tx_id         text NOT NULL,
  parcel_number          text,
  land_use_code          smallint,
  land_use_category      text NOT NULL CHECK (
    land_use_category IN ('stavbno', 'kmetijsko', 'gozdno', 'drugo')
  ),
  is_market              boolean NOT NULL DEFAULT true CHECK (is_market = true),
  is_single_unit         boolean NOT NULL DEFAULT true,
  is_non_related_party   boolean NOT NULL DEFAULT true,
  statistical_district   text,
  ko_id                  integer,
  ko_name                text,
  area_m2                numeric(12, 2) NOT NULL,
  price_eur              numeric(14, 2) NOT NULL,
  price_eur_m2           numeric(10, 2) NOT NULL,
  contract_date          date NOT NULL,
  geom                   geometry(Point, 3794) NOT NULL,
  snapshot_id            uuid,
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (external_tx_id, parcel_number)
);

CREATE INDEX IF NOT EXISTS etn_land_sales_geom_gix
  ON cadastre.etn_land_sales USING GIST (geom);

CREATE INDEX IF NOT EXISTS etn_land_sales_filter_idx
  ON cadastre.etn_land_sales (land_use_category, contract_date DESC, ko_id);

CREATE INDEX IF NOT EXISTS etn_land_sales_muni_idx
  ON cadastre.etn_land_sales (lower(trim(statistical_district)), land_use_category, contract_date DESC);

-- 2. Lightweight KO -> Municipality reference table (eliminates reliance on
--    partial cadastre.parcel_public_view samples for rollups).
CREATE TABLE IF NOT EXISTS cadastre.municipality_ko_ref (
  ko_id              integer PRIMARY KEY,
  ko_name            text NOT NULL,
  municipality_code  text,
  municipality_name  text NOT NULL,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS municipality_ko_ref_muni_idx
  ON cadastre.municipality_ko_ref (lower(trim(municipality_name)));

-- 3. Extend existing cadastre.etn_market_medians with yield & lag metadata
--    (reuses existing median_eur_m2, p25_eur_m2, p75_eur_m2, sample_count).
ALTER TABLE cadastre.etn_market_medians
  ADD COLUMN IF NOT EXISTS rent_median_eur_m2_month numeric(10, 2),
  ADD COLUMN IF NOT EXISTS rent_sample_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gross_yield_pct numeric(6, 2),
  ADD COLUMN IF NOT EXISTS payback_years numeric(6, 1),
  ADD COLUMN IF NOT EXISTS unverified_lag_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS as_of date,
  ADD COLUMN IF NOT EXISTS source_attribution text NOT NULL DEFAULT 'GURS ETN (GURS — Splošni pogoji)';

COMMENT ON COLUMN cadastre.etn_market_medians.gross_yield_pct IS
  'Gross rental yield (%) = (rent_median_eur_m2_month * 12 / median_eur_m2) * 100. Populated only when BOTH sale and rent samples have n >= 5.';

COMMENT ON COLUMN cadastre.etn_market_medians.unverified_lag_count IS
  'Count of recent GURS ETN deals flagged TRZNOST_POSLA = 5 (V preverjanju) excluded from median calculations.';
