-- Expand-only migration: Outbox dead-letter queue + brand_id normalization check on core.brand_entitlements

ALTER TABLE core.domain_events
  ADD COLUMN IF NOT EXISTS dead_lettered_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_domain_events_dead_letter
  ON core.domain_events (brand_id)
  WHERE dead_lettered_at IS NOT NULL;

UPDATE core.brand_entitlements
SET brand_id = lower(btrim(brand_id))
WHERE brand_id <> lower(btrim(brand_id));

ALTER TABLE core.brand_entitlements
  DROP CONSTRAINT IF EXISTS brand_entitlements_brand_id_norm_chk;

ALTER TABLE core.brand_entitlements
  ADD CONSTRAINT brand_entitlements_brand_id_norm_chk
  CHECK (brand_id = lower(btrim(brand_id)));
