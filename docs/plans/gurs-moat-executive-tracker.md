# Geopodatki — Executive Summary, Architect Decision Matrix & Live Sprint Tracker

> **Canonical Spec:** [j-series-spec.md](./j-series-spec.md) · **Opus Step 3 Audit:** [j-series-opus-audit.md](./j-series-opus-audit.md) · **Legacy Reference (superseded):** [gurs-full-moat-plan.md](./gurs-full-moat-plan.md)  
> **Source of Truth (Live Progress Tracker):** Keep this file synchronized with `j-series-spec.md` after every completed sprint, infra gate, or architect decision. **Last Updated:** `2026-12-26`

---

## 1. Executive Summary & Positioning

### Mission

`geopodatki.si` is an **institutional- and public-sector-grade Slovenian real estate & spatial intelligence platform** built for:

- **Private buyers & investors** — verified market benchmarks, rental yields, zoning/hazard due diligence, and clear plain-Slovene explanations.
- **Real estate agencies, banks & appraisers** — tamper-evident reports, realized vs. statutory valuation spreads, and auditable provenance.
- **Public-sector institutions** (_občine_, _upravne enote_, ministries) — register-grounded spatial overlays, pre-emption decree tracking, consent zones, and reproducible snapshots.

### Core Moat

1. **100% official state registers** (`GURS`, `MNVP`, `DRSV`, `PISRS`) — **zero AI guesswork**, zero scraped classifieds, zero synthetic price estimates.
2. **Strict legal & technical separation of realized market contracts vs. statutory mass valuations:**
   - **GURS ETN** (_Evidenca trga nepremičnin_): realized market transactions strictly filtered to verified **`TRZNOST_POSLA = 1`** (`is_market = true`). Explicit disclosure of GURS **`V preverjanju` (`TRZNOST_POSLA = 5`) verification lag** on recent deals (2025/2026) across UI, PDFs, APIs, and `/vodniki`.
   - **GURS EV / EMV** (_Posplošena vrednost nepremičnin_): statutory mass-appraisal model under **`ZMVN-1`**, never mixed into ETN medians or vice versa.
3. **Accurate attribution & provenance:** Every GURS dataset cites GURS _Splošni pogoji uporabe geodetskih podatkov_ (plus `ZMVN-1` for `EV`/`EMV`) — replacing legacy inaccurate `CC BY 4.0` labels — alongside exact `as_of` and `snapshot_id` metadata from `cadastre.dataset_snapshot`.
4. **Universal transparency disclaimer:**
   > _"Neposredni uradni državni podatki brez AI ugibanja — informativni pregled, ni uradna individualna cenitev ali pravno mnenje."_

---

## 2. Live Verified Data Snapshot (as of `2026-12-26`)

Verified counts from completed **Sprint J1 + Sprint J1.5** runs (`coolify-db` / `geopodatki_geo`):

| Metric / Table                  | Verified Value                                  | Coverage / Notes                                                                                                            |
| ------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `cadastre.etn_sales`            | **8,513** verified deals                        | **179 municipalities**, contract dates `2022-01-06` → `2025-02-26`, strictly `TRZNOST_POSLA = 1`                            |
| `cadastre.etn_land_sales`       | **3,127** deals                                 | Separated across **4 land categories** (`stavbno`, `kmetijsko`, `gozdno`, `drugo`) — never pollutes residential `€/m²`      |
| `cadastre.etn_rentals`          | **47,049** leases                               | Free-market residential leases across **206 municipalities**                                                                |
| `cadastre.etn_market_medians`   | **157** rows (**102** w/ yield & payback)       | 24m window anchored to `MAX(contract_date)`; gross rental yield & payback populated where `n ≥ 5` on both sales and rentals |
| `cadastre.opn_eup_zones`        | **35,513** zones                                | Snapshot rollup fixed (was reporting 12-urban-muni subset `20,395`)                                                         |
| `cadastre.zces2_road_corridors` | **21,646** corridors                            | Active national road-corridor layer                                                                                         |
| `geopodatki_geo` DB size        | **~958 MB** baseline + J1 delta                 | Baseline measured prior to J1 (`1.8 GB` Docker volume); J1 delta est. `+0.4–0.8 GB`                                         |
| `coolify-db` host headroom      | **32 GB** disk (**80%** used / **6.2 GB** free) | Shared with **12 GB** sibling DB `oxznwj4rri9ehqmcl0bdmmml`; **3.3 GiB** RAM, **2 vCPU**                                    |

> **Verification Lag Note:** `etn_sales` currently tops out at `2025-02-26` for verified `TRZNOST_POSLA = 1` deals due to GURS holding newer contracts in `V preverjanju` (`TRZNOST_POSLA = 5`). UI/PDF/API surfaces explicitly disclose this lag.

---

## 3. Sprint ROI, Pros/Cons & Sequencing Matrix (Architect Re-Evaluation)

Designed for the 2 external Architects to validate or re-sequence `J2` → `J3A` → `J3B` → `J4` → `J5` against storage budget and revenue timing.

| Sprint   | Scope                                                                                                                                                          | Status                | Storage / RAM Cost                                                             | Pros                                                                                                                                                 | Cons                                                                                               | Key Risks                                                                                                         | Commercial / Public-Sector ROI                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **J1**   | ETN Sales 5Y, Land (`etn_land_sales`), Rents (`etn_rentals`), Yields & Payback, core hygiene fixes                                                             | **DONE**              | `+0.4–0.8 GB` · current `3.3 GiB` RAM                                          | High-signal verified market data on tiny disk footprint; cleanly separates land from residential `€/m²`; fixes admin rollup & attribution bugs       | Historical `TRZNOST_POSLA = 1` lag leaves 2025–2026 sparse until GURS verifies deals               | User confusion if lag badge is omitted (mitigated)                                                                | **Very High** — immediate differentiation on `/obcine` and paid PDF reports                                  |
| **J1.5** | 24m `MAX(contract_date)` anchor fix, Land/Yield UI cards, plain-Slovene `/obcine` UX aligned with `/legalizacija` & `/kako-deluje`, directory filter           | **DONE**              | Negligible (UI/query layer)                                                    | Fixes rolling-window staleness when GURS lags; makes `/obcine` legible for non-technical buyers and public officials; unified UX across marcom pages | No new state register added                                                                        | Slight drift risk if `MAX(contract_date)` shifts unexpectedly without test coverage                               | **High** — conversion, trust, and SEO/UX parity across core landing flows                                    |
| **J2**   | GURS `EV` (`361`) + `EMV` (`128`) side-by-side _model vs. trg_ (`ZMVN-1` vs. realized ETN)                                                                     | **NEXT CANDIDATE**    | **`~8–15 GB`** net + GiST/staging · `8–12 GB` RAM recommended                  | Flagship "reality gap" feature (statutory value vs. realized market median); fits inside Phase 1 disk upgrade without NVMe                           | Still no full-parcel legal blockers or utilities; statutory model diverges heavily in thin markets | Legal/trust risk if users mistake EV for market price (mitigated by separate tables + `ZMVN-1` callout)           | **Very High** — strong hook for buyers, appraisers, banks, and _občine_ tax/valuation checks                 |
| **J3A**  | **High-value / low-footprint legal & soil blockers:** `KN 155` subdivision consent zones, `156` water/forest regimes, `124` _boniteta_                         | **HIGH-ROI SHORTCUT** | **Small footprint** (`~1–4 GB` est.) · works on Phase 1 disk                   | Delivers core legal/permit deal-breakers immediately without waiting for 5.5M-parcel storage scale; high value for buyers, lawyers & _upravne enote_ | Partial parcel coverage until `J3B` loads full national `KN 121/122` geometry                      | Geometry join gaps against partial `parcel_public_view` sample for parcels not yet ingested                       | **Very High (Best ROI/GB)** — instant due-diligence moat before committing to Phase 2 hardware               |
| **J3B**  | Full national `KN 121/122` (5.5M parcels + buildings + legal-entity owners) + `RN`/`RPE`                                                                       | Planned               | **`~35–65 GB`** (2× peak during `cadastre_stg` swap) · `16 GB` RAM, `4–6 vCPU` | Unlocks every parcel in Slovenia nationwide + municipal/state/corporate ownership flags + full address search                                        | Heavy disk, RAM, and Sunday index-build cost; requires Phase 2 dedicated VirtIO-SCSI SSD/NVMe      | GDPR/ZVOP-2 exposure if natural-person PII enters `121`/`122` (strict allowlist required); OOM during GiST builds | **High (Platform Foundation)** — required for nationwide self-serve parcel coverage & public-sector adoption |
| **J4**   | `ZK GJI 301` utilities + `OPT 302` fiber proximity in meters (`fn_utility_profile()`)                                                                          | Planned               | **`~25–55 GB`** (cold GeoPackages on NFS + vectors/GiST) · `16 GB` RAM         | **Strongest paid-report driver** — exact distance in meters to water, sewage, power, gas, road, and FTTH with operator name                          | Largest ETL complexity and GeoPackage footprint; requires Phase 2 NVMe + `4–6 vCPU`                | Stale/abandoned utility lines polluting results (filter `opuscenost = true`); long `ST_Distance` backfills        | **Very High (Monetization Driver)** — turns parcel report into a must-buy technical due-diligence sheet      |
| **J5**   | B2B & Public-Sector Moats: _Geopodatki Preverjeno_ QR/SHA-256 stamp, weekly watchlist alerts, metered Verified Data API, institutional portal, full `/vodniki` | Planned               | `+1–3 GB / yr` · reuse existing `ops`/`core` tables                            | Locks in agencies, banks, _občine_, _upravne enote_, and ministries with audit trails, SEPA billing, and tamper-evident PDFs                         | Depends on `J2`–`J4` data depth for maximum institutional willingness to pay                       | Scope creep across API, portal, and docs; requires clear SLA commitments for gov buyers                           | **Very High (Recurring Revenue)** — transitions from one-off B2C reports to B2B/B2G subscriptions            |

**Architect Decision Prompt:**
Confirm whether to execute **`J2` → `J3A` → (Revenue Gate / Infra Phase 2) → `J3B` → `J4` → `J5`**, or pull **`J3A`** ahead of **`J2`** for fastest low-footprint legal-blocker value while `coolify-db` completes Phase 1 resize.

---

## 4. Infrastructure & Bootstrapped Storage Decision Record

### Current Baseline (`coolify-db`, `192.168.200.238`)

| Resource    | Current State                                    | Operational Constraint                                                                                                                                                   |
| ----------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **VM Disk** | **32 GB** total (**80%** used / **6.2 GB** free) | Shared with **12 GB** sibling DB `postgres-data-oxznwj4rri9ehqmcl0bdmmml` (note: earlier audit before cleanup saw 84% / 4.9 GB free with 1.3 GB unrotated container log) |
| **RAM**     | **3.3 GiB**                                      | Too tight for full-Slovenia GiST / trigram index builds                                                                                                                  |
| **vCPU**    | **2 vCPU**                                       | Acceptable for batched ETL; slow for parallel `VACUUM` / `CREATE INDEX` / `ST_Distance`                                                                                  |

### Two-Phase Storage & Compute Path (For Architect Sign-Off)

| Dimension              | **Phase 1 — Bootstrapped / Pre-Revenue** (J1.5 / J2 / J3A)                                                                                                 | **Phase 2 — Revenue-Funded Scale** (Before J3B / J4)                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Disk**               | Grow existing VM disk to **`80–100 GB`** (`growpart` + `resize2fs`)                                                                                        | Dedicated **VirtIO-SCSI NVMe/SSD (`200–250 GB`, `ext4`/`xfs`)** mounted for `PGDATA`                                                                   |
| **Storage Tier Note**  | **Spinning HDD block storage is acceptable** for `J1.5`/`J2`/`J3A` — hot reads are served from RAM, and slower Sunday 03:00 AM index builds are acceptable | **SSD/NVMe required** for 5.5M-parcel `cadastre_stg` swaps, `ZK GJI` GiST builds, and concurrent B2B/B2G queries                                       |
| **Block vs. NFS Rule** | `PGDATA` **always on a block device** (never raw NFS/SMB). **TrueNAS NFS** holds cold GURS `.zip`/`.gpkg` archives and `pg_dump` backups only              | Same strict separation: `PGDATA` on VirtIO-SCSI block device; TrueNAS NFS for cold archives & dumps                                                    |
| **RAM / vCPU**         | Bump RAM to **`8–12 GB`** (keep `2 vCPU` or bump to `4` if cheap)                                                                                          | **`16 GB` RAM + `4–6 vCPU`**                                                                                                                           |
| **Hygiene / Backup**   | Enable **Docker log rotation (`50m × 3`)** immediately to prevent recurrence                                                                               | Configure **PBS (Proxmox Backup Server) exclusion policy** so ephemeral staging/cold data doesn't bloat VM snapshots; rely on `pg_dump` to TrueNAS NFS |

---

## 5. Master Tasklist & Live Progress Tracker

> **Maintenance Rule:** Every PR/sprint that finishes a task updates its checkbox (`[ ]` → `[x]`), `Status`, and `Last Updated` date here.

### Completed Sprints (`J1`, `J1.5`)

- [x] **J1 — ETN 5Y Sales, Land Separation, Rents, Yields & Hygiene** | Status: **DONE** | Owner: Engineering | Acceptance Criteria: `etn_sales` (8,513 verified `TRZNOST_POSLA = 1`, 179 munis), `etn_land_sales` (3,127 across 4 categories), `etn_rentals` (47,049 across 206 munis), `etn_market_medians` (157 rows / 102 w/ yield & payback), `opn_eup` snapshot count fixed (`35,513`), `Občine z ETN (n ≥ 5)` fixed | Last Updated: `2026-12-26`
- [x] **J1.5 — 24m Anchor Fix & `/obcine` Plain-Slovene UX** | Status: **DONE** | Owner: Engineering | Acceptance Criteria: 24m window anchored to `MAX(contract_date)`, Land & Yield UI cards live, `/obcine` aligned with `/legalizacija` & `/kako-deluje`, directory filter live | Last Updated: `2026-12-26`

### Infrastructure — Phase 1 (Bootstrapped)

- [ ] **Infra Phase 1 — Expand `coolify-db` disk to `80–100 GB` (`growpart` + `resize2fs`)** | Status: **PENDING** | Owner: Infra / Ops | Acceptance Criteria: `/dev/sda2` reports `80–100 GB` total with `> 45 GB` free; `PGDATA` remains on block device | Last Updated: `2026-12-26`
- [ ] **Infra Phase 1 — Enable Docker log rotation (`max-size: 50m`, `max-file: 3`)** | Status: **PENDING** | Owner: Infra / Ops | Acceptance Criteria: Daemon `log-opts` configured and active; no single container log exceeds `150 MB` | Last Updated: `2026-12-26`
- [ ] **Infra Phase 1 — Bump `coolify-db` RAM to `8–12 GB`** | Status: **PENDING** | Owner: Infra / Ops | Acceptance Criteria: `free -h` confirms `8–12 GiB` RAM available before `J2` GiST index builds | Last Updated: `2026-12-26`
- [ ] **Infra Phase 1 — Verify TrueNAS NFS cold archive & `pg_dump` mount** | Status: **PENDING** | Owner: Infra / Ops | Acceptance Criteria: Cold GURS `.zip`/`.gpkg` downloads and `pg_dump` backups land on TrueNAS NFS; zero live `PGDATA` on NFS | Last Updated: `2026-12-26`

### Hygiene & External Access Follow-Ups

- [ ] **PISRS `extapi` token request (SVZ)** | Status: **OPEN (External)** | Owner: Ops / Legal | Acceptance Criteria: Submit `POST /api-access/request-access` via `https://pisrs.si/swagger`, provision `PISRS_API_TOKEN`, confirm `pisrs-watch.ts` runs without safe-skip | Last Updated: `2026-12-26`
- [ ] **3 legacy `CC BY 4.0` snapshot rows cleanup** | Status: **PENDING** | Owner: Engineering / Data | Acceptance Criteria: Audit and update the 3 remaining legacy `CC BY 4.0` rows in `cadastre.dataset_snapshot` to accurate GURS _Splošni pogoji_ / `ZMVN-1` attribution (non-GURS OPSI datasets retain verified license) | Last Updated: `2026-12-26`

### Release J-Alpha Sprints (Canonical Order: `α-1 → α-2 → α-3 → α-4`)

- [ ] **`feat/j-alpha-1-entitlements-pricing`** | Status: **READY TO CUT** | Migration: `packages/mod-ops/drizzle/0021_feature_entitlement.sql` | Scope: Remove stale `189 €` Studio drift (Stripe live at `199 €`), add `ops.feature_entitlement` (gates/limits only, `5 seats` / `20.000 API req/mo`) + `ops.org_institutional_license` (plugged into existing `tax_regime.switch` guardrail), keep deprecated matrix re-exports for 1 release, fix `proforma/route.ts` closed NLB IBAN (`SI56020100253114441` / `LJBASI2X`) → `SEPA_RECIPIENT_IBAN` / `SEPA_RECIPIENT_BIC` (Revolut `LT063250086207963485` / `REVOLT21`) | Last Updated: `2026-12-26`
- [ ] **`feat/j-alpha-2-provenance-failclosed-ingest`** | Status: **PLANNED** | Migration: `packages/mod-cadastre/drizzle/0016_pipeline_run.sql` | Scope: `cadastre.pipeline_run`, remove all 3 `NOW()` fallbacks (`canonical-subject.ts:161–246`, `gurs-wfs.ts:676,2868`) with `PROVENANCE_MISSING = "ni podatka"`, bump `ENRICHMENT_CACHE_SCHEMA_VERSION` 3 → 4, unified `computeReportPayloadKey()` (shared by S3 + `report_cache`), >20% drop abort staging swap | Last Updated: `2026-12-26`
- [ ] **HARD GATE — Infra Phase 1** | Status: **PENDING (Required BEFORE α-2 prod staging-swap ingest & BEFORE merging α-3)** | Scope: `coolify-db` 80–100 GB disk, 8–12 GB RAM, Docker `json-file` `50m × 3` log rotation, verified scratch `pg_restore` test | Last Updated: `2026-12-26`
- [ ] **`feat/j-alpha-3-j3a-blockers-j2-ev-emv`** | Status: **GATED (Infra Phase 1)** | Migration: `packages/mod-cadastre/drizzle/0017_j3a_j2.sql` | Scope: J3A (`KN 155/156/124` factual statements) + J2 (`EV 361` via `ALTER cadastre.parcel_valuation_ren` — no duplicate `ev_valuations` — + `EMV 128`, ref date `2025-01-01`, ZMVN-1 disclaimer, standalone lookup with `EID` → `(ko_id, parcel_no)` fallback & `match_method`) | Last Updated: `2026-12-26`
- [ ] **`feat/j-alpha-4-pdf-v4-hash-async-ux-docs`** | Status: **PLANNED** | Migration: None | Scope: J3A/J2 blocks + provenance sidecars in PDF v4, bounded ~8 s inline render + `HTTP 202` `export-pdf` worker handoff (`rendererVersion` mismatch requeue + SIGTERM drain ≥ p99) + client polling, fix `sprint2-pdf-parity.test.ts` timeout, align `/kako-deluje`, `/vodnik`, `/slovar`, `/pravno/{viri,pogoji}` | Last Updated: `2026-12-26`

### Release J-Beta Sprints (Gated by Infra Phase 2: 200–250 GB NVMe, 16 GB RAM)

- [ ] **Infra Phase 2 — Dedicated `200–250 GB` VirtIO-SCSI NVMe/SSD + `16 GB` RAM + `4–6 vCPU` + PBS exclusion policy** | Status: **GATED (Revenue)** | Owner: Infra / Ops | Acceptance Criteria: Dedicated `ext4`/`xfs` block volume mounted for `PGDATA`; PBS excludes ephemeral staging; ready for `J3B`/`J4` | Last Updated: `2026-12-26`
- [ ] **`feat/j-beta-1-kn-121-122-full-import`** | Status: **PLANNED** | Scope: Atomic `cadastre_stg` swap replaces 48-row sample; strict ZKN 126 / ZVOP-2 exclusion of `FIZIČNA_OSEBA` & `S.P.`; migrate `/obcine` & `/k.o.` rollups off sample view | Last Updated: `2026-12-26`
- [ ] **`feat/j-beta-2-j4-zkgji-301-overlay`** | Status: **PLANNED** | Scope: `ZK GJI 301` schematic register presence/overlay only (no bare distance-to-connection claims; `OPT 302` deferred) | Last Updated: `2026-12-26`
- [ ] **`feat/j-beta-3-j5-watchlists-static-export`** | Status: **PLANNED** | Scope: Weekly watchlist diff alerts (`ops.parcel_watchlist`) + static-key JSON/CSV export gated by `j5_static_key_export` | Last Updated: `2026-12-26`
