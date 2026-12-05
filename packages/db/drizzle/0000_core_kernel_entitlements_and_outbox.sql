-- Expand-only migration: Core Kernel Entitlements, Entitlement History, and Transactional Domain Events Outbox

CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.brand_entitlements (
  brand_id TEXT PRIMARY KEY,
  entitlement_mode TEXT NOT NULL DEFAULT 'legacy_unmanaged'
    CHECK (entitlement_mode IN ('legacy_unmanaged', 'managed')),
  unprovisioned_since TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tier TEXT NOT NULL DEFAULT 'foundation',
  manifest_json JSONB,
  manifest_digest TEXT,
  kid TEXT,
  valid_until TIMESTAMPTZ,
  review_due_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.brand_entitlement_history (
  history_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id TEXT NOT NULL,
  entitlement_mode TEXT NOT NULL,
  tier TEXT NOT NULL,
  manifest_json JSONB,
  manifest_digest TEXT,
  kid TEXT,
  valid_until TIMESTAMPTZ,
  review_due_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  superseded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_brand_entitlement_history_brand_recorded
  ON core.brand_entitlement_history (brand_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS core.domain_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_domain_events_pending
  ON core.domain_events (brand_id, occurred_at ASC)
  WHERE dispatched_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_domain_events_retention_replay
  ON core.domain_events (brand_id, occurred_at DESC);

ALTER TABLE core.brand_entitlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS brand_isolation_policy ON core.brand_entitlements;
CREATE POLICY brand_isolation_policy ON core.brand_entitlements
  USING (brand_id = NULLIF(current_setting('app.brand_id', true), ''))
  WITH CHECK (brand_id = NULLIF(current_setting('app.brand_id', true), ''));

ALTER TABLE core.brand_entitlement_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS brand_isolation_policy ON core.brand_entitlement_history;
CREATE POLICY brand_isolation_policy ON core.brand_entitlement_history
  USING (brand_id = NULLIF(current_setting('app.brand_id', true), ''))
  WITH CHECK (brand_id = NULLIF(current_setting('app.brand_id', true), ''));

ALTER TABLE core.domain_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS brand_isolation_policy ON core.domain_events;
CREATE POLICY brand_isolation_policy ON core.domain_events
  USING (brand_id = NULLIF(current_setting('app.brand_id', true), ''))
  WITH CHECK (brand_id = NULLIF(current_setting('app.brand_id', true), ''));
