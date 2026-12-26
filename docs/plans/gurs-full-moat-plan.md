# Geopodatki — Full GURS Data Moat Plan (Tiers 1–3 + Public-Sector Readiness)

> **Executive Summary, ROI Matrix & Live Sprint Tracker:** [gurs-moat-executive-tracker.md](./gurs-moat-executive-tracker.md) _(single source of truth for architect review & sprint progress)_

> **Status:** Draft for Architect Review (READ-ONLY audit complete; zero code, schema, `.env`, or production DB changes made)
> **Audit Date:** 2026-12-26
> **Target Environment:** `coolify-db` (`192.168.200.238`) · `geopodatki-geo-db` (`geopodatki_geo`, PostGIS) · `geopodatki-worker` · `apps/ui` · `apps/control-plane`

---

## 0. Phase 0 — Live Capacity & Root-Cause Audit

### 0.1 `coolify-db` (`192.168.200.238`) Hardware & Capacity Measurements

Measured via read-only SSH (`ssh coolify-db` as `mojsluga`):

| Metric                                                               | Live Value                                                                                                                                                  | Assessment                                                                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Root / Docker disk** (`/dev/sda2`, shared `/` + `/var/lib/docker`) | **32 GB total · 25 GB used · 4.9 GB free (84% used)**                                                                                                       | **CRITICAL BLOCKER** — cannot stage or ingest full-Slovenia PostGIS data (J2/J3/J4)                     |
| **Actual measured Docker/DB footprint**                              | `geopodatki_geo` DB: **958 MB** (`1.8 GB` volume) · shared with `postgres-data-oxznwj4rri9ehqmcl0bdmmml` (**12 GB**) + unrotated container log (**1.3 GB**) | Root cause of 84% disk usage is sibling DB + unrotated logs, not `geopodatki_geo` itself                |
| **RAM**                                                              | **3.3 GiB total** · 866 MiB used · 230 MiB free · 2.7 GiB buff/cache · **2.5 GiB available**                                                                | **TIGHT** — sufficient for J1 only; insufficient for full-SL GiST index builds (`KN` + `ZK GJI` + `EV`) |
| **Swap**                                                             | 3.8 GiB total · 164 MiB used · 3.7 GiB free                                                                                                                 | Healthy headroom for current footprint                                                                  |
| **CPU**                                                              | **2 vCPUs**                                                                                                                                                 | Adequate for batched ingest; slow for parallel GiST builds / `ST_Distance` bulk backfills               |
| **CLI access note**                                                  | `mojsluga` does not have `docker` group membership or passwordless `sudo` (`permission denied` on `/var/run/docker.sock`)                                   | Provision read-only `agy_ro` role for ongoing diagnostics (see §1.2)                                    |

#### Concrete Single-Step Proxmox Upgrade Recommendation (Before J2/J3)

Instead of a multi-step resize, perform **one clean Proxmox upgrade before Sprint J2/J3**:

- **Dedicated VirtIO-SCSI block disk:** **`200–250 GB` SSD/NVMe** formatted `ext4` or `xfs` for `PGDATA` (**never** run live PostgreSQL `PGDATA` over raw NFS/SMB).
- **RAM:** **`12–16 GB RAM`** (covers full-Slovenia GiST + trigram index builds and PostgreSQL `shared_buffers` / `work_mem`).
- **CPU:** **`4 vCPU`** (parallel workers for `VACUUM`, index creation, and `ST_Distance` proximity materialization).
- **TrueNAS NFS (cold storage only):** Mount NFS strictly for cold GURS archive staging (`.zip` / `.gpkg` downloads) and `pg_dump` backups — never for active `PGDATA` or staging tables.
- **Docker log rotation:** Configure daemon-level log rotation immediately (`max-size: 50m`, `max-file: 3`) to eliminate the `1.3 GB` unrotated container log and prevent recurrence.
- **Note on Sprint J1:** J1 adds only `+0.4–0.8 GB` and can be coded/dry-run immediately (and loaded safely once log rotation frees disk headroom).

---

### 0.2 Root-Cause Findings for the 3 Live `admin.geopodatki.si` Issues

#### Finding 1 — `Občine z ETN (n ≥ 5)` displays `5` (despite `4,332` rows across `154` municipalities)

- **File:** [`apps/control-plane/src/app/api/ops/datasets/route.ts`](../../apps/control-plane/src/app/api/ops/datasets/route.ts) lines 88–101
- **Root cause:** The SQL query performs an `INNER JOIN` between `cadastre.etn_sales` and `cadastre.parcel_public_view` on `ko_id`:
  ```sql
  SELECT count(*)::int AS cnt
  FROM (
    SELECT p.municipality
    FROM cadastre.etn_sales e
    INNER JOIN (
      SELECT DISTINCT ko_id, municipality
      FROM cadastre.parcel_public_view
      WHERE municipality IS NOT NULL
    ) p ON p.ko_id = e.ko_id
    WHERE e.price_eur_m2 IS NOT NULL
    GROUP BY p.municipality
    HAVING count(*) >= 5
  ) t
  ```
  Because `cadastre.parcel_public_view` currently holds only a **48-row sample**, the `INNER JOIN` discards all ETN transactions outside the handful of `ko_id`s present in that sample — collapsing 154 municipalities down to `5`.
- **Note:** `apps/ui/src/lib/obcine-stats.ts` (line 411) already notes that municipality stats should NOT depend on `parcel_public_view` having rows.
- **Fix (Sprint J1):** Join `cadastre.etn_sales` against a complete `ko_id -> municipality_code` reference (from `RPE`/`KO` lookup table or `cadastre.etn_sales.municipality_code` / `ST_Covers` against `municipality_preemption`), **never** the partial `parcel_public_view` sample.

#### Finding 2 — `cadastre.dataset_snapshot` shows `opn_eup = 20,395` while `opn_eup_zones` has `35,513` rows

- **File:** [`apps/worker/src/s51-etl-ingest.ts`](../../apps/worker/src/s51-etl-ingest.ts) lines 1405–1468 (`runOpnEupHashGuard`)
- **Root cause:** The hash-guard job filters `cadastre.opn_eup_zones` to `WHERE municipality_code = ANY(URBAN_MUNICIPALITY_CODES)` (12 urban municipalities = `20,395` rows), then writes `rowCount: rows.length` straight into `cadastre.dataset_snapshot` under `dataset_key = 'opn_eup'`. The remaining ~15,118 rows belong to non-urban municipalities loaded separately, causing the snapshot counter to underreport total table rows.
- **Fix (Sprint J1):** Either record `rowCount` from `SELECT count(*)::int FROM cadastre.opn_eup_zones` for `opn_eup` (and store urban-only count under a distinct key such as `opn_eup_urban_12`), or clearly label the snapshot metric as `opn_eup_12_mestnih`.

#### Finding 3 — Hardcoded `(CC BY 4.0)` attribution for GURS datasets + `PISRS HTTP 404`

- **Hardcoded `CC BY 4.0` locations (representative; full grep list verified across `apps/` and `packages/`):**
  - **Worker ingest & tests:**
    - `apps/worker/src/s51-etl-ingest.ts` (lines 187, 277, 550, 558, 1261, 1269, 1362)
    - `apps/worker/src/s50-open-datasets-ingest.ts` (lines 5, 30)
    - `apps/worker/src/wave-b-ingest.ts` (line 15)
    - `apps/worker/src/__tests__/s48-wave-b-ingest.test.ts`, `s50-open-datasets-ingest.test.ts`
  - **Schemas & contracts:**
    - `packages/mod-cadastre/src/db/schema.ts` (lines 363, 432 — column defaults)
    - `packages/mod-cadastre/src/contracts/elaborate-v1.ts` (line 193 — `z.literal("CC BY 4.0")`)
    - `packages/mod-cadastre/src/contracts/parcel-report-v1.ts` (lines 127, 150)
    - `packages/mod-cadastre/src/adapters/dof-epochs.ts` (line 48)
  - **UI, PDF, legal & SEO surfaces:**
    - `apps/ui/content/pravno/viri.mdx` (lines 15, 19, 23, 27, 31, 35, 39, 43–49)
    - `apps/ui/content/pravno/pogoji.mdx` (lines 36, 40)
    - `apps/ui/public/search-index.json` (lines 7, 10, 37)
    - `apps/ui/src/app/[locale]/(marcom)/pravno/page.tsx`, `pravno/[slug]/page.tsx`
    - `apps/ui/src/app/[locale]/(marcom)/vodnik/page.tsx`, `vodnik/[slug]/page.tsx`
    - `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts` (line 393)
    - `apps/ui/src/app/llms-full.txt/route.ts` (line 28)
    - `apps/ui/src/lib/canonical-subject.ts` (lines 160, 168, 232, 240)
    - `apps/ui/src/lib/slovar-terms.ts` (lines 348, 372, 420)
    - `apps/ui/src/lib/unicode-summary-pdf.ts` (lines 331, 857, 858, 872)
    - `apps/ui/src/lib/pdf-v4/layout-engine.ts` (lines 1676–1677)
  - **Note:** Non-GURS datasets that genuinely publish under CC BY 4.0 / OPSI should retain their verified license; **all GURS datasets (`KN`, `RPE`, `RN`, `ETN`, `EV`/`REN`, `EMV`, `DMR1`, `DOF025`, `ZK GJI`, `OPT`)** must use accurate attribution referencing GURS _Splošni pogoji uporabe geodetskih podatkov_ (and `ZMVN-1` for `EV`/`EMV`).
- **`PISRS check failed: PISRS HTTP 404` root cause:**
  - `apps/worker/src/pisrs-watch.ts:5` defaults to `https://pisrs.si/api/predpis/ZAKO8244` (with **no auth token**).
  - `apps/worker/src/legislative-dataset-watchdog.ts:7` defaults to `https://pisrs.si/api`.
  - The official PISRS external REST API base URL is **`https://pisrs.si/extapi`** (OpenAPI/Swagger at `https://pisrs.si/swagger`), requires an SVZ-issued bearer token (`POST /api-access/request-access` → `PISRS_API_TOKEN`), and serves regulation lists at paths such as `GET /predpis/register-predpisov/seznam` and `GET /predpis/predpisi-v-pripravi/seznam`. Calling `/api/predpis/ZAKO8244` hits a nonexistent path and returns `HTTP 404`.
  - **Fix (Sprint J1):** Unify `pisrs-watch.ts` with `legislative-dataset-watchdog.ts` on `https://pisrs.si/extapi` + `PISRS_API_TOKEN`, skip gracefully when token is unset, and update `apps/control-plane` alert copy. **In parallel with Sprint J1:** submit the official SVZ PISRS `extapi` access request via [`https://pisrs.si/swagger`](https://pisrs.si/swagger) (`POST /api-access/request-access`).

---

### 0.3 Inventory of Existing Database Tables (Reuse-First Assessment)

From `packages/db/drizzle/*`, `packages/mod-cadastre/drizzle/*`, and `packages/mod-ops/drizzle/*`:

| Schema          | Existing Table / View                                                                                                                             | Current Purpose                                                                                             | Reuse Strategy in J1–J5                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `cadastre`      | `parcels`, `buildings`, `building_parts`, `building_parcels`                                                                                      | Core `KN` cadastre (`cadastre_stg.*` mirror + atomic cutover function in `0001`)                            | **Reuse in J3** — scale from 48-row sample to full national `KN` via existing `cadastre_stg` swap                                             |
| `cadastre`      | `parcel_public_view`                                                                                                                              | PII-free public read view over `parcels`                                                                    | **Reuse** — automatically reflects full national `KN` once `cadastre.parcels` is populated                                                    |
| `cadastre`      | `address_search`                                                                                                                                  | `RN`/`RPE` address search (`sl_unaccent` + `gin_trgm_ops`)                                                  | **Reuse in J3** — populate full national `RN` + `RPE`                                                                                         |
| `cadastre`      | `deli_stavb`, `prostori`                                                                                                                          | Building parts & rooms (`ADR-04`)                                                                           | **Reuse in J3** — expand nationwide                                                                                                           |
| `cadastre`      | `zoning_nrp`, `restrictions`, `protection_regime`                                                                                                 | Land use, restrictions, water/forest/heritage regimes                                                       | **Reuse in J3** — populate `154–156` regimes                                                                                                  |
| `cadastre`      | `etn_sales`                                                                                                                                       | Verified market sales (`CHECK (is_market = true)`, `EPSG:3794`)                                             | **Reuse in J1** — extend `2021–2026`, clean 10 old seed rows; add separate table/type for land deals without polluting apartment/house `€/m²` |
| `cadastre`      | `etn_rentals`                                                                                                                                     | Verified market rentals (`CHECK (is_market = true)`, `EPSG:3794`)                                           | **Reuse directly in J1** — already exists with matching indexes!                                                                              |
| `cadastre`      | `etn_market_medians`                                                                                                                              | Aggregated medians (`UNIQUE (municipality_code, ko_id, property_type, period_label)`)                       | **Reuse in J1** — add `p25`/`p75`, yield, and land property types (already has `p25_eur_m2`, `p75_eur_m2`, `sample_count`)                    |
| `cadastre`      | `parcel_valuation_ren`                                                                                                                            | Mass appraisal (`EV`/`REN`)                                                                                 | **Reuse in J2** — verify column mapping to `ZMVN-1` `EV` `361` & extend if needed (add `emv_zone_id`, `ev_model_code`, `as_of`)               |
| `cadastre`      | `parcel_utility_proximity`                                                                                                                        | Utility distances (`road`, `water`, `wastewater`, `electricity`, `gas`, `telecom`) + `fn_utility_profile()` | **Reuse in J4** — populate from `ZK GJI` `301` & `OPT` `302`                                                                                  |
| `cadastre`      | `parcel_telecom`                                                                                                                                  | Broadband / FTTH metrics                                                                                    | **Reuse in J4** — extend with `OPT` `302` termination distance & manager (`upravljavec`)                                                      |
| `cadastre`      | `opn_eup_zones`, `opn_decree_articles`, `opn.parcel_eligibility`                                                                                  | OPN polygons, decree text, cached eligibility                                                               | **Reuse** — fix `opn_eup` snapshot count in J1                                                                                                |
| `cadastre`      | `drsv_flood`, `drsv_vvo`, `geozs_landslide`, `arso_seismic`, `arso_noise_contours`, `mope_eiz`, `zces2_road_corridors`, `municipality_preemption` | Hazard, energy, road, pre-emption layers                                                                    | **Reuse in J3/J5** — drive watchlist alerts & parcel flags                                                                                    |
| `cadastre`      | `dataset_snapshot`                                                                                                                                | INV-09 provenance registry (`as_of`, `cadence_days`, `row_count`, `snapshot_id`)                            | **Reuse in J1–J5** — canonical source for UI/PDF/API provenance stamps                                                                        |
| `cadastre_meta` | `snapshot_registry`, `parcel_change_log`, `legalization_regime`, `legalization_verification_log`                                                  | Snapshot history, change log, GZ-1 regime & PISRS watch                                                     | **Reuse in J1/J5** — powers report verification & PISRS watch fix                                                                             |
| `core`          | `brand_entitlements`, `domain_events`                                                                                                             | Modular entitlements & transactional outbox                                                                 | **Reuse in J5** — gate institutional/gov portal tier & watchlist notifications                                                                |
| `ops`           | `api_key`, `saved_parcel`, `company`, `company_member`, `company_audit_log`                                                                       | B2B API keys, saved parcels, org seats, audit log                                                           | **Reuse in J5** — metered Verified Data API, institutional seats, audit trails                                                                |

---

## 1. Cross-Cutting Requirements (Mandatory in Every Sprint)

### 1.1 Factual Transparency & Legal Disclaimers (UI + PDF + `/vodniki` + API)

- **Strict Separation of GURS ETN vs. GURS EV:**
  - **GURS ETN** (_Evidenca trga nepremičnin_): _dejanski sklenjeni tržni posli_, strictly filtered to verified `TRZNOST_POSLA = 1` (`is_market = true`). Always explicitly disclose GURS **`V preverjanju` (`TRZNOST_POSLA = 5`) verification lag** across UI, PDF, API, and `/vodniki`: _»GURS najnovejše posle (zlasti 2025/2026) najprej označi kot 'V preverjanju' (`TRZNOST_POSLA = 5`). Geopodatki.si izračunava mediane izključno iz potrjenih tržnih poslov (`TRZNOST_POSLA = 1`) — brez nepreverjenega šuma in brez AI ugibanja.«_
  - **GURS EV** (_Posplošena vrednost nepremičnin_): _modelna državna ocena po ZMVN-1, ki pogosto odstopa od dejanskih tržnih cen_. Never mix EV into ETN medians or vice versa.
- **Universal Disclaimer String (UI badges, PDF footers, API metadata, `/vodniki`):**
  > _"Neposredni uradni državni podatki brez AI ugibanja — informativni pregled, ni uradna individualna cenitev ali pravno mnenje."_
- **Accurate Attribution:** Replace inaccurate GURS `(CC BY 4.0)` labels with official GURS _Splošni pogoji uporabe geodetskih podatkov_ citations (plus `ZMVN-1` for `EV`/`EMV`) and embed exact `as_of` + `snapshot_id` provenance from `cadastre.dataset_snapshot` in every UI card, PDF footer, and API response.

### 1.2 Security & Operational Resilience

- **Least-Privilege DB Roles:**
  - `agy_ro`: `SELECT`-only on `cadastre.*`, `cadastre_meta.*`, `ops` non-PII views (for diagnostics & read-only audits; zero write privileges).
  - `gurs_ingest_rw`: scoped `INSERT/UPDATE/DELETE/TRUNCATE` on `cadastre_stg.*` and upsert-only on target `cadastre.*` staging/ingest tables + `cadastre.dataset_snapshot`.
  - **Zero** production owner/superuser credentials in workspace `.env` files.
- **Automated Weekly GURS JGP Sync (`geopodatki-worker`):**
  - Egress via SI IP with `Mozilla/5.0` User-Agent and throttled `sleep` between downloads.
  - Atomic download (`.part` -> checksum verify -> rename `.zip`).
  - Staging-table swap (`cadastre_stg.*` -> `cadastre.*`) or batched `ON CONFLICT` upserts (`batchSize = 1000–5000`) for **zero downtime**.
  - Failure isolation: abort swap on row-count drop > 20% vs previous snapshot; alert Control Plane via `core.cron_state`.

---

## 2. Sprint-by-Sprint Engineering Roadmap

```mermaid
flowchart LR
  P0["Phase 0: Audit (Done)"] --> J1["Sprint J1: ETN 2021-2026 + Land + Rents + Reality Check"]
  P0 --> SVZ["Parallel: Request SVZ PISRS extapi token"]
  J1 --> UP["Single Proxmox Upgrade: 200-250G VirtIO-SCSI, 12-16G RAM, 4 vCPU + Log Rotation"]
  UP --> J2["Sprint J2: EV 361 + EMV 128 + Market Gap"]
  J2 --> J3["Sprint J3: National KN + Legal/Soil Blockers + RN/RPE"]
  J3 --> J4["Sprint J4: ZK GJI 301 + OPT 302 Utility Proximity"]
  J4 --> J5["Sprint J5: B2B & Public-Sector Moats + Docs"]
```

### Sprint J1 — ETN Full Coverage, Rents, Land & Reality Check (Tier 1)

**Estimated storage delta:** `+0.4 – 0.8 GB` · **Target audiences:** Private buyers, real estate investors, agencies, municipalities

1. **Live Bug Fixes & Hygiene:**
   - Fix `Občine z ETN (n ≥ 5)` query in `apps/control-plane/src/app/api/ops/datasets/route.ts` to join against complete `ko_id -> municipality_code` reference (not 48-row `parcel_public_view`).
   - Fix `opn_eup` snapshot count in `apps/worker/src/s51-etl-ingest.ts` (`runOpnEupHashGuard`).
   - Replace hardcoded GURS `CC BY 4.0` strings across worker, contracts, UI, PDF, `/pravno`, `/vodniki` with GURS _Splošni pogoji_ / `ZMVN-1` attribution.
   - Fix `apps/worker/src/pisrs-watch.ts` to use `https://pisrs.si/extapi` + `PISRS_API_TOKEN` (unify with `legislative-dataset-watchdog.ts`).
   - Clean up the 10 legacy seed rows in `cadastre.etn_sales` (dry-run `SELECT` verification before delete, snapshot backup first).
2. **ETN Sales (`321`) `2021–2026` + Land Separation:**
   - Extend pull/ingest to `2021–2026` for 5-year trend & market liquidity (transaction counts per year).
   - Ingest `ZEMLJISCA` into `cadastre.etn_land_sales` (separate from apartment/house `€/m²` so land prices never pollute residential benchmarks), categorized into _stavbna / kmetijska / gozdna zemljišča_.
3. **ETN Rents (`127/322`, `2021–2026`) → Rental Yield:**
   - Ingest into existing `cadastre.etn_rentals`.
   - Compute official **Gross Rental Yield (`%`)** = `(median_rent_eur_m2_month * 12) / median_sale_eur_m2 * 100` and **Payback Years** per municipality/KO (guarded by `n ≥ 5` on **both** sales and rentals).
4. **Product Surfaces:**
   - Launch **"Preveri realno ceno"** widget (Asking Price vs. Verified ETN P25 / Mediana / P75) on `/obcine/[slug]` and PDF reports.
   - Add 5Y trend sparklines & liquidity counts on `/obcine/[slug]` and PDF reports.
   - Display explicit GURS verification lag badge for `2025/2026`.

**Proposed DDL (J1 — additive only):**

- `cadastre.etn_land_sales` (same provenance pattern as `etn_sales`, `land_use_category IN ('stavbno', 'kmetijsko', 'gozdno', 'drugo')`, `price_eur_m2`, `contract_date`, `geom geometry(Point, 3794)`).
- `cadastre.municipality_ko_ref` (`ko_id integer PRIMARY KEY`, `ko_name text`, `municipality_code text`, `municipality_name text`) — lightweight lookup table eliminating dependence on `parcel_public_view` for ETN & snapshot rollups.
- `cadastre.etn_yield_benchmarks` (or extend `cadastre.etn_market_medians` with nullable `gross_yield_pct`, `payback_years`, `rent_sample_count`, `sale_sample_count`, `has_verification_lag_warning`).

---

### Sprint J2 — GURS Mass Valuation (`EV` `361` + `EMV` `128`) & Valuation vs. Market Gap (Tier 2A)

**Prerequisite:** `coolify-db` upgraded to **150 GB+ disk, 12–16 GB RAM, 4 vCPU**
**Estimated storage delta:** `+8 – 18 GB` (raw + normalized + GiST indexes + staging headroom)

1. **Ingest `EV` (`361`) & `EMV` (`128`, 2025):**
   - Populate existing `cadastre.parcel_valuation_ren` (reusing S50 schema) with parcel/building-part `EV` records.
   - Ingest `EMV` valuation zones (polygons, `EPSG:3794`) into `cadastre.emv_valuation_zones`.
2. **Side-by-Side Comparison (`GURS EV` vs. `Verified ETN Median`):**
   - Compute spread `%` and `€/m²` gap per municipality/KO/property type.
   - Display **mandatory statutory-model callout**: _EV is a mass-appraisal model under ZMVN-1 and frequently diverges from realized ETN market prices._

**Proposed DDL (J2):**

- `cadastre.emv_valuation_zones` (`id`, `zone_code`, `model_code`, `zone_level`, `reference_year`, `geom geometry(MultiPolygon, 3794)`, `snapshot_id`, `as_of`).
- `ALTER TABLE cadastre.parcel_valuation_ren` — add `emv_zone_code text`, `ev_model_code text`, `as_of date`, `snapshot_id uuid`.

---

### Sprint J3 — National `KN` Cadastre, Legal/Soil Blockers & `RN`/`RPE` (Tier 2B)

**Estimated storage delta:** `+35 – 65 GB` (peak during atomic `cadastre_stg` swap: up to `2×` table size for parcels/buildings/deli_stavb)

1. **Full National `KN` (`121`–`126`, `154`–`156`) + `RN`/`RPE`:**
   - Replace 48-row `parcel_public_view` sample with full national `KN`:
     - `121–122`: buildings (_Stavbe_, group `121`) and parcels (_Parcele_, group `122`) including **legal-entity owners** (strictly non-PII corporate/municipal/state entities only — defense-in-depth guardrail asserting **zero natural-person PII columns** on `121`/`122`; GDPR/ZVOP-2 compliant, private individuals remain excluded!).
     - `123`: `deli_stavb`, `prostori` (reusing `cadastre.deli_stavb`, `cadastre.prostori`).
     - `124`: agricultural soil score (_boniteta zemljišča_).
     - `125`: actual use (_dejanska raba_).
     - `126`: _Sloj namenske rabe_ (land-use layer — **not** ownership).
     - `154–156`: _območja zahtevanih soglasij_ (subdivision consent `155`), water/forest protection regimes (`156`).
2. **Automated Parcel Risk & Ownership Flags:**
   - Auto-flag subdivision consent areas (`155`).
   - Auto-flag water/forest protection regimes (`156`).
   - Surface agricultural _boniteta_ score (`124`).
   - Surface adjacent legal-entity / municipal / state ownership (e.g. _občina_, _RS_, _Sklad kmetijskih zemljišč_) for pre-emption & public-sector workflows.

**Proposed DDL (J3):**

- `cadastre.parcel_boniteta` (`parcel_eid text`, `boniteta_score smallint`, `area_m2 numeric`, `snapshot_id uuid`).
- `cadastre.legal_entity_ownership` (`parcel_eid text`, `entity_name text`, `registration_no text`, `entity_type text CHECK (entity_type IN ('municipality', 'state', 'public_fund', 'company', 'other_legal'))`, `ownership_share_pct numeric(5,2)`, `is_public_sector boolean`, `snapshot_id uuid`, `as_of date`) — **strictly legal entities only, zero natural-person PII**.
- `cadastre.consent_zones` (`id uuid`, `zone_type text` e.g. `subdivision_consent_155`, `water_regime_156`, `forest_regime_156`, `legal_ref text`, `authority text`, `geom geometry(MultiPolygon, 3794)`, `snapshot_id uuid`).

---

### Sprint J4 — Public Utilities & Fiber Proximity (`ZK GJI` `301` + `OPT` `302`) (Tier 2C)

**Prerequisite:** `coolify-db` upgraded to **200–250 GB disk, 16 GB RAM, 4–6 vCPU**
**Estimated storage delta:** `+25 – 55 GB` (raw GeoPackages processed in tmpfs/scratch disk and cleaned after load + normalized vector tables + GiST indexes)

1. **Ingest `ZK GJI` (`301`) & `OPT` (`302`):**
   - Load active utility lines/nodes (water, sewage, roads, electricity, gas) from GeoPackage into `cadastre.utility_network_gji` (filtering out abandoned infrastructure where `opuscenost = true`).
   - Load telecom/fiber termination points (`OPT` `302`) into `cadastre.opt_fiber_points` with manager (_upravljavec_) names.
2. **PostGIS Nearest-Distance Metrics & Map Overlays:**
   - Populate existing `cadastre.parcel_utility_proximity` (reusing `fn_utility_profile()`) and `cadastre.parcel_telecom` with nearest distance in meters, intersection flag, and operator name.
   - Serve lightweight vector tiles / GeoJSON bounding-box overlays for map views.

**Proposed DDL (J4):**

- `cadastre.utility_network_gji` (`id bigserial`, `kind text`, `operator text`, `is_underground boolean`, `is_active boolean`, `geom geometry(Geometry, 3794)`, `snapshot_id uuid`, `as_of date`).
- `cadastre.opt_fiber_points` (`id bigserial`, `operator text`, `tech_type text`, `capacity_class text`, `geom geometry(Point, 3794)`, `snapshot_id uuid`, `as_of date`).
- `ALTER TABLE cadastre.parcel_telecom` — add `nearest_opt_m numeric(10,2)`, `opt_operator text`, `opt_as_of date`.

---

### Sprint J5 — B2B & Public-Sector Moats (Tier 3)

**Target audiences:** Real estate agencies, banks/appraisers, **občine, upravne enote, ministries**

1. **"Geopodatki Preverjeno" Tamper-Evident Verification Link:**
   - Public verification route (`/preveri/[token]`) with QR code on PDF reports.
   - Stores SHA-256 hash of canonical report JSON + exact `cadastre.dataset_snapshot` IDs & `as_of` timestamps + `legal_rules_sha256` so external institutions (_občine_, _upravne enote_, banks) can verify a PDF has not been altered and inspect the exact register state at generation time.
2. **Weekly Register Watchlist Alerts:**
   - Reuse `ops.saved_parcel` + `core.domain_events` outbox + Stripe Pro / institutional seats.
   - Trigger alerts on: new verified ETN deals in watched KO, municipal pre-emption decree changes (`cadastre.municipality_preemption`), and `V preverjanju` -> verified status flips.
3. **Metered Verified Data API + Institutional / Gov Portal Tier:**
   - Reuse `ops.api_key`, `core.brand_entitlements`, `ops.company`, and `ops.company_audit_log`.
   - Scoped API keys (rate limits, dataset scopes, usage metering, audit logs).
   - Institutional portal tailored for _občine_, _upravne enote_, and ministries: SLA/uptime provenance export, batch KO reports, SEPA invoice billing, RBAC seats.
4. **Full Documentation Updates:**
   - `/vodniki`: ETN vs. EV methodology, GURS _Splošni pogoji_, verification lag, rental yield formula, data freshness schedule.
   - API docs (OpenAPI/Swagger), Control Plane runbooks, and updated `/pravno/viri` + `/pravno/pogoji`.

**Proposed DDL (J5):**

- `ops.report_verification_stamp` (`token text PRIMARY KEY`, `subject_key text`, `report_sha256 text`, `snapshot_manifest_json jsonb`, `legal_rules_sha256 text`, `issued_at timestamptz`, `expires_at timestamptz`, `revoked_at timestamptz`).
- `ops.watchlist_subscription` (`id uuid PRIMARY KEY`, `company_id uuid`, `user_id text`, `watch_type text CHECK (watch_type IN ('ko_etn', 'preemption_decree', 'parcel_status'))`, `target_key text`, `last_event_at timestamptz`, `active boolean DEFAULT true`).
- `ops.api_usage_log` (`id bigserial`, `api_key_id uuid`, `endpoint text`, `status_code smallint`, `billable_units integer`, `created_at timestamptz`).

---

## 3. Storage & Capacity Summary Across Sprints

| Sprint                      | Key Datasets / Tables                                                                                                                            | Est. Net DB + Index Growth      | Peak Staging Disk                           | Required `coolify-db` Spec                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| Baseline (today)            | `geopodatki_geo` **958 MB** (`1.8 GB` vol) + sibling `postgres-data-oxznwj4rri9ehqmcl0bdmmml` (**12 GB**) + unrotated container log (**1.3 GB**) | `25 GB / 32 GB` VM disk (84%)   | —                                           | Apply Docker log rotation (`50m × 3`) + single Proxmox upgrade before J2/J3       |
| **J1**                      | ETN `2021–2026` sales, land, rents, `municipality_ko_ref`                                                                                        | `+0.4 – 0.8 GB`                 | `+1 GB` (tmp/cold)                          | Current VM (after log cleanup)                                                    |
| **J2**                      | `EV` (`361`) + `EMV` (`128`)                                                                                                                     | `+8 – 18 GB`                    | `+20 GB` (TrueNAS NFS cold archives)        | **Single upgrade: 200–250 GB VirtIO-SCSI (`ext4`/`xfs`) · 12–16 GB RAM · 4 vCPU** |
| **J3**                      | Full national `KN` (`121–126`, `154–156`) + `RN`/`RPE`                                                                                           | `+35 – 65 GB`                   | `+60 GB` (staging swap peak on VirtIO-SCSI) | Same upgraded VM                                                                  |
| **J4**                      | `ZK GJI` (`301`) + `OPT` (`302`) + proximity                                                                                                     | `+25 – 55 GB`                   | `+40 GB` (cold GeoPackages on TrueNAS NFS)  | Same upgraded VM                                                                  |
| **J5**                      | Verification stamps, watchlists, API usage logs                                                                                                  | `+1 – 3 GB / yr`                | negligible                                  | Same upgraded VM                                                                  |
| **Total Projected (J1–J5)** | Full Slovenia PostGIS Data Moat                                                                                                                  | **`~70 – 142 GB` DB + indexes** | + WAL / backups on TrueNAS NFS              | **200–250 GB VirtIO-SCSI SSD/NVMe · 12–16 GB RAM · 4 vCPU**                       |

---

## 4. Key Risks & Mitigations

| Risk                                                        | Severity               | Mitigation                                                                                                                                                                                                                                    |
| ----------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`coolify-db` disk exhaustion (84% used today)**           | **Critical**           | Immediate Docker log rotation (`max-size: 50m`, `max-file: 3`) + single Proxmox upgrade (`200–250 GB` dedicated VirtIO-SCSI `ext4`/`xfs`, `12–16 GB RAM`, `4 vCPU`) before J2/J3. TrueNAS NFS strictly for cold archives & `pg_dump` backups. |
| **RAM OOM during full-SL GiST index creation**              | **High**               | Upgrade RAM to 12–16 GB before J2; set conservative `maintenance_work_mem` per session; build indexes sequentially after bulk load.                                                                                                           |
| **Mixing EV (model) with ETN (market)**                     | **High (Legal/Trust)** | Physically separate tables, distinct UI badges, mandatory ZMVN-1 disclaimer, automated contract tests forbidding EV fallback inside ETN median queries.                                                                                       |
| **GDPR / ZVOP-2 exposure in `KN` `121`/`122`**              | **High (Legal)**       | Defense-in-depth allowlist: assert zero natural-person PII columns on `KN` groups `121` (Stavbe) and `122` (Parcele). Ingest only legal entities (companies, municipalities, state funds). Drop natural-person fields before staging insert.  |
| **GURS JGP download throttling / partial ZIPs**             | **Medium**             | SI IP, `Mozilla/5.0`, throttled `sleep`, atomic `.part` -> checksum -> `.zip`, abort staging swap if row count drops > 20%.                                                                                                                   |
| **2025/2026 ETN `V preverjanju` (`TRZNOST_POSLA = 5`) lag** | **Medium**             | Explicit disclosure badge + timestamped `as_of` across `/obcine/[slug]`, Reality Check widget, PDFs, `/vodniki`, and API. Strictly filter medians to `TRZNOST_POSLA = 1`.                                                                     |
| **PISRS API access delay**                                  | **Low**                | Submit official SVZ PISRS `extapi` request (`https://pisrs.si/swagger`) in parallel with J1; keep watchdog in safe-skip mode until `PISRS_API_TOKEN` is provisioned.                                                                          |
