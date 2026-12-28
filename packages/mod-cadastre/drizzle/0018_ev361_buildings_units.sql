-- Migration 0018 (feat/STAR-112-ev361-buildings-mope-eiz-launch-polish):
-- EV 361 building & unit valuations (STAVBA, DEL_STAVBE, STA_PAR, DEL_STAVBE_ENOTA).
-- Strict ZKN 126 / ZVOP-2 compliance: zero personal/ownership columns.
-- ZMVN-1 guardrail: kept strictly separate from parcel/land EV 361 rows in
-- cadastre.parcel_valuation_ren — never naively summed into a total property value.
-- UNAPPLIED on live DB; idempotent and safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS cadastre.ev361_building_valuation (
  stavba_eid              text PRIMARY KEY,
  ko_id                   integer,
  building_number         integer,
  year_built              integer,
  roof_renovation_year    integer,
  facade_renovation_year  integer,
  floors                  integer,
  apartments_count        integer,
  area_m2                 numeric(12, 2),
  footprint_area_m2       numeric(12, 2),
  parcel_eids             text[] NOT NULL DEFAULT '{}'::text[],
  units_count             integer NOT NULL DEFAULT 0,
  generalized_value_eur   numeric(16, 2),
  model_breakdown         jsonb NOT NULL DEFAULT '[]'::jsonb,
  ref_date                date NOT NULL,
  datum_stanja            date,
  pipeline_run_id         uuid REFERENCES cadastre.pipeline_run(id),
  source_attribution      text NOT NULL DEFAULT 'GURS EV 361 (ZMVN-1)',
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ev361_building_ko_num
  ON cadastre.ev361_building_valuation (ko_id, building_number);
CREATE INDEX IF NOT EXISTS idx_ev361_building_parcel_eids
  ON cadastre.ev361_building_valuation USING GIN (parcel_eids);
CREATE INDEX IF NOT EXISTS idx_ev361_building_ref_date
  ON cadastre.ev361_building_valuation (ref_date DESC);

CREATE TABLE IF NOT EXISTS cadastre.ev361_unit_valuation (
  del_stavbe_eid                text PRIMARY KEY,
  stavba_eid                    text NOT NULL,
  ko_id                         integer,
  building_number               integer,
  part_number                   integer,
  apartment_number              integer,
  floor_no                      integer,
  area_m2                       numeric(12, 2),
  usable_area_m2                numeric(12, 2),
  has_elevator                  boolean,
  windows_renovation_year       integer,
  installations_renovation_year integer,
  model_code                    text,
  value_level                   text,
  generalized_value_eur         numeric(16, 2),
  model_breakdown               jsonb NOT NULL DEFAULT '[]'::jsonb,
  ref_date                      date NOT NULL,
  datum_stanja                  date,
  pipeline_run_id               uuid REFERENCES cadastre.pipeline_run(id),
  source_attribution            text NOT NULL DEFAULT 'GURS EV 361 (ZMVN-1)',
  updated_at                    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ev361_unit_stavba_eid
  ON cadastre.ev361_unit_valuation (stavba_eid);
CREATE INDEX IF NOT EXISTS idx_ev361_unit_ko_bldg_part
  ON cadastre.ev361_unit_valuation (ko_id, building_number, part_number);
CREATE INDEX IF NOT EXISTS idx_ev361_unit_ref_date
  ON cadastre.ev361_unit_valuation (ref_date DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      cadastre.ev361_building_valuation,
      cadastre.ev361_unit_valuation
    TO geopodatki_app;
  END IF;
END $$;

COMMIT;
