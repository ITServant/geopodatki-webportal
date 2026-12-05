# Phase 0 — Bootstrap & Infrastructure Preparation (`geopodatki.si`)

## 1. Repository & `stack-template` Tier-2 Layout

- **Source Baseline:** Imported from `nextjs/stack-template` (`profiles/tier2.json`: Next.js 16 App Router, React 19, Strapi v5, PostgreSQL 16 dual-plane, Drizzle ORM, Worker, Control Plane, Ops/Commerce).
- **Remote:** `https://github.com/ITServant/geopodatki-webportal.git` on branch `main`.
- **Kernel Integrity (`kernel.manifest.json`):**
  - All signed kernel packages (`@itservant/core`, `@itservant/mod-geo`, `@itservant/mod-commerce`, `@itservant/mod-admin-ui`, `@itservant/mod-crm`, `@itservant/mod-forms`, `@itservant/mod-consent`, `@itservant/mod-telemetry`, etc.) are preserved **untouched**.
  - `@itservant/mod-geo` remains unmodified; Geopodatki-specific spatial cadastre logic lives in a dedicated workspace package.
- **New Domain Packages (to be scaffolded in Sprint 1):**
  - `packages/mod-cadastre` (`@itservant/mod-cadastre`): GURS KN / RPE / PIS ETL adapters, `ElaborateV1` Zod contract, GZ-1C legalization readiness evaluator, and DXF/PDF/GPKG export orchestration.
  - `packages/mod-accounting-minimax` (`@itservant/mod-accounting-minimax`): Minimax REST/OAuth2 client, ZDavPR EOR fiscalization gate, Tier A / Tier B circuit breaker, and nightly reconciliation.

---

## 2. Database Split on `coolify-db` (PostgreSQL 16)

Two isolated PostgreSQL 16 databases on `coolify-db` separate transactional business state from reproducible spatial reference data:

| Database | Env Var | Extensions | Contents | Backup Policy |
| :--- | :--- | :--- | :--- | :--- |
| `geopodatki_app` | `DATABASE_URL_APP` | Standard PG16 | Strapi v5 (`DATABASE_URL_STRAPI` schema/plane), `@itservant/mod-commerce`, `@itservant/mod-accounting-minimax`, curated `opn_rule` table, outbox mirror, user quotas & API keys | **Included** in daily `pg_dump` + WAL archiving |
| `geopodatki_geo` | `DATABASE_URL_GEO` | `postgis`, `pg_trgm`, `unaccent`, `btree_gist` | GURS KN parcels/buildings/parts/addresses, RPE/PIS spatial units, MNVP OPN/EUP/PEUP, ARSO/eVRD/GERK overlays, `cadastre_meta.legalization_cutoff`, `address_search`, `parcel_public_view` | **Excluded** from daily SQL dumps (100% reproducible from versioned RustFS snapshots + `activate_snapshot()`) |

---

## 3. RustFS Bucket Topology & Cloudflare Edge Rules

### RustFS Buckets
1. `geopodatki-tiles` — Public/CDN-fronted PMTiles archives (`kn_parcels.pmtiles`, `opn_zones.pmtiles`, etc.).
2. `geopodatki-exports` — Private bucket for paid/generated deliverables, strictly prefixed:
   - `dxf/` (AutoCAD R2018 UTF-8 DXF exports)
   - `pdf/` (Deterministic Chromium PDF Elaborate v1 reports)
   - `gpkg/` (GeoPackage sidecars)
   - Delivered via short-lived presigned URLs.
3. `geopodatki-snapshots` — Versioned + Object-Lock enabled bucket storing raw GURS/MNVP/ARSO/eVRD/GERK ingestion archives for deterministic `geopodatki_geo` rebuilds.
4. `geopodatki-rasters` — Cloud-Optimized GeoTIFFs (COG) and XYZ tiles for historical DOF (orthophoto) comparison layers.

### Cloudflare Cache Rule (`*.pmtiles`)
- **Edge Cache Bypass:** Configure a Cloudflare Cache Rule matching `*.pmtiles` to **bypass edge cache** (or respect origin range-request semantics without full-object buffering).
- **Verification Requirements:**
  - Confirm HTTP `206 Partial Content` byte-range requests (`Range: bytes=0-511`) succeed end-to-end through Cloudflare to RustFS.
  - Confirm **zero gzip/brotli compression** (`Content-Encoding` absent) on `.pmtiles` responses so MapLibre PMTiles range-reads never corrupt offsets.

---

## 4. Pre-Flight External Confirmations Checklist

Before enabling live production billing, fiscalization, or external WMS/WFS overlays, obtain written confirmation on:

- [ ] **Minimax Support:** Confirm `CustomActionIssuedInvoice` API behavior and automated ZDavPR **EOR** (*Enkratna identifikacijska oznaka računa*) fiscalization flow for Stripe card payments.
- [ ] **ARSO Production MapServer:** Confirm the production ARSO MapServer service name and URL replacing any `_test` endpoint for flood/landslide hazard layers.
- [ ] **Tax Advisor Sign-Off:** Confirm ZDDV-1 Art. 29 place-of-supply treatment for immovable-property-linked digital spatial elaborates and CAD exports (22% Slovenian DDV default).
- [ ] **Upstream WFS/WMS Probe:** Re-run `fixtures/` `DescribeFeatureType` & `GetCapabilities` probe once `ipi.eprostor.gov.si` access is cleared (currently returning HTTP `407 Proxy Authentication Required`).
