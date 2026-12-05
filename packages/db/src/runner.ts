import { createHash } from "node:crypto"

import type {
  MigrationContext,
  MigrationSql,
  ModuleMigration,
  SupportedModule,
} from "./kernel.js"

export interface MigrationLedgerRow {
  id: string
  module: string
  module_version: string
  checksum: string
  mode: "tx" | "no_tx"
  phase: "expand" | "contract"
  status: "started" | "applied" | "failed"
  started_at: string
  applied_at: string | null
  error?: string | null
}

export interface RunnerOptions {
  sql: MigrationSql
  moduleVersion?: string
  allowedContractMigrations?: readonly string[]
  schemaByModule?: Partial<Record<SupportedModule, string>>
}

export interface RunnerResult {
  success: boolean
  appliedCount: number
  appliedIds: string[]
  failedMigration?: string
  error?: string
}

export class MigrationError extends Error {
  readonly kind = "MigrationError" as const
  readonly migrationId?: string

  constructor(message: string, migrationId?: string) {
    super(`[db-runner] ${message}${migrationId ? ` (at ${migrationId})` : ""}`)
    this.migrationId = migrationId
  }
}

const MODULE_DAG_ORDER: Record<SupportedModule, number> = {
  core: 0,
  "mod-consent": 1,
  "mod-commerce": 2,
  "mod-geo": 3,
  "mod-forms": 4,
  "mod-crm": 5,
  "mod-telemetry": 6,
  client: 7,
}

const DEFAULT_SCHEMAS: Record<SupportedModule, string> = {
  core: "core",
  "mod-consent": "mod_consent",
  "mod-commerce": "mod_commerce",
  "mod-geo": "mod_geo",
  "mod-forms": "mod_forms",
  "mod-crm": "mod_crm",
  "mod-telemetry": "mod_telemetry",
  client: "client",
}

export function computeMigrationChecksum(m: ModuleMigration): string {
  const content = `${m.id}|${m.module}|${m.description}|${m.mode}|${m.phase}|${m.up.toString()}`

  return createHash("sha256").update(content).digest("hex")
}

export function sortMigrations(
  migrations: readonly ModuleMigration[]
): ModuleMigration[] {
  return [...migrations].sort((a, b) => {
    const orderA = MODULE_DAG_ORDER[a.module] ?? 99
    const orderB = MODULE_DAG_ORDER[b.module] ?? 99
    if (orderA !== orderB) return orderA - orderB

    return a.id.localeCompare(b.id)
  })
}

function assertCrossSchemaIntegrity(
  migration: ModuleMigration,
  ownSchema: string,
  sqlText: string
): void {
  if (migration.module === "core") return

  // S11f: A non-core migration cannot touch schemas belonging to other modules
  for (const [mod, sch] of Object.entries(DEFAULT_SCHEMAS)) {
    if (mod !== migration.module && mod !== "core" && sch !== ownSchema) {
      const forbiddenPattern = new RegExp(String.raw`\b${sch}\.`, "i")
      if (forbiddenPattern.test(sqlText)) {
        throw new MigrationError(
          `Cross-schema violation: migration for module '${migration.module}' cannot access schema '${sch}'`,
          migration.id
        )
      }
    }
  }
}

export class MigrationRunner {
  private readonly sql: MigrationSql
  private readonly moduleVersion: string
  private readonly allowedContract: readonly string[]
  private readonly schemas: Record<SupportedModule, string>

  constructor(opts: RunnerOptions) {
    this.sql = opts.sql
    this.moduleVersion = opts.moduleVersion ?? "1.0.0"
    this.allowedContract = opts.allowedContractMigrations ?? []
    this.schemas = { ...DEFAULT_SCHEMAS, ...opts.schemaByModule }
  }

  private wrapSqlForModule(
    migration: ModuleMigration,
    ownSchema: string
  ): MigrationSql {
    return {
      query: async (text: string, params?: unknown[]) => {
        assertCrossSchemaIntegrity(migration, ownSchema, text)

        return this.sql.query(text, params)
      },
    }
  }

  private async ensureLedgerTable(): Promise<void> {
    await this.sql.query(`
      CREATE SCHEMA IF NOT EXISTS core;
      CREATE TABLE IF NOT EXISTS core.migration_ledger (
        id             text PRIMARY KEY,
        module         text        NOT NULL,
        module_version text        NOT NULL,
        checksum       text        NOT NULL,
        mode           text        NOT NULL CHECK (mode IN ('tx','no_tx')),
        phase          text        NOT NULL CHECK (phase IN ('expand','contract')),
        status         text        NOT NULL CHECK (status IN ('started','applied','failed')),
        started_at     timestamptz NOT NULL DEFAULT now(),
        applied_at     timestamptz,
        error          text
      );
    `)
  }

  private async fetchAppliedMap(): Promise<Map<string, MigrationLedgerRow>> {
    const ledgerResult = (await this.sql.query(
      "SELECT * FROM core.migration_ledger ORDER BY started_at ASC;"
    )) as MigrationLedgerRow[] | { rows?: MigrationLedgerRow[] }
    const rows: MigrationLedgerRow[] = Array.isArray(ledgerResult)
      ? ledgerResult
      : (ledgerResult?.rows ?? [])

    const appliedMap = new Map<string, MigrationLedgerRow>()
    for (const r of rows) {
      if (r.status === "applied") {
        appliedMap.set(r.id, r)
      }
    }

    return appliedMap
  }

  private validateHistoryIntegrity(
    sorted: readonly ModuleMigration[],
    appliedMap: Map<string, MigrationLedgerRow>
  ): void {
    for (const [id, applied] of appliedMap) {
      const found = sorted.find((m) => m.id === id)
      if (!found) {
        throw new MigrationError(
          `Previously applied migration '${id}' is missing from source files (deleted history)`,
          id
        )
      }
      const currentChecksum = computeMigrationChecksum(found)
      if (currentChecksum !== applied.checksum) {
        throw new MigrationError(
          `Checksum mismatch for applied migration '${id}': database has ${applied.checksum}, source has ${currentChecksum}`,
          id
        )
      }
    }
  }

  private async executeTx(
    m: ModuleMigration,
    ctx: MigrationContext,
    checksum: string,
    ownSchema: string
  ): Promise<void> {
    try {
      await this.sql.query("BEGIN;")
      await this.sql.query("SET LOCAL lock_timeout = '5s';")
      await this.sql.query("SET LOCAL statement_timeout = '120s';")
      await this.sql.query(`SET LOCAL search_path = ${ownSchema}, pg_temp;`)

      await m.up(ctx)

      await this.sql.query(
        `INSERT INTO core.migration_ledger (id, module, module_version, checksum, mode, phase, status, applied_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'applied', now());`,
        [m.id, m.module, this.moduleVersion, checksum, m.mode, m.phase]
      )

      await this.sql.query("COMMIT;")
    } catch (err: unknown) {
      await this.sql.query("ROLLBACK;")
      const errMsg = err instanceof Error ? err.message : String(err)
      try {
        await this.sql.query(
          `INSERT INTO core.migration_ledger (id, module, module_version, checksum, mode, phase, status, error)
           VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)
           ON CONFLICT (id) DO UPDATE SET status = 'failed', error = $7;`,
          [
            m.id,
            m.module,
            this.moduleVersion,
            checksum,
            m.mode,
            m.phase,
            errMsg,
          ]
        )
      } catch {
        // ignore ledger failure record error
      }
      throw err
    }
  }

  private async executeNoTx(
    m: ModuleMigration,
    ctx: MigrationContext,
    checksum: string
  ): Promise<void> {
    await this.sql.query(
      `INSERT INTO core.migration_ledger (id, module, module_version, checksum, mode, phase, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'started')
       ON CONFLICT (id) DO UPDATE SET status = 'started', error = NULL;`,
      [m.id, m.module, this.moduleVersion, checksum, m.mode, m.phase]
    )

    try {
      await m.up(ctx)

      await this.sql.query(
        `UPDATE core.migration_ledger SET status = 'applied', applied_at = now() WHERE id = $1;`,
        [m.id]
      )
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err)
      await this.sql.query(
        `UPDATE core.migration_ledger SET status = 'failed', error = $2 WHERE id = $1;`,
        [m.id, errMsg]
      )
      throw err
    }
  }

  public async run(
    migrations: readonly ModuleMigration[]
  ): Promise<RunnerResult> {
    const sorted = sortMigrations(migrations)

    await this.sql.query(
      "SELECT pg_advisory_lock(hashtext('itservant.migrate'));"
    )

    try {
      await this.ensureLedgerTable()
      const appliedMap = await this.fetchAppliedMap()
      this.validateHistoryIntegrity(sorted, appliedMap)

      const appliedIds: string[] = []

      for (const m of sorted) {
        if (appliedMap.has(m.id)) {
          continue
        }

        if (m.phase === "contract" && !this.allowedContract.includes(m.id)) {
          throw new MigrationError(
            `Contract migration '${m.id}' requires explicit approval in allowedContractMigrations`,
            m.id
          )
        }

        const ownSchema = this.schemas[m.module] ?? "public"
        const wrappedSql = this.wrapSqlForModule(m, ownSchema)
        const ctx: MigrationContext = { sql: wrappedSql, schema: ownSchema }
        const checksum = computeMigrationChecksum(m)

        try {
          if (m.mode === "tx") {
            await this.executeTx(m, ctx, checksum, ownSchema)
          } else {
            await this.executeNoTx(m, ctx, checksum)
          }
          appliedIds.push(m.id)
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err)

          return {
            success: false,
            appliedCount: appliedIds.length,
            appliedIds,
            failedMigration: m.id,
            error: errMsg,
          }
        }
      }

      return {
        success: true,
        appliedCount: appliedIds.length,
        appliedIds,
      }
    } finally {
      await this.sql.query(
        "SELECT pg_advisory_unlock(hashtext('itservant.migrate'));"
      )
    }
  }
}
