#!/usr/bin/env node
/**
 * S51.0 Production Ops Hygiene (geopodatki_app):
 *   1. Inspect job_archive partition schema/key and create idempotent monthly
 *      partitions covering 2026-12 through 2027-12.
 *   2. Verify/normalize Anže's admin user row to anze@sluga.me
 *      (role = 'admin', "emailVerified" = true).
 *
 * Usage:
 *   node scripts/s51-ops-hygiene.mjs
 */
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const require = createRequire(import.meta.url)

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), ".env")
  if (!existsSync(envPath)) return
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && !Object.hasOwn(process.env, m[1])) {
      process.env[m[1]] = m[2].replaceAll(/^['"]|['"]$/g, "")
    }
  }
}

function loadPg() {
  const candidates = [
    path.resolve(process.cwd(), "node_modules/pg"),
    path.resolve(process.cwd(), "packages/db/node_modules/pg"),
  ]
  for (const modPath of candidates) {
    if (existsSync(modPath)) return require(modPath)
  }

  return require("pg")
}

function monthRangeList(startYm, endYm) {
  const [sy, sm] = startYm.split("-").map(Number)
  const [ey, em] = endYm.split("-").map(Number)
  const out = []
  let y = sy
  let m = sm
  while (y < ey || (y === ey && m <= em)) {
    const ym = `${y}-${String(m).padStart(2, "0")}`
    const nextY = m === 12 ? y + 1 : y
    const nextM = m === 12 ? 1 : m + 1
    const fromDate = `${ym}-01`
    const toDate = `${nextY}-${String(nextM).padStart(2, "0")}-01`
    out.push({
      suffix: `${y}_${String(m).padStart(2, "0")}`,
      fromDate,
      toDate,
    })
    y = nextY
    m = nextM
  }

  return out
}

async function ensureJobArchivePartitions(client) {
  const meta = await client.query(`
    SELECT n.nspname AS schema_name,
           c.relname AS table_name,
           c.relkind,
           pg_get_partkeydef(c.oid) AS part_key
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relname = 'job_archive'
    ORDER BY n.nspname
  `)

  if (meta.rows.length === 0) {
    throw new Error("job_archive table not found in geopodatki_app")
  }

  const target = meta.rows[0]
  if (target.relkind !== "p") {
    console.log(
      `[s51.0] ${target.schema_name}.job_archive is not partitioned (relkind=${target.relkind}); skipping partition creation.`
    )

    return { created: 0, schema: target.schema_name, partKey: null }
  }

  const months = monthRangeList("2026-12", "2027-12")
  let created = 0
  for (const { suffix, fromDate, toDate } of months) {
    const partName = `${target.schema_name}.job_archive_${suffix}`
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${partName}
      PARTITION OF ${target.schema_name}.job_archive
      FOR VALUES FROM ('${fromDate}') TO ('${toDate}')
    `)
    created += 1
  }

  console.log(
    `[s51.0] Ensured ${created} monthly partitions (2026-12..2027-12) on ${target.schema_name}.job_archive (${target.part_key})`
  )

  return { created, schema: target.schema_name, partKey: target.part_key }
}

async function ensureAnzeAdmin(client) {
  const typo = await client.query(
    `SELECT id, email, role, "emailVerified" FROM "user" WHERE lower(email) = 'anje@sluga.me'`
  )
  if (typo.rows.length > 0) {
    await client.query(
      `UPDATE "user"
       SET email = 'anze@sluga.me', role = 'admin', "emailVerified" = true
       WHERE lower(email) = 'anje@sluga.me'`
    )
    console.log(
      "[s51.0] Updated anje@sluga.me -> anze@sluga.me (admin, verified)."
    )

    return
  }

  const existing = await client.query(
    `SELECT id, email, role, "emailVerified" FROM "user" WHERE lower(email) = 'anze@sluga.me'`
  )
  if (existing.rows.length === 0) {
    console.log('[s51.0] WARNING: anze@sluga.me row not found in "user" table.')

    return
  }

  await client.query(
    `UPDATE "user"
     SET role = 'admin', "emailVerified" = true
     WHERE lower(email) = 'anze@sluga.me'`
  )
  console.log(
    "[s51.0] Verified anze@sluga.me (role='admin', emailVerified=true)."
  )
}

async function main() {
  loadDotEnv()
  const dbUrl = process.env.DATABASE_URL_APP
  if (!dbUrl) {
    throw new Error("DATABASE_URL_APP is not set")
  }
  const pg = loadPg()
  const client = new pg.Client({
    connectionString: dbUrl,
    connectionTimeoutMillis: 5000,
  })
  await client.connect()
  try {
    await ensureJobArchivePartitions(client)
    await ensureAnzeAdmin(client)
  } finally {
    await client.end()
  }
}

try {
  await main()
} catch (err) {
  console.error("[s51.0] Failed:", err.message)
  process.exit(1)
}
