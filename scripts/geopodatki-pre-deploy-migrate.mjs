#!/usr/bin/env node
/**
 * Idempotent pre-deploy migration runner for geopodatki.si.
 * Leaves the signed kernel coolify-pre-deploy-migrate.mjs untouched.
 *
 * Applies:
 *   - DATABASE_URL_APP: packages/core/src/worker/schema.sql + packages/mod-ops/drizzle/*.sql
 *   - DATABASE_URL_GEO: packages/mod-cadastre/drizzle/*.sql
 */
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, existsSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const require = createRequire(import.meta.url)

function loadPg() {
  const candidates = [
    path.resolve(process.cwd(), "node_modules/pg"),
    path.resolve(process.cwd(), "packages/db/node_modules/pg"),
  ]
  for (const modPath of candidates) {
    if (existsSync(modPath)) {
      return require(modPath)
    }
  }
  return require("pg")
}

async function applySqlDir(client, label, files) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.__gp_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  for (const filePath of files) {
    if (!existsSync(filePath)) continue
    const sql = readFileSync(filePath, "utf8")
    const checksum = createHash("sha256").update(sql).digest("hex")
    const id = `${label}:${path.basename(filePath)}`

    const existing = await client.query(
      "SELECT checksum FROM public.__gp_migrations WHERE id = $1 LIMIT 1",
      [id]
    )
    if (existing.rows[0]?.checksum === checksum) {
      console.log(`[migrate] skip (already applied): ${id}`)
      continue
    }

    console.log(`[migrate] applying: ${id}`)
    await client.query("BEGIN")
    try {
      await client.query(sql)
      await client.query(
        `INSERT INTO public.__gp_migrations (id, checksum)
         VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET checksum = EXCLUDED.checksum, applied_at = now()`,
        [id, checksum]
      )
      await client.query("COMMIT")
    } catch (err) {
      await client.query("ROLLBACK")
      throw err
    }
  }
}

function listSqlFiles(dir) {
  if (!existsSync(dir)) return []

  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(dir, f))
}

async function main() {
  const { Client } = loadPg()
  const appUrl = process.env.DATABASE_URL_APP?.trim()
  const geoUrl = process.env.DATABASE_URL_GEO?.trim()

  if (!appUrl && !geoUrl) {
    console.log("[migrate] Neither DATABASE_URL_APP nor DATABASE_URL_GEO set; exiting.")
    return
  }

  if (appUrl) {
    const appClient = new Client({ connectionString: appUrl })
    await appClient.connect()
    try {
      const appFiles = [
        path.resolve(process.cwd(), "packages/core/src/worker/schema.sql"),
        ...listSqlFiles(path.resolve(process.cwd(), "packages/mod-ops/drizzle")),
      ]
      await applySqlDir(appClient, "app", appFiles)
    } finally {
      await appClient.end()
    }
  }

  if (geoUrl) {
    const geoClient = new Client({ connectionString: geoUrl })
    await geoClient.connect()
    try {
      const geoFiles = listSqlFiles(
        path.resolve(process.cwd(), "packages/mod-cadastre/drizzle")
      )
      await applySqlDir(geoClient, "geo", geoFiles)
    } finally {
      await geoClient.end()
    }
  }

  console.log("[migrate] Completed geopodatki pre-deploy migrations.")
}

main().catch((err) => {
  console.error("[migrate] Migration failed:", err)
  process.exit(1)
})
