-- Expand-only migration: Outbox aggregate reference index + brand_id normalization CHECK constraints

CREATE INDEX IF NOT EXISTS idx_domain_events_brand_agg_ref
  ON core.domain_events (brand_id, aggregate_type, aggregate_id);

UPDATE core.domain_events
SET brand_id = lower(btrim(brand_id))
WHERE brand_id <> lower(btrim(brand_id));

ALTER TABLE core.domain_events
  DROP CONSTRAINT IF EXISTS domain_events_brand_id_norm_chk;

ALTER TABLE core.domain_events
  ADD CONSTRAINT domain_events_brand_id_norm_chk
  CHECK (brand_id = lower(btrim(brand_id)));

DO $$
DECLARE
  tbl TEXT;
  cname TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'mod_telemetry.heartbeat_log',
    'mod_crm.accounts',
    'mod_crm.contacts',
    'mod_crm.contact_identities',
    'mod_crm.tags',
    'mod_crm.contact_tags',
    'mod_crm.activities',
    'mod_forms.form_submissions',
    'mod_commerce.orders'
  ]
  LOOP
    IF to_regclass(tbl) IS NOT NULL THEN
      EXECUTE format(
        'UPDATE %s SET brand_id = lower(btrim(brand_id)) WHERE brand_id <> lower(btrim(brand_id))',
        tbl
      );
      cname := replace(tbl, '.', '_') || '_brand_id_norm_chk';
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', tbl, cname);
      EXECUTE format(
        'ALTER TABLE %s ADD CONSTRAINT %I CHECK (brand_id = lower(btrim(brand_id)))',
        tbl,
        cname
      );
    END IF;
  END LOOP;
END $$;
