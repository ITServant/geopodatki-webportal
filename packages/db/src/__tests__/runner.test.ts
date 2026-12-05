import { describe, expect, it } from "vitest"

import { defineMigration, type MigrationSql } from "../kernel.js"
import { type MigrationLedgerRow, MigrationRunner } from "../runner.js"

class MockPostgresSql implements MigrationSql {
  public ledger = new Map<string, MigrationLedgerRow>()
  public inTransaction = false
  public txLedgerBackup: Map<string, MigrationLedgerRow> | null = null
  public advisoryLocked = false
  public executedQueries: string[] = []

  private handleAdvisory(text: string): boolean {
    if (text.includes("pg_advisory_lock")) {
      this.advisoryLocked = true

      return true
    }
    if (text.includes("pg_advisory_unlock")) {
      this.advisoryLocked = false

      return true
    }

    return false
  }

  private handleTx(text: string): boolean {
    if (text.startsWith("BEGIN;")) {
      this.inTransaction = true
      this.txLedgerBackup = new Map(this.ledger)

      return true
    }
    if (text.startsWith("COMMIT;")) {
      this.inTransaction = false
      this.txLedgerBackup = null

      return true
    }
    if (text.startsWith("ROLLBACK;")) {
      this.inTransaction = false
      if (this.txLedgerBackup) {
        this.ledger = this.txLedgerBackup
        this.txLedgerBackup = null
      }

      return true
    }

    return false
  }

  private handleLedgerUpdate(text: string, params?: unknown[]): void {
    const id = String(params?.[0])
    const existing = this.ledger.get(id)
    if (!existing) return

    const now = new Date()
    if (text.includes("status = 'applied'")) {
      existing.status = "applied"
      existing.applied_at = now.toISOString()
    } else if (text.includes("status = 'failed'")) {
      existing.status = "failed"
      existing.error = params && params.length > 1 ? String(params[1]) : null
    }
  }

  private handleLedgerInsert(text: string, params?: unknown[]): void {
    if (!params || params.length < 6) return
    const id = String(params[0])
    const mod = String(params[1])
    const version = String(params[2])
    const checksum = String(params[3])
    const mode = params[4] as "tx" | "no_tx"
    const phase = params[5] as "expand" | "contract"
    const status = text.includes("'applied'")
      ? "applied"
      : text.includes("'failed'")
        ? "failed"
        : "started"
    const error = params.length > 6 ? String(params[6]) : null
    const now = new Date()

    this.ledger.set(id, {
      id,
      module: mod,
      module_version: version,
      checksum,
      mode,
      phase,
      status,
      started_at: now.toISOString(),
      applied_at: status === "applied" ? now.toISOString() : null,
      error,
    })
  }

  async query(text: string, params?: unknown[]): Promise<unknown> {
    this.executedQueries.push(text.trim())

    if (this.handleAdvisory(text) || this.handleTx(text)) {
      return []
    }

    if (text.includes("SELECT * FROM core.migration_ledger")) {
      return Array.from(this.ledger.values())
    }

    if (text.includes("UPDATE core.migration_ledger")) {
      this.handleLedgerUpdate(text, params)

      return []
    }

    if (text.includes("INSERT INTO core.migration_ledger")) {
      this.handleLedgerInsert(text, params)

      return []
    }

    return []
  }
}

describe("P0-012 Gate S11 Migration Runner Protocol", () => {
  it("(a) applies all migrations to an empty database in topological DAG order", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const mCore = defineMigration({
      id: "core/202611051200_init",
      module: "core",
      description: "Init core",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query("CREATE TABLE core.test (id int);")
      },
    })

    const mCommerce = defineMigration({
      id: "mod-commerce/202611051201_orders",
      module: "mod-commerce",
      description: "Init orders",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query("CREATE TABLE mod_commerce.orders (id text);")
      },
    })

    // Deliberately pass in reverse order to verify topological sort
    const result = await runner.run([mCommerce, mCore])

    expect(result.success).toBe(true)
    expect(result.appliedCount).toBe(2)
    expect(result.appliedIds).toEqual([
      "core/202611051200_init",
      "mod-commerce/202611051201_orders",
    ])
    expect(sql.ledger.get("core/202611051200_init")?.status).toBe("applied")
    expect(sql.ledger.get("mod-commerce/202611051201_orders")?.status).toBe(
      "applied"
    )
  })

  it("(b) second runner finds all migrations applied and no-ops", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const m = defineMigration({
      id: "core/202611051200_init",
      module: "core",
      description: "Init core",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    // 1st run
    await runner.run([m])

    // 2nd run
    const result2 = await runner.run([m])
    expect(result2.success).toBe(true)
    expect(result2.appliedCount).toBe(0)
  })

  it("(c) failure at migration 3 of 5 rolls back 3, stops before 4 & 5, keeps 1 & 2", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const m1 = defineMigration({
      id: "core/202611051201_m1",
      module: "core",
      description: "Step 1",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    const m2 = defineMigration({
      id: "core/202611051202_m2",
      module: "core",
      description: "Step 2",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    const m3 = defineMigration({
      id: "core/202611051203_m3",
      module: "core",
      description: "Step 3 (fails)",
      mode: "tx",
      phase: "expand",
      up: async () => {
        throw new Error("Simulated DDL deadlock or constraint failure")
      },
    })

    const m4 = defineMigration({
      id: "core/202611051204_m4",
      module: "core",
      description: "Step 4",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    const result = await runner.run([m1, m2, m3, m4])

    expect(result.success).toBe(false)
    expect(result.failedMigration).toBe("core/202611051203_m3")
    expect(result.appliedCount).toBe(2)
    expect(result.appliedIds).toEqual([
      "core/202611051201_m1",
      "core/202611051202_m2",
    ])

    // m1 and m2 are applied
    expect(sql.ledger.get("core/202611051201_m1")?.status).toBe("applied")
    expect(sql.ledger.get("core/202611051202_m2")?.status).toBe("applied")

    // m3 is marked failed
    expect(sql.ledger.get("core/202611051203_m3")?.status).toBe("failed")

    // m4 was never touched
    expect(sql.ledger.has("core/202611051204_m4")).toBe(false)
  })

  it("(d) detects mutated checksum on previously applied migration and aborts", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const m = defineMigration({
      id: "core/202611051200_init",
      module: "core",
      description: "Original code",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    await runner.run([m])

    // Modifying the migration source after it was applied
    const mutated = defineMigration({
      id: "core/202611051200_init",
      module: "core",
      description: "TAMPERED code",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    await expect(runner.run([mutated])).rejects.toThrow("Checksum mismatch")
  })

  it("(e) detects deleted applied migration history and aborts", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const m1 = defineMigration({
      id: "core/202611051201_m1",
      module: "core",
      description: "Step 1",
      mode: "tx",
      phase: "expand",
      up: async () => {},
    })

    await runner.run([m1])

    // Incoming list omits m1!
    await expect(runner.run([])).rejects.toThrow("deleted history")
  })

  it("(f) rejects cross-schema access from a non-core module (S11f)", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const mIllegal = defineMigration({
      id: "mod-commerce/202611051205_illegal",
      module: "mod-commerce",
      description: "Attempts to alter mod_geo table",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        // Illegal access to mod_geo
        await ctx.sql.query("ALTER TABLE mod_geo.routes ADD COLUMN note text;")
      },
    })

    const result = await runner.run([mIllegal])
    expect(result.success).toBe(false)
    expect(result.error).toContain("Cross-schema violation")
  })

  it("(g) handles mode = no_tx idempotently with started -> applied transitions", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const mNoTx = defineMigration({
      id: "mod-commerce/202611051206_index",
      module: "mod-commerce",
      description: "Create index concurrently",
      mode: "no_tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query(
          "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_test ON mod_commerce.orders(id);"
        )
      },
    })

    const result = await runner.run([mNoTx])
    expect(result.success).toBe(true)
    expect(sql.ledger.get("mod-commerce/202611051206_index")?.status).toBe(
      "applied"
    )
  })

  it("(h) rejects phase = contract without explicit approval in allowedContractMigrations", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql, allowedContractMigrations: [] })

    const mContract = defineMigration({
      id: "mod-commerce/202611051207_drop_col",
      module: "mod-commerce",
      description: "Drop legacy column",
      mode: "tx",
      phase: "contract",
      up: async () => {},
    })

    await expect(runner.run([mContract])).rejects.toThrow("Contract migration")

    // With explicit approval, it succeeds
    const approvedRunner = new MigrationRunner({
      sql,
      allowedContractMigrations: ["mod-commerce/202611051207_drop_col"],
    })

    const approvedResult = await approvedRunner.run([mContract])
    expect(approvedResult.success).toBe(true)
  })

  it("(i) applies initial namespaced migrations across all 4 module schemas idempotently", async () => {
    const sql = new MockPostgresSql()
    const runner = new MigrationRunner({ sql })

    const mConsent = defineMigration({
      id: "mod-consent/202611051201_consent_audit",
      module: "mod-consent",
      description:
        "Create mod_consent schema and immutable consent_audit ledger table",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query(
          "CREATE SCHEMA IF NOT EXISTS mod_consent; CREATE TABLE IF NOT EXISTS mod_consent.consent_audit (id uuid PRIMARY KEY);"
        )
      },
    })

    const mCommerce = defineMigration({
      id: "mod-commerce/202611051202_orders_idempotency",
      module: "mod-commerce",
      description:
        "Create mod_commerce schema, orders ledger and idempotency store",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query(
          "CREATE SCHEMA IF NOT EXISTS mod_commerce; CREATE TABLE IF NOT EXISTS mod_commerce.orders (id text PRIMARY KEY);"
        )
      },
    })

    const mGeo = defineMigration({
      id: "mod-geo/202611051203_geo_zones",
      module: "mod-geo",
      description: "Create mod_geo schema and delivery_zones boundary cache",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query(
          "CREATE SCHEMA IF NOT EXISTS mod_geo; CREATE TABLE IF NOT EXISTS mod_geo.delivery_zones (id text PRIMARY KEY);"
        )
      },
    })

    const mForms = defineMigration({
      id: "mod-forms/202611051204_form_records",
      module: "mod-forms",
      description:
        "Create mod_forms schema and dynamic form submission records",
      mode: "tx",
      phase: "expand",
      up: async (ctx) => {
        await ctx.sql.query(
          "CREATE SCHEMA IF NOT EXISTS mod_forms; CREATE TABLE IF NOT EXISTS mod_forms.form_submissions (id text PRIMARY KEY);"
        )
      },
    })

    const result = await runner.run([mForms, mGeo, mCommerce, mConsent]) // passed in random order
    expect(result.success).toBe(true)
    expect(result.appliedCount).toBe(4)

    // Applied order matches topological DAG order
    expect(result.appliedIds).toEqual([
      "mod-consent/202611051201_consent_audit",
      "mod-commerce/202611051202_orders_idempotency",
      "mod-geo/202611051203_geo_zones",
      "mod-forms/202611051204_form_records",
    ])

    // Second run is a clean no-op
    const rerun = await runner.run([mConsent, mCommerce, mGeo, mForms])
    expect(rerun.success).toBe(true)
    expect(rerun.appliedCount).toBe(0)
  })
})
