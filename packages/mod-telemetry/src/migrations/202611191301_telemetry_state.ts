export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-telemetry/202611191301_telemetry_state",
  module: "mod-telemetry" as const,
  description:
    "Create mod_telemetry schema and brand-isolated heartbeat_log table",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_telemetry;

      CREATE TABLE IF NOT EXISTS mod_telemetry.heartbeat_log (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id        text NOT NULL,
        build_sha       text NOT NULL,
        entitlement_mode text NOT NULL,
        manifest_digest text,
        health          text NOT NULL,
        payload         jsonb NOT NULL,
        transmitted_at  timestamptz,
        last_error      text,
        created_at      timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS idx_telemetry_heartbeat_brand_created
        ON mod_telemetry.heartbeat_log (brand_id, created_at DESC);

      ALTER TABLE mod_telemetry.heartbeat_log ENABLE ROW LEVEL SECURITY;
      ALTER TABLE mod_telemetry.heartbeat_log FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS brand_isolation_policy ON mod_telemetry.heartbeat_log;
      CREATE POLICY brand_isolation_policy ON mod_telemetry.heartbeat_log
        USING (brand_id = NULLIF(current_setting('app.brand_id', true), ''))
        WITH CHECK (brand_id = NULLIF(current_setting('app.brand_id', true), ''));
    `)
  },
}
