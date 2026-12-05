export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-commerce/202611051202_orders_idempotency",
  module: "mod-commerce" as const,
  description:
    "Create mod_commerce schema, orders ledger and idempotency store",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_commerce;

      CREATE TABLE IF NOT EXISTS mod_commerce.orders (
        id             text PRIMARY KEY,
        cart_version   integer NOT NULL,
        customer_id    text,
        breakdown      jsonb NOT NULL,
        breakdown_hash text NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS mod_commerce.idempotency (
        tenant_id       text NOT NULL,
        scope_hash      text NOT NULL,
        idempotency_key text NOT NULL,
        payload_hash    text NOT NULL,
        status          text NOT NULL CHECK (status IN ('creating', 'completed', 'failed')),
        response_body   text,
        order_id        text,
        created_at      timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, scope_hash, idempotency_key)
      );

      CREATE INDEX IF NOT EXISTS idempotency_created_idx
        ON mod_commerce.idempotency (created_at);
    `)
  },
}
