export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-geo/202611051203_geo_zones",
  module: "mod-geo" as const,
  description: "Create mod_geo schema and delivery_zones boundary cache",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_geo;

      CREATE TABLE IF NOT EXISTS mod_geo.delivery_zones (
        id               text PRIMARY KEY,
        name             text NOT NULL,
        polygon_geojson  jsonb NOT NULL,
        min_order_cents  integer NOT NULL DEFAULT 0,
        base_fee_cents   integer NOT NULL DEFAULT 0,
        is_active        boolean NOT NULL DEFAULT true,
        created_at       timestamptz NOT NULL DEFAULT now()
      );
    `)
  },
}
