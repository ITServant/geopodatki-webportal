# `geopodatki.si` — Phased Implementation & Verification Plan

> **Structure:** Dependency-ordered phases with explicit packages, technical tasks, and automated exit criteria. Contains zero calendar timelines or sprint estimates.

---

## Phase 0 — Bootstrap, Infrastructure & External Confirmations

- **Dependencies:** None.
- **Packages / Files:** Root monorepo, `kernel.manifest.json`, `fixtures/`, `docs/MASTER_PLAN.md`.
- **Technical Tasks:**
  1. Provision `geopodatki_app` (`DATABASE_URL_APP`) and `geopodatki_geo` (`DATABASE_URL_GEO` with `postgis`, `pg_trgm`, `unaccent`, `btree_gist`) on `coolify-db`.
  2. Create RustFS buckets (`geopodatki-tiles`, `geopodatki-exports`, `geopodatki-snapshots`, `geopodatki-rasters` with versioning/object-lock on snapshots).
  3. Configure Cloudflare Cache Rule bypassing edge cache on `*.pmtiles` and deploy PMTiles header/directory range-caching Worker.
  4. Re-run `fixtures/` WFS/WMS/ArcGIS probes once `ipi.eprostor.gov.si` and `gis.arso.gov.si` are reachable; archive verified schemas in `fixtures/wfs/`, `fixtures/wms/`, `fixtures/arcgis/`.
  5. Obtain pre-flight external sign-offs: Minimax `CustomActionIssuedInvoice` + ZDavPR EOR behavior, ARSO production MapServer name, and ZDDV-1 Art. 29 22% DDV tax sign-off.
- **Exit Criteria:**
  - `curl -I -H "Range: bytes=0-511"` on a test `.pmtiles` object through Cloudflare returns `HTTP/1.1 206 Partial Content` with no `Content-Encoding` header.
  - All `fixtures/wfs/*.xsd`, `fixtures/wms/gurs_dts_capabilities.xml`, `fixtures/wfs/arso_capabilities.xml`, and `fixtures/arcgis/arso_services.json` are populated and non-empty.

---

## Phase 1 — Geo Plane, ETL Pipeline, Map UI & `ElaborateV1` Core

- **Dependencies:** Phase 0 (`geopodatki_geo` provisioned, `fixtures/` verified).
- **Packages / Files:** `packages/mod-cadastre` (new), `packages/mod-accounting-minimax` (scaffold only, `MINIMAX_ENABLED=false`), `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Create Drizzle schemas for `cadastre`, `cadastre_stg`, and `cadastre_meta` (`legalization_cutoff` with `status = 'proposed'`, `snapshot_registry`, `activate_snapshot()`).
  2. Build GURS KN / RPE / PIS ETL pipeline into `cadastre_stg` with strict column allow-lists, PII regex kill-switch (`/(ime|priimek|lastnik|owner|davcna|emso)/i`), `address_search` trigram index, and `parcel_public_view`.
  3. Generate PMTiles (`kn_parcels.pmtiles`) and historical DOF COG/XYZ layers (`1997_2001`, `2006`, `2021_2023`) into RustFS.
  4. Implement `ElaborateV1Schema` (`packages/mod-cadastre`) and deterministic `ElaborateV1` JSON builder.
  5. Build MapLibre dark UI in `apps/ui` with zero-DB `queryRenderedFeatures` parcel clicks, historical DOF comparison slider, and ISR SEO routes (`/parcela/[ko]/[st]`, `/obcina/[slug]`, `/k.o./[slug]`) tagged with `parcel:<eid>`.
  6. Scaffold `packages/mod-accounting-minimax` behind `MINIMAX_ENABLED=false`.
- **Exit Criteria:**
  - `cadastre_meta.activate_snapshot()` swaps staging to live without dropping `parcel_public_view` OIDs.
  - PII kill-switch test fails CI if any forbidden column name is introduced.
  - **60-Parcel Golden Fixture Suite** passes deterministic `ElaborateV1` schema validation across urban, rural, coastal, heritage, flood-prone, and unregistered parcels.
  - `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass.

---

## Phase 2 — DXF v1 / GPKG Export & Stripe One-Off Checkout

- **Dependencies:** Phase 1 (`ElaborateV1` builder, `apps/worker` job queue, RustFS `geopodatki-exports`).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-commerce`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Implement Python `ezdxf` CLI subprocess invoked by `apps/worker` consuming `ElaborateV1` JSON, outputting AutoCAD R2018 UTF-8 `.dxf` in `EPSG:3794` with `0m / 25m / 100m` context buffers and `opuscenost = false` active-feature filtering.
  2. Implement `.gpkg` (GeoPackage) sidecar generator.
  3. Wire `@itservant/mod-commerce` Stripe one-off checkout for parcel DXF/GPKG packages and deliver outputs via RustFS `geopodatki-exports` (`dxf/`, `gpkg/`) short-lived presigned URLs.
- **Exit Criteria:**
  - Generated DXF files open cleanly in `ezdxf` audit/validator with `EPSG:3794` coordinates, UTF-8 Slovenian diacritics (`č, š, ž`), and zero `opuscenost = true` entities.
  - End-to-end Playwright/Vitest checkout test transitions a Stripe test payment webhook → worker job → presigned download URL.

---

## Phase 3 — PDF Elaborate v1, Content Hashing & Live Minimax Invoicing

- **Dependencies:** Phase 2 (Commerce checkout + worker delivery pipeline) & Phase 0 (Minimax + tax sign-offs).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-accounting-minimax`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Build deterministic Chromium PDF Elaborate v1 renderer consuming `ElaborateV1` JSON, including CC BY 4.0 attribution, GZ-1C safe-harbor copy, cost warnings, and guided _eZK_ (_elektronska zemljiška knjiga_) handoff.
  2. Implement SHA-256 content-addressed artifact caching (`dxf/`, `pdf/`, `gpkg/`).
  3. Enable `MINIMAX_ENABLED=true`: single-flight OAuth2 advisory lock (`pg_try_advisory_lock`), generic B2C customer record (2 API calls/order), ZDavPR FURS EOR fiscalization gate for Stripe card payments, and nightly reconciliation job in `apps/worker`.
- **Exit Criteria:**
  - Identical `ElaborateV1` + exporter version produces identical SHA-256 artifact hashes and hits cache.
  - Minimax sandbox integration test confirms 2-call B2C invoice creation, EOR attachment, and nightly reconciliation zero-drift check.

---

## Phase 4 — Seismic, Flood, Heritage, Civil Protection & OPN Admin Editor

- **Dependencies:** Phase 1 (`ElaborateV1` + geo plane) & Phase 0 (ARSO production service name).
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-admin-ui`, `apps/strapi`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Ingest ARSO seismic hazard ($a_g / g$, Eurocode 8), flood (`poplavna nevarnost`), landslide (`plazovita območja`), VVO, Natura 2000, `eVRD` cultural heritage, `ZGS` protective forests, `MKGP` `K1/K2`/`GERK`, `DRSI/DARS` road corridors, and `URSZR` shelters/sirens/Seveso zones into `geopodatki_geo`.
  2. Wire hazard intersections into `ElaborateV1.hazardsAndCivilProtection` and dynamic `mnenjedajalci` consent triggers (always including `OBCINA`).
  3. Build curated `opn_rule` Admin UI editor in `@itservant/mod-admin-ui` (`geopodatki_app` → outbox sync to `geopodatki_geo`).
  4. Curate and verify pilot OPN/EUP/PEUP rules for **Ljubljana** and **Koper**.
  5. Activate Minimax Tier A (`<900` calls/24h) → Tier B (`IssuedInvoicePosting` aggregate) automatic circuit breaker.
- **Exit Criteria:**
  - 60-parcel golden fixture suite asserts populated seismic $a_g / g$, URSZR shelter/siren distances, and accurate `mnenjedajalci` lists for Ljubljana and Koper pilot parcels.
  - Simulated `≥900` calls/24h or `429` response trips Tier B circuit breaker without dropping paid orders.

---

## Phase 5 — B2B Pro Subscriptions, Batch Exports & CRM Lead Routing

- **Dependencies:** Phase 3 & Phase 4.
- **Packages / Files:** `packages/mod-cadastre`, `packages/mod-commerce`, `packages/mod-crm`, `packages/mod-forms`, `apps/strapi`, `apps/worker`, `apps/ui`.
- **Technical Tasks:**
  1. Implement B2B Pro subscription tier with atomic PostgreSQL quota enforcement, scoped API keys, and batch CSV → DXF/GPKG export jobs in `apps/worker`.
  2. Integrate `@itservant/mod-crm` and `@itservant/mod-forms` lead-routing forms connecting parcel owners with verified _geodet_ and _arhitekt_ partners.
  3. Publish Strapi v5 programmatic Slovenian regulatory & legalization guides linked from parcel pages.
- **Exit Criteria:**
  - Concurrent quota-decrement tests verify zero over-allocation under parallel batch requests.
  - End-to-end lead submission creates a CRM record without exposing any GURS PII in public spatial endpoints.
