-- Pre-launch API quota reduction & monthly API key usage tracking.
-- Idempotent. Supersedes historical 0021_feature_entitlement.sql api_req_per_month limits.
-- Does NOT store prices.

BEGIN;

-- 1. Update api_req_per_month quotas (Pro: 500, Pro+: 2000, Studio: 5000).
INSERT INTO ops.feature_entitlement (feature_key, tier, enabled, limit_int, metadata)
VALUES
  ('api_req_per_month', 'pro',      true, 500,  '{}'::jsonb),
  ('api_req_per_month', 'pro_plus', true, 2000, '{}'::jsonb),
  ('api_req_per_month', 'studio',   true, 5000, '{}'::jsonb)
ON CONFLICT (feature_key, tier) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      limit_int = EXCLUDED.limit_int,
      updated_at = now();

-- 2. Monthly API request usage counter per scope (Europe/Ljubljana YYYY-MM).
CREATE TABLE IF NOT EXISTS ops.api_key_usage_monthly (
  scope_key     text        NOT NULL,
  period_ym     char(7)     NOT NULL,
  requests_used integer     NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_key, period_ym)
);

-- 3. Runtime role grants (idempotent, matches 0018/0021 convention).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.api_key_usage_monthly TO geopodatki_app;
  END IF;
END $$;

COMMIT;
