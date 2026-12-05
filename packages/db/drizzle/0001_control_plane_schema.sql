-- Expand-only migration: Private Control Plane Registry, Heartbeat Snapshots & Advisory Radar

CREATE SCHEMA IF NOT EXISTS control_plane;

CREATE TABLE IF NOT EXISTS control_plane.tenants (
  brand_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  segment TEXT NOT NULL CHECK (segment IN ('smb', 'ngo', 'internal')),
  tier TEXT NOT NULL DEFAULT 'foundation',
  umami_website_id TEXT,
  telemetry_token_hash TEXT NOT NULL,
  previous_telemetry_token_hash TEXT,
  token_rotated_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE control_plane.tenants
  ADD COLUMN IF NOT EXISTS previous_telemetry_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS token_rotated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS control_plane.heartbeats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id TEXT NOT NULL REFERENCES control_plane.tenants(brand_id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  build_sha TEXT NOT NULL,
  entitlement_mode TEXT NOT NULL,
  manifest_digest TEXT,
  signature_valid BOOLEAN NOT NULL,
  crypto_expired BOOLEAN NOT NULL,
  review_overdue BOOLEAN NOT NULL,
  mounted_modules JSONB NOT NULL,
  effective_ui_modules JSONB NOT NULL,
  unrecognized_modules JSONB NOT NULL,
  metrics_json JSONB NOT NULL,
  health_json JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_control_plane_heartbeats_brand_received
  ON control_plane.heartbeats (brand_id, received_at DESC);

CREATE TABLE IF NOT EXISTS control_plane.advisory_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id TEXT NOT NULL REFERENCES control_plane.tenants(brand_id),
  rule_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'opportunity', 'urgent')),
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  recommended_module TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'snoozed', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_control_plane_open_alerts
  ON control_plane.advisory_alerts (brand_id, rule_code)
  WHERE status = 'open';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'control_plane_app') THEN
    CREATE ROLE control_plane_app NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA control_plane TO control_plane_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA control_plane TO control_plane_app;
