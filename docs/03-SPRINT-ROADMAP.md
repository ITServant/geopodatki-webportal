# Architect's 5-Sprint Execution Roadmap (`geopodatki.si`)

## Sprint 1 (Weeks 1–2) — Geo Plane, ETL, Map UI & `ElaborateV1` Core
- **Geo Plane (`geopodatki_geo`):** Provision PostGIS, `pg_trgm`, `unaccent`, `btree_gist`, `cadastre_meta.legalization_cutoff` (`status = 'proposed'`), and `parcel_public_view`.
- **KN / RPE / PIS ETL:** Implement schema-verified ingestion from GURS KN, RPE, and PIS into staging tables with strict PII allow-list + regex kill-switch, atomic table-rename cutover (`activate_snapshot()`), and `address_search` trigram index.
- **MapLibre Dark UI & Historical DOF:** Vector tile rendering from RustFS PMTiles (`queryRenderedFeatures` zero-DB clicks) + historical DOF comparison slider.
- **`ElaborateV1` JSON Builder & 60-Parcel Golden Fixture Suite:** Canonical Zod schema + deterministic builder validated against 60 representative Slovenian parcels (urban, rural, coastal, heritage, flood-prone, unregistered).
- **ISR SEO Routes:** `/parcela/[ko]/[st]`, `/obcina/[slug]`, `/k.o./[slug]` with `parcel:<eid>` cache tags.
- **Minimax Scaffold:** `packages/mod-accounting-minimax` scaffolded with `MINIMAX_ENABLED=false` feature flag.

## Sprint 2 (Week 3) — DXF v1, GPKG Sidecar & Stripe One-Off Checkout
- **DXF v1 Exporter (`ezdxf` R2018 / UTF-8):** Python CLI subprocess in `apps/worker` consuming `ElaborateV1`, outputting `EPSG:3794` geometry with `0m / 25m / 100m` context buffers and `opuscenost=false` active-feature filtering.
- **GPKG Sidecar:** GeoPackage export alongside DXF for GIS/QGIS professionals.
- **Commerce & Delivery:** Stripe one-off checkout via `@itservant/mod-commerce` + RustFS `geopodatki-exports` (`dxf/`, `gpkg/`) presigned URL delivery.

## Sprint 3 (Weeks 4–5) — PDF Elaborate v1, Content Hashing & Live Minimax
- **PDF Elaborate v1:** Deterministic Chromium render directly from `ElaborateV1` JSON, including mandatory CC BY 4.0 GURS/MNVP attribution, GZ-1C safe-harbor copy, and guided *eZK* (*elektronska zemljiška knjiga*) handoff.
- **Artifact Content Hashing:** SHA-256 content hashing for generated PDF/DXF/GPKG artifacts to guarantee idempotency and auditability.
- **Live Minimax Invoicing:** Enable `MINIMAX_ENABLED=true` with single-flight OAuth2 advisory lock, generic B2C customer, ZDavPR EOR gate, and nightly reconciliation job.

## Sprint 4 (Weeks 6–7) — Regulatory Overlays, Pilot Municipalities & Tier B Circuit Breaker
- **External Overlays:** Integrate ARSO flood/landslide hazard layers (production MapServer), eVRD cultural heritage, and GERK/forest layers into `mnenjedajalci` consent triggers.
- **`opn_rule` Admin UI Editor:** Curated municipal spatial-act rules editor in `@itservant/mod-admin-ui` stored in `geopodatki_app`.
- **2 Pilot Municipalities:** End-to-end OPN/EUP/PEUP rule curation and verification for **Ljubljana** and **Koper**.
- **Minimax Tier B Circuit Breaker:** Activate automatic `<900 calls/24h` Tier A → Tier B (`IssuedInvoicePosting` aggregate) failover and recovery.

## Sprint 5 (Weeks 8–9) — B2B Pro, Lead Routing & Programmatic Guides
- **B2B Pro Subscription:** Batch CSV → DXF export pipeline, atomic PostgreSQL quota enforcement, and scoped API keys.
- **Lead-Routing Forms:** `@itservant/mod-crm` + `@itservant/mod-forms` integration connecting parcel owners with verified *geodet* and *arhitekt* partners.
- **Strapi v5 Programmatic Guides:** SEO-indexed Slovenian regulatory and legalization guides managed in Strapi v5.
