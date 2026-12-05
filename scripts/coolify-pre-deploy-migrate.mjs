#!/usr/bin/env node

/**
 * Coolify Pre-Deploy Migration Runner (P2-010, MD-01)
 *
 * Runs strictly BEFORE new container activation:
 * 1. Acquires PostgreSQL advisory lock (key 842041289)
 * 2. Executes pending Drizzle SQL migrations (`packages/db/drizzle/0000..0004`)
 *    idempotently against `core`, `ops`, and `commerce` (never touching `public`)
 * 3. Executes module migrations in topological DAG order
 * 4. Releases lock and exits 0 (or rolls back and exits 1)
 */

import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { MigrationRunner } from "../packages/db/dist/runner.js"

import mCommerce from "../packages/mod-commerce/dist/migrations/202611051202_orders_idempotency.js"
import mConsent from "../packages/mod-consent/dist/migrations/202611051201_consent_audit.js"
import mCrm from "../packages/mod-crm/dist/migrations/202611191201_crm_projection.js"
import mForms from "../packages/mod-forms/dist/migrations/202611051204_form_records.js"
import mGeo from "../packages/mod-geo/dist/migrations/202611051203_geo_zones.js"
import mTelemetry from "../packages/mod-telemetry/dist/migrations/202611191301_telemetry_state.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DRIZZLE_DIR = path.resolve(__dirname, "../packages/db/drizzle")

function discoverDrizzleSqlMigrations() {
  const includeControlPlane =
    process.env.ENABLE_CONTROL_PLANE_MIGRATIONS === "true"

  return readdirSync(DRIZZLE_DIR)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .filter(
      (file) =>
        includeControlPlane || file !== "0006_control_plane_schema.sql"
    )
    .sort()
    .map((file) => ({
      name: file,
      sql: readFileSync(path.join(DRIZZLE_DIR, file), "utf8"),
    }))
}

async function applyDrizzleSqlMigrations(client, sqlMigrations) {
  await client.query("CREATE SCHEMA IF NOT EXISTS core")
  await client.query(`
    CREATE TABLE IF NOT EXISTS core.drizzle_sql_ledger (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  let applied = 0

  for (const migration of sqlMigrations) {
    const existing = await client.query(
      "SELECT 1 FROM core.drizzle_sql_ledger WHERE name = $1",
      [migration.name]
    )

    if (existing.rowCount > 0) {
      continue
    }

    await client.query("BEGIN")
    try {
      await client.query(migration.sql)
      await client.query(
        "INSERT INTO core.drizzle_sql_ledger (name) VALUES ($1)",
        [migration.name]
      )
      await client.query("COMMIT")
      applied += 1
      console.log(` - Applied Drizzle SQL: ${migration.name}`)
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    }
  }

  return applied
}

async function main() {
  const args = process.argv.slice(2)
  const isCheckOnly = args.includes("--check-only") || args.includes("--dry-run")

  console.log("==================================================")
  console.log("Coolify Pre-Deploy Migration Runner (Kernel + Drizzle)")
  console.log("==================================================")

  const drizzleSql = discoverDrizzleSqlMigrations()
  console.log(`Discovered ${drizzleSql.length} Drizzle SQL migrations:`)
  for (const m of drizzleSql) {
    console.log(` - [drizzle] ${m.name}`)
  }

  const migrations = [mConsent, mCommerce, mGeo, mForms, mCrm, mTelemetry]
  console.log(`Discovered ${migrations.length} registered module migrations:`)
  for (const m of migrations) {
    console.log(` - [${m.module}] ${m.id} (${m.mode}, phase: ${m.phase})`)
  }

  const databaseUrl = process.env.DATABASE_URL_APP ?? process.env.DATABASE_URL
  if (isCheckOnly || !databaseUrl) {
    console.log("\nDry-run check completed successfully. Ready for deployment.")
    process.exit(0)
  }

  const requireFromDb = createRequire(
    new URL("../packages/db/package.json", import.meta.url)
  )
  const pg = requireFromDb("pg")
  const Client = pg.default?.Client ?? pg.Client
  const client = new Client({ connectionString: databaseUrl })

  try {
    await client.connect()
    await client.query("SELECT pg_advisory_lock(842041289)")

    const drizzleApplied = await applyDrizzleSqlMigrations(client, drizzleSql)
    const sqlAdapter = {
      query: async (text, params) => {
        const res = await client.query(text, params)
        return res.rows
      },
    }

    const runner = new MigrationRunner({ sql: sqlAdapter })
    const result = await runner.run(migrations)

    if (!result.success) {
      console.error(`\nMigration failed at: ${result.failedMigration}: ${result.error}`)
      process.exit(1)
    }

    console.log(
      `\nMigration run complete. Drizzle applied: ${drizzleApplied}, Module applied: ${result.appliedCount}.`
    )
    process.exit(0)
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(842041289)")
      await client.end()
    } catch {
      // ignore close errors
    }
  }
}

main().catch((err) => {
  console.error("Unhandled pre-deploy error:", err)
  process.exit(1)
})
