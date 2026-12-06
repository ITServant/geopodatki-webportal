# `geopodatki.si` — Phased Implementation, Governance & Exit Criteria

> **Structure:** Dependency-ordered phases with blockers, roles, packages, technical tasks, and automated exit criteria. Contains zero calendar timelines or sprint estimates.

---

## Governance: Blocker Register (`B1–B9`) & Role Matrix

### Blocker Register

| ID   | Blocker                                                                                             | Owner                                | Phase Gate   | Graceful Fallback                                                                                              |
| :--- | :-------------------------------------------------------------------------------------------------- | :----------------------------------- | :----------- | :------------------------------------------------------------------------------------------------------------- |
| `B1` | Commercial licence for historical DOF archive (`1997_2001`, `2006`)                                 | Legal / Product                      | Phase 0 / 1b | Default `DOF_ARCHIVE_ENABLED=false`; Phase 1 builds against public `DOF025` (`2021_2023`) and Class B evidence |
| `B2` | Minimax support confirmation on `CustomActionIssuedInvoice` + ZDavPR EOR                            | Engineering / Ops                    | Phase 0 / 3  | Scaffold behind `MINIMAX_ENABLED=false`; Phase 3 activates live invoicing after sign-off                       |
| `B3` | Tax advisor memo on ZDDV-1 Art. 29 (22% SI DDV default)                                             | Tax Advisor                          | Phase 0 / 2  | Hold live Stripe production checkout until signed memo is archived                                             |
| `B4` | ARSO production MapServer service name replacing `_test`                                            | Engineering                          | Phase 0 / 4  | `hazardsCompleteness = 'partial'` with explicit `"ni podatka"` rows                                            |
| `B5` | ARSO seismic $a_g/g$ format confirmation (vector vs. COG raster)                                    | Engineering                          | Phase 0 / 4  | COG raster sampler fallback in `packages/mod-cadastre`                                                         |
| `B6` | URSZR / ZKGJI shelter, siren & Seveso feed access                                                   | Engineering / Ops                    | Phase 0 / 4  | Nullable fields + `hazardsCompleteness` indicator                                                              |
| `B7` | Accountant sign-off on `accounting.invoice_sequence` ownership & ZDavPR Art. 9 offline EOR fallback | Accountant                           | Phase 0 / 3  | Required before `MINIMAX_ENABLED=true`                                                                         |
| `B8` | Data/liability lawyer sign-off on GZ-1C safe-harbor copy & `potentialBlockers` framing              | Data/Liability Lawyer                | Phase 1b     | Required before public launch of legalization pre-check                                                        |
| `B9` | `opn_rule` curation & sign-off for pilot municipalities (Ljubljana, Koper)                          | _Pooblaščeni prostorski načrtovalec_ | Phase 4      | Rules marked `unverified` until signed off                                                                     |

### Role & Mandate Matrix

- **Tax Advisor / Accountant:** ZDDV-1 Art. 29 memo (`B3`), `accounting.invoice_sequence` & ZDavPR Art. 9 sign-off (`B7`).
- **Data / Liability Lawyer:** GZ-1C safe-harbor copy, `potentialBlockers` non-assertive framing (`B8`), CC BY 4.0 compliance.
- **_Pooblaščeni prostorski načrtovalec_:** Curate and sign off `cadastre_meta.opn_rule` (`reviewed_by`, `reviewed_at`, `confidence`) for Ljubljana & Koper (`B9`).
- **Partner _Geodet_ & Partner _Arhitekt_:** Validate DXF `EPSG:3794` layer fidelity, `ezdxf` tolerances, and `recommendedNextSteps` lead-routing hooks.
- **Slovenian Technical Copy Reviewer:** Verify strict Slovenian sentence case, absence of `&` in UI copy, and `"ni na voljo"` / `"ni podatka"` strings.
- **QA Owner (60-Parcel Golden Fixture Suite):** Maintain 60 representative test parcels across urban, rural, coastal, heritage, flood-prone, and unregistered cases.

---

## Phase 0 — Bootstrap, Infrastructure & Schema Governance

- **Dependencies:** None.
- **Packages / Files:** Root monorepo, `kernel.manifest.json`, `fixtures/MANIFEST.json`, `docs/MASTER_PLAN.md`.
- **Technical Tasks:**
  1. Provision `geopodatki_app` (`DATABASE_URL_APP`) and `geopodatki_geo` (`DATABASE_URL_GEO` with `postgis`, `pg_trgm`, `unaccent`, `btree_gist`) on `coolify-db`.
  2. Create RustFS buckets (`geopodatki-tiles`, `geopodatki-exports`, `geopodatki-snapshots`, `geopodatki-rasters`) with versioning/object-lock on snapshots.
  3. Configure Cloudflare Cache Rule bypassing edge cache on `*.pmtiles` and deploy PMTiles header/directory range-caching Worker.
  4. Maintain `fixtures/MANIFEST.json` (recording endpoint, `updateSequence`, HTTP status, SHA-256 hashes of all 81 XSD/XML files) and add daily schema-drift CI check comparing live `GetCapabilities` against `MANIFEST.json`.
  5. Enforce CI repo rule forbidding `<FeatureCollection` payloads anywhere under `fixtures/`.
- **Exit Criteria:**
  - `curl -I -H "Range: bytes=0-511"` on `.pmtiles` via Cloudflare returns `HTTP/1.1 206 Partial Content` with no `Content-Encoding`.
  - `fixtures/MANIFEST.json` validates all 81 files with `featureCollectionCount === 0`.

---

## Phase 0.5 — Live Teaser & Two-Track Waitlist (`geopodatki.si`)

- **Dependencies:** Phase 0 (domain + edge routing). Runs in parallel with Phase 1a so search indexing and lead capture start immediately.
- **Packages / Files:** `apps/ui` (`(marketing)/page.tsx`, `(marketing)/pravno/page.tsx`, `robots.ts`, `sitemap.ts`, `api/crm/leads/route.ts`), `@itservant/mod-forms`, `@itservant/mod-crm`, `@itservant/mod-consent`, `@itservant/mod-telemetry`.
- **Technical Tasks:**
  1. Publish dark, high-contrast geospatial teaser at `/` with Slovenian hero, _informativni prikaz_ badge, interactive "5-Second Aha!" mock parcel preview card, and `/pravno` legal/CC BY 4.0 attribution route.
  2. Wire two-track waitlist form (`owner_waitlist` for _Lastniki nepremičnin_, `pro_partner_waitlist` for _Geodeti, arhitekti, nepremičninske agencije_) into `@itservant/mod-forms` / `@itservant/mod-crm` with GDPR consent and anonymized Umami tracking.
  3. Configure `robots.ts` and `sitemap.ts` for immediate indexing of `/` and `/pravno`.
- **Exit Criteria:**
  - `/` and `/pravno` render statically/cleanly without requiring Strapi runtime; `robots.txt` and `sitemap.xml` expose `/`.
  - Both waitlist tracks validate and dispatch normalized payloads to `/api/crm/leads`.

---

## Phase 1a — Core Geo Plane, ETL & Free-Tier Map (Zero External Blockers)

- **Dependencies:** Phase 0.
- **Packages / Files:** `packages/mod-cadastre` (new), `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Create Drizzle schemas for `cadastre`, `cadastre_stg`, and `cadastre_meta` (`snapshot_registry`, `parcel_redirect`, `parcel_change_log`, `activate_snapshot()`).
  2. Build GURS KN / RPE / PIS ETL pipeline into `cadastre_stg` with strict column allow-lists, hardened PII kill-switch regex (`/(^|_)(ime|priimek|lastnik\w*|imetnik\w*|owner|naziv|emso|davcna|maticna|rojstvo)(_|$)/i`), `PARCELE_H` redirect population, `*_H` delta logging, `address_search` trigram index, and `derive` stage tables (`cadastre.parcel_geometry`, `cadastre.parcel_terrain` from GURS DMR / `GERK.NAGIB_AVG` fallback, `cadastre.parcel_utility_proximity` with `opuscenost = false`).
  3. Build PMTiles (`ko`, `parcels`, `buildings`, `nrp`) preserving compact `ko` + `st` keys on `parcels`, plus CI check decoding a `z15` tile (`< 500 KB` mean size, `ko` + `st` present).
  4. Build MapLibre dark UI in `apps/ui` with zero-DB map clicks (`queryRenderedFeatures`), **"5-Second Aha!" Free Parcel Inspector** (_Urejenost meje_ badge, _STAVBE_ vs. _STAVBE_OBRIS_ overlay on `DOF025`, _Namenska raba (NRP)_ percentage split bar, plus blurred/locked _GZ-1C časovni pogoj_ / _Mnenjedajalci_ / _ZKGJI_ preview rows), `/povzetek/[ko]/[st]` (free L2 parcel summary, no login, SSR `< 300 ms`, indexable, `JSON-LD Place`), `/povzetek/[ko]/[st]/pdf` (free 2-page PDF, watermark `"informativni povzetek"`, rate-limit `5/IP/day`), and `/api/search/suggest` rate-limiting (`60 req/min` anon IP, `600 req/min` B2B key).
- **Exit Criteria:**
  - Any Slovenian address resolves to its parcel sheet in `< 1 s`; map clicks execute zero PostgreSQL queries.
  - `cadastre_meta.activate_snapshot()` swaps staging to live without dropping `parcel_public_view` OIDs.
  - PII kill-switch & `z15` PMTiles decode CI checks pass.

---

## Phase 1b — Legalization Screening Contract, DOF Slider, ISR SEO & Accounting Scaffold

- **Dependencies:** Phase 1a (and `B8` for public launch; `B1` optional via `DOF_ARCHIVE_ENABLED=false`).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-accounting-minimax` (scaffold, `MINIMAX_ENABLED=false`), `apps/ui`.
- **Technical Tasks:**
  1. Seed `cadastre_meta.legalization_cutoff` (`status = 'proposed'`) and implement `ElaborateV1Schema` + deterministic `ElaborateV1` builder (`centroidD96TM`, `areaOfficialM2`/`areaGeomM2`/`areaDeltaPct`, `geometry{}`, `terrain{}`, `utilities[]`, `opnRules[]` with `citationText`/`citationLocator` provenance, `openQuestions[]`, `evidence[]`, `potentialBlockers[]`, `recommendedNextSteps[]`, `mnenjedajalci[]`, `hazardsCompleteness`).
  2. Implement historical DOF comparison slider (`2021_2023` public `DOF025` + archive epochs behind `DOF_ARCHIVE_ENABLED`).
  3. Build `parcel_public_view` projection, paid L3 routes (`/analiza/[ko]/[st]`, `/dokument.pdf`, `/skica.dxf`, `/skica.gpkg`), `/izracun` public profitability calculator (all rates user-editable, labelled `"vaše predpostavke"`), `/iskalnik` criteria search over `parcel_public_view` (NRP code, area, boundary status, legalization class, utility presence, slope, min inscribed-rectangle dimension), `/obcina/[slug]`, and `/k.o./[slug]` using granular `parcel:<eid>` cache tags (`use cache`). Enforce naming guard (never render `"elaborat"` or `"izvod"`).
  4. Scaffold `packages/mod-accounting-minimax` (`MINIMAX_ENABLED=false`) with `accounting.invoice_sequence` (`SELECT ... FOR UPDATE`).
- **Exit Criteria:**
  - **60-Parcel Golden Fixture Suite** passes `ElaborateV1Schema` validation and Class B fallback checks without archive DOF.
  - `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass.

---

## Phase 2 — DXF v1 / GPKG Export & Stripe One-Off Checkout

- **Dependencies:** Phase 1b & `B3` (tax sign-off for live checkout).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-commerce`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Implement Python `ezdxf` CLI subprocess (`apps/worker`) consuming `ElaborateV1` JSON, outputting AutoCAD R2018 UTF-8 `.dxf` in `EPSG:3794` (`PARCELE` through `OPOZORILO` layer table, `0m/25m/100m` buffers, `opuscenost = false` filter) and `.gpkg` sidecar.
  2. Wire `@itservant/mod-commerce` Stripe one-off checkout and RustFS `geopodatki-exports` (`dxf/`, `gpkg/`) short-lived presigned delivery.
  3. Build `/moje/parcele` workspace (favourites, rejected hidden on map, compare ≤ 5, asking price + listing URL, merge into one _gradbena parcela_).
- **Exit Criteria:**
  - `ezdxf` audit passes on generated DXFs with `EPSG:3794` coordinates, Slovenian UTF-8 diacritics, and zero `opuscenost = true` entities.
  - Stripe test webhook triggers worker job and presigned download URL without blocking on accounting.

---

## Phase 3 — PDF Elaborate v1, Content Hashing & Live Minimax Invoicing

- **Dependencies:** Phase 2 & `B2`, `B7` (Minimax EOR + invoice sequence sign-off).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-accounting-minimax`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Build deterministic Chromium PDF Elaborate v1 renderer from `ElaborateV1` JSON (CC BY 4.0 attribution, `|areaDeltaPct| > 1%` callout, `"ni na voljo"` / `"ni podatka"` explicit rows, GZ-1C safe-harbor copy, guided _eZK_ handoff).
  2. Implement SHA-256 content-addressed artifact caching (`dxf/`, `pdf/`, `gpkg/`).
  3. Enable `MINIMAX_ENABLED=true`: single-flight OAuth2 advisory lock (`pg_try_advisory_lock`), generic B2C customer (2 API calls/order), ZDavPR EOR gate, and nightly gap + reconciliation job.
- **Exit Criteria:**
  - Identical `ElaborateV1` + exporter version yields identical SHA-256 artifact hashes.
  - Minimax sandbox test verifies `InvoiceNumber` alignment, 2-call B2C invoicing, EOR attachment, and zero-gap nightly reconciliation.
  - **Professional Field Validation Gate (Phase 2/3):** Practicing Slovenian _geodeti_ and _arhitekti_ validate generated `.dxf` (AutoCAD/QGIS `EPSG:3794` D96/TM check) and `.pdf` elaborate outputs on **3 real parcels** (Ljubljana urban infill, Kočevje rural extension, Koper coastal OPPN) before public launch.

---

## Phase 4 — Seismic, Flood, Heritage, Civil Protection & OPN Admin Editor

- **Dependencies:** Phase 1b & `B4`, `B5`, `B6`, `B9`.
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-admin-ui`, `apps/strapi`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Ingest ARSO seismic ($a_g/g$ vector or COG raster sampler fallback), flood, landslide, VVO, Natura 2000, `eVRD`, `ZGS`, `MKGP` `K1/K2`/`GERK`, `DRSI/DARS` road corridors, and URSZR shelters/sirens/Seveso zones.
  2. Wire intersections into `ElaborateV1.hazardsAndCivilProtection` and dynamic `mnenjedajalci` triggers.
  3. Build `opn_rule` Admin UI editor (`citation_text`, `citation_locator`, `confidence`, `source_url`, `valid_from/to`, `reviewed_by`) in `@itservant/mod-admin-ui` + Evidence Class `A–D` telemetry widget.
  4. Curate and sign off pilot OPN/EUP/PEUP rules for **Ljubljana** and **Koper**.
  5. Activate and load-test Minimax Tier A (`<900` calls/24h) → Tier B (`IssuedInvoicePosting` aggregate) spike circuit breaker.
- **Exit Criteria:**
  - 60-parcel golden fixture suite asserts populated $a_g/g$, URSZR distances, and `mnenjedajalci` for Ljubljana and Koper.
  - Simulated 20× spike (`~800` orders/day) transitions cleanly to Tier B without dropping paid orders or entitlements.

---

## Phase 5 — B2B Pro, `spremembe na parceli` Watchlist & CRM Lead Routing

- **Dependencies:** Phase 3 & Phase 4.
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-commerce`, `packages/mod-crm`, `packages/mod-forms`, `apps/strapi`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Implement B2B Pro subscription tier with atomic PostgreSQL quota enforcement, scoped API keys, and batch CSV → DXF/GPKG exports.
  2. Expose `cadastre_meta.parcel_change_log` as a `spremembe na parceli` watchlist feed for B2B subscribers.
  3. Wire `recommendedNextSteps[]` hooks into `@itservant/mod-crm` + `@itservant/mod-forms` lead routing (_geodet_, _arhitekt_, _projektant_, _odvetnik_) and publish `/partnerji` directory, `/api` docs, and white-label export (own logo + `.docx`).
  4. Publish Strapi v5 programmatic Slovenian regulatory & legalization guides (`/vodnik/*`).
- **Exit Criteria:**
  - Concurrent quota-decrement tests verify zero over-allocation.
  - End-to-end lead submission creates a CRM record with zero GURS PII leakage.

---

## Amendment 2 — Brand, Design System & Shell Gates

- **Scope:** Applies across Phase 0.5 `(marcom)` teaser and all subsequent Phase 1a–5 UI surfaces (`docs/DESIGN_SYSTEM.md`).
- **Tasks:**
  1. Lock `apps/ui/src/styles/tokens.css` (Light-first default + `[data-theme="dark"]`, `.gp-nav`, `.gp-map-overlay`, `.gp-sheet`, `.gp-num`) and zero-flash theme initialization.
  2. Implement `ge◎podatki` inline SVG (`apps/ui/src/components/brand/Logo.tsx`) and generate `icon.svg`, `favicon.ico`, `apple-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-512.png`.
  3. Enforce `SUPPORTED_LOCALES = ["sl"]` (`404` on `/en` and `/de`, zero unbuilt `hreflang`), `Manrope` + `IBM Plex Mono`, and `apps/ui/src/lib/format-si.ts`.
  4. Back the `(marcom)` preview card (_Primer prikaza_) with a Zod-validated `ParcelSummaryV1` fixture.
- **CI Exit Criteria:**
  - Token contrast-matrix unit test passes WCAG 2.1 AA for Light and Dark modes.
  - Token/naming lint guards pass (no `--gp-*` or inline hex outside `tokens.css`; no `elaborat`/`izvod` in UI/URLs).
  - `size-limit` budgets (`≤ 120 KB` landing, `≤ 220 KB` map), CLS `< 0.1`, zero theme-flash, and Playwright `axe-core` WCAG 2.1 AA (`Light/Dark` × `375×812` / `1440×900`) pass.
