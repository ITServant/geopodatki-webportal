# `geopodatki.si` — Master Architecture, Data Model, Legal & Compliance Plan

> **Document Scope:** Authoritative architectural specification for `geopodatki.si`. Structured by system boundaries, data contracts, regulatory guardrails, and operational invariants (zero calendar timelines).

---

## 1. System Topology & Dual-DB Split

### 1.1 Monorepo & Kernel Integrity

- **Baseline:** `stack-template` Tier-2 profile (`profiles/tier2.json`): Next.js 16 App Router (`apps/ui`), React 19, background worker (`apps/worker`), Operator Control Plane (`apps/control-plane` on dedicated origin `admin.geopodatki.si`, Cloudflare Access), and Playwright QA (`qa/tests/playwright`). `apps/strapi` (Strapi v5) is dropped (`ADR-0001`); `apps/docs` (Docusaurus) is deferred and generated from `mod-ops` command OpenAPI into `apps/ui/api-docs`.
- **Kernel Preservation:** `kernel.manifest.json` and all signed kernel packages (`@itservant/core`, `@itservant/mod-geo`, `@itservant/mod-commerce`, `@itservant/mod-admin-ui`, `@itservant/mod-crm`, `@itservant/mod-forms`, `@itservant/mod-consent`, `@itservant/mod-telemetry`, etc.) remain **untouched**.
- **New Domain Workspaces:**
  - `packages/mod-cadastre` (`@itservant/mod-cadastre`): GURS KN / RPE / PIS / ARSO / URSZR / eVRD / GERK ETL adapters, `ElaborateV1` Zod contract, GZ-1C legalization readiness evaluator, and DXF/PDF/GPKG export orchestration.
  - `packages/mod-accounting-minimax` (`@itservant/mod-accounting-minimax`): Minimax OAuth2/REST client, authoritative `accounting.invoice_sequence`, ZDavPR EOR fiscalization gate, Tier A / Tier B circuit breaker, and nightly reconciliation.
  - `packages/mod-ops` (`@itservant/mod-ops`): Operator command registry, idempotency, two-person approvals, kernel read/port adapters, immutable audit log (`ops.command` / `ops.command_event`), pricing & offer engine (`pricing.*`, `ops.offer`), company cache (`ops.company`), and read-only SQL gateway.

### 1.1b Architectural Invariants

1. **Kernel Read-Only:** Signed kernel packages listed in `kernel.manifest.json` are never modified and no application migration may alter kernel-owned DDL tables (`scripts/ci/assert-no-kernel-ddl.ts`).
2. **One Write Path:** Every operator mutation executes through a named, Zod-validated, idempotent `mod-ops` command recording an append-only `ops.command_event` audit row (`ADR-0002`).
3. **Immutable Prices:** Published `pricing.price_version` rows are immutable (`UPDATE`/`DELETE` blocked by PostgreSQL trigger); price or tax-regime changes publish a new version (`ADR-0003`).
4. **Issued Invoices Never Edited:** Once `accounting.invoice_sequence` issues a number, invoices are immutable; corrections occur exclusively via `invoice.void_and_credit`.
5. **Payment → Entitlement Never Blocked:** Accounting, Minimax, or company-verification failures never block payment confirmation or customer entitlement/download.
6. **No PII in Geo Plane:** `geopodatki_geo` never stores personal names, tax IDs, or owner metadata (enforced by allow-list + CI tripwire regex).
7. **Atomic Geo Cutover:** Production geo-plane swaps occur exclusively via `cadastre_meta.activate_snapshot()` inside a single transaction.
8. **No `/admin` in `apps/ui`:** Public `apps/ui` exposes zero `/admin` routes; all operator workflows live on `apps/control-plane` (`admin.geopodatki.si`).

### 1.2 Dual-Database Split (`coolify-db`, PostgreSQL 16)

Two isolated PostgreSQL 16 databases separate transactional state from reproducible spatial reference data:

| Database         | Env Var            | Extensions                                     | Schemas / Contents                                                                                                                                                                                          | Backup Policy                                                                                       |
| :--------------- | :----------------- | :--------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| `geopodatki_app` | `DATABASE_URL_APP` | Standard PG16, `pg_trgm`                       | `@itservant/mod-commerce`, `@itservant/mod-accounting-minimax` (`accounting.invoice_sequence`), `ops.*`, `pricing.*`, B2B quotas & API keys, `mod_crm`                                                      | **Included** in daily `pg_dump` + WAL archiving                                                     |
| `geopodatki_geo` | `DATABASE_URL_GEO` | `postgis`, `pg_trgm`, `unaccent`, `btree_gist` | Dedicated `postgis/postgis:16-3.4` container on `coolify-db` port `5433` (`cadastre`, `cadastre_stg`, `cadastre_meta`, `address_search`, `parcel_public_view`, `parcel_redirect`, hazard & zoning overlays) | **Excluded** from daily `pg_dump` backups on `5432` (100% reproducible from `geopodatki-snapshots`) |

- **Atomic Snapshot Cutover (`cadastre_meta.activate_snapshot()`):**
  - ETL loads new upstream releases into `cadastre_stg` tables, validates row counts, geometries, and PII guardrails, persists `*_H` delta events into `cadastre_meta.parcel_change_log`, and executes `cadastre_meta.activate_snapshot()` inside a single transaction using table-rename semantics that preserve OIDs on `parcel_public_view`.

### 1.3 RustFS Object Storage & Cloudflare Edge

- **RustFS Buckets:**
  1. `geopodatki-tiles` — Public/CDN-fronted PMTiles archives (`kn_parcels.pmtiles`, `opn_zones.pmtiles`, hazard overlays).
  2. `geopodatki-exports` — Private bucket for paid/generated deliverables, strictly prefixed `dxf/`, `pdf/`, `gpkg/`, served via short-lived presigned URLs.
  3. `geopodatki-snapshots` — Versioned + Object-Lock enabled bucket archiving raw GURS/MNVP/ARSO/URSZR/eVRD/GERK snapshots for deterministic `geopodatki_geo` rebuilds.
  4. `geopodatki-rasters` — Cloud-Optimized GeoTIFFs (COG) and XYZ tile pyramids for historical DOF orthophoto cycles and ARSO seismic raster grids.
- **Cloudflare Edge Rules (`*.pmtiles`):**
  - Configure a Cloudflare Cache Rule to **bypass edge cache** on `*.pmtiles` origin fetches, with a Cloudflare Worker handling PMTiles header and directory edge caching.
  - **Mandatory Verification:** Confirm HTTP `206 Partial Content` byte-range requests (`Range: bytes=0-511`) succeed end-to-end and **zero gzip/brotli compression** (`Content-Encoding` absent) is applied to `.pmtiles` responses.

### 1.4 Shared Homelab Geospatial Host (`vm209` — `192.168.200.209`)

- **Isolation Boundary:** `vm209` runs the standalone _ŠankFinder_ / `geo.sluga.me` stack (`32 GB` disk) and is **never** used to run `geopodatki.si` ETL or export workers.
- **Read-Only Internal LAN Assets Available to `geopodatki.si`:**
  1. **OpenMapTiles Base Map (`slovenia.pmtiles`, `249 MB`):** Copied into RustFS `geopodatki-tiles` as the cartographic context basemap underneath GURS cadastral/NRP PMTiles.
  2. **Photon Geocoder (`http://192.168.200.209:2322`):** Optional secondary locality/landmark fallback when GURS `cadastre.address_search` returns no house-number hit (guarded by `PHOTON_INTERNAL_URL`; returns `[]` cleanly if unset/unreachable).
  3. **Valhalla Router (`http://192.168.200.209:8002`):** Optional internal road-distance enrichment (guarded by `VALHALLA_INTERNAL_URL`; returns `null` if unset/unreachable). Commercial TomTom feeds are explicitly excluded.

---

## 2. Spatial & Environmental Data Inventory & Security Hardening

### 2.1 Cadastre, Spatial Planning & Provenance

- **Unified GURS `KN` Layers Only:** Ingest `SI.GURS.KN:PARCELE`, `STAVBE`, `DELI_STAVB`, `ETAZE`, `HISNE_STEVILKE`, `OMEJITVE`, `POSEBNI_REZIMI`, `PARCELE_X_DEJANSKE_RABE`, `PARCELE_X_NAMENSKE_RABE`, `UREJENE_MEJE`, `STAVBE_PARCELE`, `GP_NA_STAVBI_Z_AGG_PARCELAMI`, and `GRADBENE_PARCELE` (verified against `fixtures/wfs/*.xsd`). Legacy `REN` (_Register nepremičnin_) schemas are explicitly excluded.
- **Pre-Joined Cross-Tables:** Consume upstream `KN_PARCELE_X_*` cross-tables rather than expensive runtime spatial joins.
- **Derived Geo-Plane Tables (`derive` ETL stage):**
  - `cadastre.parcel_geometry`: `max_inscribed_rect_w_m`, `max_inscribed_rect_h_m`, `max_inscribed_rect_area_m2`, `rect_fill_pct`, `elongation`, `orientation_deg`, `existing_fz`, `obstojec_fz_pct`.
  - `cadastre.parcel_terrain`: `elev_m`, `slope_deg`, `aspect` sampled at centroid + 4 quadrant points from GURS DMR (fallback: `GERK.NAGIB_AVG`).
  - `cadastre.parcel_utility_proximity`: per kind (`road`, `water`, `wastewater`, `electricity`, `gas`, `telecom`) with `nearest_distance_m`, `is_underground`, `operator`, enforcing `opuscenost = false` filter.
- **Excluded Valuation Data:** `posplošena vrednost` (generalized market value) is **excluded from MVP**.
- **Canonical Parcel Redirects (`VW_NEP_PARCELE_H` / `KN_PARCELE_H`):** Persist historical parcel merges and splits into `cadastre_meta.parcel_redirect` so `/povzetek/[ko]/[st]` issues HTTP `301` redirects to successor parcels (durable-URL SEO moat).
- **Retention Foundation (`spremembe na parceli`):** Persist ETL delta events from `*_H` history views into `cadastre_meta.parcel_change_log` so Phase 5 B2B subscribers can watch parcels for zoning, restriction, or boundary changes.
- **Curated `cadastre_meta.opn_rule` Provenance (Non-Negotiable):**
  - `opn_rule` lives exclusively in `cadastre_meta` (`geopodatki_geo`) and is authored solely through the `opn_rule.publish` command in `mod-ops`.
  - Columns: `rule_id`, `municipality_id`, `eup_code`, `nrp_code`, `parameter`, `value`, `source_act`, `citation_text` (verbatim quote), `citation_locator` (article/paragraph/page), `confidence` (`'verbatim' | 'derived' | 'curated' | 'unverified'`), `source_doc`, `source_url`, `uradni_list_ref`, `valid_from`, `valid_to`, `reviewed_by` (_pooblaščeni prostorski načrtovalec_), `reviewed_at`.

### 2.2 PII Kill-Switch & Fixture Guardrails

- **Primary Control:** Strict column allow-list per ingested WFS layer.
- **Secondary CI & ETL Tripwire Regex:** Reject any table, view, API serializer, or tile attribute matching:
  `/(^|_)(ime|priimek|lastnik\w*|imetnik\w*|owner|naziv|emso|davcna|maticna|rojstvo)(_|$)/i`
  (catches `naziv`, `imetnik`, `maticna`, `rojstvo` while avoiding false-positives on `davcna_stopnja`).
- **CI Fixture Rule:** Forbid `<FeatureCollection` payloads anywhere under `fixtures/` (only XSD schemas, `GetCapabilities` XMLs, and `MANIFEST.json` metadata are permitted).

### 2.3 Environmental, Seismic & Civil Protection Hazard Layers

| Domain                       | Source                      | Key Attributes / Indicators                                                                                                                                                         |
| :--------------------------- | :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Seismic Hazard**           | ARSO (_Potresna nevarnost_) | Design ground acceleration $a_g / g$ (475-year return period, Eurocode 8 / SIST EN 1998-1) per parcel; COG raster sampler fallback if published as grid rather than vector polygons |
| **Civil Protection**         | URSZR / ZKGJI               | Registered civil protection shelters (_zaklonišča_), public warning sirens (_javno alarmiranje_), and Seveso industrial hazard zones (_območja večjih nesreč z nevarnimi snovmi_)   |
| **Flood, Landslide & Water** | ARSO                        | `poplavna nevarnost`, `plazovita območja`, `vodovarstvena območja (VVO)`, Natura 2000                                                                                               |
| **Heritage**                 | MK / ZVKD (`eVRD`)          | Cultural heritage protection zones (_varstvena območja kulturne dediščine_)                                                                                                         |
| **Forestry & Agriculture**   | ZGS, MKGP (`GERK`)          | Protective forests (_varovalni gozdovi_), `K1/K2` prime agricultural land, `GERK` slope/aspect                                                                                      |
| **Transport Corridors**      | DRSI / DARS                 | State and motorway protective corridors (_varovalni pasovi cest_)                                                                                                                   |

### 2.4 Historical DOF Orthophoto Strategy

- **Epoch Manifest (`geopodatki-rasters`):**
  - `1997_2001` (B&W) — Pre-`2005-01-01` statutory existence evidence baseline (gated by `DOF_ARCHIVE_ENABLED`).
  - `2006` (Color) — Immediate post-cutoff comparison baseline (gated by `DOF_ARCHIVE_ENABLED`).
  - `2021_2023` (Color, public GURS DTS WMS `DOF025`) — Default public reference orthophoto.
- **Attribution & Hosting:** Explicit per-epoch date/source labels, mandatory **CC BY 4.0** GURS/MNVP attribution, and RustFS COG/XYZ hosting for archival cycles. Unavailable epochs render explicitly as `"ni na voljo"`.

---

## 3. GZ-1C (EPA 0256-X) Legalization Readiness & Safe-Harbor Rules

### 3.1 Data-Driven Statutory Metadata

- `cadastre_meta.legalization_cutoff` stores statutory cutoff dates, statute references, and `status` (`'proposed' | 'enacted' | 'superseded'`), seeded with `status = 'proposed'` for **GZ-1C (EPA 0256-X)** until enacted in _Uradni list RS_.
- **Two Separate Statutory Tests:**
  1. **Art. 146.a(1) Existence-in-Same-Extent Test (`1.1.2005`):** Evaluates whether the building footprint existed in substantially the same extent before `2005-01-01`, with the statutory filing horizon through `2030-12-31`.
  2. **Permit Presumption Test (`1.1.2006`):** Evaluates buildings constructed prior to `2006-01-01` under the older permit-presumption regime.

### 3.2 Evidence Classes (`A–D`), Telemetry & Safe-Harbor Rules

- **Evidence Classes (Class B functions without licensed archive orthophotos):**
  - `A`: Pre-cutoff DOF visible AND KN construction year $\le$ cutoff AND building parts registered (requires archive DOF).
  - `B`: KN construction year $\le$ cutoff AND building parts registered, no pre-cutoff archive imagery assessed (no archive required).
  - `C`: KN construction year $\le$ cutoff without parts, OR `footprintDeltaPct` > threshold (`extensionSuspected: true`), OR pre-cutoff DOF ambiguous.
  - `D`: No construction year, no parts, no imagery, or clear post-cutoff construction.
- **Admin UI Distribution Telemetry:** Track and display national/municipality distribution percentages (`A: x%, B: y%, C: z%, D: w%`).
- **Building Registration & Extension Signals:** `REGISTERED`, `REGISTERED_NO_PARTS`, `UNREGISTERED_LIKELY`, plus `footprintDeltaPct` / `extensionSuspected`.
- **`mnenjedajalci` Consent Triggers:** Structured objects `{ agency, basis, severity }`; **`OBCINA` is always included**.
- **Potential Blockers (`potentialBlockers[]`):** Typed as `{ blocker, basis: 'observed' | 'procedural_unknown', evidence, severity: 'info' | 'caution' }` so administrative outcomes (_nevaren objekt_, _negativno mnenje_, _ni minimalne komunalne oskrbe_) are never asserted as observed facts.
- **Mandatory Cost Warning & Safe-Harbor Copy:** Explicit warnings for **komunalni prispevek** and **nadomestilo za degradacijo in uzurpacijo** (GZ-1 Art. 106), plus mandatory Slovenian safe-harbor notice stating the output is an informative spatial pre-check, not an official legal opinion, geodetic survey, or administrative decision.

---

## 4. Canonical `ElaborateV1` Contract & DXF Export Specification

### 4.1 `ElaborateV1Schema` (`packages/mod-cadastre/src/contracts/elaborate-v1.ts`)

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
    areaOfficialM2: z.number(),
    areaGeomM2: z.number(),
    areaDeltaPct: z.number(), // rendered in UI/PDF whenever |delta| > 1%
    centroidD96TM: z.tuple([z.number(), z.number()]), // EPSG:3794 [easting, northing]
    boundaryStatus: z
      .enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA", "UNKNOWN"])
      .nullable(),
  }),
  geometry: z.object({
    maxInscribedRectWM: z.number().nullable(),
    maxInscribedRectHM: z.number().nullable(),
    maxInscribedRectAreaM2: z.number().nullable(),
    rectFillPct: z.number().nullable(),
    elongation: z.number().nullable(),
    orientationDeg: z.number().nullable(),
    existingFz: z.number().nullable(),
    obstojecFzPct: z.number().nullable(),
  }),
  terrain: z.object({
    elevM: z.number().nullable(),
    slopeDeg: z.number().nullable(),
    aspect: z.string().nullable(),
  }),
  utilities: z.array(
    z.object({
      kind: z.enum([
        "road",
        "water",
        "wastewater",
        "electricity",
        "gas",
        "telecom",
      ]),
      nearestDistanceM: z.number().nullable(),
      isUnderground: z.boolean().nullable(),
      operator: z.string().nullable(),
    })
  ),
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
        citationText: z.string().nullable(),
        citationLocator: z.string().nullable(),
        confidence: z.enum(["verbatim", "derived", "curated", "unverified"]),
        sourceUrl: z.string().url().nullable(),
        validFrom: z.string().nullable(),
        validTo: z.string().nullable(),
      })
    ),
  }),
  openQuestions: z.array(
    z.object({
      question: z.string(),
      reason: z.string(),
      whatWouldResolveIt: z.string(),
    })
  ),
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
      extensionSuspected: z.boolean(),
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
    filingHorizon: z.string(),
    evidenceClass: z.enum(["A", "B", "C", "D"]),
    evidence: z.array(
      z.object({
        kind: z.enum([
          "dof_photo",
          "kn_year_built",
          "house_number_date",
          "kn_parts",
          "dejanska_raba",
          "gji_connection",
        ]),
        label: z.string(),
        year: z.number().int().nullable(),
        strength: z.enum(["strong", "moderate", "weak", "none"]),
        available: z.boolean(),
        note: z.string(), // explicit "ni na voljo" when available === false
      })
    ),
    mnenjedajalci: z
      .array(
        z.object({
          agency: z.enum([
            "OBCINA",
            "ARSO",
            "ZVKD",
            "ZGS",
            "MKGP",
            "DRSC",
            "URSZR",
            "OTHER",
          ]),
          basis: z.string(),
          severity: z.enum(["info", "caution", "blocking"]),
        })
      )
      .min(1),
    potentialBlockers: z.array(
      z.object({
        blocker: z.enum([
          "NEVAREN_OBJEKT",
          "NEGATIVNO_MNENJE",
          "NI_MINIMALNE_KOMUNALNE_OSKRBE",
        ]),
        basis: z.enum(["observed", "procedural_unknown"]),
        evidence: z.string(),
        severity: z.enum(["info", "caution"]),
      })
    ),
    recommendedNextSteps: z.array(
      z.object({
        step: z.string(),
        providerType: z.enum([
          "geodet",
          "arhitekt",
          "projektant",
          "odvetnik",
          "obcina",
          "upravljavec_gji",
        ]),
        leadHook: z.string(),
        legalBasis: z.string(),
      })
    ),
    costWarnings: z.array(z.string()),
    safeHarborNoticeSl: z.string(),
  }),
  hazardsAndCivilProtection: z.object({
    hazardsCompleteness: z.enum(["complete", "partial", "unavailable"]),
    seismicAgG: z.number().nullable(),
    floodHazard: z.string().nullable(),
    landslideRisk: z.string().nullable(),
    waterProtectionVvo: z.string().nullable(),
    natura2000: z.boolean(),
    evrdHeritage: z.array(z.string()),
    sevesoZone: z.string().nullable(),
    roadCorridor: z.string().nullable(),
    nearestShelterDistanceM: z.number().nullable(),
    nearestSirenDistanceM: z.number().nullable(),
  }),
  attribution: z.object({
    license: z.literal("CC BY 4.0"),
    sources: z.array(z.string()),
  }),
})
```

### 4.2 DXF Layer Specification (`EPSG:3794`, AutoCAD R2018 / UTF-8)

Python `ezdxf` CLI subprocess in `apps/worker` consumes `ElaborateV1` (`0m / 25m / 100m` buffers, `opuscenost = false` filter) and outputs a companion `.gpkg` sidecar:

| Layer                                    | ACI Color  | Style / Geometry            | Notes                                  |
| :--------------------------------------- | :--------- | :-------------------------- | :------------------------------------- |
| `PARCELE`                                | 30         | Polyline + solid hatch      | Target parcel(s)                       |
| `SOSEDNE_PARCELE`                        | 8          | Polyline                    | Neighboring context parcels            |
| `MEJE_UREJENE`                           | 8          | Continuous line             | Regulated boundaries                   |
| `MEJE_NEUREJENE`                         | 9          | Dashed line                 | Unregulated boundaries                 |
| `STAVBE`                                 | 250        | Polyline + hatch            | Building footprints                    |
| `PARCELNE_STEVILKE`                      | 7          | Text at `label_point`       | Parcel identifiers                     |
| `NAMENSKA_RABA` / `NAMENSKA_RABA_OZNAKE` | By-layer   | Polygon + label             | OPN NRP zoning                         |
| `OMEJITVE`                               | 1          | Polyline + hatch            | Legal restrictions / regimes           |
| `GJI_*`                                  | By-utility | Line / Point (max 5 layers) | `opuscenost = false` only              |
| `OKVIR` / `MERILO` / `NASLOVNI_BLOK`     | 7          | Frame / scale bar / title   | Sheet layout                           |
| `VIR_PODATKOV`                           | 7          | Text (`h=1.2`)              | CC BY 4.0 + `EPSG:3794` + SHA-256 hash |
| `OPOZORILO`                              | 1          | Text                        | Accuracy & safe-harbor disclaimer      |

- **Deterministic Content Hashing:** `sha256(canonicalElaborateV1Json + exporterVersion)` deduplicates `dxf/`, `pdf/`, and `gpkg/` artifacts in `geopodatki-exports`.

---

## 5. Tax & Fiscalization Architecture (non-VAT payer)

`geopodatki.si` is operated by **ECO VIVO d.o.o.** (`https://www.bizi.si/ECO-VIVO-D-O-O/`) initially as a Slovenian non-VAT payer (_nismo zavezanci za DDV_). All customer-facing prices are all-in final amounts (`tax_regime = 'non_vat'`, `vat_rate IS NULL`), with zero VAT line, zero VIES, and zero OSS logic (`ADR-0007`).

- **Payment Rails & Public Beta Promo Codes:** Dual payment rails support **Stripe** (card & B2B subscriptions) and **Revolut Business SEPA** (`bank_transfer` / `awaiting_bank_transfer` with 15-day UPN reference). During public beta, invited reviewers/friends can unlock `/analiza/[ko]/[st]` and CAD/GIS/PDF exports via `POST /api/checkout/promo` (`BETA_PROMO_CODES`: `PRIJATELJ100`, `GEODET-TEST`, `ANZE-DEMO`, or `ops.promo_code`), issuing a signed `gp_beta_entitlement` cookie while bypassing Stripe capture and taxable invoice generation.
- **Institutional Subpage Footer & Documentation:** Non-map subpages render the 4-column `MarcomFooter` (`Operater ECO VIVO d.o.o.`, `Javni registri in podatki`, `Orodja in cenik`, `Vodniki in dokumentacija`), safe-harbor disclaimer, and split `/pravno/[slug]` (`impressum`, `pogoji`, `zasebnost`, `piskotki`, `viri`) + `/vodnik/[slug]` routes, while `/` keeps the full-viewport MapLibre canvas unobstructed.

- **Authoritative Invoice Number Ownership:** `accounting.invoice_sequence` in `geopodatki_app` generates gap-free invoice numbers via `SELECT ... FOR UPDATE` inside the `ISSUED` transaction (verified by a nightly gap check). `InvoiceNumber` is passed into Minimax in `Tier A` so `Tier A` and `Tier B` never diverge.
- **Tier B as Primary Spike Steady-State:**
  - Single-flight OAuth2 token manager uses `pg_try_advisory_lock`.
  - Generic B2C customer record requires 2 API calls/order (500 orders/day hard ceiling; breaker trips at `900` calls/24h = 450 orders/day).
  - Under a 20× legalization spike (~800 orders/day), **Tier B** (`IssuedInvoicePosting` aggregate posting) is the primary operating mode while our application issues invoices and verifies FURS EOR directly.
- **Five Regulatory & Financial Invariants (Non-VAT Regime):**
  1. **Non-VAT Invoice Clause:** Every issued invoice renders `Cena je končna. Nismo zavezanci za DDV.` with zero VAT breakdown.
  2. **Fiscalization (ZDavPR) Still Applies:** ZDavPR is independent of VAT status. Card/Stripe payments are treated as cash-equivalent (_gotovina_) and require FURS **EOR** fiscalization (ZDavPR Art. 2), with ZDavPR Art. 9 2-working-day offline EOR fallback documented for accountant sign-off.
  3. **No Input VAT Deduction:** Hosting, Stripe fees, Minimax, and font/tooling expenses are full gross costs; margin models use gross costs.
  4. **Threshold Monitoring (`ops.revenue_ytd`):** Crossing the annual Slovenian VAT registration threshold (seeded at `60000` EUR in `ops.policy`, _preveriti pri računovodji_) triggers mandatory mid-year registration. `ops.revenue_ytd` tracks calendar-year `order.paid` totals, alerts at `80%`, and transitions via `tax_regime.switch` (publishing new `tax_regime = 'vat'` price versions without altering historical orders or schema).
  5. **e-Invoicing (ZIERDED):** Mandatory domestic B2B e-invoicing from `1. 1. 2028` applies to all PRS-registered business entities regardless of VAT status.
- **Non-Blocking Invariant:** Payment → entitlement/download is **never** blocked by accounting, Minimax API, or company-verification failures.

---

## X. Operator Control Plane (`admin.geopodatki.si`)

`apps/control-plane` (1,646 LOC verified baseline, extending `@itservant/mod-admin-ui` with Refine as headless fallback; Directus, Payload, and ToolJet explicitly rejected) runs on a dedicated origin (`admin.geopodatki.si`) behind Cloudflare Access and enforces §1.1b Architectural Invariants.

### X.1 `ops.*` Schema (`geopodatki_app`)

```sql
CREATE SCHEMA IF NOT EXISTS ops;

CREATE TABLE ops.command (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command_name    text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  actor_id        text NOT NULL,
  actor_role      text NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL CHECK (status IN ('pending','awaiting_approval','executed','failed','rejected')),
  result          jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  executed_at     timestamptz
);

CREATE TABLE ops.command_event (
  id          bigserial PRIMARY KEY,
  command_id  uuid NOT NULL REFERENCES ops.command(id),
  event_type  text NOT NULL,
  actor_id    text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Append-only: REVOKE UPDATE, DELETE ON ops.command_event FROM app_role;

CREATE TABLE ops.command_approval (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id    uuid NOT NULL REFERENCES ops.command(id),
  approver_id   text NOT NULL,
  self_approved boolean NOT NULL DEFAULT false,
  decision      text NOT NULL CHECK (decision IN ('approved','rejected')),
  reason        text,
  decided_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (approver_id <> ''),
  UNIQUE (command_id, approver_id)
);

CREATE TABLE ops.order_ext (
  order_id         uuid PRIMARY KEY,
  tax_regime       text NOT NULL CHECK (tax_regime IN ('non_vat','vat')),
  payment_method   text NOT NULL CHECK (payment_method IN ('card','bank_transfer')),
  payment_state    text NOT NULL CHECK (payment_state IN ('pending','awaiting_bank_transfer','paid','failed','refunded')),
  price_version_id uuid NOT NULL,
  acquisition      jsonb NOT NULL DEFAULT '{}'::jsonb,
  company_id       uuid,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ops.policy (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- Initial seeds:
--   refund_approval_threshold_eur = 500
--   refund_auto_limit_eur         = 50
--   bank_transfer_term_days       = 15
--   dxf_fair_use_per_day          = 200
--   vat_threshold_eur             = 60000  -- (preveriti pri računovodji)
--   vat_threshold_alert_pct       = 80
--   require_second_approver       = false  -- solo-operator launch default; flip to true once a second operator/approver is onboarded

CREATE TABLE ops.company (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name          text NOT NULL,
  normalized_name     text NOT NULL,          -- lower, unaccented, legal-form stripped
  tax_number          text,                   -- davčna št. (normalized: strip whitespace & leading 'SI')
  is_vat_payer        boolean,                -- nullable until verified via company.verify
  registration_number text,                   -- matična št.
  legal_form          text,
  address             text,
  postal_code         text,
  city                text,
  country_code        char(2) NOT NULL DEFAULT 'SI',
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','verified','rejected','stale')),
  source              text NOT NULL CHECK (source IN ('manual','prs_public','customer_self','import')),
  verified_by         text,
  verified_at         timestamptz,
  contact_id          text,                   -- mod_crm
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (tax_number IS NULL OR country_code <> 'SI' OR tax_number ~ '^[0-9]{8}$')
);
CREATE UNIQUE INDEX ops_company_country_tax_uidx ON ops.company (country_code, tax_number) WHERE tax_number IS NOT NULL;
CREATE INDEX ON ops.company USING gin (normalized_name gin_trgm_ops);

CREATE VIEW ops.revenue_ytd AS
SELECT
  date_trunc('year', o.created_at) AS calendar_year,
  SUM(pv.amount)                   AS ytd_eur,
  COUNT(*)                         AS paid_orders
FROM ops.order_ext o
JOIN pricing.price_version pv ON pv.id = o.price_version_id
WHERE o.payment_state = 'paid'
GROUP BY 1;
```

### X.2 Command Set v1, Roles & Read-Only SQL Gateway

- **Command Set v1 (`packages/mod-ops`):** `price_version.publish`, `offer.create`, `offer.send`, `offer.accept`, `order.mark_bank_paid`, `order.refund`, `invoice.void_and_credit`, `opn_rule.publish`, `company.verify`, `company.merge`, `company.mark_stale`, `tax_regime.switch`.
- **Roles & Approval Modes:** `Operator` (standard mutations within `ops.policy` limits), `Approver` (sign-off on `refund_approval_threshold_eur`, `tax_regime.switch`, `invoice.void_and_credit`), `Viewer` (read-only dashboards + SQL gateway).
  - When `require_second_approver = true`: database trigger / `mod-ops` guard strictly enforces `approver_id <> command.actor_id` for `refund_approval_threshold_eur`, `tax_regime.switch`, and `invoice.void_and_credit`.
  - When `require_second_approver = false` (solo launch): the same commands still require an explicit second-step confirmation with mandatory non-empty `reason`, writing an `ops.command_approval` row with `self_approved = true` and an append-only `ops.command_event` audit row so the audit trail never breaks and solo ops never deadlock.
- **Read-Only SQL Gateway:** Parameterized, `SET TRANSACTION READ ONLY`, statement timeout `5s`, row cap `1000`, audited in `ops.command_event`.
- **Free-First Company Lookup Policy & `tax_number` Normalization:** `mod-ops` strips whitespace and leading `SI` (case-insensitive) from `tax_number` before insert/lookup so `SI12345678` and `12345678` resolve identically (`ops_company_country_tax_uidx`). Signup and checkout use type-ahead over `ops.company` → free-text fallback (`status = 'pending'`) → async operator verification against public PRS/Sodni register (`company.verify`, setting `is_vat_payer`). Never block signup, checkout, or entitlement on a registry call; paid AJPES ePRS integration is deferred until `> 200` verified B2B accounts.
- **VAT Threshold Monitoring:** `ops.revenue_ytd` alerts at `vat_threshold_alert_pct` (`80%` of `vat_threshold_eur`, _preveriti pri računovodji_), backed by a monthly operator desk-check.

---

## Y. Pricing, Offers & Payment Methods

```sql
CREATE SCHEMA IF NOT EXISTS pricing;

CREATE TABLE pricing.product (
  sku         text PRIMARY KEY,
  segment     text NOT NULL CHECK (segment IN ('consumer','business','credits')),
  name_sl     text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pricing.price_version (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku            text NOT NULL REFERENCES pricing.product(sku),
  amount         numeric(10,2) NOT NULL CHECK (amount >= 0),
  currency       char(3) NOT NULL DEFAULT 'EUR',
  tax_regime     text NOT NULL CHECK (tax_regime IN ('non_vat','vat')),
  vat_rate       numeric(5,2),
  billing_period text CHECK (billing_period IN ('one_off','monthly','annual')),
  effective_from timestamptz NOT NULL DEFAULT now(),
  published_by   text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((tax_regime = 'non_vat' AND vat_rate IS NULL) OR (tax_regime = 'vat' AND vat_rate > 0))
);
-- Immutability trigger: block UPDATE and DELETE on pricing.price_version (ADR-0003).

CREATE TABLE ops.offer (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token           text NOT NULL UNIQUE,
  company_id      uuid REFERENCES ops.company(id),
  status          text NOT NULL CHECK (status IN ('draft','sent','accepted','expired','cancelled')),
  valid_until     timestamptz NOT NULL,
  created_by      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ops.offer_line (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id         uuid NOT NULL REFERENCES ops.offer(id) ON DELETE CASCADE,
  price_version_id uuid NOT NULL REFERENCES pricing.price_version(id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  custom_note      text
);
```

### Y.1 Consumer Rate Card (`segment = 'consumer'`, all-in)

| SKU              | Price     | Contents                                                                                                                 |
| :--------------- | :-------- | :----------------------------------------------------------------------------------------------------------------------- |
| `summary_free`   | `0,00 €`  | Map, `/povzetek`, both areas, land use, NRP %, existing FZ, geometry, terrain, utility proximity, watermarked 2-page PDF |
| `pdf_report`     | `14,90 €` | Full analiza: hazards, legalization screen, OPN rules + citations, mnenjedajalci, next steps, cost warnings              |
| `dxf_only`       | `9,90 €`  | DXF (D96/TM) + GPKG, 100 m buffer                                                                                        |
| `bundle_pdf_dxf` | `19,90 €` | Report + DXF + GPKG                                                                                                      |
| `pack_3_bundles` | `49,00 €` | 3 × `bundle_pdf_dxf`, 18 % off, 12-month validity                                                                        |

### Y.2 Business Rate Card (`segment = 'business'`, all-in, no DDV) & Credits

| SKU                    | Price/mo   | Contents                                                                                                                                       |
| :--------------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `b2b_pro_monthly`      | `49,00 €`  | `8` reports/mo (`6,13 €/report` effective), unlimited DXF (fair-use 200/day), API 1 000 req/mo, 1 seat, 10 parcel watchlist                    |
| `b2b_pro_plus_monthly` | `99,00 €`  | `25` reports/mo (`3,96 €/report` effective), batch CSV→DXF (50/job), API 5 000 req/mo, 3 seats, 50 watchlist, 1 white-label template           |
| `b2b_studio_monthly`   | `189,00 €` | `60` reports/mo (`3,15 €/report` effective), batch 200/job, API 20 000 req/mo, 5 seats, 250 watchlist, white-label + `.docx`, priority support |
| `b2b_enterprise`       | offer only | Volume, SLA, SSO, integration, dedicated support, invoicing on terms                                                                           |

- **Annual Billing & Zero Rollover:** `×10` monthly (two months free), billed upfront. **Monthly subscription report quotas reset each billing cycle with zero rollover** (positioning `credits_10` / `credits_25` as 24-month no-commitment packs for irregular buyers).
- **Overage Beyond Quota:** Pro `7,50 €`, Pro+ `6,50 €`, Studio `5,50 €` per report. DXF over fair-use (`200/day`) is blocked, never billed.
- **Credits (`segment = 'credits'`, 24-month expiry, no auto-renew, no VAT line):** `credits_10` = `129,00 €` (`12,90 €/report`, 13 % off); `credits_25` = `289,00 €` (`11,56 €/report`, 22 % off).
- **White-Label Rule:** White-label export exists only inside `b2b_studio_monthly` (`189,00 €/mo`) and `b2b_enterprise` (and `1` template in `b2b_pro_plus_monthly`); no standalone white-label SKU exists.
- **DXF Packaging Rule:** DXF appears only as `dxf_only` (`9,90 €`) and inside `bundle_pdf_dxf` (`19,90 €`) / `pack_3_bundles` (`49,00 €`) — no third consumer DXF variant.

### Y.3 Entitlement Matrix

| Capability            | `free` | `pro`                | `pro_plus`           | `studio`             | `enterprise`   |
| :-------------------- | :----- | :------------------- | :------------------- | :------------------- | :------------- |
| Monthly reports       | —      | `8` (zero rollover)  | `25` (zero rollover) | `60` (zero rollover) | custom         |
| Report overage        | —      | `7,50 €`             | `6,50 €`             | `5,50 €`             | contract       |
| DXF fair-use cap      | —      | 200/day (hard block) | 200/day (hard block) | 200/day (hard block) | custom         |
| Batch CSV→DXF         | —      | —                    | 50/job               | 200/job              | custom         |
| API requests/mo       | —      | 1 000                | 5 000                | 20 000               | custom         |
| Seats                 | 1      | 1                    | 3                    | 5                    | custom         |
| Watchlist parcels     | —      | 10                   | 50                   | 250                  | custom         |
| White-label / `.docx` | —      | —                    | 1 template           | full + `.docx`       | full + `.docx` |

Generated from a single TypeScript capability table in `packages/mod-ops`; never duplicated manually. Monthly subscription report quotas reset each billing cycle with zero rollover.

### Y.4 Subscription Lifecycle

`trialing` → `active` → `past_due` → `suspended` → `cancelled` → `expired`. Transitions execute via `mod-ops` subscription commands with configurable dunning grace windows and seat proration rules. Monthly subscription report quotas reset each billing cycle with zero rollover.

### Y.5 Promos (`pricing.promo` & `pricing.promo_redemption`)

```sql
CREATE TABLE pricing.promo (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE,
  discount_type   text NOT NULL CHECK (discount_type IN ('percent','fixed_eur')),
  discount_value  numeric(10,2) NOT NULL CHECK (discount_value > 0),
  max_redemptions integer,
  valid_from      timestamptz NOT NULL DEFAULT now(),
  valid_to        timestamptz,
  active          boolean NOT NULL DEFAULT true
);

CREATE TABLE pricing.promo_redemption (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_id    uuid NOT NULL REFERENCES pricing.promo(id),
  order_id    uuid NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (promo_id, order_id)
);
```

### Y.6 Single-Source-of-Truth, Checkout & Attribution Rules

- **Prices Live Only in `pricing.price_version`:** MDX content files may not hardcode EUR prices; CI greps `apps/ui/content/cenik*` for `€` / currency literals.
- **Public Pricing & Offer Routes:** `/cenik/zasebniki` (consumer one-off + packs) and `/cenik/podjetja` (business plans + credits), linked by crawlable `<a>` segmented control (`.gp-seg`). Both render `Cena je končna. Nismo zavezanci za DDV.` Custom offers render at `/ponudba/[token]` (`noindex`).
- **Payment Methods & Attribution (`ADR-0005`, `ADR-0006`):** `payment_method ∈ {'card', 'bank_transfer'}` (`awaiting_bank_transfer` settled via `order.mark_bank_paid` within `bank_transfer_term_days`). Cookie-free `acquisition` (`utm_*` + referrer) is captured at checkout and persisted on `ops.order_ext.acquisition` + Stripe metadata (`order_id`, `price_version_id`, `acquisition`).

---

## Z. Content, Docs, Search & Organizations

- **MDX-as-Code (`ADR-0004`):** Editorial, legal, and guide content lives in `apps/ui/content/**/*.mdx` validated at build time by Zod frontmatter schemas. A one-off Strapi migration script imports any legacy records before Stage B deletion of `apps/strapi`.
- **Build-Time Search (`public/search-index.json` + Orama):** Prebuild compiles `apps/ui/content/**/*.mdx` into `apps/ui/public/search-index.json` queried client-side by Orama (`~15 KB gz`). Pagefind is deferred until static export (Pagefind requires prerendered HTML and is unreliable against ISR/SSR).
- **Sitemap:** `sitemap.ts` merges filesystem MDX routes with dynamic database generators (`parcel_public_view`, municipalities, cadastral communities).
- **Organizations & Seats:** `ops.company` → `account` → `ops.seat` with invite flow and seat counts enforced by `§Y.3` entitlements.

---

## 6. Frontend, Caching, Capacity & Rate-Limit Baseline

- **Phase 0.5 — Live Teaser & Two-Track Waitlist (`geopodatki.si`):**
  - Deployed immediately after Phase 0 infra so domain indexing and lead capture run in parallel with Phase 1a.
  - Two waitlist tracks routed into `@itservant/mod-crm` via `@itservant/mod-forms`, with GDPR consent (`@itservant/mod-consent`) and anonymized Umami tracking (`@itservant/mod-telemetry`):
    - **Track A (`owner_waitlist`):** _Lastniki nepremičnin_ — pre-launch alert for free cadastral lookup and GZ-1C legalization pre-check.
    - **Track B (`pro_partner_waitlist`):** _Geodeti, arhitekti, nepremičninske agencije_ — early B2B Pro DXF/PDF access and partner lead-routing network.
- **Map-First Homepage (`/`):**
  - The root route `/` opens directly into the full-viewport (`100dvh`) interactive MapLibre GL JS portal backed by `slovenia.pmtiles` with a prominent floating `<AddressOmnibox/>` search engine front and center, plus a compact, dismissible first-visit value pill explaining what `geopodatki.si` does in 3 seconds. `/zemljevid` renders the identical map view preserving query parameters (`?q=&lat=&lon=&ko=&st=`).
- **Zero-Jargon Address-First Entry (`<AddressOmnibox/>`):**
  - Users enter a plain Slovenian street address, locality, or landmark (resolved via GURS `cadastre.address_search` + `vm209` Photon fallback at `PHOTON_INTERNAL_URL`), or tap anywhere on the map for vacant plots—never requiring users to know `k.o.` or parcel numbers upfront.
- **Honest "Free Means Truly Free" Contract (Zero Bait-and-Switch):**
  - Every free feature—address search, map click inspection, `/povzetek/[ko]/[st]`, and the 2-page watermarked `informativni povzetek` PDF download—is 100% accessible with **zero login, zero email gate, and zero subscription trap**.
  - Paid deliverables (`Poročilo o nepremičnini` `14,90 €`, `DXF + GPKG` `9,90 €`, `Paket` `19,90 €`, and B2B plans on `/cenik`) are presented transparently upfront with `"Cena je končna. Nismo zavezanci za DDV."`.
- **Mobile-First & Decluttered Shell:**
  - Thumb-friendly bottom sheet on mobile (`< 768px`) / floating side card on desktop, unified `/cenik` tab pill (`Zasebniki` | `Podjetja` updating `?tab=` via `history.replaceState` without reload, with `/cenik/zasebniki` and `/cenik/podjetja` deep-linking to the active tab), and simplified primary navigation (`Iskalnik / Zemljevid` on `/`, `Cenik`, `Vodnik`, with power-user tools `/iskalnik`, `/izracun`, and `/partnerji` grouped under _Napredna orodja_).
- **Phase 1a UX Specification — "5-Second Aha!" Free Parcel Inspector:**
  - Every free parcel click surfaces three immediate high-signal indicators above the locked paywall preview:
    1. _Urejenost meje_ badge (`UREJENA` green / `NEUREJENA` amber / `DELNO_UREJENA` amber).
    2. Visual _STAVBE_ vs. _STAVBE_OBRIS_ outline overlay over `DOF025` orthophoto (highlighting potential unregistered extensions).
    3. Graphical _Namenska raba (NRP)_ percentage split bar.
  - Directly below: blurred/locked preview rows (_GZ-1C časovni pogoj_, _Mnenjedajalci_, _Komunalna infrastruktura ZKGJI_) with CTA to unlock DXF/PDF.
- **PMTiles Attribute Preservation & CI Check:** Parcel PMTiles use compact keys (`ko`, `st`). A CI check decodes a `z15` tile to assert every parcel feature retains `ko` + `st` and mean tile size stays `< 500 KB`.
- **Routes & Information Architecture (Free Summary vs. Paid Analysis):**
  - **Free Summary Layer (L2, Indexable):** `/povzetek/[ko]/[st]` (no login, SSR `< 300 ms`, `JSON-LD Place`, `parcel:<eid>` cache tag) + `/povzetek/[ko]/[st]/pdf` (free 2-page PDF, watermark `"informativni povzetek"`, rate-limit `5/IP/day`), `/izracun` (public parcel-agnostic profitability calculator, all rates user-editable, labelled `"vaše predpostavke"`), `/iskalnik` (criteria search over `parcel_public_view`: NRP code, area range, boundary status, legalization class, utility presence, slope range, min inscribed-rectangle dimension), `/obcina/[slug]`, `/k.o./[slug]`, `/vodnik/*`, `/cenik/zasebniki`, `/cenik/podjetja`.
  - **Paid, Offer & Workspace Layer (L3, `Disallow` in `robots.ts` / `noindex`):** `/analiza/[ko]/[st]` + `/dokument.pdf` + `/skica.dxf` + `/skica.gpkg` (paid L3 _poročilo o nepremičnini_), `/ponudba/[token]` (`noindex`), `/moje/parcele` (favourites, rejected hidden on map, compare ≤ 5, asking price + listing URL, merge into one _gradbena parcela_), `/partnerji` directory, `/api-docs` (`mod-ops` OpenAPI), white-label export (own logo + `.docx`, Studio/Enterprise only).
  - **Operator Origin (Separate):** `admin.geopodatki.si` (`apps/control-plane`, Cloudflare Access, never linked from `apps/ui`, zero `/admin` routes in `apps/ui`).
- **Naming Guard (Mandatory UI/URL/Copy Rule):** Never render `"elaborat"` or `"izvod"` in UI, URLs, or user-facing copy — both are regulated terms. Free = `"povzetek"`, paid = `"analiza"` / `"poročilo o nepremičnini"`.
- **AI Crawler Policy (`robots.ts` & `/llms.txt`):** `robots.ts` allows AI crawlers on `/`, `/povzetek/*`, `/obcina/*`, `/k.o./*`, `/vodnik/*` and disallows `/analiza/*`, `/moje/*`, `/api/*`. Publish `/llms.txt` pointing at the free summary layer.
- **Zero-DB Map Clicks & Granular ISR:** MapLibre clicks read `ko`/`st` via `queryRenderedFeatures` (zero PG queries). Public SEO routes (`/povzetek/[ko]/[st]`, `/obcina/[slug]`, `/k.o./[slug]`) read `parcel_public_view` with `parcel:<eid>` cache tags (`use cache`) and `JSON-LD` `Place`/`Dataset` markup.
- **Capacity & Rate-Limit Baseline (Steady → 20× Peak):**
  - **Export Worker (`apps/worker`):** `4 vCPU / 4 GB, Chromium ×2` (steady) → `8 vCPU / 8 GB, Chromium ×4` (20× peak), queue-depth alert at `> 50`.
  - **Geo DB (`geopodatki_geo`):** `8 vCPU / 32 GB` + read replica for exports and ISR reads; ETL runs on an isolated worker.
  - **`/api/search/suggest`:** `60 req/min` per IP (anonymous), `600 req/min` (B2B API key).

---

## 7. Amendment 2 — Brand, Design System & Shell

Full specification in [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md):

- **Single Token Contract (`apps/ui/src/styles/tokens.css`):** Light-first default (`#FAFAF9` paper, `#FFFFFF` surface, `#E2E8F0` `--gp-line`, `#64748B` `--gp-line-control`, `#C8431A` `--gp-accent`, `#A83612` `--gp-accent-strong` / `#FFFFFF` contrast) and Dark mode (`#0B111A` bg, `#131C2B` surface, `#F97316` accent, `#0B111A` contrast).
- **Map Palette:** Neutral grey parcels/buildings, desaturated NRP tints (`≤ 18%`), hatch-only restrictions, `--gp-accent` exclusive to selected parcel + primary CTA, and multi-channel status badges (`#0F766E` / `#B45309` / `#B91C1C` with icon + label).
- **Brand Mark (`ge◎podatki`):** Inline SVG (`apps/ui/src/components/brand/Logo.tsx`, strictly `ge◎podatki` with no `.si` suffix) using the locked **Asymmetric Geo-Data Datum Ring**: bold circular datum ring matching `Manrope 800` stem weight (`1.03×` x-height overshoot), zero protruding ticks, zero inner concentric ring, constructed from a **270° primary arc** (`currentColor`) + **90° North-East quadrant arc** (`var(--gp-accent)`) + solid center datum dot (`var(--gp-accent)`), `2.2` stroke width at `16px` favicon scale, optical kerning (`e→◎ -0.015em`, `◎→p -0.045em`), plus `icon.svg`, `favicon.ico`, `apple-icon.png` (`180×180`), `icon-192.png`, `icon-512.png`, and `maskable-512.png` (`20%` safe padding). See `DESIGN_SYSTEM.md §2` (single source of truth).
- **Typography & Surfaces:** `Manrope` + `IBM Plex Mono` (`tabular-nums` via `.gp-num`), zero `backdrop-filter` when `[data-map-moving="true"]`, scroll-condensing `.gp-nav` pill (`82%` opacity + `blur(14px) saturate(180%)`), `.gp-map-overlay` (`94%`), and opaque `.gp-sheet` (`100dvh`, `env(safe-area-inset-bottom)`).
- **Slovenian-Only Launch & Formatters:** `SUPPORTED_LOCALES = ["sl"]` (`404` on `/en` and `/de`, zero unbuilt `hreflang`), formal _vikanje_, sentence case, naming guard, and `apps/ui/src/lib/format-si.ts` (`dd. mm. yyyy`, 24h, `m`/`m²`/`km`/`°C`, decimal comma).
- **Parcel Summary Contract (`ParcelSummaryV1`):** Shared Zod contract in `packages/mod-cadastre` (or shared contract module) backing the free `/povzetek/[ko]/[st]` summary and `(marcom)` preview card (`Primer prikaza`).
