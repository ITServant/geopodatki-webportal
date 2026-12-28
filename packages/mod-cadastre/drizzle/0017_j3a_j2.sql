-- Migration 0017 (feat/STAR-103-j-alpha-3-j3a-blockers-j2-ev-emv):
-- J3A factual blocker layers (KN 155, KN 156, KN 124) and J2 mass valuation
-- (additive ALTER on cadastre.parcel_valuation_ren for EV 361 + EMV 128 zones).
-- Idempotent: safe to re-run.

BEGIN;

-- 1. J3A: KN 155 — Subdivision consent zones (Omejitve na parcelah)
CREATE TABLE IF NOT EXISTS cadastre.kn_subdivision_consent_zones (
  eid_omejit       text PRIMARY KEY,
  vrsta_id         integer,
  vir_omejit       integer,
  ob_id            bigint,
  st_akta          text,
  opis_url         text,
  veljavnost_od    date,
  veljavnost_do    date,
  datum_spre       date,
  datum_obja       date,
  datum_zkn        date,
  datum_sys        date,
  naslov_obc       text,
  geom             geometry(MultiPolygon, 3794) NOT NULL,
  datum_stanja     date,
  pipeline_run_id  uuid REFERENCES cadastre.pipeline_run(id)
);

CREATE INDEX IF NOT EXISTS idx_kn_subdivision_consent_zones_geom
  ON cadastre.kn_subdivision_consent_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_kn_subdivision_consent_zones_ob_vrsta
  ON cadastre.kn_subdivision_consent_zones (ob_id, vrsta_id);

-- 2. J3A: KN 156 — Special water & forest regimes (Posebni režimi)
CREATE TABLE IF NOT EXISTS cadastre.kn_regime_zones (
  posebni_re_id    bigint PRIMARY KEY,
  vodovarstv_id    bigint,
  gozdni_rez_id    bigint,
  varovalni_id     bigint,
  zaprti_goz_id    bigint,
  maska_oom        text NOT NULL,
  datum_sys        date,
  geom             geometry(MultiPolygon, 3794) NOT NULL,
  datum_stanja     date,
  pipeline_run_id  uuid REFERENCES cadastre.pipeline_run(id)
);

CREATE INDEX IF NOT EXISTS idx_kn_regime_zones_geom
  ON cadastre.kn_regime_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_kn_regime_zones_maska
  ON cadastre.kn_regime_zones (maska_oom);

-- 3. J3A: KN 124 — Land evaluation polygons (Bonitete zemljišč)
CREATE TABLE IF NOT EXISTS cadastre.kn_boniteta (
  eid_bonite       text PRIMARY KEY,
  boniteta         smallint NOT NULL,
  povrsina_m2      numeric(12, 2),
  tocke_klim       smallint,
  tocke_pose       smallint,
  tocke_reli       smallint,
  tocke_tla        smallint,
  datum_sys        date,
  geom             geometry(MultiPolygon, 3794) NOT NULL,
  datum_stanja     date,
  pipeline_run_id  uuid REFERENCES cadastre.pipeline_run(id)
);

CREATE INDEX IF NOT EXISTS idx_kn_boniteta_geom
  ON cadastre.kn_boniteta USING GIST (geom);

-- 4. J2: EV 361 — Additive extension of cadastre.parcel_valuation_ren
-- NOTE: Keeps existing PRIMARY KEY (eid) safe for current consumers during additive step.
ALTER TABLE cadastre.parcel_valuation_ren
  ADD COLUMN IF NOT EXISTS model_code       text,
  ADD COLUMN IF NOT EXISTS value_level      text,
  ADD COLUMN IF NOT EXISTS ref_date         date,
  ADD COLUMN IF NOT EXISTS datum_stanja     date,
  ADD COLUMN IF NOT EXISTS pipeline_run_id  uuid REFERENCES cadastre.pipeline_run(id),
  ADD COLUMN IF NOT EXISTS subject_type     text NOT NULL DEFAULT 'parcel'
    CHECK (subject_type IN ('parcel', 'building_part')),
  ADD COLUMN IF NOT EXISTS match_method     text
    CHECK (match_method IS NULL OR match_method IN ('eid', 'ko_parcel_no', 'none')),
  ADD COLUMN IF NOT EXISTS model_breakdown  jsonb;

CREATE INDEX IF NOT EXISTS idx_parcel_valuation_ren_ref_date
  ON cadastre.parcel_valuation_ren (ref_date DESC);

-- 5. J2: EMV 128 — Valuation zones (1. 1. 2025, 17 models, 8,128 polygons)
CREATE TABLE IF NOT EXISTS cadastre.emv_zones (
  model_code       text NOT NULL,
  zone_id          bigint NOT NULL,
  zone_name        text NOT NULL,
  value_level      integer NOT NULL,
  valid_from       date,
  ref_date         date NOT NULL,
  geom             geometry(MultiPolygon, 3794) NOT NULL,
  datum_stanja     date,
  pipeline_run_id  uuid REFERENCES cadastre.pipeline_run(id),
  PRIMARY KEY (model_code, zone_id, ref_date)
);

CREATE INDEX IF NOT EXISTS idx_emv_zones_geom
  ON cadastre.emv_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_emv_zones_model_ref
  ON cadastre.emv_zones (model_code, ref_date);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      cadastre.kn_subdivision_consent_zones,
      cadastre.kn_regime_zones,
      cadastre.kn_boniteta,
      cadastre.emv_zones
    TO geopodatki_app;
  END IF;
END $$;

COMMIT;
