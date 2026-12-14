-- S51.1 Single Consolidated PostGIS Migration (geopodatki_geo)
-- Creates/extends:
--   1. cadastre.nrp_class (seeded with Slovenian MNVP NRP codes)
--   2. cadastre.protection_regime + cadastre.fn_regimes(subject_key)
--   3. cadastre.report_cache (content-addressed artifact cache)
--   4. cadastre.etn_sales & cadastre.etn_rentals
--   5. cadastre.deli_stavb & cadastre.prostori
--   6. cadastre.parcel_terrain (extended for urban DMR precomputation)
--   7. cadastre.dataset_snapshot (INV-09 dataset provenance registry)
--   8. cadastre.opn_eup_zones geometry hash guard columns

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. cadastre.nrp_class — Data-Driven NRP Buildable Classification (ADR-02)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.nrp_class (
  code            text PRIMARY KEY,
  label_sl        text NOT NULL,
  group_code      text NOT NULL,
  is_buildable    boolean NOT NULL,
  is_agricultural boolean NOT NULL DEFAULT false,
  is_forest       boolean NOT NULL DEFAULT false,
  source_act      text NOT NULL,
  valid_from      date NOT NULL
);

INSERT INTO cadastre.nrp_class (
  code, label_sl, group_code, is_buildable, is_agricultural, is_forest, source_act, valid_from
) VALUES
  -- Podrobna NRP (5-mestne šifre MNVP)
  ('10110', 'Površine enodružinskih in večstanovanjskih stavb', 'SS', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave občinskega prostorskega načrta (Uradni list RS, št. 99/07 in nasl.)', '2007-10-31'),
  ('10120', 'Površine za počitniške hiše', 'SP', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10210', 'Površine podeželskega naselja', 'SK', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10310', 'Posebne površine za kmetijstvo z dopolnilno gradnjo', 'SB', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10410', 'Osrednja območja centralnih dejavnosti', 'CU', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10420', 'Druga območja centralnih dejavnosti', 'CD', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10510', 'Površine za oddih, rekreacijo in šport', 'ZS', false, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10520', 'Parkovne površine', 'ZP', false, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10530', 'Površine za vrtičkarstvo (varovani zgodovinski vrtovi)', 'ZV', false, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10540', 'Druge urejene zelene površine', 'ZD', false, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10550', 'Pokopališča', 'ZK', false, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10610', 'Gospodarske cone', 'IG', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10620', 'Površine za industrijo', 'IP', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10630', 'Površine z objekti za kmetijsko proizvodnjo', 'IK', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10710', 'Površine za turizem', 'BT', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  ('10810', 'Površine za športna središča', 'BC', true, false, false, 'Pravilnik o vsebini, obliki in načinu priprave OPN', '2007-10-31'),
  -- Osnovne / podrobne kratice MNVP
  ('SS',  'Stanovanjske površine', 'SS', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SSe', 'Splošne stanovanjske površine (enodružinske)', 'SS', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SSv', 'Večstanovanjske površine', 'SS', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SSs', 'Stanovanjske površine za posebne namene', 'SS', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SK',  'Površine podeželskega naselja', 'SK', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SKs', 'Površine podeželskega naselja — kmetije', 'SK', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SB',  'Površine za kmetije / dopolnilne dejavnosti', 'SB', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('SP',  'Površine počitniških hiš', 'SP', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('CU',  'Osrednja območja centralnih dejavnosti', 'CU', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('CD',  'Druga območja centralnih dejavnosti', 'CD', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('IG',  'Gospodarske cone', 'IG', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('IK',  'Površine z objekti za kmetijsko proizvodnjo', 'IK', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('IP',  'Površine za industrijo', 'IP', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('BT',  'Površine za turizem', 'BT', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('BC',  'Površine za športne centre', 'BC', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('BD',  'Površine drugih območij', 'BD', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('ZS',  'Površine za oddih, rekreacijo in šport', 'ZS', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('ZP',  'Parkovne površine', 'ZP', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('ZV',  'Površine za vrtičkarstvo', 'ZV', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('ZD',  'Druge urejene zelene površine', 'ZD', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('ZK',  'Pokopališča', 'ZK', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('PC',  'Površine cest', 'PC', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('PZ',  'Površine železnic', 'PZ', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('PO',  'Ostale prometne površine', 'PO', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('E',   'Območja energetske infrastrukture', 'E', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('O',   'Območja okoljske infrastrukture', 'O', false, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('A',   'Površine razpršene poselitve', 'A', true, false, false, 'ZUreP-3 / Pravilnik OPN', '2022-06-01'),
  ('K1',  'Najboljša kmetijska zemljišča', 'K1', false, true, false, 'ZKZ / Pravilnik OPN', '2022-06-01'),
  ('K2',  'Druga kmetijska zemljišča', 'K2', false, true, false, 'ZKZ / Pravilnik OPN', '2022-06-01'),
  ('G',   'Gozdna zemljišča', 'G', false, false, true, 'ZG / Pravilnik OPN', '2022-06-01'),
  ('V',   'Površinske vode', 'V', false, false, false, 'ZV-1 / Pravilnik OPN', '2022-06-01'),
  ('VC',  'Celinske vode', 'V', false, false, false, 'ZV-1 / Pravilnik OPN', '2022-06-01'),
  ('VM',  'Morje', 'V', false, false, false, 'ZV-1 / Pravilnik OPN', '2022-06-01'),
  ('VI',  'Območja vodne infrastrukture', 'V', false, false, false, 'ZV-1 / Pravilnik OPN', '2022-06-01'),
  ('LN',  'Območja mineralnih surovin', 'LN', false, false, false, 'ZRud-1 / Pravilnik OPN', '2022-06-01'),
  ('OO',  'Območja za potrebe obrambe', 'OO', false, false, false, 'ZObr / Pravilnik OPN', '2022-06-01'),
  ('OV',  'Območja za varstvo pred naravnimi nesrečami', 'OV', false, false, false, 'ZVNDN / Pravilnik OPN', '2022-06-01')
ON CONFLICT (code) DO UPDATE SET
  label_sl = EXCLUDED.label_sl,
  group_code = EXCLUDED.group_code,
  is_buildable = EXCLUDED.is_buildable,
  is_agricultural = EXCLUDED.is_agricultural,
  is_forest = EXCLUDED.is_forest,
  source_act = EXCLUDED.source_act,
  valid_from = EXCLUDED.valid_from;

-- ---------------------------------------------------------------------------
-- 2. cadastre.protection_regime + cadastre.fn_regimes(subject_key) (ADR-03)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.protection_regime (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text NOT NULL,
  source      text NOT NULL CHECK (source IN ('ZVKD', 'DRSV', 'ARSO', 'ZGS', 'MKGP')),
  kind        text NOT NULL,
  tier        text,
  esd_id      text,
  name_sl     text NOT NULL,
  legal_ref   text,
  severity    text NOT NULL CHECK (severity IN ('info', 'caution', 'blocking')),
  geom        geometry(MultiPolygon, 3794) NOT NULL,
  snapshot_id uuid,
  as_of       date NOT NULL DEFAULT CURRENT_DATE,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS protection_regime_geom_gix
  ON cadastre.protection_regime USING GIST (geom);
CREATE INDEX IF NOT EXISTS protection_regime_source_esd_idx
  ON cadastre.protection_regime (source, esd_id);

-- ---------------------------------------------------------------------------
-- 3. cadastre.report_cache — Content-Addressed Artifact Cache (ADR-05/08)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.report_cache (
  subject_key           text NOT NULL,
  data_fingerprint      text NOT NULL,
  archetype             text NOT NULL,
  classifier_version    text NOT NULL,
  parcel_bundle_hash    text NOT NULL DEFAULT '',
  report_schema_version text NOT NULL,
  section_set_hash      text NOT NULL,
  renderer_version      text NOT NULL,
  artifact_key          text NOT NULL,
  artifact_sha256       text NOT NULL,
  rendered_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_key, data_fingerprint)
);

CREATE INDEX IF NOT EXISTS report_cache_archetype_idx
  ON cadastre.report_cache (archetype, rendered_at DESC);

-- ---------------------------------------------------------------------------
-- 4. cadastre.etn_sales & cadastre.etn_rentals (EPSG:3794)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.etn_sales (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_tx_id         text NOT NULL UNIQUE,
  is_market              boolean NOT NULL DEFAULT true CHECK (is_market = true),
  is_single_unit         boolean NOT NULL DEFAULT true,
  is_non_related_party   boolean NOT NULL DEFAULT true,
  property_type          text NOT NULL,
  building_type          text,
  statistical_district   text,
  ko_id                  integer,
  year_built             integer,
  area_net_m2            numeric(10, 2),
  area_usable_m2         numeric(10, 2),
  price_eur              numeric(14, 2) NOT NULL,
  price_eur_m2           numeric(10, 2),
  has_bundled_ancillary  boolean NOT NULL DEFAULT false,
  ancillary_price_eur    numeric(12, 2),
  contract_date          date NOT NULL,
  geom                   geometry(Point, 3794) NOT NULL,
  snapshot_id            uuid,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS etn_sales_geom_gix
  ON cadastre.etn_sales USING GIST (geom);
CREATE INDEX IF NOT EXISTS etn_sales_filter_idx
  ON cadastre.etn_sales (property_type, contract_date DESC, ko_id);

CREATE TABLE IF NOT EXISTS cadastre.etn_rentals (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_tx_id         text NOT NULL UNIQUE,
  is_market              boolean NOT NULL DEFAULT true CHECK (is_market = true),
  is_single_unit         boolean NOT NULL DEFAULT true,
  is_non_related_party   boolean NOT NULL DEFAULT true,
  property_type          text NOT NULL,
  building_type          text,
  statistical_district   text,
  ko_id                  integer,
  year_built             integer,
  area_net_m2            numeric(10, 2),
  area_usable_m2         numeric(10, 2),
  rent_eur_month         numeric(12, 2) NOT NULL,
  rent_eur_m2_month      numeric(10, 2),
  has_bundled_ancillary  boolean NOT NULL DEFAULT false,
  contract_date          date NOT NULL,
  geom                   geometry(Point, 3794) NOT NULL,
  snapshot_id            uuid,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS etn_rentals_geom_gix
  ON cadastre.etn_rentals USING GIST (geom);
CREATE INDEX IF NOT EXISTS etn_rentals_filter_idx
  ON cadastre.etn_rentals (property_type, contract_date DESC, ko_id);

-- ---------------------------------------------------------------------------
-- 5. cadastre.deli_stavb & cadastre.prostori (ADR-04)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.deli_stavb (
  eid                          text PRIMARY KEY,
  ko_id                        integer NOT NULL,
  stavba_id                    integer NOT NULL,
  del_stavbe_id                integer NOT NULL,
  stavba_eid                   text,
  id_znak                      text,
  part_type                    text NOT NULL,
  floor                        integer,
  floor_label                  text,
  area_net_m2                  numeric(10, 2),
  area_usable_m2               numeric(10, 2),
  rooms_count                  integer,
  has_elevator                 boolean,
  year_built                   integer,
  renovation_roof_year         integer,
  renovation_facade_year       integer,
  renovation_windows_year      integer,
  renovation_installations_year integer,
  prostori_completeness        text NOT NULL DEFAULT 'none' CHECK (prostori_completeness IN ('complete', 'partial', 'none')),
  has_lumped_ancillary         boolean NOT NULL DEFAULT false,
  geom                         geometry(Geometry, 3794),
  snapshot_id                  uuid,
  updated_at                   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deli_stavb_ko_stavba_idx
  ON cadastre.deli_stavb (ko_id, stavba_id);
CREATE INDEX IF NOT EXISTS deli_stavb_stavba_eid_idx
  ON cadastre.deli_stavb (stavba_eid);
CREATE INDEX IF NOT EXISTS deli_stavb_geom_gix
  ON cadastre.deli_stavb USING GIST (geom);

CREATE TABLE IF NOT EXISTS cadastre.prostori (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  del_stavbe_eid  text NOT NULL REFERENCES cadastre.deli_stavb(eid) ON DELETE CASCADE,
  prostor_id      text NOT NULL,
  room_type       text NOT NULL,
  room_label_sl   text NOT NULL,
  area_m2         numeric(10, 2),
  is_ancillary    boolean NOT NULL DEFAULT false,
  floor_label     text,
  snapshot_id     uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (del_stavbe_eid, prostor_id)
);

CREATE INDEX IF NOT EXISTS prostori_del_stavbe_idx
  ON cadastre.prostori (del_stavbe_eid);

-- ---------------------------------------------------------------------------
-- 6. cadastre.parcel_terrain — Urban DMR Precomputation
-- ---------------------------------------------------------------------------
ALTER TABLE cadastre.parcel_terrain
  ADD COLUMN IF NOT EXISTS building_eid text,
  ADD COLUMN IF NOT EXISTS elevation_m double precision,
  ADD COLUMN IF NOT EXISTS aspect_deg double precision,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'GURS_DMR',
  ADD COLUMN IF NOT EXISTS snapshot_id uuid,
  ADD COLUMN IF NOT EXISTS as_of date,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS parcel_terrain_building_eid_idx
  ON cadastre.parcel_terrain (building_eid);

-- ---------------------------------------------------------------------------
-- 7. cadastre.dataset_snapshot — INV-09 Dataset Provenance Registry (ADR-08)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cadastre.dataset_snapshot (
  dataset_key   text PRIMARY KEY,
  source        text NOT NULL,
  as_of         date NOT NULL,
  cadence_days  integer NOT NULL,
  row_count     integer NOT NULL DEFAULT 0,
  snapshot_id   uuid NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 8. cadastre.opn_eup_zones — Monthly Polygon Geometry Hash Guard
-- ---------------------------------------------------------------------------
ALTER TABLE cadastre.opn_eup_zones
  ADD COLUMN IF NOT EXISTS geom_sha256 text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'verified' CHECK (status IN ('verified', 'needs_review')),
  ADD COLUMN IF NOT EXISTS last_hash_checked_at timestamptz;

-- ---------------------------------------------------------------------------
-- 9. cadastre.fn_regimes(subject_key) (created after deli_stavb exists)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION cadastre.fn_regimes(p_subject_key text)
RETURNS TABLE (
  id          uuid,
  source      text,
  kind        text,
  tier        text,
  esd_id      text,
  name_sl     text,
  legal_ref   text,
  severity    text,
  as_of       date
)
LANGUAGE sql
STABLE
AS $$
  WITH parsed AS (
    SELECT
      split_part(split_part(p_subject_key, '+', 1), ':', 1) AS subj_type,
      CASE
        WHEN position(':' in p_subject_key) > 0
          THEN split_part(split_part(p_subject_key, '+', 1), ':', 2)
        ELSE p_subject_key
      END AS subj_id
  ),
  subj_geom AS (
    SELECT p.geom
    FROM parsed
    JOIN cadastre.parcels p ON p.eid = parsed.subj_id
    WHERE parsed.subj_type IN ('parcel', p_subject_key)

    UNION ALL

    SELECT b.geom
    FROM parsed
    JOIN cadastre.buildings b ON b.stavba_eid = parsed.subj_id
    WHERE parsed.subj_type = 'building'

    UNION ALL

    SELECT b.geom
    FROM parsed
    JOIN cadastre.deli_stavb d ON d.eid = parsed.subj_id
    JOIN cadastre.buildings b ON b.stavba_eid = d.stavba_eid
    WHERE parsed.subj_type = 'unit'
  ),
  merged_geom AS (
    SELECT ST_UnaryUnion(ST_Collect(geom)) AS geom
    FROM subj_geom
    WHERE geom IS NOT NULL
  )
  SELECT
    r.id,
    r.source,
    r.kind,
    r.tier,
    r.esd_id,
    r.name_sl,
    r.legal_ref,
    r.severity,
    r.as_of
  FROM merged_geom sg
  JOIN cadastre.protection_regime r
    ON sg.geom IS NOT NULL AND ST_Intersects(r.geom, sg.geom)
  ORDER BY
    CASE r.severity
      WHEN 'blocking' THEN 1
      WHEN 'caution' THEN 2
      ELSE 3
    END,
    r.source,
    r.esd_id NULLS LAST,
    r.name_sl;
$$;
