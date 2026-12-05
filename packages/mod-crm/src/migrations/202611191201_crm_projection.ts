export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-crm/202611191201_crm_projection",
  module: "mod-crm" as const,
  description:
    "Create mod_crm schema, first-party CRM projection tables, idempotency indexes, and brand RLS policies",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_crm;

      CREATE TABLE IF NOT EXISTS mod_crm.accounts (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id           text NOT NULL,
        account_type       text NOT NULL DEFAULT 'b2b'
          CHECK (account_type IN ('b2b', 'ngo_sponsor', 'public_entity')),
        legal_name         text NOT NULL,
        vat_id             text,
        vies_verified_at   timestamptz,
        vasco_partner_code text,
        geo_zone_id        text,
        pricing_tier       text NOT NULL DEFAULT 'standard',
        created_at         timestamptz NOT NULL DEFAULT now(),
        updated_at         timestamptz NOT NULL DEFAULT now()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_accounts_brand_vat_unique
        ON mod_crm.accounts (brand_id, lower(vat_id))
        WHERE vat_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS mod_crm.contacts (
        id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id            text NOT NULL,
        account_id          uuid REFERENCES mod_crm.accounts(id) ON DELETE SET NULL,
        full_name           text,
        primary_email       text,
        primary_phone       text,
        lifecycle_stage     text NOT NULL DEFAULT 'lead',
        consent_audit_id    text,
        last_interaction_at timestamptz NOT NULL DEFAULT now(),
        created_at          timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS mod_crm.contact_identities (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id         text NOT NULL,
        contact_id       uuid NOT NULL REFERENCES mod_crm.contacts(id) ON DELETE CASCADE,
        kind             text NOT NULL CHECK (kind IN ('email', 'phone', 'vat_id', 'external_ref')),
        value_normalized text NOT NULL,
        source_module    text NOT NULL,
        created_at       timestamptz NOT NULL DEFAULT now()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_contact_identities_unique
        ON mod_crm.contact_identities (brand_id, kind, value_normalized);

      CREATE TABLE IF NOT EXISTS mod_crm.tags (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id   text NOT NULL,
        name       text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (brand_id, name)
      );

      CREATE TABLE IF NOT EXISTS mod_crm.contact_tags (
        brand_id   text NOT NULL,
        contact_id uuid NOT NULL REFERENCES mod_crm.contacts(id) ON DELETE CASCADE,
        tag_id     uuid NOT NULL REFERENCES mod_crm.tags(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (brand_id, contact_id, tag_id)
      );

      CREATE TABLE IF NOT EXISTS mod_crm.activities (
        id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id             text NOT NULL,
        contact_id           uuid REFERENCES mod_crm.contacts(id) ON DELETE SET NULL,
        account_id           uuid REFERENCES mod_crm.accounts(id) ON DELETE SET NULL,
        source_module        text NOT NULL,
        activity_type        text NOT NULL,
        external_ref_id      text NOT NULL,
        summary              text NOT NULL,
        monetary_value_cents integer,
        occurred_at          timestamptz NOT NULL DEFAULT now()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_activities_idempotency
        ON mod_crm.activities (brand_id, source_module, external_ref_id);

      CREATE INDEX IF NOT EXISTS idx_crm_activities_timeline
        ON mod_crm.activities (brand_id, occurred_at DESC);

      DO $$
      DECLARE
        tbl text;
        crm_tables text[] := ARRAY[
          'mod_crm.accounts',
          'mod_crm.contacts',
          'mod_crm.contact_identities',
          'mod_crm.tags',
          'mod_crm.contact_tags',
          'mod_crm.activities'
        ];
      BEGIN
        FOREACH tbl IN ARRAY crm_tables LOOP
          EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
          EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
          EXECUTE format('DROP POLICY IF EXISTS brand_isolation_policy ON %s', tbl);
          EXECUTE format(
            'CREATE POLICY brand_isolation_policy ON %s USING (brand_id = NULLIF(current_setting(''app.brand_id'', true), '''')) WITH CHECK (brand_id = NULLIF(current_setting(''app.brand_id'', true), ''''))',
            tbl
          );
        END LOOP;
      END $$;
    `)
  },
}
