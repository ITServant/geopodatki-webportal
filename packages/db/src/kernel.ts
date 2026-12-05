export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  /** Connection already inside BEGIN (tx mode) with search_path locked to `<module schema>, pg_temp`. */
  sql: MigrationSql
  schema: string // e.g. "mod_commerce"
}

export type SupportedModule =
  | "core"
  | "mod-consent"
  | "mod-commerce"
  | "mod-geo"
  | "mod-forms"
  | "mod-crm"
  | "mod-telemetry"
  | "client"

export interface ModuleMigration {
  readonly id: `${string}/${number}_${string}` // "<module>/<YYYYMMDDHHMM>_<slug>"
  readonly module: SupportedModule
  readonly description: string
  /** "tx": one transaction incl. ledger row. "no_tx": ONLY for CREATE INDEX CONCURRENTLY; single statement; must be idempotent. */
  readonly mode: "tx" | "no_tx"
  /** `expand` (additive, N-1 compatible) or `contract` (destructive; requires explicit approval, see 3.3). */
  readonly phase: "expand" | "contract"
  up: (ctx: MigrationContext) => Promise<void>
}

export const defineMigration = <T extends ModuleMigration>(m: T): T => m

export const CORE_MIGRATION_LEDGER_DDL = `
CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.migration_ledger (
  id             text PRIMARY KEY,
  module         text        NOT NULL,
  module_version text        NOT NULL,
  checksum       text        NOT NULL,                      -- sha256 of the migration source
  mode           text        NOT NULL CHECK (mode IN ('tx','no_tx')),
  phase          text        NOT NULL CHECK (phase IN ('expand','contract')),
  status         text        NOT NULL CHECK (status IN ('started','applied','failed')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  applied_at     timestamptz,
  error          text
);
`
