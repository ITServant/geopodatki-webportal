-- S43–S48 Canonical ParcelReportV1 Pipeline, Adaptive Legalization Regime Engine & Wave A/B Derived Tables
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Extend parcel_utility_proximity with boundary-to-geometry fields
ALTER TABLE cadastre.parcel_utility_proximity
  ADD COLUMN IF NOT EXISTS shared_boundary_m numeric(10, 2),
  ADD COLUMN IF NOT EXISTS intersects boolean NOT NULL DEFAULT false;

ALTER TABLE cadastre_stg.parcel_utility_proximity
  ADD COLUMN IF NOT EXISTS shared_boundary_m numeric(10, 2),
  ADD COLUMN IF NOT EXISTS intersects boolean NOT NULL DEFAULT false;

-- Canonical Utility Profile Function (boundary-to-geometry ST_Distance, zero LIMIT 4 truncation)
CREATE OR REPLACE FUNCTION cadastre.fn_utility_profile(p_eid text)
RETURNS TABLE (
  kind text,
  nearest_distance_m numeric(10, 2),
  shared_boundary_m numeric(10, 2),
  intersects boolean,
  is_underground boolean,
  operator text,
  opuscenost boolean
)
LANGUAGE sql
STABLE
AS $$
  WITH all_kinds AS (
    SELECT unnest(ARRAY['road', 'water', 'wastewater', 'electricity', 'gas', 'telecom']::text[]) AS kind
  ),
  ranked AS (
    SELECT DISTINCT ON (u.kind)
      u.kind,
      ROUND(u.nearest_distance_m::numeric, 2) AS nearest_distance_m,
      ROUND(COALESCE(u.shared_boundary_m, 0)::numeric, 2) AS shared_boundary_m,
      COALESCE(u.intersects, u.nearest_distance_m = 0, false) AS intersects,
      u.is_underground,
      u.operator,
      u.opuscenost
    FROM cadastre.parcel_utility_proximity u
    WHERE u.parcel_eid = p_eid
      AND u.opuscenost = false
    ORDER BY u.kind, u.nearest_distance_m ASC NULLS LAST
  )
  SELECT
    k.kind,
    r.nearest_distance_m,
    r.shared_boundary_m,
    COALESCE(r.intersects, false) AS intersects,
    r.is_underground,
    r.operator,
    COALESCE(r.opuscenost, false) AS opuscenost
  FROM all_kinds k
  LEFT JOIN ranked r ON r.kind = k.kind
  ORDER BY array_position(ARRAY['road', 'water', 'wastewater', 'electricity', 'gas', 'telecom']::text[], k.kind);
$$;

-- 2. Adaptive Legalization Regime Engine (ADR-0010)
CREATE TABLE IF NOT EXISTS cadastre_meta.legalization_regime (
  id text PRIMARY KEY,
  act text NOT NULL,
  article text NOT NULL,
  title_sl text NOT NULL,
  effect text NOT NULL,
  applies_to text NOT NULL,
  cutoff_date date NOT NULL,
  filing_deadline_date date,
  effective_from date,
  repealed_at date,
  status text NOT NULL CHECK (status IN ('enacted', 'proposed', 'repealed')),
  conditions_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence_priority_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  legal_basis_url text,
  explanation_template_sl text NOT NULL,
  reviewed_by text,
  reviewed_at timestamptz
);

CREATE TABLE IF NOT EXISTS cadastre_meta.legalization_regime_history (
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regime_id text NOT NULL,
  act text NOT NULL,
  article text NOT NULL,
  title_sl text NOT NULL,
  effect text NOT NULL,
  applies_to text NOT NULL,
  cutoff_date date NOT NULL,
  filing_deadline_date date,
  effective_from date,
  repealed_at date,
  status text NOT NULL,
  conditions_json jsonb NOT NULL,
  evidence_priority_json jsonb NOT NULL,
  legal_basis_url text,
  explanation_template_sl text NOT NULL,
  reviewed_by text,
  reviewed_at timestamptz,
  operation text NOT NULL CHECK (operation IN ('INSERT', 'UPDATE')),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS legalization_regime_history_regime_idx
  ON cadastre_meta.legalization_regime_history (regime_id, recorded_at DESC);

CREATE OR REPLACE FUNCTION cadastre_meta.fn_record_legalization_regime_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO cadastre_meta.legalization_regime_history (
    regime_id, act, article, title_sl, effect, applies_to,
    cutoff_date, filing_deadline_date, effective_from, repealed_at, status,
    conditions_json, evidence_priority_json, legal_basis_url,
    explanation_template_sl, reviewed_by, reviewed_at, operation
  ) VALUES (
    NEW.id, NEW.act, NEW.article, NEW.title_sl, NEW.effect, NEW.applies_to,
    NEW.cutoff_date, NEW.filing_deadline_date, NEW.effective_from, NEW.repealed_at, NEW.status,
    NEW.conditions_json, NEW.evidence_priority_json, NEW.legal_basis_url,
    NEW.explanation_template_sl, NEW.reviewed_by, NEW.reviewed_at, TG_OP
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_legalization_regime_history ON cadastre_meta.legalization_regime;
CREATE TRIGGER trg_legalization_regime_history
  AFTER INSERT OR UPDATE ON cadastre_meta.legalization_regime
  FOR EACH ROW
  EXECUTE FUNCTION cadastre_meta.fn_record_legalization_regime_history();

CREATE TABLE IF NOT EXISTS cadastre_meta.legalization_verification_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rules_sha256 text NOT NULL,
  verified_by text,
  verified_at timestamptz,
  pisrs_checked_at timestamptz,
  pisrs_diff_summary text
);

CREATE INDEX IF NOT EXISTS legalization_verification_log_sha_idx
  ON cadastre_meta.legalization_verification_log (rules_sha256, verified_at DESC);

-- Seed GZ-1 (150. člen), GZ-1B, and Predlog GZ-1C (3. 12. 2026, status = 'proposed')
INSERT INTO cadastre_meta.legalization_regime (
  id, act, article, title_sl, effect, applies_to,
  cutoff_date, filing_deadline_date, effective_from, repealed_at, status,
  conditions_json, evidence_priority_json, legal_basis_url,
  explanation_template_sl, reviewed_by, reviewed_at
) VALUES
  (
    'gz1-art-150',
    'GZ-1',
    '150. člen',
    'Domneva izdanega gradbenega in uporabnega dovoljenja za objekte pred 1. 1. 2005 (GZ-1, 150. člen)',
    'Objekt daljšega obstoja s potrebnimi dokazili in komunalnimi pogoji',
    'Stavbe zgrajene pred 1. 1. 2005',
    '2005-01-01',
    NULL,
    '2022-06-01',
    NULL,
    'enacted',
    '{"requires_evidence": true, "requires_non_agricultural_or_permitted": true}'::jsonb,
    '["GURS_STAVBE_LETO", "DOF_ARHIV", "ZKP_HISTORICAL"]'::jsonb,
    'https://pisrs.si/pregledPredpisa?id=ZAKO8244',
    'Po 150. členu GZ-1 je za objekte daljšega obstoja pred 1. 1. 2005 mogoče uveljavljati dovoljenje za objekt daljšega obstoja ob predložitvi ustreznih dokazil.',
    NULL,
    NULL
  ),
  (
    'gz1b-2025',
    'GZ-1B',
    'GZ-1B (novela)',
    'Novela Gradbenega zakona (GZ-1B) — prilagoditev postopkov legalizacije',
    'Dopolnitev dokaznih in postopkovnih pravil za obstoječe objekte',
    'Obstoječe stavbe v skladu z GZ-1B',
    '2005-01-01',
    NULL,
    '2025-11-01',
    NULL,
    'enacted',
    '{"requires_evidence": true}'::jsonb,
    '["GURS_STAVBE_LETO", "DOF_ARHIV", "UPRAVNI_AKT"]'::jsonb,
    'https://pisrs.si/pregledPredpisa?id=ZAKO8244',
    'Novela GZ-1B dopolnjuje postopke ugotavljanja obstoja objektov in zahteva preverljiva dokazila v upravnem postopku.',
    NULL,
    NULL
  ),
  (
    'gz1c-predlog-2026-12-03',
    'GZ-1C',
    '146.a člen (Predlog GZ-1C, 3. 12. 2026)',
    'Predlog GZ-1C (3. 12. 2026) — predlagana ureditev za objekte pred 1. 1. 1995',
    'Predlagani postopek za starejše objekte (predlog zakona — še ni uveljavljen)',
    'Stavbe zgrajene pred 1. 1. 1995 (po predlogu GZ-1C)',
    '1995-01-01',
    NULL,
    NULL,
    NULL,
    'proposed',
    '{"requires_evidence": true, "proposed_legislation": true}'::jsonb,
    '["DOF_ARHIV", "GURS_STAVBE_LETO", "ZKP_HISTORICAL"]'::jsonb,
    'https://pisrs.si/pregledPredpisa?id=ZAKO8244',
    'Opozorilo: Predlog GZ-1C z dne 3. 12. 2026 je predlagana zakonodaja in še ni sprejet oziroma uveljavljen; predhodni 146. člen je bil razveljavljen z odločbo Ustavnega sodišča.',
    NULL,
    NULL
  )
ON CONFLICT (id) DO NOTHING;

-- 3. Wave A Derived Spatial Intelligence Cache (ADR-0011)
CREATE TABLE IF NOT EXISTS cadastre.parcel_derived_metrics (
  parcel_eid text NOT NULL,
  algo_version text NOT NULL,
  snapshot_id text NOT NULL,
  fz_headroom_m2 numeric(12, 2),
  max_btp_m2 numeric(12, 2),
  buildable_envelope_w_m numeric(8, 2),
  buildable_envelope_h_m numeric(8, 2),
  buildable_envelope_area_m2 numeric(12, 2),
  setback_applied_m numeric(5, 2),
  road_frontage_m numeric(10, 2),
  is_corner_parcel boolean,
  landlocked_risk boolean,
  shape_compactness numeric(6, 4),
  radon_zone text,
  data_completeness_pct smallint CHECK (data_completeness_pct BETWEEN 0 AND 100),
  neighborhood_150m_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  multi_parcel_building boolean NOT NULL DEFAULT false,
  linked_parcel_eids jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parcel_eid, algo_version, snapshot_id)
);

CREATE INDEX IF NOT EXISTS parcel_derived_metrics_computed_idx
  ON cadastre.parcel_derived_metrics (computed_at DESC);

-- 4. Canonical ParcelReportV1 Cache (ADR-0008)
CREATE TABLE IF NOT EXISTS cadastre.parcel_report_cache (
  parcel_eid text NOT NULL,
  algo_version text NOT NULL,
  snapshot_id text NOT NULL,
  legal_rules_sha256 text NOT NULL,
  report_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  PRIMARY KEY (parcel_eid, algo_version, snapshot_id, legal_rules_sha256)
);

CREATE INDEX IF NOT EXISTS parcel_report_cache_expires_idx
  ON cadastre.parcel_report_cache (expires_at);

-- 5. Wave B Open-Data Tables (S48 schema consolidated in S43 so S44–S47 need zero DDL)
CREATE TABLE IF NOT EXISTS cadastre.etn_market_medians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  municipality_code text NOT NULL,
  ko_id integer,
  property_type text NOT NULL,
  period_label text NOT NULL,
  sample_count integer NOT NULL DEFAULT 0,
  median_eur_m2 numeric(10, 2),
  p25_eur_m2 numeric(10, 2),
  p75_eur_m2 numeric(10, 2),
  source_license text NOT NULL DEFAULT 'CC BY 4.0',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipality_code, ko_id, property_type, period_label)
);

CREATE TABLE IF NOT EXISTS cadastre.parcel_accessibility (
  parcel_eid text PRIMARY KEY,
  walk_school_min numeric(6, 1),
  walk_kindergarten_min numeric(6, 1),
  drive_motorway_min numeric(6, 1),
  drive_health_center_min numeric(6, 1),
  router_engine text NOT NULL DEFAULT 'valhalla',
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cadastre.parcel_lidar_solar (
  parcel_eid text PRIMARY KEY,
  slope_gt_15_pct numeric(5, 2),
  slope_gt_25_pct numeric(5, 2),
  estimated_roof_pv_kwp numeric(8, 2),
  solar_irradiance_kwh_m2_yr numeric(8, 1),
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cadastre.parcel_telecom (
  parcel_eid text PRIMARY KEY,
  ftth_available boolean NOT NULL DEFAULT false,
  max_down_mbps integer,
  provider_count integer NOT NULL DEFAULT 0,
  akos_snapshot_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);
