export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-consent/202611051201_consent_audit",
  module: "mod-consent" as const,
  description:
    "Create mod_consent schema and immutable consent_audit ledger table",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_consent;

      CREATE TABLE IF NOT EXISTS mod_consent.consent_audit (
        id              uuid PRIMARY KEY,
        ip_hash         text NOT NULL,
        user_agent      text NOT NULL,
        consent_version text NOT NULL,
        purposes        jsonb NOT NULL,
        config_epoch    integer NOT NULL,
        withdrawn_at    timestamptz,
        created_at      timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS consent_audit_created_idx
        ON mod_consent.consent_audit (created_at);
    `)
  },
}
