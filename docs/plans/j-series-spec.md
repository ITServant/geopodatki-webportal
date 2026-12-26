# J-Series Canonical Spec & Codebase Impact Audit

> **Status:** Locked baseline (docs-only; reconciled with [Opus Step 3 Audit](./j-series-opus-audit.md) & pre-lock codebase checks). No app code, SQL migrations, `.env`, or DB mutated.  
> **Scope:** Release **J-Alpha** (Phase 1: 80–100 GB VM disk, 8–12 GB RAM) and Release **J-Beta** (Phase 2: 200–250 GB NVMe, 16 GB RAM).  
> **Note:** Sprint J1 (`packages/mod-cadastre/drizzle/0015_sprint_j1_etn_land_and_yield.sql`) is already in the repo (`cadastre.etn_land_sales`, `cadastre.municipality_ko_ref`, yield columns on `cadastre.etn_market_medians`).

---

## 1. Parcel Resolution Architecture (Critical Unknown — Verified)

### How `/analiza/[ko]/[st]` resolves parcels today

1. **`apps/ui/src/lib/geo-summary.ts` (`fetchFreeParcelSummaryUncached`, L985–L1170):**
   - **Step A (in-memory LRU):** `summaryCache` (1h TTL, max 500 entries).
   - **Step B (PostGIS fast path):** Calls `resolveSubjectKeyPhase1` (`apps/ui/src/lib/subject-bundle.ts:163–240`), which checks `cadastre_meta.parcel_redirect` and then queries `SELECT eid FROM cadastre.parcel_public_view WHERE ko_id = $1 AND parcel_number = $2 LIMIT 1`. On hit, calls `fetchSubjectBundleSingleQuery` (`cadastre.fn_subject_bundle($1, $2)`).
   - **Step C (static fixture fallback):** `PRIMER_PRIKAZA_PARCELS` lookup (`geo-summary.ts:1116–1159`).
   - **Step D (live GURS WFS fallback):** `lookupParcelByKoSt(koId, normalizedParcel)` (`apps/ui/src/lib/gurs-wfs.ts:2517–2910`). Checks `cadastre.parcel_public_view` → `cadastre.parcel_enrichment_cache` (24h TTL, `ENRICHMENT_CACHE_SCHEMA_VERSION = 3`, **bump to `4` in `feat/j-alpha-2`**) → if missing, calls `fetchWfsParcelDetailsSafe(koId, normalizedSt)` against `https://ipi.eprostor.gov.si/wfs-si-gurs-kn/wfs`.
2. **Spatial enrichment (`apps/ui/src/lib/parcel-spatial-extras.ts:84–214`):**
   - `loadParcelSpatialExtras(summary)` operates on **`summary.parcelRingD96` and `[summary.centroidD96X, summary.centroidD96Y]`** (D96/TM EPSG:3794), NOT on a hard FK to `cadastre.parcel_public_view`.
3. **Local Geo / Tile / Geocoder Wiring (Verified Pre-Lock Check):**
   - **Photon / Geocoder (VM209):** `192.168.200.209:2322` is referenced via `PHOTON_INTERNAL_URL` / `GEOCODER_INTERNAL_URL` (geocoder only; no hardcoded VM209 references in `pdf-v4` or `apps/worker`).
   - **Tile proxy:** `apps/ui/src/app/api/tiles/[...path]/route.ts:6–23` resolves `TILES_INTERNAL_URL` → `PMTILES_URL` → `NEXT_PUBLIC_TILES_BASE_URL` (non-prod fallback `http://192.168.200.200:9000/geopodatki-tiles`; returns `null` in production if unset).
   - **PDF v4 map rasters:** `apps/ui/src/lib/pdf-v4/map-renderer.ts:78` fetches tiles with `DEFAULT_TILE_TIMEOUT_MS = 4500`; DOF orthophotos (`apps/ui/src/lib/dof-parcel-snapshot.ts:17`) fetch directly from public GURS WMS (`https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms`).

### Can J3A & J2 run BEFORE full 5.5M `KN 121` bulk import?

- **YES** — verified against `fetchWfsParcelDetailsSafe` (`gurs-wfs.ts:2457`) and `parseParcelFeature` (`:657–680`):
  - `summary.eid = String(p.EID).trim()` is the exact GURS `EID_PARCELA` (reused verbatim in `STAVBE_PARCELE` and `PARCELE_X_*` filters at `:961`, `:1456–1464`).
  - **Join semantics for J2 (`EV 361`):** Must be implemented as a **standalone lookup next to `loadParcelSpatialExtras`** (never only inside `fn_subject_bundle`, because `resolveSubjectKeyPhase1` at `subject-bundle.ts:207–215` misses for every non-sample parcel). Join on **`EID` first, then fall back to `(ko_id, parcel_no)`** for parcels split/merged after `2025-01-01`, recording `match_method` (`"eid"` | `"ko_parcel_no"` | `"none"`) in provenance. Include `subject_type` because EV values both parcels and building parts.
  - **Pre-DDL check:** Confirm exact key columns on the first downloaded `EV 361` sample file before writing `0017_j3a_j2.sql`.
  - **Hard dependencies on `cadastre.parcel_public_view` that remain sample-only until J3B:**
    - `apps/ui/src/lib/subject-bundle.ts:208` (Phase 1 lookup misses for non-sample parcels — J3A/J2 bypass this via standalone lookup).
    - `apps/ui/src/lib/gurs-wfs.ts:2550` (falls through to WFS cleanly on miss — safe).
    - `apps/ui/src/lib/obcine-stats.ts:342,357,376,399` & `apps/ui/src/app/[locale]/(marcom)/k.o./[slug]/page.tsx:46,51` & `apps/ui/src/app/api/search/criteria/route.ts:78,104,112` (sample-only rollups/search; J1 already introduced `cadastre.municipality_ko_ref`).
- **Provenance bugs found (all 3 `NOW()` stamps):**
  - `apps/ui/src/lib/canonical-subject.ts:161–246` (`buildDefaultProvenance`)
  - **`apps/ui/src/lib/gurs-wfs.ts:676`** (`parseParcelFeature` — WFS critical path!)
  - **`apps/ui/src/lib/gurs-wfs.ts:2868`** (PostGIS fallback — corrected from `:2862`)
  - Standardize on one exported constant **`PROVENANCE_MISSING = "ni podatka"`** (NOT `null`, which breaks `as_of: string`, `templates.ts:16` `raw.trim()`, and `ParcelSummaryV1Schema.snapshotDate` `z.string().min(1)`). Suppress the stale badge when the value equals `PROVENANCE_MISSING`. Bump **`ENRICHMENT_CACHE_SCHEMA_VERSION` 3 → 4** in `feat/j-alpha-2` to flush already-stamped rows.
  - `apps/ui/src/lib/register-provenance.ts:30–89` (`fetchRegisterProvenanceMap`) already follows this pattern via `cadastre.dataset_snapshot`.

---

## 2. Current Entitlements, Pricing & Billing Inventory

### Existing DB Table Clarification

- **`core.brand_entitlements`** (`packages/db/drizzle/0000_core_kernel_entitlements_and_outbox.sql:5`) is the **multi-tenant module/telemetry manifest table** (`packages/mod-telemetry`), NOT the end-user/organization subscription entitlement table.
- **Prices live ONLY in `pricing.price_version`.** `ops.feature_entitlement` holds **gates and limits only — zero monetary amounts**.
- End-user/B2B billing entitlements currently span two drifting TypeScript matrices:
  - `packages/mod-ops/src/pricing/catalog.ts` (`CONSUMER_RATE_CARD`, `CREDIT_PACK_RATE_CARD`, `BUSINESS_RATE_CARD`, `ANNUAL_BUSINESS_RATE_CARD`, `ENTITLEMENT_MATRIX`)
  - `packages/mod-cadastre/src/entitlements/package-matrix.ts` (`SKU_ARCHETYPE_MATRIX`)
  - `packages/mod-ops/src/quotas/b2b-quotas.ts` (`B2B_QUOTA_TIERS` — reads `apiReqPerMonth` / `seats` from `ENTITLEMENT_MATRIX`; consumed server-side by `analiza-export-gate.ts:420`, `redeem-vpogled.ts:159`, `workspace/route.ts:472`, and published in `openapi.json/route.ts:24` & `api-docs/page.tsx:159`).
  - Verified live Studio promise: **`seats: 5`**, **`apiReqPerMonth: 20_000`** (`catalog.ts:201,347–348`).

### Current Pricing & Confirmed Drift

| SKU                                  | Segment  | `mod-ops/catalog.ts`                     | `mod-cadastre/package-matrix.ts`         | Drift?                                    |
| ------------------------------------ | -------- | ---------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| `summary_free`                       | consumer | 0 €                                      | 0 €                                      | No                                        |
| `dxf_only`                           | consumer | 9,90 €                                   | 9,90 €                                   | No                                        |
| `pdf_report`                         | consumer | 14,90 €                                  | 14,90 €                                  | No                                        |
| `pdf_report_investor`                | consumer | 19,90 €                                  | 19,90 €                                  | No (reuses `bundle_pdf_dxf` Stripe price) |
| `bundle_pdf_dxf`                     | consumer | 19,90 €                                  | 19,90 €                                  | No                                        |
| `bundle_deep_opn`                    | consumer | 39,90 €                                  | 39,90 €                                  | No                                        |
| `pack_5` / `pack_10`                 | credits  | 79 € / 139 €                             | 79 € / 139 €                             | No                                        |
| `b2b_pro_monthly` / `_annual`        | business | 49 € / 470,40 €                          | 49 € / 470,40 €                          | No                                        |
| `b2b_pro_plus_monthly` / `_annual`   | business | 99 € / 950,40 €                          | 99 € / 950,40 €                          | No                                        |
| **`b2b_studio_monthly` / `_annual`** | business | **199 € / 1.910,40 €** (159,20 €/mo eq.) | **189 € / 1.814,40 €** (151,20 €/mo eq.) | **YES (€10/mo drift)**                    |
| `b2b_pro_prepaid_6m`                 | business | 249 € (42 pkg)                           | 249 € (7/mo)                             | No                                        |
| `topup_pro` / `pro_plus` / `studio`  | business | 19 € / 14 € / 9 €                        | 19 € / 14 € / 9 €                        | No                                        |

- **Stripe verification:** Stripe & `/narocilo/b2b` are **already verified live at `199,00 €`** — **no Stripe price migration or grandfathering needed**. Only remove stale `189 €` / `1.814,40 €` / `151,20 €` leftovers in `packages/mod-cadastre/src/entitlements/package-matrix.ts` and `apps/ui/src/lib/pricing-loader.ts:122`.
- **Deprecated re-export rule (1 release):** Keep `SKU_ARCHETYPE_MATRIX` and `ENTITLEMENT_MATRIX` as deprecated re-exports derived from the canonical seed for one release, rebuild committed `dist/*.d.ts`, and add a parity test. Known consumers: `racun/page.tsx`, `api/checkout/route.ts`, `api/account/workspace/route.ts`, `api/account/company/members/route.ts`, `analiza-export-gate.ts`, `mod-ops/quotas/b2b-quotas.ts`, both package `index.ts` re-exports, `s55-entitlement-matrix.test.ts`, and `mod-ops.test.ts`.
- **Existing Admin VAT-Switch Guardrail (Plug In — Do NOT Duplicate):**
  - `tax_regime.switch` already exists in `packages/mod-ops/src/commands/command-bus.ts:15`, is surfaced in `apps/control-plane/src/components/OpsConsolePanel.tsx:1842–1843`, and is gated by `apps/control-plane/src/app/api/ops/commands/route.ts:77–109` via `ops.policy` (`key = 'require_second_approver'`) + `evaluateCommandApproval(...)` + `ops.command_approval` (alongside `ZDDV1_80_PCT` / `ZDDV1_90_PCT` alerts in `apps/control-plane/src/app/page.tsx:206–208`).
  - Avoid a 50-file `non_vat` sweep in `feat/j-alpha-1`. Plug `ops.org_institutional_license` into this existing `tax_regime.switch` flow; drop `"excl. VAT"` copy from the institutional tier while non-VAT; record policy that when ECO-VIVO crosses the ZDDV-1 threshold, B2C prices are gross (VAT-inclusive) while B2B/B2G switch to net + DDV.
- **Invoice PDF IBAN Mismatch (Verified Bug — Fix in `feat/j-alpha-1`):**
  - `apps/ui/src/app/api/account/orders/[orderId]/proforma/route.ts:20–21` still has closed NLB defaults (`DEFAULT_SEPA_IBAN = "SI56020100253114441"`, `DEFAULT_SEPA_BIC = "LJBASI2X"`) and reads **wrong env vars** (`SEPA_IBAN` / `SEPA_BIC` at `:158–159`).
  - Checkout routes (`api/checkout/route.ts:1144–1145`, `api/checkout/b2b/route.ts:485–486`) and production guards (`live-secrets-guard.ts:46–49`, `apps/worker/src/index.ts:1933–1939`) use **`SEPA_RECIPIENT_IBAN`** / **`SEPA_RECIPIENT_BIC`**; canonical Revolut LT fallback is `ECO_VIVO_SEPA_IBAN = "LT063250086207963485"` / `REVOLT21` (`packages/mod-ops/src/email/epc-qr.ts:3`, `apps/worker/src/sepa-proforma-lifecycle.ts:8`).
  - **Fix:** Switch `proforma/route.ts` to `SEPA_RECIPIENT_IBAN` / `SEPA_RECIPIENT_BIC`, remove NLB defaults, and align fallback with `ECO_VIVO_SEPA_IBAN` / `REVOLT21` (fail closed in prod if unset).

### Proposed Unified Server-Side Entitlements Matrix (`ops.feature_entitlement(feature_key, tier)`)

Gates and limits only (prices remain strictly in `pricing.price_version`):

| `feature_key`                                     | `free` | `one_off` (`pdf_report` / `bundle_*`) | `pro` (49 €/m) | `pro_plus` (99 €/m) | `studio` (199 €/m) | `institutional` (Občina/Org, <10.000 €/let) |
| ------------------------------------------------- | ------ | ------------------------------------- | -------------- | ------------------- | ------------------ | ------------------------------------------- |
| `summary_web`                                     | yes    | yes                                   | yes            | yes                 | yes                | yes                                         |
| `j3a_blockers_preview` (KN 155/156/124 facts)     | badge  | full                                  | full           | full                | full               | full                                        |
| `j2_ev_emv_register` (EV 361 + EMV 128, 1.1.2025) | —      | full                                  | full           | full                | full               | full                                        |
| `pdf_v4_audited` (payload SHA-256)                | —      | yes (1×)                              | 7/m            | 25/m                | 70/m               | org quota (e.g. 500/m)                      |
| `dxf_gpkg_export`                                 | —      | bundle only                           | 60/m           | 200/m               | 500/m              | yes                                         |
| `deep_opn_articles`                               | —      | `bundle_deep_opn`                     | —              | yes                 | yes                | yes                                         |
| `seats`                                           | 1      | 1                                     | 1              | 3                   | **5**              | org cap                                     |
| `api_req_per_month`                               | 0      | 0                                     | 1.000          | 5.000               | **20.000**         | org cap                                     |
| `branding_co_brand` / `white_label`               | —      | —                                     | —              | co-brand            | white-label        | co-brand                                    |
| `j4_zkgji_overlay` (J-Beta, schematic only)       | —      | —                                     | yes            | yes                 | yes                | yes                                         |
| `j5_watchlist_alerts` (J-Beta)                    | —      | —                                     | 10             | 50                  | 250                | 1.000                                       |
| `j5_static_key_export` (J-Beta JSON/CSV)          | —      | —                                     | —              | yes                 | yes                | yes                                         |
| `billing_channels`                                | —      | Stripe                                | Stripe/SEPA    | Stripe/SEPA         | Stripe/SEPA        | **Invoice / UJP B2G e-Račun / naročilnica** |

---

## 3. Portal-Wide Route & Surface Impact Map

| Surface                                       | Files Impacted                                                                                                                                                                                                        | Count | Required Changes (J-Alpha / J-Beta)                                                                                                                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/obcine`, `/obcine/[slug]`, `/obcina/[slug]` | `obcine/page.tsx`, `obcine/[slug]/page.tsx`, `obcina/[slug]/page.tsx`, `apps/ui/src/lib/obcine-stats.ts`                                                                                                              | 4     | Decouple stats rollups from sample `parcel_public_view` (use `cadastre.municipality_ko_ref`); add J3A/J2 municipality coverage indicators + register `as_of` sidecar.                                                                  |
| `/analiza/[ko]/[st]` & exports                | `analiza/[ko]/[st]/page.tsx`, `dokument.pdf/route.ts`, `skica.dxf/route.ts`, `skica.gpkg/route.ts`, `_components/AnalizaUnlockClient.tsx`, `CheckoutPendingBanner.tsx`, `PromoTrackClient.tsx`, `ResetBetaButton.tsx` | 8     | Render J3A factual blockers (`155`/`156`/`124`) & J2 (`EV 361` + `EMV 128`) with ZMVN-1 disclaimer; enforce server-side `feature_key` gating; remove `NOW()` provenance fallback; add client polling for HTTP `202` async PDF renders. |
| PDF v4 engine                                 | `apps/ui/src/lib/pdf-v4/{layout-engine,map-renderer,map-styles,report-cache,templates,types,typography}.ts`, `unicode-analiza-pdf.ts`, `sprint2-pdf-parity.test.ts`                                                   | 9     | Add J3A & J2 blocks + provenance sidecar per metric; unify S3 `contentSeed` + `computeDataFingerprint` into `computeReportPayloadKey()`; bounded inline render + `export-pdf` worker handoff.                                          |
| `/kako-deluje`                                | `kako-deluje/page.tsx`, `kako-deluje/_components/InteractiveParcelXray.tsx`                                                                                                                                           | 2     | Broaden personas to agencies, municipalities & budget users (ZJN-3 evidenčno naročilo, UJP e-Račun).                                                                                                                                   |
| `/cenik`                                      | `cenik/page.tsx`, `cenik/zasebniki/page.tsx`, `cenik/podjetja/page.tsx`, `PricingSegmentSwitch.tsx`, `CenikTabbedView.tsx`, `pricing-loader.ts`                                                                       | 6     | Reconcile Studio `189`→`199 €`; display widened J-Alpha capabilities; add Institutional/Municipal annual tier (cap parameterised to buyer's ZJN-3 threshold; no `"excl. VAT"` while non-VAT).                                          |
| `/vodnik`, `/slovar`, `/pravno`               | `vodnik/page.tsx`, `vodnik/[slug]/page.tsx`, `slovar/page.tsx`, `SlovarClient.tsx`, `pravno/page.tsx`, `pravno/[slug]/page.tsx`, `content/pravno/{viri,pogoji}.mdx`                                                   | 8     | Add EV/EMV (ZMVN-1), KN 155/156/124, ZKN 126 / ZVOP-2 (no personal owners), and factual-register-only disclaimers; keep `viri.mdx` synchronized with `dataset_snapshot`.                                                               |
| `apps/control-plane`                          | `api/ops/datasets/route.ts`, `api/v1/ingest/heartbeat/route.ts`, `DatasetsReadinessCard.tsx`, `api/ops/companies/*`, `api/ops/commands/route.ts`                                                                      | 5     | Surface `cadastre.pipeline_run` status + `dataset_snapshot` staleness alerts; plug institutional tier into existing `tax_regime.switch` approval flow.                                                                                 |
| `apps/worker`                                 | `src/index.ts`, `src/gurs-sync-scheduler.ts`, `src/s51-etl-ingest.ts`, `src/legislative-dataset-watchdog.ts`, `src/wave-b-ingest.ts`                                                                                  | 5     | Fail-closed weekly GURS ingest via staging swap; abort if row count drops >20%; `export-pdf` `rendererVersion` mismatch requeue + SIGTERM drain ≥ p99.                                                                                 |

**Total primary files impacted:** ~47 files across 8 surfaces (plus 3 separate additive migration files and unified entitlement module).

---

## 4. Database, Storage & Operational Delta

### J-Alpha (Phase 1: 80–100 GB disk, 8–12 GB RAM) — Reuse vs. Additive DDL (3 Separate Migrations)

- **Reuse:** `cadastre.dataset_snapshot`, `cadastre.parcel_enrichment_cache`, `cadastre.report_cache`, `cadastre.municipality_ko_ref` (J1), `cadastre.etn_land_sales` (J1), **`cadastre.parcel_valuation_ren`**, `cadastre.protection_regime`, `ops.order_ext`, `pricing.product`, `pricing.price_version`.
- **Migration 1 (`feat/j-alpha-1`) — `packages/mod-ops/drizzle/0021_feature_entitlement.sql`:**
  - `ops.feature_entitlement(feature_key text, tier text, enabled boolean, limit_int integer, metadata jsonb, PRIMARY KEY (feature_key, tier))` — **gates & limits only, zero monetary amounts**.
  - `ops.org_institutional_license` — tracks UJP B2G e-Račun / naročilnica, annual period, parameterised ZJN-3 cap, org seat/quota cap; plugs into existing `tax_regime.switch` guardrail.
- **Migration 2 (`feat/j-alpha-2`) — `packages/mod-cadastre/drizzle/0016_pipeline_run.sql`:**
  - `cadastre.pipeline_run(id uuid PK, dataset_key text, source_register text, datum_stanja date, started_at timestamptz, finished_at timestamptz, row_count integer, prev_row_count integer, status text CHECK ('running','swapped','aborted_drop','failed'), error_text text)` — referenced by `pipeline_run_id` in every derived metric's provenance sidecar `{source_register, datum_stanja, pipeline_run_id}`.
- **Migration 3 (`feat/j-alpha-3`) — `packages/mod-cadastre/drizzle/0017_j3a_j2.sql`:**
  - **J3A Legal & Soil Blockers:**
    - `cadastre.kn_subdivision_consent_zones` (`KN 155`: geometry EPSG:3794, zone_code, legal_ref, `datum_stanja`, `pipeline_run_id`, GIST index)
    - `cadastre.kn_regime_zones` (`KN 156`: water/forest regimes, geometry EPSG:3794, regime_type, `datum_stanja`, `pipeline_run_id`, GIST index)
    - `cadastre.kn_boniteta` (`KN 124`: boniteta score, area, geometry EPSG:3794, `datum_stanja`, `pipeline_run_id`, GIST index)
  - **J2 Mass Valuation (`EV 361` + `EMV 128`) — REUSE `cadastre.parcel_valuation_ren` (do NOT create `cadastre.ev_valuations`):**
    - Additive `ALTER TABLE cadastre.parcel_valuation_ren` adding: `model_code text`, `ref_date date`, `datum_stanja date`, `pipeline_run_id uuid`, `subject_type text` (distinguishes parcels vs. building parts), `match_method text`. Change PK to `(eid, ref_date)` if keeping multi-year valuation history. **Never expose `updated_at DEFAULT now()` as provenance.** Confirm exact `EV 361` sample headers before finalizing DDL.
    - `cadastre.emv_zones` (`EMV 128`: model_code, zone_code, value_tier, geometry EPSG:3794, `ref_date date`, `datum_stanja`, `pipeline_run_id`, GIST index).

### J-Beta (Phase 2: 200–250 GB NVMe, 16 GB RAM) — Additive DDL

1. **J3B Full National `KN 121/122`:**
   - Extend/swap `cadastre.parcels` & `cadastre.buildings` via `cadastre_stg.*` shadow tables with >20% drop abort guard.
   - Add hard CHECK constraint / ingest filter excluding `FIZIČNA_OSEBA` and `S.P.` owner categories per ZKN 126 / ZVOP-2 (zero personal names/EMŠO).
2. **J4 `ZK GJI 301` Utilities:**
   - `cadastre.zkgji_corridors` (schematic register presence polygons/lines, utility_type, operator_label, `datum_stanja`, `pipeline_run_id`, GIST index) — UI/PDF must show schematic presence only, NO bare "nearest 42 m" connection claims. `OPT 302` fiber deferred.
3. **J5 Watchlists & Static-Key Export:**
   - `ops.parcel_watchlist(id uuid PK, org_id uuid, user_id text, subject_key text, last_digest_hash text, created_at timestamptz)` + static-key JSON/CSV export endpoint gated by `j5_static_key_export`.

### PDF v4 Cache Collision & Async Timeout Architecture (Verified)

- **Primary cache is in the route handler:** `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts:271–296` checks an **S3 cache in front of `cadastre.report_cache`**. Its `contentSeed` hashes only counts (`drsvCount`, `opnCount`, `zkgjiCount`) + `eid` + `area`, ignoring provenance, J3A/J2 payloads, and tier.
- **Unified key (`feat/j-alpha-2`):** One **`computeReportPayloadKey()`** shared by BOTH S3 and `cadastre.report_cache` — RFC 8785 (JCS) canonical JSON SHA-256 over: normalized section payloads, regime IDs, J3A/J2 row IDs + `pipeline_run_id`, provenance sidecars, map hashes, branding, **resolved feature-set hash**, and `REPORT_V4_RENDERER_VERSION` (**NO `generatedAtIso`**). Print `"datum podatkov"` in the body, not render timestamp.
- **Zero-downtime render flow (`feat/j-alpha-4`):**
  1. Compute key → S3 `HEAD`/`GET`. Validate `%PDF-` header + `%%EOF` trailer + stored sha256 metadata (replace `byteLength > 100` check). Hit → return `200`.
  2. Miss → debit entitlement **once** (idempotency key = `user + payloadKey`), then render inline with a **bounded ~8 s budget**.
  3. Timeout → enqueue `export-pdf` (`apps/worker/src/index.ts:130,296`) with `jobId = payloadKey` (dedupe) and return **`HTTP 202`** (`Location: …/status?k=` + `Retry-After`). Client polls from `/analiza/[ko]/[st]`.
  4. Worker writes to S3 only after full render (atomic PUT — zero half-rendered PDFs).
  5. **Coolify deploy guard:** Include `rendererVersion` in job payload; worker **requeues on mismatch**; set worker SIGTERM drain and visibility timeout ≥ render p99.
- **Test fix:** `apps/ui/src/lib/__tests__/sprint2-pdf-parity.test.ts:210–298` runs 2 full `buildReportPdfV4()` + `pdftotext` calls under Vitest's default 5.000 ms timeout; split or raise timeout in `feat/j-alpha-4`.

---

## 5. Top 5 Risky Code Slices (Audited in Step 3)

1. **`apps/ui/src/lib/canonical-subject.ts:161–246` & `apps/ui/src/lib/gurs-wfs.ts:676,2868`:** Silently stamp `new Date().toISOString().slice(0, 10)` as `as_of` / `snapshotDate` (including `:676` on the WFS critical path). Fix in `feat/j-alpha-2` with `PROVENANCE_MISSING = "ni podatka"` and bump `ENRICHMENT_CACHE_SCHEMA_VERSION` 3 → 4.
2. **`apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts:271–296` & `apps/ui/src/lib/pdf-v4/report-cache.ts:28–68`:** Both S3 `contentSeed` (primary) and `computeDataFingerprint` (secondary) collide on count-only hashes and miss tier/J3A/J2/provenance. Fix in `feat/j-alpha-2` via unified `computeReportPayloadKey()`.
3. **`packages/mod-ops/src/pricing/catalog.ts:152–245` vs. `packages/mod-cadastre/src/entitlements/package-matrix.ts:298–380`:** Stale `189 €` / `1.814,40 €` / `151,20 €` Studio drift (Stripe is already live at `199 €`). Fix in `feat/j-alpha-1` with `ops.feature_entitlement` (zero prices) and deprecated re-exports for one release.
4. **`apps/ui/src/lib/subject-bundle.ts:207–215` & `apps/ui/src/lib/gurs-wfs.ts:2457,2517–2560`:** `resolveSubjectKeyPhase1` misses for non-sample parcels; J2/J3A must run standalone next to `loadParcelSpatialExtras` using `EID` → `(ko_id, parcel_no)` fallback.
5. **`apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts:545–590`:** Synchronous `buildReportPdfV4()` in web request handler risks HTTP 502/timeouts once J3A/J2 + vector overlays grow. Fix in `feat/j-alpha-4` with ~8 s bounded render + `HTTP 202` worker handoff.

---

## 6. Sprint Breakdown (Short-Lived Per-Sprint Branches)

> [!IMPORTANT]
> **Hard Infra Phase 1 Gate:** BEFORE enabling `feat/j-alpha-2` staging-swap ingests in production AND BEFORE merging `feat/j-alpha-3`, `coolify-db` MUST pass:
>
> 1. Disk expanded to **80–100 GB** (staging shadow tables temporarily double footprint).
> 2. RAM bumped to **8–12 GB**.
> 3. Docker `json-file` log rotation enabled (**`max-size: 50m`, `max-file: 3`**).
> 4. Verified **scratch `pg_restore` test** completed from TrueNAS NFS backup.

### Release J-Alpha (Merge order: `α-1 → α-2 → α-3 → α-4`)

1. **`feat/j-alpha-1-entitlements-pricing`**
   - **Goal:** Remove stale `189 €` Studio drift (Stripe already live at `199 €` — no Stripe migration), introduce `ops.feature_entitlement` (gates/limits only, matching Studio's `5 seats` & `20.000 API req/mo`) + `ops.org_institutional_license` (plugged into existing `tax_regime.switch` approval guardrail; no `"excl. VAT"` while non-VAT). Fix `proforma/route.ts` closed NLB IBAN (`SI56020100253114441` / `LJBASI2X` + wrong `SEPA_IBAN` env var) → `SEPA_RECIPIENT_IBAN` / `SEPA_RECIPIENT_BIC` (Revolut `LT063250086207963485` / `REVOLT21`).
   - **Files:** `packages/mod-ops/src/pricing/catalog.ts`, `packages/mod-cadastre/src/entitlements/package-matrix.ts` (keep deprecated re-exports + rebuild `dist/*.d.ts`), `analiza-export-gate.ts`, `account-entitlements.ts`, `pricing-loader.ts`, `proforma/route.ts`, `/cenik/*`.
   - **Migration:** `packages/mod-ops/drizzle/0021_feature_entitlement.sql`.
   - **Verify:** Parity tests across deprecated re-exports + server-side `feature_key` gate tests + proforma route IBAN test.
2. **`feat/j-alpha-2-provenance-failclosed-ingest`**
   - **Goal:** Add `cadastre.pipeline_run`, remove all 3 `NOW()` provenance fallbacks (`canonical-subject.ts:161–246`, `gurs-wfs.ts:676`, `gurs-wfs.ts:2868`) using `PROVENANCE_MISSING = "ni podatka"` (suppress stale tag when missing), bump `ENRICHMENT_CACHE_SCHEMA_VERSION` 3 → 4, pull unified **`computeReportPayloadKey()`** (shared by S3 + `report_cache`, NO `generatedAtIso`), implement >20% drop abort & staging swap in weekly GURS worker ingest, surface in Control Plane.
   - **Files:** `canonical-subject.ts`, `gurs-wfs.ts`, `register-provenance.ts`, `dokument.pdf/route.ts` (key only), `pdf-v4/report-cache.ts`, `apps/worker/src/s51-etl-ingest.ts`, `apps/worker/src/gurs-sync-scheduler.ts`, `apps/control-plane/src/app/api/ops/datasets/route.ts`.
   - **Migration:** `packages/mod-cadastre/drizzle/0016_pipeline_run.sql`.
   - **Verify:** >20% drop aborts without swapping; footer shows `"ni podatka"` without stale tag on missing snapshot; changing regime ID or tier changes `computeReportPayloadKey()`, changing render date does NOT.
3. **`feat/j-alpha-3-j3a-blockers-j2-ev-emv`** _(gated by Infra Phase 1)_
   - **Goal:** Ingest & display J3A (`KN 155/156/124`) strictly as factual register statements and J2 (`EV 361` in altered `cadastre.parcel_valuation_ren` + `EMV 128`, ref date `2025-01-01`) with explicit ZMVN-1 disclaimer via standalone lookup next to `loadParcelSpatialExtras` (`EID` → `(ko_id, parcel_no)` fallback + `match_method` provenance). Inspect EV 361 sample headers before writing DDL.
   - **Files:** `parcel-spatial-extras.ts`, `canonical-subject.ts`, `analiza/[ko]/[st]/page.tsx`, `apps/worker/src/s51-etl-ingest.ts`, `obcine-stats.ts`.
   - **Migration:** `packages/mod-cadastre/drizzle/0017_j3a_j2.sql`.
   - **Verify:** Spatial intersection tests using WFS-derived ring + EID fallback test + legal phrasing gate (zero forbidden conclusions like `"soglasje ni potrebno"`).
4. **`feat/j-alpha-4-pdf-v4-hash-async-ux-docs`**
   - **Goal:** Render J3A/J2 blocks + provenance sidecars in PDF v4, implement bounded ~8 s inline render + idempotent entitlement debit + `HTTP 202` `export-pdf` worker handoff (`rendererVersion` mismatch requeue + SIGTERM drain ≥ p99) + client-side polling on `/analiza/[ko]/[st]`, fix `sprint2-pdf-parity.test.ts` timeout, align `/kako-deluje`, `/vodnik`, `/slovar`, `/pravno/{viri,pogoji}`.
   - **Files:** `apps/ui/src/lib/pdf-v4/*`, `dokument.pdf/route.ts`, `analiza/[ko]/[st]/*`, `apps/worker/src/index.ts`, `sprint2-pdf-parity.test.ts`, `/kako-deluje/*`, `/vodnik/*`, `/slovar/*`, `content/pravno/*.mdx`.
   - **Migration:** None.
   - **Verify:** `sprint2-pdf-parity.test.ts` passes reliably; `%PDF-`/`%%EOF`/sha256 S3 validation; simulated worker `rendererVersion` mismatch requeues cleanly; `HTTP 202` polling flow verified.

### Release J-Beta (Phase 2: 200–250 GB NVMe, 16 GB RAM)

5. **`feat/j-beta-1-kn-121-122-full-import`** — Bulk national `KN 121/122` via `cadastre_stg` swap, strict ZKN 126 / ZVOP-2 exclusion of `FIZIČNA_OSEBA` & `S.P.`, migrate `/obcine` & `/k.o.` rollups off sample view.
6. **`feat/j-beta-2-j4-zkgji-301-overlay`** — `ZK GJI 301` schematic register presence/overlay only (no bare distance-to-connection claims; `OPT 302` deferred).
7. **`feat/j-beta-3-j5-watchlists-static-export`** — Weekly watchlist diff alerts (`ops.parcel_watchlist`) + static-key JSON/CSV export gated by `j5_static_key_export`.
