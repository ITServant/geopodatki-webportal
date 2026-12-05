import { createRequire } from "node:module"

import {
  forEachBrandWithRls,
  type OutboxSqlClient,
  pruneDispatchedOutboxEvents,
} from "@itservant/core"
import { describe, expect, it } from "vitest"

interface PgClientLike {
  query: (
    sql: string,
    params?: unknown[]
  ) => Promise<{
    rows: Record<string, unknown>[]
    rowCount: number | null
  }>
  release: () => void
}

interface PgPoolLike {
  connect: () => Promise<PgClientLike>
  end: () => Promise<void>
}

interface PgModuleLike {
  Pool: new (opts: { connectionString: string }) => PgPoolLike
}

const PG_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL

describe("Live PostgreSQL 16 dual-brand RLS matrix (mod_crm + core.domain_events + mod_telemetry)", () => {
  it("enforces SELECT/INSERT/UPDATE/DELETE isolation under non-superuser rls_test_user and pool GUC reset", async () => {
    if (!PG_URL) {
      console.info(
        "[rls-live-pg] Skipping live PG16 RLS test: TEST_DATABASE_URL / DATABASE_URL not set."
      )

      return
    }

    let pg: PgModuleLike | null

    try {
      const requireFromDb = createRequire(
        new URL("../../../db/package.json", import.meta.url)
      )

      pg = requireFromDb("pg") as PgModuleLike
    } catch {
      try {
        const pgModuleName = "pg"

        pg = (await import(pgModuleName)) as PgModuleLike
      } catch {
        pg = null
      }
    }

    if (!pg) {
      console.info(
        "[rls-live-pg] Skipping: pg driver not installed in mod-crm."
      )

      return
    }

    const pool = new pg.Pool({ connectionString: PG_URL })

    try {
      const setupClient = await pool.connect()

      try {
        await setupClient.query(`
          DO $$
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rls_test_user') THEN
              CREATE ROLE rls_test_user NOSUPERUSER NOCREATEDB NOCREATEROLE NOLOGIN;
            END IF;
          END $$;
          GRANT USAGE ON SCHEMA mod_crm, core, mod_telemetry TO rls_test_user;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA mod_crm TO rls_test_user;
          GRANT SELECT, INSERT, UPDATE, DELETE ON core.domain_events TO rls_test_user;
          GRANT SELECT, INSERT, UPDATE, DELETE ON mod_telemetry.heartbeat_log TO rls_test_user;
        `)
      } finally {
        setupClient.release()
      }

      // Seed brand-beta fixture rows as brand-beta
      const seedBeta = await pool.connect()

      try {
        await seedBeta.query("BEGIN")
        await seedBeta.query("SET LOCAL ROLE rls_test_user")
        await seedBeta.query("SELECT set_config('app.brand_id', $1, true)", [
          "brand-beta",
        ])

        const acc = await seedBeta.query(
          `INSERT INTO mod_crm.accounts (brand_id, legal_name, vat_id)
           VALUES ('brand-beta', 'Beta d.o.o.', 'SI99999999')
           RETURNING id`
        )
        const betaAccountId = String(acc.rows[0]?.id)

        const con = await seedBeta.query(
          `INSERT INTO mod_crm.contacts (brand_id, account_id, full_name, primary_email)
           VALUES ('brand-beta', $1, 'Beta User', 'beta@example.com')
           RETURNING id`,
          [betaAccountId]
        )
        const betaContactId = String(con.rows[0]?.id)

        await seedBeta.query(
          `INSERT INTO mod_crm.contact_identities (brand_id, contact_id, kind, value_normalized, source_module)
           VALUES ('brand-beta', $1, 'email', 'beta@example.com', 'mod-forms')`,
          [betaContactId]
        )

        const tag = await seedBeta.query(
          `INSERT INTO mod_crm.tags (brand_id, name) VALUES ('brand-beta', 'beta-vip') RETURNING id`
        )
        const betaTagId = String(tag.rows[0]?.id)

        await seedBeta.query(
          `INSERT INTO mod_crm.contact_tags (brand_id, contact_id, tag_id) VALUES ('brand-beta', $1, $2)`,
          [betaContactId, betaTagId]
        )

        await seedBeta.query(
          `INSERT INTO mod_crm.activities (brand_id, contact_id, account_id, source_module, activity_type, external_ref_id, summary)
           VALUES ('brand-beta', $1, $2, 'mod-forms', 'form_submitted', 'beta-ref-1', 'Beta summary')`,
          [betaContactId, betaAccountId]
        )

        await seedBeta.query(
          `INSERT INTO core.domain_events (brand_id, event_type, aggregate_type, aggregate_id, payload)
           VALUES ('brand-beta', 'forms.submitted', 'form_submission', 'beta-sub-1', '{}'::jsonb)`
        )

        await seedBeta.query(
          `INSERT INTO mod_telemetry.heartbeat_log (brand_id, build_sha, entitlement_mode, health, payload)
           VALUES ('brand-beta', 'sha-beta', 'legacy_unmanaged', 'healthy', '{}'::jsonb)`
        )

        await seedBeta.query("COMMIT")
      } finally {
        seedBeta.release()
      }

      // Verify brand-alpha cannot SELECT, INSERT, UPDATE, or DELETE brand-beta rows across all 8 tables
      const alphaClient = await pool.connect()

      try {
        await alphaClient.query("BEGIN")
        await alphaClient.query("SET LOCAL ROLE rls_test_user")
        await alphaClient.query("SELECT set_config('app.brand_id', $1, true)", [
          "brand-alpha",
        ])

        const tables = [
          "mod_crm.accounts",
          "mod_crm.contacts",
          "mod_crm.contact_identities",
          "mod_crm.tags",
          "mod_crm.contact_tags",
          "mod_crm.activities",
          "core.domain_events",
          "mod_telemetry.heartbeat_log",
        ]

        for (const tbl of tables) {
          const sel = await alphaClient.query(
            `SELECT * FROM ${tbl} WHERE brand_id = 'brand-beta'`
          )

          expect(sel.rows).toHaveLength(0)

          const upd = await alphaClient.query(
            `UPDATE ${tbl} SET brand_id = 'brand-alpha' WHERE brand_id = 'brand-beta'`
          )

          expect(upd.rowCount ?? 0).toBe(0)

          const del = await alphaClient.query(
            `DELETE FROM ${tbl} WHERE brand_id = 'brand-beta'`
          )

          expect(del.rowCount ?? 0).toBe(0)
        }

        let crossInsert = false

        try {
          await alphaClient.query(
            `INSERT INTO mod_crm.tags (brand_id, name) VALUES ('brand-beta', 'leaked')`
          )
          crossInsert = true
        } catch {
          crossInsert = false
        }

        expect(crossInsert).toBe(false)

        await alphaClient.query("COMMIT")
      } finally {
        alphaClient.release()
      }

      // Verify pool checkout resets app.brand_id GUC
      const cleanClient = await pool.connect()

      try {
        const setting = await cleanClient.query(
          "SELECT NULLIF(current_setting('app.brand_id', true), '') AS val"
        )

        expect((setting.rows[0]?.val as string | null) ?? null).toBeNull()
      } finally {
        cleanClient.release()
      }

      // Verify per-brand RLS-scoped 395-day outbox pruning under FORCE ROW LEVEL SECURITY
      const seedClient = await pool.connect()

      try {
        await seedClient.query("BEGIN")
        for (const b of ["brand-alpha", "brand-beta"]) {
          await seedClient.query(
            "SELECT set_config('app.brand_id', $1, true)",
            [b]
          )
          for (let i = 0; i < 5; i += 1) {
            await seedClient.query(
              `INSERT INTO core.domain_events (
                 brand_id, schema_version, event_type, aggregate_type, aggregate_id,
                 payload, occurred_at, dispatched_at
               ) VALUES ($1, 1, 'forms.submitted', 'submission', $2, '{}'::jsonb, NOW() - INTERVAL '410 days', NOW() - INTERVAL '400 days')`,
              [b, `old-${b}-${i}`]
            )
          }
          // Recent dispatched row (should be retained)
          await seedClient.query(
            `INSERT INTO core.domain_events (
               brand_id, schema_version, event_type, aggregate_type, aggregate_id,
               payload, occurred_at, dispatched_at
             ) VALUES ($1, 1, 'forms.submitted', 'submission', $2, '{}'::jsonb, NOW() - INTERVAL '10 days', NOW() - INTERVAL '10 days')`,
            [b, `recent-${b}`]
          )
        }
        await seedClient.query("COMMIT")
      } finally {
        seedClient.release()
      }

      const pruneConn = await pool.connect()
      let pruneCounts: number[] = []

      try {
        const rlsOutboxClient: OutboxSqlClient = {
          query: async <T = Record<string, unknown>>(
            q: string,
            params?: unknown[]
          ) => {
            const res = await pruneConn.query(q, params)

            if (q.trim() === "BEGIN") {
              await pruneConn.query("SET LOCAL ROLE rls_test_user")
            }

            return {
              rows: res.rows as T[],
              rowCount: res.rowCount ?? 0,
            }
          },
        }

        pruneCounts = await forEachBrandWithRls(
          rlsOutboxClient,
          ["brand-alpha", "brand-beta"],
          (txSql, brandId) => pruneDispatchedOutboxEvents(txSql, brandId, 395)
        )
      } finally {
        pruneConn.release()
      }

      expect(pruneCounts).toEqual([5, 5])

      const verifyClient = await pool.connect()

      try {
        await verifyClient.query("BEGIN")
        for (const b of ["brand-alpha", "brand-beta"]) {
          await verifyClient.query(
            "SELECT set_config('app.brand_id', $1, true)",
            [b]
          )
          const remainingOld = await verifyClient.query(
            `SELECT COUNT(*)::int AS cnt FROM core.domain_events WHERE brand_id = $1 AND aggregate_id LIKE 'old-%'`,
            [b]
          )
          const remainingRecent = await verifyClient.query(
            `SELECT COUNT(*)::int AS cnt FROM core.domain_events WHERE brand_id = $1 AND aggregate_id = $2`,
            [b, `recent-${b}`]
          )

          expect(Number(remainingOld.rows[0]?.cnt ?? 0)).toBe(0)
          expect(Number(remainingRecent.rows[0]?.cnt ?? 0)).toBe(1)
        }
        await verifyClient.query("COMMIT")
      } finally {
        verifyClient.release()
      }
    } finally {
      await pool.end()
    }
  })
})
