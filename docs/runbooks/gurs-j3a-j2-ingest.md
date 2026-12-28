# Runbook: Quarterly GURS J3A & J2 Ingest (`scripts/geo/ingest-j3a-j2.mts`)

Fail-closed quarterly refresh procedure for:

- **J3A:** `kn155` (`KN_155_OMEJITVE`), `kn156` (`KN_156_POS_REZIMI`), `kn124` (`KN_124_BONITETE`)
- **J2:** `emv128` (`EMV_128_ZONES`), `ev361` (`EV_361_VALUATIONS`)

All runs execute inside `executeFailClosedPipelineRun()` (aborts before swap as `aborted_drop` on >20% row drop) and write provenance to `cadastre.pipeline_run`.

EV 361 streams **only** allowlisted CSV entries (`PARCELA`, `PARC_ENOTA`, `DEL_STAVBE_ENOTA`, `SIF_MODEL`) via `unzip -p`; `OSEBA` and `LASTNIK_POVEZANIH_PARCEL` are never extracted to disk or parsed (ZKN 126 / ZVOP-2).

## 1. Prerequisites

### 1.1 Check Free Disk Space

Check space in `/var/tmp/gurs-j3a-j2` on `andrej-vostro` and on VM 238 (`coolify-db`) before downloading archives or staging EV 361:

```bash
# Local (andrej-vostro)
mkdir -p /var/tmp/gurs-j3a-j2
df -h /var/tmp/gurs-j3a-j2

# Remote database host (VM 238 / coolify-db)
ssh coolify-db 'df -h / /var/lib/docker'
```

### 1.2 Open SSH Tunnel to `coolify-db:5433`

Forward local `127.0.0.1:15433` to `coolify-db:5433` in a separate terminal (or with `-fN`):

```bash
ssh -fN -o ExitOnForwardFailure=yes -L 127.0.0.1:15433:127.0.0.1:5433 coolify-db
```

### 1.3 Export `DATABASE_URL_GEO` Safely (No `source .env`)

Never run `source .env` (it executes arbitrary shell syntax and risks exporting unrelated secrets). Extract only `DATABASE_URL_GEO` and point it at the SSH tunnel:

```bash
export DATABASE_URL_GEO="$(
  node -e '
    const fs = require("node:fs");
    const line = fs.readFileSync(".env", "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("DATABASE_URL_GEO="));
    if (!line) throw new Error("DATABASE_URL_GEO not found in .env");
    let raw = line.slice("DATABASE_URL_GEO=".length).trim();
    if ((raw.startsWith("\"") && raw.endsWith("\"")) || (raw.startsWith("\x27") && raw.endsWith("\x27"))) {
      raw = raw.slice(1, -1);
    }
    const url = new URL(raw);
    url.hostname = "127.0.0.1";
    url.port = "15433";
    process.stdout.write(url.toString());
  '
)"
```

Verify the variable is set without printing its value:

```bash
test -n "$DATABASE_URL_GEO" && echo "DATABASE_URL_GEO is set"
```

## 2. Ingest Commands

### 2.1 Dry-Run (Verify Signed JGP URLs Only)

```bash
pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts \
  --dry-run \
  --only=kn155,kn156,kn124,emv128,ev361
```

### 2.2 Fast Datasets (`kn155`, `kn156`, `kn124`, `emv128`)

Pass `--datum-stanja=YYYY-MM-DD` when GURS publishes an explicit snapshot date:

```bash
pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts \
  --only=kn155,kn156,kn124,emv128 \
  --cache-dir=/var/tmp/gurs-j3a-j2 \
  --datum-stanja=YYYY-MM-DD
```

Without `--datum-stanja`:

- `kn155`, `kn156`, and `kn124` inspect the archive's internal entry names for an explicit `_YYYYMMDD` suffix (e.g. `KN_SLO_OMEJITVE_omejitve_parcel_20261226.zip` → `2026-12-26`). If none is found, `datum_stanja` is recorded as `null` — dates are never fabricated.
- `emv128` and `ev361` fall back to `EMV_128_REF_DATE` / `EV_361_REF_DATE` (`2025-01-01`). Override with `--datum-stanja=YYYY-MM-DD` when a newer reference date is issued.

### 2.3 Full `ev361` Ingest

Streams allowlisted EV 361 CSVs directly from the ZIP into PostgreSQL staging tables (`cadastre.stg_ev361_parcela`, `cadastre.stg_ev361_parc_enota`, batch size `2000`), then runs an in-database `jsonb_agg` swap into `cadastre.parcel_valuation_ren`.

```bash
pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts \
  --only=ev361 \
  --cache-dir=/var/tmp/gurs-j3a-j2
```

(Add `--datum-stanja=YYYY-MM-DD` if overriding `EV_361_REF_DATE`.)

**Operational notes for EV 361:**

- **Timeout-free ingest pool:** `createIngestPgPool()` configures `connectionTimeoutMillis: 30_000`, `query_timeout: 0`, `statement_timeout: 0`, and `idle_in_transaction_session_timeout: 0`. The swap also runs `SET LOCAL statement_timeout = 0`.
- **Staging indexes & planner stats:** Before the `jsonb_agg` upsert, the swap ensures `idx_stg_ev361_parcela_eid` and `idx_stg_ev361_parc_enota_eid` exist and runs `ANALYZE cadastre.stg_ev361_parcela, cadastre.stg_ev361_parc_enota`.
- **Expected swap duration:** ~11–13 minutes for the PostgreSQL swap phase, followed by `TRUNCATE TABLE cadastre.stg_ev361_parcela, cadastre.stg_ev361_parc_enota`.

### 2.4 `--swap-only` Recovery (`ev361`)

If streaming finished populating staging tables but the swap step failed (e.g. tunnel drop), resume the swap without re-downloading or re-streaming the ZIP:

```bash
pnpm --filter @repo/worker exec tsx ../../scripts/geo/ingest-j3a-j2.mts \
  --only=ev361 \
  --swap-only \
  --cache-dir=/var/tmp/gurs-j3a-j2
```

## 3. Post-Ingest Verification (Node `pg` via `@repo/db`, no `psql` required)

Run from the monorepo root with `DATABASE_URL_GEO` exported and the SSH tunnel active:

```bash
node --input-type=module <<'EOF'
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pg = require(require.resolve("pg", {
  paths: [path.resolve("packages/db")],
}));

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL_GEO });
try {
  // 1. Latest pipeline_run status, row counts, and datum_stanja per J3A/J2 dataset
  const latestRuns = await pool.query(`
    SELECT DISTINCT ON (dataset_key)
      dataset_key, status, prev_row_count, row_count, datum_stanja::text,
      started_at::text, finished_at::text, error_text
    FROM cadastre.pipeline_run
    WHERE dataset_key IN (
      'KN_155_OMEJITVE',
      'KN_156_POS_REZIMI',
      'KN_124_BONITETE',
      'EMV_128_ZONES',
      'EV_361_VALUATIONS'
    )
    ORDER BY dataset_key, started_at DESC
  `);
  console.log("=== Latest J3A/J2 pipeline_run ===");
  console.table(latestRuns.rows);

  // 2. Stuck 'running' rows across J3A/J2 datasets
  const stuck = await pool.query(`
    SELECT id, dataset_key, status, started_at::text
    FROM cadastre.pipeline_run
    WHERE status = 'running'
      AND dataset_key IN (
        'KN_155_OMEJITVE',
        'KN_156_POS_REZIMI',
        'KN_124_BONITETE',
        'EMV_128_ZONES',
        'EV_361_VALUATIONS'
      )
    ORDER BY started_at ASC
  `);
  console.log(`=== Stuck 'running' rows: ${stuck.rows.length} ===`);
  if (stuck.rows.length > 0) console.table(stuck.rows);

  // 3. EMV 128 value_level (DBF ST_RAVNI) range and zero check
  const emvCheck = await pool.query(`
    SELECT
      count(*)::bigint AS total_rows,
      min(value_level) AS min_st_ravni,
      max(value_level) AS max_st_ravni,
      count(*) FILTER (WHERE value_level = 0)::bigint AS zero_rows
    FROM cadastre.emv_zones
  `);
  console.log("=== cadastre.emv_zones ST_RAVNI (value_level) check ===");
  console.table(emvCheck.rows);

  // 4. EV 361 staging table sizes (should be empty / minimal after swap TRUNCATE)
  const stagingSizes = await pool.query(`
    SELECT
      rel.oid::regclass::text AS table_name,
      pg_size_pretty(pg_total_relation_size(rel.oid)) AS total_size,
      pg_total_relation_size(rel.oid)::bigint AS total_bytes
    FROM pg_class rel
    JOIN pg_namespace ns ON ns.oid = rel.relnamespace
    WHERE ns.nspname = 'cadastre'
      AND rel.relname IN ('stg_ev361_parcela', 'stg_ev361_parc_enota')
    ORDER BY rel.relname
  `);
  console.log("=== EV 361 staging table sizes ===");
  console.table(stagingSizes.rows);
} finally {
  await pool.end();
}
EOF
```

Expected checks:

- Every J3A/J2 dataset has latest `status = 'swapped'`, matching `row_count`, and non-null `datum_stanja`.
- Zero stuck `'running'` rows.
- `cadastre.emv_zones` has valid `min_st_ravni` / `max_st_ravni` and `zero_rows = 0`.
- `cadastre.stg_ev361_parcela` and `cadastre.stg_ev361_parc_enota` are truncated after a successful swap (tiny `total_size`).

### 3.1 Cleanup Local Cache

After verification passes, remove cached ZIPs and extracted shapefiles:

```bash
rm -rf /var/tmp/gurs-j3a-j2
```

## 4. PDF v4 Cache Behavior

PDF v4 uses a single unified deterministic SHA-256 cache key (`computeReportPayloadKey()` in `apps/ui/src/lib/pdf-v4/report-cache.ts`) shared by both S3 (`pdf/v4/<REPORT_V4_RENDERER_VERSION>/<key>.pdf`) and `cadastre.report_cache`.

- **Auto-bypass on J3A/J2 refresh:** `computeDataFingerprint()` includes J3A/J2 row IDs, EV 361 valuation fields, and provenance sidecars (`datum_stanja`, `pipeline_run_id`). After a successful swap, affected parcels automatically miss the old cache entry and re-render — no manual cache purge is needed.
- **`REPORT_V4_RENDERER_VERSION`:** Currently `"pdf-v4-3pass-2.8.0"`. Bump it only when the PDF layout or renderer itself changes; routine quarterly data refreshes do **not** require a version bump.
