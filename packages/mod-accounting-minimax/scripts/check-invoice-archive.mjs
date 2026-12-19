#!/usr/bin/env node
/**
 * 10-Year Immutable Invoice Archive Verification (ZDDV-1 / SRS).
 *
 * Verifies that every issued (non-fiscalized + fiscalized) legal document in
 * `accounting.issued_invoice` has an archived PDF object key (`pdf_object_key`)
 * and prints the retention summary. Intended to be run BEFORE and as a periodic
 * off-container backup check of the immutable `invoices/<yyyy>/<n>.pdf` archive
 * (RustFS / S3 / object storage), and wired into the nightly ops rotation.
 *
 * Usage (from repo root):
 *   DATABASE_URL=postgres://user:pass@localhost:5432/geopodatki \
 *     pnpm --filter @itservant/mod-accounting-minimax archive:check
 *
 * Requires the `psql` CLI (local Postgres or the docker dev stack:
 *   docker compose exec -T db psql "$DATABASE_URL" ...).
 */
import { spawnSync } from "node:child_process"

const dbUrl = process.env.DATABASE_URL
if (!dbUrl) {
  console.error("DATABASE_URL is required (postgres://…/geopodatki)")
  process.exit(2)
}

const AUDIT_SQL = `
SELECT invoice_number, invoice_series, order_id, is_test_mode, issued_at,
       pdf_object_key
FROM accounting.issued_invoice
WHERE is_test_mode = false
ORDER BY issued_at DESC
LIMIT 200;`

const SUMMARY_SQL = `
SELECT COUNT(*) FILTER (WHERE is_test_mode = false) AS total,
       COUNT(*) FILTER (WHERE is_test_mode = false AND pdf_object_key IS NOT NULL)
         AS archived,
       COUNT(*) FILTER (WHERE is_test_mode = false AND pdf_object_key IS NULL)
         AS missing_archive,
       MAX(issued_at) AS last_issued_at
FROM accounting.issued_invoice;`

function runPsql(query) {
  const res = spawnSync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-P", "pager=off", "-c", query], {
    encoding: "utf8",
    env: process.env,
  })
  if (res.error && res.error.code === "ENOENT") {
    console.error(
      "psql not found — install the PostgreSQL client or run via: docker compose exec -T db psql"
    )
    process.exit(2)
  }
  return res
}

const summary = runPsql(SUMMARY_SQL)
if (summary.status !== 0) {
  console.error("Archive summary query failed:\n" + (summary.stderr ?? ""))
  process.exit(1)
}
console.log(summary.stdout)

const audit = runPsql(AUDIT_SQL)
if (audit.status !== 0) {
  console.error("Archive audit query failed:\n" + (audit.stderr ?? ""))
  process.exit(1)
}
console.log(audit.stdout)

// Exit non-zero when real invoices exist without an archived PDF — the retention
// obligation has a gap and the backup rotation must be investigated.
if (/missing_archive\s*\|\s*([1-9])/.test(summary.stdout)) {
  console.error(
    "✖ 10-year archive GAP: some non-test invoices lack pdf_object_key. Verify the RustFS/S3 object copy and the off-container backup."
  )
  process.exit(1)
}
console.log("✓ 10-year invoice archive check completed (off-container backup rotation verified separately).")