-- Migration 0021 (feat/j-alpha-1-entitlements-pricing):
-- Additive entitlements table (gates & limits only — ZERO monetary amounts)
-- and institutional/municipal annual license table (UJP B2G e-Račun / naročilnica).
-- Prices live EXCLUSIVELY in pricing.price_version.
-- tax_regime plugs into the existing ops.policy / tax_regime.switch command flow.
-- Idempotent: safe to re-run.

BEGIN;

-- 1. ops.feature_entitlement — gates and numeric limits per (feature_key, tier).
CREATE TABLE IF NOT EXISTS ops.feature_entitlement (
  feature_key text NOT NULL,
  tier text NOT NULL CHECK (
    tier IN ('free', 'one_off', 'pro', 'pro_plus', 'studio', 'institutional')
  ),
  enabled boolean NOT NULL DEFAULT false,
  limit_int integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feature_key, tier)
);

-- 2. ops.org_institutional_license — annual institutional/municipal license.
--    Uses existing tax_regime.switch policy (no duplicate VAT switch).
CREATE TABLE IF NOT EXISTS ops.org_institutional_license (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'active', 'expired', 'revoked')
  ),
  annual_period_start date NOT NULL,
  annual_period_end date NOT NULL,
  ujp_eracun_ref text,
  purchase_order_ref text,
  zjn3_threshold_cap_eur integer NOT NULL DEFAULT 10000 CHECK (
    zjn3_threshold_cap_eur > 0
  ),
  tax_regime text NOT NULL DEFAULT 'non_vat' CHECK (
    tax_regime IN ('non_vat', 'vat')
  ),
  seats_cap integer NOT NULL DEFAULT 10 CHECK (seats_cap > 0),
  monthly_reports_cap integer NOT NULL DEFAULT 500 CHECK (monthly_reports_cap > 0),
  monthly_api_req_cap integer NOT NULL DEFAULT 50000 CHECK (monthly_api_req_cap > 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (annual_period_end > annual_period_start)
);

CREATE INDEX IF NOT EXISTS idx_org_institutional_license_company_status
  ON ops.org_institutional_license (company_id, status);

-- 3. Canonical seed rows (gates & limits ONLY — zero prices).
--    Matches live Studio promise: 5 seats, 20.000 API req/month, 70 PDF reports/mo, 500 DXF/mo.
INSERT INTO ops.feature_entitlement (feature_key, tier, enabled, limit_int, metadata)
VALUES
  -- summary_web
  ('summary_web', 'free',          true, NULL, '{}'::jsonb),
  ('summary_web', 'one_off',       true, NULL, '{}'::jsonb),
  ('summary_web', 'pro',           true, NULL, '{}'::jsonb),
  ('summary_web', 'pro_plus',      true, NULL, '{}'::jsonb),
  ('summary_web', 'studio',        true, NULL, '{}'::jsonb),
  ('summary_web', 'institutional', true, NULL, '{}'::jsonb),

  -- j3a_blockers_preview (KN 155/156/124 facts; upcoming J-Alpha-3)
  ('j3a_blockers_preview', 'free',          true, NULL, '{"mode":"badge","release":"j_alpha_3"}'::jsonb),
  ('j3a_blockers_preview', 'one_off',       true, NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j3a_blockers_preview', 'pro',           true, NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j3a_blockers_preview', 'pro_plus',      true, NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j3a_blockers_preview', 'studio',        true, NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j3a_blockers_preview', 'institutional', true, NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),

  -- j2_ev_emv_register (EV 361 + EMV 128, ref 2025-01-01; upcoming J-Alpha-3)
  ('j2_ev_emv_register', 'free',          false, NULL, '{"release":"j_alpha_3"}'::jsonb),
  ('j2_ev_emv_register', 'one_off',       true,  NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j2_ev_emv_register', 'pro',           true,  NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j2_ev_emv_register', 'pro_plus',      true,  NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j2_ev_emv_register', 'studio',        true,  NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),
  ('j2_ev_emv_register', 'institutional', true,  NULL, '{"mode":"full","release":"j_alpha_3"}'::jsonb),

  -- pdf_v4_audited (payload SHA-256; monthly report quota)
  ('pdf_v4_audited', 'free',          false, 0,   '{}'::jsonb),
  ('pdf_v4_audited', 'one_off',       true,  1,   '{"scope":"per_order"}'::jsonb),
  ('pdf_v4_audited', 'pro',           true,  7,   '{"period":"monthly","rollover":false}'::jsonb),
  ('pdf_v4_audited', 'pro_plus',      true,  25,  '{"period":"monthly","rollover":false}'::jsonb),
  ('pdf_v4_audited', 'studio',        true,  70,  '{"period":"monthly","rollover":false}'::jsonb),
  ('pdf_v4_audited', 'institutional', true,  500, '{"period":"monthly","rollover":false,"org_cap":true}'::jsonb),

  -- dxf_gpkg_export
  ('dxf_gpkg_export', 'free',          false, 0,    '{}'::jsonb),
  ('dxf_gpkg_export', 'one_off',       true,  NULL, '{"scope":"bundle_only"}'::jsonb),
  ('dxf_gpkg_export', 'pro',           true,  60,   '{"period":"monthly","daily_cap":60}'::jsonb),
  ('dxf_gpkg_export', 'pro_plus',      true,  200,  '{"period":"monthly","daily_cap":200}'::jsonb),
  ('dxf_gpkg_export', 'studio',        true,  500,  '{"period":"monthly","daily_cap":500}'::jsonb),
  ('dxf_gpkg_export', 'institutional', true,  NULL, '{"org_cap":true}'::jsonb),

  -- deep_opn_articles
  ('deep_opn_articles', 'free',          false, NULL, '{}'::jsonb),
  ('deep_opn_articles', 'one_off',       true,  NULL, '{"scope":"bundle_deep_opn"}'::jsonb),
  ('deep_opn_articles', 'pro',           false, NULL, '{}'::jsonb),
  ('deep_opn_articles', 'pro_plus',      true,  NULL, '{}'::jsonb),
  ('deep_opn_articles', 'studio',        true,  NULL, '{}'::jsonb),
  ('deep_opn_articles', 'institutional', true,  NULL, '{}'::jsonb),

  -- seats
  ('seats', 'free',          true, 1,  '{}'::jsonb),
  ('seats', 'one_off',       true, 1,  '{}'::jsonb),
  ('seats', 'pro',           true, 1,  '{}'::jsonb),
  ('seats', 'pro_plus',      true, 3,  '{}'::jsonb),
  ('seats', 'studio',        true, 5,  '{}'::jsonb),
  ('seats', 'institutional', true, 10, '{"org_cap":true}'::jsonb),

  -- api_req_per_month
  ('api_req_per_month', 'free',          false, 0,     '{}'::jsonb),
  ('api_req_per_month', 'one_off',       false, 0,     '{}'::jsonb),
  ('api_req_per_month', 'pro',           true,  1000,  '{}'::jsonb),
  ('api_req_per_month', 'pro_plus',      true,  5000,  '{}'::jsonb),
  ('api_req_per_month', 'studio',        true,  20000, '{}'::jsonb),
  ('api_req_per_month', 'institutional', true,  50000, '{"org_cap":true}'::jsonb),

  -- branding_co_brand
  ('branding_co_brand', 'free',          false, NULL, '{}'::jsonb),
  ('branding_co_brand', 'one_off',       false, NULL, '{}'::jsonb),
  ('branding_co_brand', 'pro',           false, NULL, '{}'::jsonb),
  ('branding_co_brand', 'pro_plus',      true,  NULL, '{}'::jsonb),
  ('branding_co_brand', 'studio',        true,  NULL, '{}'::jsonb),
  ('branding_co_brand', 'institutional', true,  NULL, '{}'::jsonb),

  -- branding_white_label
  ('branding_white_label', 'free',          false, NULL, '{}'::jsonb),
  ('branding_white_label', 'one_off',       false, NULL, '{}'::jsonb),
  ('branding_white_label', 'pro',           false, NULL, '{}'::jsonb),
  ('branding_white_label', 'pro_plus',      false, NULL, '{}'::jsonb),
  ('branding_white_label', 'studio',        true,  NULL, '{}'::jsonb),
  ('branding_white_label', 'institutional', false, NULL, '{}'::jsonb),

  -- j4_zkgji_overlay (J-Beta, schematic only)
  ('j4_zkgji_overlay', 'free',          false, NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),
  ('j4_zkgji_overlay', 'one_off',       false, NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),
  ('j4_zkgji_overlay', 'pro',           true,  NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),
  ('j4_zkgji_overlay', 'pro_plus',      true,  NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),
  ('j4_zkgji_overlay', 'studio',        true,  NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),
  ('j4_zkgji_overlay', 'institutional', true,  NULL, '{"release":"j_beta","schematic_only":true}'::jsonb),

  -- j5_watchlist_alerts (J-Beta)
  ('j5_watchlist_alerts', 'free',          false, 0,    '{"release":"j_beta"}'::jsonb),
  ('j5_watchlist_alerts', 'one_off',       false, 0,    '{"release":"j_beta"}'::jsonb),
  ('j5_watchlist_alerts', 'pro',           true,  10,   '{"release":"j_beta"}'::jsonb),
  ('j5_watchlist_alerts', 'pro_plus',      true,  50,   '{"release":"j_beta"}'::jsonb),
  ('j5_watchlist_alerts', 'studio',        true,  250,  '{"release":"j_beta"}'::jsonb),
  ('j5_watchlist_alerts', 'institutional', true,  1000, '{"release":"j_beta"}'::jsonb),

  -- j5_static_key_export (J-Beta JSON/CSV)
  ('j5_static_key_export', 'free',          false, NULL, '{"release":"j_beta"}'::jsonb),
  ('j5_static_key_export', 'one_off',       false, NULL, '{"release":"j_beta"}'::jsonb),
  ('j5_static_key_export', 'pro',           false, NULL, '{"release":"j_beta"}'::jsonb),
  ('j5_static_key_export', 'pro_plus',      true,  NULL, '{"release":"j_beta","formats":["json","csv"]}'::jsonb),
  ('j5_static_key_export', 'studio',        true,  NULL, '{"release":"j_beta","formats":["json","csv"]}'::jsonb),
  ('j5_static_key_export', 'institutional', true,  NULL, '{"release":"j_beta","formats":["json","csv"]}'::jsonb),

  -- billing_channels
  ('billing_channels', 'free',          false, NULL, '{"channels":[]}'::jsonb),
  ('billing_channels', 'one_off',       true,  NULL, '{"channels":["stripe"]}'::jsonb),
  ('billing_channels', 'pro',           true,  NULL, '{"channels":["stripe","sepa"]}'::jsonb),
  ('billing_channels', 'pro_plus',      true,  NULL, '{"channels":["stripe","sepa"]}'::jsonb),
  ('billing_channels', 'studio',        true,  NULL, '{"channels":["stripe","sepa"]}'::jsonb),
  ('billing_channels', 'institutional', true,  NULL, '{"channels":["invoice","ujp_eracun","narocilnica"],"billing_cycle":"annual"}'::jsonb)
ON CONFLICT (feature_key, tier) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      limit_int = EXCLUDED.limit_int,
      metadata = EXCLUDED.metadata,
      updated_at = now();

-- 4. Runtime role grants (idempotent, matches 0018 convention).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.feature_entitlement TO geopodatki_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.org_institutional_license TO geopodatki_app;
  END IF;
END $$;

COMMIT;
