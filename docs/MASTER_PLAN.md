# `geopodatki.si` — Master Architecture, Data Model, Legal & Compliance Plan

> **Document Scope:** Authoritative architectural specification for `geopodatki.si`. Structured by system boundaries, data contracts, regulatory guardrails, and operational invariants (no calendar timelines).

---

## 1. System Topology & Dual-DB Split

### 1.1 Monorepo & Kernel Integrity

- **Baseline:** `stack-template` Tier-2 profile (`profiles/tier2.json`): Next.js 16 App Router (`apps/ui`), React 19, Strapi v5 (`apps/strapi`), background worker (`apps/worker`), Control Plane (`apps/control-plane`), Docusaurus (`apps/docs`), and Playwright QA (`qa/tests/playwright`).
- **Kernel Preservation:** `kernel.manifest.json` and all signed kernel packages (`@itservant/core`, `@itservant/mod-geo`, `@itservant/mod-commerce`, `@itservant/mod-admin-ui`, `@itservant/mod-crm`, `@itservant/mod-forms`, `@itservant/mod-consent`, `@itservant/mod-telemetry`, etc.) remain **untouched**.
- **New Domain Workspaces:**
  - `packages/mod-cadastre` (`@itservant/mod-cadastre`): GURS KN / RPE / PIS / ARSO / URSZR / eVRD / GERK ETL adapters, `ElaborateV1` Zod contract, GZ-1C legalization readiness evaluator, and DXF/PDF/GPKG export orchestration.
  - `packages/mod-accounting-minimax` (`@itservant/mod-accounting-minimax`): Minimax OAuth2/REST client, ZDavPR EOR fiscalization gate, Tier A → Tier B circuit breaker, and nightly reconciliation.

### 1.2 Dual-Database Split (`coolify-db`, PostgreSQL 16)

Two isolated PostgreSQL 16 databases separate transactional state from reproducible spatial reference data:

| Database         | Env Var            | Extensions                                     | Schemas / Contents                                                                                                                                                                                       | Backup Policy                                                                     |
| :--------------- | :----------------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| `geopodatki_app` | `DATABASE_URL_APP` | Standard PG16                                  | Strapi v5 (`DATABASE_URL_STRAPI`), `@itservant/mod-commerce`, `@itservant/mod-accounting-minimax`, curated `opn_rule` table (synced to `geopodatki_geo` via transactional outbox), B2B quotas & API keys | **Included** in daily `pg_dump` + WAL archiving                                   |
| `geopodatki_geo` | `DATABASE_URL_GEO` | `postgis`, `pg_trgm`, `unaccent`, `btree_gist` | `cadastre`, `cadastre_stg`, `cadastre_meta` (`legalization_cutoff`, `snapshot_registry`), `address_search`, `parcel_public_view`, hazard & zoning overlays                                               | **Excluded** from daily SQL dumps (100% reproducible from `geopodatki-snapshots`) |

- **Atomic Snapshot Cutover (`cadastre_meta.activate_snapshot()`):**
  - ETL loads new upstream releases into `cadastre_stg` tables, validates row counts, geometries, and PII guardrails, then executes `cadastre_meta.activate_snapshot()` inside a single transaction using table-rename / view-swap semantics that preserve OIDs and avoid long-held locks on `parcel_public_view`.

### 1.3 RustFS Object Storage & Cloudflare Edge

- **RustFS Buckets:**
  1. `geopodatki-tiles` — Public/CDN-fronted PMTiles archives (`kn_parcels.pmtiles`, `opn_zones.pmtiles`, hazard overlays).
  2. `geopodatki-exports` — Private bucket for paid/generated deliverables, strictly prefixed `dxf/`, `pdf/`, `gpkg/`, served via short-lived presigned URLs.
  3. `geopodatki-snapshots` — Versioned + Object-Lock enabled bucket archiving raw GURS/MNVP/ARSO/URSZR/eVRD/GERK snapshots for deterministic `geopodatki_geo` rebuilds.
  4. `geopodatki-rasters` — Cloud-Optimized GeoTIFFs (COG) and XYZ tile pyramids for historical DOF orthophoto cycles.
- **Cloudflare Edge Rules (`*.pmtiles`):**
  - Configure a Cloudflare Cache Rule to **bypass edge cache** on `*.pmtiles` origin fetches, with a Cloudflare Worker handling PMTiles header and directory edge caching.
  - **Mandatory Verification:** Confirm HTTP `206 Partial Content` byte-range requests (`Range: bytes=0-511`) succeed end-to-end and **zero gzip/brotli compression** (`Content-Encoding` absent) is applied to `.pmtiles` responses.

---

## 2. Spatial & Environmental Data Inventory

### 2.1 Cadastre & Spatial Planning (GURS KN & MNVP PIS)

- **Unified GURS `KN` Layers Only:** Ingest `SI.GURS.KN:NEP_PARCELE`, `NEP_STAVBE`, `NEP_DELI_STAVB`, `NEP_ETAZE`, `NEP_HISNE_STEVILKE`, `NEP_OST_OMEJITVE`, `NEP_OST_POSEBNI_REZIMI`, `NEP_OST_DEJANSKE_RABE`, `NEP_OST_NAMENSKE_RABE`, `NEP_UREJENE_MEJE`, `NEP_GRADBENE_PARCELE`. Legacy `REN` (_Register nepremičnin_) schemas are explicitly excluded.
- **Pre-Joined Cross-Tables:** Consume upstream `PARCELE_X_*` cross-tables where available instead of expensive runtime spatial joins.
- **Excluded Valuation Data:** `posplošena vrednost` (generalized market value) is **excluded from MVP**.
- **Strict PII Allow-List & Kill-Switch:**
  - Every ETL adapter enforces an explicit column allow-list verified against `fixtures/wfs/*.xsd`.
  - A CI check and ETL runtime kill-switch reject any table, view, API payload, or PMTiles attribute matching `/(ime|priimek|lastnik|owner|davcna|emso)/i`.
- **MNVP Spatial Acts (`SI.MNVP.PA`):** `NRP_OPN`, `EUP_OPN`, `PEUP_OPN`, `OBM_PA_ZAKLJUCENI` joined with curated `opn_rule` records from `geopodatki_app`.

### 2.2 Environmental, Seismic & Civil Protection Hazard Layers

Every parcel elaborate and public summary evaluates spatial intersections against verified Slovenian public hazard and protection registers:

| Domain                       | Source                      | Key Attributes / Indicators                                                                                                                                                       |
| :--------------------------- | :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Seismic Hazard**           | ARSO (_Potresna nevarnost_) | Design ground acceleration $a_g / g$ (475-year return period, Eurocode 8 / SIST EN 1998-1) per parcel                                                                             |
| **Civil Protection**         | URSZR / ZKGJI               | Registered civil protection shelters (_zaklonišča_), public warning sirens (_javno alarmiranje_), and Seveso industrial hazard zones (_območja večjih nesreč z nevarnimi snovmi_) |
| **Flood, Landslide & Water** | ARSO                        | `poplavna nevarnost` (flood hazard classes), `plazovita območja` (landslide susceptibility), `vodovarstvena območja (VVO)`, Natura 2000                                           |
| **Heritage**                 | MK / ZVKD (`eVRD`)          | Cultural heritage protection zones (_varstvena območja kulturne dediščine_)                                                                                                       |
| **Forestry & Agriculture**   | ZGS, MKGP (`GERK`)          | Protective forests (_varovalni gozdovi_), `K1/K2` prime agricultural land, `GERK` slope/aspect                                                                                    |
| **Transport Corridors**      | DRSI / DARS                 | State and motorway protective corridors (_varovalni pasovi cest_)                                                                                                                 |

### 2.3 Historical DOF Orthophoto Strategy

- **Epoch Manifest (`geopodatki-rasters`):**
  - `1997_2001` (B&W) — Pre-`2005-01-01` statutory existence evidence baseline.
  - `2006` (Color) — Immediate post-`2005-01-01` / `2006-01-01` comparison baseline.
  - `2021_2023` (Color, public GURS DTS WMS) — Current reference orthophoto.
- **Attribution & Hosting:** All historical cycles carry explicit per-epoch date/source labels, mandatory **CC BY 4.0** GURS/MNVP attribution, and COG/XYZ pyramid hosting in RustFS (`geopodatki-rasters`) for archival epochs not served live by GURS WMS.

---

## 3. GZ-1C (EPA 0256-X) Legalization Readiness & Safe-Harbor Rules

### 3.1 Data-Driven Statutory Metadata

- `cadastre_meta.legalization_cutoff` stores statutory cutoff dates, statute references, and `status` (`'proposed' | 'enacted' | 'superseded'`), seeded with `status = 'proposed'` for **GZ-1C (EPA 0256-X)** until enacted in _Uradni list RS_.
- **Two Separate Statutory Tests:**
  1. **Art. 146.a(1) Existence-in-Same-Extent Test (`1.1.2005`):** Evaluates whether the building footprint existed in substantially the same extent before `2005-01-01`, with the statutory filing horizon through `2030-12-31`.
  2. **Permit Presumption Test (`1.1.2006`):** Evaluates buildings constructed prior to `2006-01-01` under the older permit-presumption regime.

### 3.2 Evidence Classes, Registration Signals & Blockers

- **Evidence Classes (`A / B / C / D`):**
  - `A`: Corroborating pre-cutoff DOF + matching registered KN building and parts.
  - `B`: Pre-cutoff DOF footprint visible with partial/missing KN registration or minor geometry delta.
  - `C`: Ambiguous/post-cutoff DOF evidence or significant `footprint_delta_pct`.
  - `D`: Insufficient evidence or clear post-cutoff construction.
- **Building Registration & Extension Signals:**
  - `REGISTERED` — Building and parts registered in KN with matching footprint.
  - `REGISTERED_NO_PARTS` — Building polygon in `NEP_STAVBE`, missing `NEP_DELI_STAVB` / `NEP_ETAZE`.
  - `UNREGISTERED_LIKELY` — Structure visible in DOF/external footprint without matching `NEP_STAVBE`.
  - `footprint_delta_pct` — Percentage delta between registered KN footprint and reference/DOF footprint (flags post-cutoff extensions).
- **`mnenjedajalci` Consent Triggers:**
  - Dynamically derived from ARSO, VVO, eVRD, ZGS, MKGP, DRSI/DARS, and URSZR Seveso intersections.
  - **`OBCINA` (municipality) is always included.**
- **Three Statutory Blockers:**
  1. _Nevaren objekt_ (unsafe structure)
  2. _Negativno mnenje_ (negative consent from a required _mnenjedajalec_)
  3. _Ni minimalne komunalne oskrbe_ (lack of minimum municipal utility infrastructure)
- **Mandatory Cost Warning & Safe-Harbor Copy:**
  - Surface explicit warnings for **komunalni prispevek** and **nadomestilo za degradacijo in uzurpacijo** (GZ-1 Art. 106).
  - Every UI surface and PDF output must display mandatory Slovenian safe-harbor copy stating that the assessment is an **informative spatial pre-check, not an official legal opinion, geodetic survey, or administrative decision**.

---

## 4. Canonical `ElaborateV1` Contract & Export Engine

Both the `ezdxf` exporter and Chromium PDF renderer consume the **single `ElaborateV1` Zod contract** (`packages/mod-cadastre/src/contracts/elaborate-v1.ts`):

```ts
import { z } from "zod"

export const ElaborateV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
  generatedAt: z.string().datetime(),
  snapshotId: z.string(),
  parcel: z.object({
    eid: z.string(),
    koId: z.number().int(),
    koName: z.string(),
    parcelNumber: z.string(),
    municipality: z.string(),
    areaM2: z.number(),
    centroidEtrs89: z.tuple([z.number(), z.number()]),
    boundaryStatus: z.enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA"]),
  }),
  zoning: z.object({
    nrpCode: z.string().nullable(),
    nrpLabel: z.string().nullable(),
    eupCode: z.string().nullable(),
    opnRules: z.array(
      z.object({
        ruleId: z.string(),
        parameter: z.string(),
        value: z.string(),
        sourceAct: z.string(),
      })
    ),
  }),
  buildings: z.array(
    z.object({
      stavbaEid: z.string(),
      registrationStatus: z.enum([
        "REGISTERED",
        "REGISTERED_NO_PARTS",
        "UNREGISTERED_LIKELY",
      ]),
      footprintAreaM2: z.number().nullable(),
      footprintDeltaPct: z.number().nullable(),
      partsCount: z.number().int(),
    })
  ),
  legalizationReadiness: z.object({
    cutoffStatus: z.enum(["proposed", "enacted", "superseded"]),
    existenceTest2005: z.enum([
      "PASS_LIKELY",
      "UNCERTAIN",
      "FAIL_LIKELY",
      "NOT_APPLICABLE",
    ]),
    permitPresumption2006: z.enum([
      "PASS_LIKELY",
      "UNCERTAIN",
      "FAIL_LIKELY",
      "NOT_APPLICABLE",
    ]),
    filingHorizon: z.string(), // e.g. "2030-12-31"
    evidenceClass: z.enum(["A", "B", "C", "D"]),
    mnenjedajalci: z.array(z.string()).min(1), // always includes "OBCINA"
    blockers: z.array(
      z.enum([
        "NEVAREN_OBJEKT",
        "NEGATIVNO_MNENJE",
        "NI_MINIMALNE_KOMUNALNE_OSKRBE",
      ])
    ),
    costWarnings: z.array(z.string()),
    safeHarborNoticeSl: z.string(),
  }),
  hazardsAndCivilProtection: z.object({
    seismicAgG: z.number().nullable(), // Eurocode 8 475-yr return period
    floodHazard: z.string().nullable(),
    landslideRisk: z.string().nullable(),
    waterProtectionVvo: z.string().nullable(),
    natura2000: z.boolean(),
    evrdHeritage: z.array(z.string()),
    sevesoZone: z.string().nullable(),
    nearestShelterDistanceM: z.number().nullable(),
    nearestSirenDistanceM: z.number().nullable(),
  }),
  attribution: z.object({
    license: z.literal("CC BY 4.0"),
    sources: z.array(z.string()),
  }),
})
```

- **DXF & GPKG Export (`apps/worker`):**
  - Invokes a Python CLI subprocess using `ezdxf` targeting **AutoCAD R2018 / UTF-8** in **EPSG:3794** (D96/TM).
  - Supports `0m / 25m / 100m` context buffers and enforces `opuscenost = false` active-feature filtering.
  - Produces a companion `.gpkg` (GeoPackage) sidecar for QGIS/GIS workflows.
- **PDF Elaborate & Content Addressing:**
  - Chromium deterministic render directly from `ElaborateV1` JSON, including CC BY 4.0 attribution, GZ-1C safe-harbor copy, and guided _eZK_ (_elektronska zemljiška knjiga_) handoff.
  - All generated artifacts (`dxf/`, `pdf/`, `gpkg/`) are SHA-256 content-hashed (`sha256(elaborateCanonicalJson + exporterVersion)`) for deduplication and auditability.

---

## 5. Accounting & Tax Architecture (`@itservant/mod-accounting-minimax`)

- **Single-Flight OAuth2 Token Manager:** Coordinates token refresh across `apps/ui` and `apps/worker` using PostgreSQL advisory locks (`pg_try_advisory_lock`).
- **Generic B2C Customer Record:** All B2C orders map to one pre-configured generic B2C customer in Minimax, reducing B2C invoicing to **2 API calls per order** (draft creation + `CustomActionIssuedInvoice`).
- **ZDavPR Art. 2 Fiscalization Gate:** Stripe card payments require confirmed FURS **EOR** (_Enkratna identifikacijska oznaka računa_) retrieval before an order invoice is marked fiscally complete.
- **ZDDV-1 Art. 29 Tax Treatment:** Immovable-property-linked digital spatial elaborates and CAD exports default to **22% Slovenian DDV** (subject to pre-flight tax advisor sign-off).
- **Rate-Limit Circuit Breaker (Tier A → Tier B):**
  - **Tier A (`<900` API calls / 24h):** Real-time per-order `IssuedInvoice` + EOR fiscalization.
  - **Tier B (`≥900` API calls / 24h or upstream `429`/outage):** Automatic circuit breaker switches to deferred `IssuedInvoicePosting` aggregate posting.
- **e-SLOG 2.0 & Nightly Reconciliation:** B2B invoices support e-SLOG 2.0 XML readiness; a nightly worker reconciles paid Stripe orders in `geopodatki_app` against Minimax issued/posted invoices.

---

## 6. Frontend, Caching & Spike Resilience

- **Zero-DB Map Clicks:** MapLibre GL JS vector clicks read parcel identifiers and summary attributes directly from PMTiles via `queryRenderedFeatures` — **zero PostgreSQL queries** on map pan or click.
- **Granular ISR Cache Tags:** Public SEO routes (`/parcela/[ko]/[st]`, `/obcina/[slug]`, `/k.o./[slug]`) read from `parcel_public_view` in `geopodatki_geo` and attach `parcel:<eid>` cache tags (`use cache`), selectively invalidated during `cadastre_meta.activate_snapshot()`.
- **Worker Isolation:** Heavy `ezdxf` and Chromium PDF jobs execute exclusively in `apps/worker`, never inside Next.js request handlers.
