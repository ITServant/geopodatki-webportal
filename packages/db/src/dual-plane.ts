import { pgSchema } from "drizzle-orm/pg-core"

/**
 * Dual-plane PostgreSQL schema isolation contract:
 * - CMS Plane (Strapi v5): owns `public` schema under `strapi_rw`.
 * - App Plane (Drizzle ORM): owns `core`, `ops`, `commerce` under `app_rw`.
 *
 * Cross-schema foreign keys from `core`/`ops`/`commerce` into `public.*` are
 * strictly forbidden. Master records mirror via transactional outbox + immutable
 * business codes.
 */
export const CMS_SCHEMA = "public" as const
export const DRIZZLE_SCHEMA_FILTER = ["core", "ops", "commerce"] as const

export const coreSchema = pgSchema("core")
export const opsSchema = pgSchema("ops")
export const commerceSchema = pgSchema("commerce")

const CROSS_SCHEMA_PUBLIC_FK_RE = /\bREFERENCES\s+(?:"?public"?\.)/i

export function assertNoCrossSchemaForeignKeys(sqlDdl: string): void {
  if (CROSS_SCHEMA_PUBLIC_FK_RE.test(sqlDdl)) {
    throw new Error(
      "Dual-plane violation: operational schemas (core/ops/commerce) must never reference public.* via SQL FOREIGN KEY."
    )
  }
}
