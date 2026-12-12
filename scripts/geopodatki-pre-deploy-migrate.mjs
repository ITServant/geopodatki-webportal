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

const BETTER_AUTH_DDL = `
CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "session" (
  id text PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS better_auth_session_user_idx ON "session" ("userId");

CREATE TABLE IF NOT EXISTS "account" (
  id text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS better_auth_account_user_idx ON "account" ("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT now(),
  "updatedAt" timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS better_auth_verification_identifier_idx ON "verification" (identifier);

CREATE TABLE IF NOT EXISTS "passkey" (
  id text PRIMARY KEY,
  name text,
  "publicKey" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "credentialID" text NOT NULL UNIQUE,
  counter integer NOT NULL DEFAULT 0,
  "deviceType" text NOT NULL,
  "backedUp" boolean NOT NULL DEFAULT false,
  transports text,
  "createdAt" timestamptz DEFAULT now(),
  aaguid text
);

CREATE INDEX IF NOT EXISTS better_auth_passkey_user_idx ON "passkey" ("userId");
`

async function applyBetterAuthDdl(client, label) {
  const checksum = createHash("sha256").update(BETTER_AUTH_DDL).digest("hex")
  const id = `${label}:better_auth_passkey_ddl`
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.__gp_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)
  const existing = await client.query(
    "SELECT checksum FROM public.__gp_migrations WHERE id = $1 LIMIT 1",
    [id]
  )
  if (existing.rows[0]?.checksum === checksum) {
    console.log(`[migrate] skip (already applied): ${id}`)
    return
  }
  console.log(`[migrate] applying: ${id}`)
  await client.query("BEGIN")
  try {
    await client.query(BETTER_AUTH_DDL)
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

async function main() {
  const { Client } = loadPg()
  const appUrl = process.env.DATABASE_URL_APP?.trim()
  const geoUrl = process.env.DATABASE_URL_GEO?.trim()
  const cpUrl = process.env.DATABASE_URL_CONTROL_PLANE?.trim()

  if (!appUrl && !geoUrl && !cpUrl) {
    console.log("[migrate] Neither DATABASE_URL_APP, DATABASE_URL_GEO, nor DATABASE_URL_CONTROL_PLANE set; exiting.")
    return
  }

  if (appUrl) {
    const appClient = new Client({ connectionString: appUrl })
    await appClient.connect()
    try {
      const appFiles = [
        path.resolve(process.cwd(), "packages/core/src/worker/schema.sql"),
        ...listSqlFiles(path.resolve(process.cwd(), "packages/mod-ops/drizzle")),
        ...listSqlFiles(
          path.resolve(process.cwd(), "packages/mod-accounting-minimax/drizzle")
        ),
      ]
      await applySqlDir(appClient, "app", appFiles)
      await applyBetterAuthDdl(appClient, "app")
    } finally {
      await appClient.end()
    }
  }

  if (cpUrl && cpUrl !== appUrl) {
    const cpClient = new Client({ connectionString: cpUrl })
    await cpClient.connect()
    try {
      await applyBetterAuthDdl(cpClient, "control-plane")
    } finally {
      await cpClient.end()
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
