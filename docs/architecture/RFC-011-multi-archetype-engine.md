# RFC-011: Multi-Archetype Property Intelligence Engine, Canonical Spatial Data Model & Composable PDF v4 Pipeline

> **Status:** Implemented (`S51`–`S58b`)  
> **Target Sprints:** `S51`–`S58b`  
> **Scope:** Property Archetype Classification (`STANOVANJE`, `HISA`, `PARCELA`, `KMETIJSKO`, `POSLOVNO`), Canonical Protection Regimes & NRP Clipping, Type-Explicit URLs & `subject_key`, Snapshot-First Urban Data Moat, Composable PDF v4 Two-Pass Engine (`INV-01`..`INV-09`), SKU × Archetype Packaging, S55 Datasets (`EIz`, `ZCes-2`, `PVGIS v5.3`, ARSO Noise), S56 Render/Auth/Email Hardening, S58a Mobile MapLibre Split & GEO Routing, and S58b Launch Gate (`scripts/launch-gate.ts`)  
> **Related ADRs:** [ADR-0008](../adr/0008-single-parcel-report-pipeline.md), [ADR-0009](../adr/0009-artifact-entitlements-and-curiosity-gap-pricing.md), [ADR-0010](../adr/0010-adaptive-legalization-regime-engine.md), [ADR-0011](../adr/0011-derived-spatial-intelligence-waves.md), [ADR-0012](../adr/0012-minimax-api-furs-fiscalization.md), [ADR-0013](../adr/0013-zero-ajpes-company-billing-and-sandbox-mode.md)

---

## 1. Executive Summary & Production Baseline

### 1.1 Production Stack & Operational Envelope

`geopodatki.si` operates on a single-pipeline, multi-surface architecture backed by PostgreSQL 16 + PostGIS (`geopodatki_app` and `geopodatki_geo` on `coolify-db`), Next.js 16 (App Router) with React 19 and strict TypeScript, MapLibre GL JS for vector/raster mapping, `pdf-lib` (`D96/TM` / `EPSG:3794`) for deterministic vector PDFs, Better Auth RBAC, a transactional Minimax/FURS invoicing outbox (`apps/worker`), and RustFS object storage deployed on Proxmox VE + Coolify (`worker-vm226-ros`).

API ingress and B2B endpoints enforce burst rate limits of `60` / `120` / `300` req/min, sized to support approximately `20,000` API requests/month per Studio tenant alongside public `/zemljevid`, `/povzetek`, `/analiza`, and `/cenik` traffic.

### 1.2 Real-World Stress-Test Evidence Driving v1.1

Two production stress-test cases exposed structural gaps in the parcel-centric v1.0 evaluator and PDF renderer:

#### Case A — `Mestni trg 1, Ljubljana` (`k.o. 9999` synthetic 5-parcel cluster: `101/1 + 101/2 + 101/3 + 101/4 + 101/5`)

An urban historic-zone residential property in Ljubljana consisting of a legally rebuilt 2003 house spanning 5 merged cadastre parcels within a ZVKD cultural heritage monument zone and mixed land-use zoning (`58 %` `10110` residential, `42 %` `10530` protected historic gardens). Stress testing exposed **7 concrete defects**:

1. **Misleading GZ-1C Hero KPI:** The hero KPI card surfaced `legalizationReadiness` in a way that implied a legally rebuilt 2003 house lacked building permits.
2. **Protection Regime Contradiction:** ZVKD heritage data was routed only to `mnenjedajalci`, causing Map 4 (_Karta 4_) to print _"Brez zaznanih varstvenih režimov"_ on the same report that listed ZVKD as a mandatory consenting authority.
3. **Invalid NRP Buildable Clipping & `free > full`:** The inscribed buildable rectangle was drawn onto `10530` protected historic gardens, and two independent rectangle solvers ran on different geometries, producing `free (222,6 m²) > full (185,9 m²)`.
4. **Centroid-Based ZKGJI Distances:** Public utility connection distances were computed from parcel centroid (`~51 m`) rather than parcel boundary (`~2 m` / `0 m` where infrastructure crosses the parcel).
5. **Missing Urban DEM Elevation:** Where agricultural GERK layers are `null` in dense urban zones, terrain elevation and slope fields fell back to empty/missing instead of GURS DMR.
6. **Missing MOL OPN EUP Clauses:** Municipal spatial plan (OPN) _Enota urejanja prostora_ (EUP) rules for Ljubljana (`MOL`) were absent from the zoning narrative.
7. **5-Parcel Header/Footer Truncation:** Long merged-parcel lists overflowed the PDF header/footer layout, truncating page numbering to `"Stran  od 10"`.

#### Case B — `Dunajska cesta 100, Ljubljana` (Multi-Unit Apartment Block)

A condominium unit (_etažna lastnina_, `SI.GURS.KN:DELI_STAVB`) in a multi-story apartment building. Over `50 %` of Slovenian residential real estate transactions are apartments, yet the parcel-first pipeline surfaced irrelevant land-development noise (`Včrtani pravokotnik`, `FZ`, `ZKGJI` connection cost, `DXF` parcel sketch, `GZ-1C` single-house legalization) while omitting the metrics apartment buyers and appraisers actually need:

- Floor level (`nadstropje`), elevator availability, usable vs. net floor area (`uporabna` vs. `neto m²`), and room breakdown (`SI.GURS.KN:PROSTORI`);
- Building envelope renovation years (roof, facade, windows) for _rezervni sklad_ capex risk;
- _Zakon o vzpostavitvi etažne lastnine_ (ZVEtL) _funkcionalno zemljišče_ boundary/parking risk;
- GURS _Evidenca trga nepremičnin_ (`ETN`) comparable apartment sales (`€/m²`) and rental yield bands;
- _Energetska izkaznica_ (`EI`) rating;
- ARSO seismic construction-era profile;
- Ljubljanica flood zone and ZVKD facade/window restrictions.

---

## 2. Five Property Archetypes & Deterministic Classifier

### 2.1 Canonical Archetype Taxonomy

Every subject evaluated by `geopodatki.si` is classified into one of five mutually exclusive archetypes (or `UNKNOWN` for operator review):

| Archetype        | Slovenian Label                                      | Primary Cadastre Entities                                                               | Core User Questions Answered                                                                                                                                |
| :--------------- | :--------------------------------------------------- | :-------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`STANOVANJE`** | _Etažna lastnina_                                    | `Del stavbe` (`DELI_STAVB`) + parent `Stavba` (`STAVBE`)                                | Floor, usable vs. net m², rooms (`PROSTORI`), roof/facade age, ZVEtL risk, ETN `€/m²` & rent yield, EI, seismic era, flood/ZVKD facade rules                |
| **`HISA`**       | _Obstoječa stanovanjska stavba / kulturna dediščina_ | `Stavba` + merged `Parcele` (`GP_NA_STAVBI_Z_AGG_PARCELAMI`)                            | Existing `FZ`/`FI` vs. remaining headroom, ZVKD/DRSV constraints, boundary utility proximity, two-row permit/legalization check (`< 2006`), OPN EUP clauses |
| **`PARCELA`**    | _Zazidljivo zemljišče za novogradnjo_                | Unbuilt `Parcela` (or vacant multi-parcel cluster) in buildable NRP (`SS`/`SK`/`10110`) | Rotated inscribed buildable rectangle (`full` & `free`), NRP `FZ`/`FI` capacity, ZKGJI connection bands, road frontage, hazards, DXF/GPKG                   |
| **`KMETIJSKO`**  | _Kmetijsko / gozdno zemljišče_                       | `Parcela` in `K1`/`K2`/`G` (`nrp_class.is_agricultural` or `is_forest`)                 | Soil _boniteta_, GERK/RABA use, ZGS forestry / MKGP agricultural regimes, _predkupna pravica_ notice, slope/DMR                                             |
| **`POSLOVNO`**   | _Poslovna / industrijska nepremičnina_               | `Stavba` or `Parcela` in `IG`/`IK`/`IP`/`CU` or commercial `DELI_STAVB`                 | Commercial/industrial NRP capacity, heavy-utility proximity, environmental/traffic access, permit regime (if `< 2006`), ETN commercial comps                |

### 2.2 Deterministic `classifyPropertyArchetype()` & Golden Suite

Classification runs in a pure, versioned TypeScript function `classifyPropertyArchetype(input): { archetype: PropertyArchetype; classifier_version: string; reasons: string[] }`:

1. **Deterministic Precedence:**
   - Explicit `unit` (`DELI_STAVB`) with residential use → `STANOVANJE`; commercial/industrial unit → `POSLOVNO`.
   - `building` or `parcel` with registered building footprint (`has_registered_building = true`) and commercial/industrial NRP (`IG`/`IK`/`IP`/`CU`) or non-residential building type → `POSLOVNO`.
   - `building` or `parcel` with `has_registered_building = true` and residential/mixed NRP → `HISA`.
   - Unbuilt `parcel` (`has_registered_building = false`) intersecting `nrp_class.is_buildable = true` → `PARCELA`.
   - Unbuilt `parcel` with `nrp_class.is_agricultural = true` or `is_forest = true` (and `0 %` buildable NRP) → `KMETIJSKO`.
2. **Zero-Guessing `UNKNOWN` Fallback:** Ambiguous subjects (e.g., missing NRP geometry, conflicting building-use codes, or unclassified mixed-use edge cases) return `UNKNOWN` and are routed to an operator review queue in `admin.geopodatki.si` rather than guessing an archetype.
3. **200-Subject Golden Test Suite:** `packages/mod-cadastre` maintains a `200`-subject golden fixture table spanning all `5` archetypes, multi-parcel clusters, historic ZVKD zones, and `UNKNOWN` edge cases. CI requires `100 %` agreement on every commit modifying the classifier.

---

## 3. Architectural Decision Log (ADRs)

All design shifts between v1.0 and v1.1 are recorded as formal Architectural Decision Records comparing the **Initial Draft Proposal**, **External Architecture Review Critique**, and **Adopted Resolution & Rationale**.

### ADR-01 — Removal of GZ-1C Legalization from Hero KPI & Two-Regime Comparison

- **Initial Draft Proposal:** Keep `legalizationReadiness` in the hero KPI strip, but reframe the copy as a conditional disclaimer (_"Pogojna presoja, če objekt pred 2026 nima GD/UD"_).
- **External Architecture Review Critique:** A conditional disclaimer in the top hero KPI slot still signals to a compliant homeowner that their legal house may be illegal. Furthermore, GURS `KN` does not store pre-2026 _Upravna enota_ (`UE`) building or occupancy permits, and _eGraditev_ (launched January 2026, mandatory January 2029) is currently procedure/GP-centric rather than a complete historical permit archive.
- **Adopted Resolution:**
  1. Delete `legalizationReadiness` from hero KPIs entirely across all archetypes; replace with archetype-specific hero KPIs (e.g., `Uporabna površina / Nadstropje / ETN €/m²` for `STANOVANJE`, `Obstoječi FZ / Zazidljiva rezerva / Varstveni režimi` for `HISA`).
  2. Model `permit_evidence.source ∈ {'eGraditev', 'arhiv', 'unknown'}` (never `'absent'`).
  3. Render the legalization comparison **only** when `archetype ∈ {HISA, POSLOVNO}`, `has_registered_building = true`, `permit_evidence.source = 'unknown'`, and `building_year < 2006`, strictly as two mutually exclusive rows:
     - **Row 1:** _Domneva GD/UD po 150. čl. GZ-1_ (objects built before statutory cutoffs with continuous existence).
     - **Row 2:** _Legalizacija po GZ-1C (146.a čl.)_ (applicable only if no GD/UD exists).
- **Why This Solution Was Chosen:** Eliminates false-positive legal anxiety for lawful owners while preserving statutory transparency for older buildings where digital permit records are absent.

### ADR-02 — Data-Driven NRP Buildable Clipping (`cadastre.nrp_class`) & Geometry Invariants

- **Initial Draft Proposal:** Hardcode `10110` inclusion and `10530` exclusion inside the TypeScript inscribed-rectangle helper.
- **External Architecture Review Critique:** Hardcoded NRP code lists drift across municipal OPN updates and statutory revisions. Moreover, `free (222,6 m²) > full (185,9 m²)` occurred because two independent solvers operated on unaligned polygon inputs.
- **Adopted Resolution:**
  1. Introduce `cadastre.nrp_class` (`code`, `label_sl`, `group_code`, `is_buildable`, `is_agricultural`, `is_forest`, `source_act`, `valid_from`) in `geopodatki_geo`.
  2. Compute buildable geometry in PostGIS/TS from a single canonical chain:
     - `buildable = ST_Intersection(parcel.geom, buildableNrpUnion)` (where `nrp_class.is_buildable = true`)
     - `full = largestInscribedRect(buildable)`
     - `free = largestInscribedRect(ST_Difference(buildable, existingFootprints))`
  3. Compute all ZKGJI utility distances via `ST_Distance(parcel.geom, util.geom)` (reporting `0 m` as _"poteka po parceli"_), never from parcel centroid.
- **Why This Solution Was Chosen:** Guarantees mathematically that `free.area <= full.area` and `free ⊆ buildable ⊆ parcel`, while moving NRP classification out of code into auditable database rows.

### ADR-03 — Single Canonical Protection Regime Model (`cadastre.protection_regime`)

- **Initial Draft Proposal:** Synchronize ZVKD heritage arrays separately between Map 4 (_Karta 4_) and Page 4 (_Mnenjedajalci_).
- **External Architecture Review Critique:** Maintaining duplicated arrays across web UI, PDF pages, Karta 4, and DXF layers inevitably diverges when new layers or filters are added.
- **Adopted Resolution:**
  1. Store all spatial protection regimes—ZVKD (`eVRD` / `RNPD` with `esd_id` and `spomenik` vs. `vplivno_obmocje` distinction), DRSV (flood/water protection), ARSO (nature/seismic), ZGS (forestry), and MKGP (agricultural)—in a single canonical table `cadastre.protection_regime`.
  2. Query regimes exclusively via `fn_regimes(subject_key)`.
  3. Derive `mnenjedajalci` purely as a deterministic projection of `fn_regimes(subject_key)`.
- **Why This Solution Was Chosen:** Eliminates cross-page contradictions by construction; Karta 4, Page 4, Web, and DXF read from the exact same regime set.

### ADR-04 — Canonical `subject_key`, Type-Explicit URLs & 2-Step Unit Selector

- **Initial Draft Proposal:** Keep `/povzetek/{ko}/{st}` for all property types and differentiate via query parameters (`?parcels=...`, `?tip=del-stavbe`).
- **External Architecture Review Critique:** Query parameters canonicalize poorly for search engines, collide in caches, and conflate legally distinct cadastre entities (`Parcel` vs. `Building` vs. `BuildingUnit`). Additionally, Slovenian _Register prostorskih enot_ (RPE) stops at _hišna številka_ and apartment doors rarely display GURS `del stavbe` numbers.
- **Adopted Resolution:**
  1. Adopt a universal join key `subject_key = '{type}:{eid}'`:
     - `parcel:9999-101/1`
     - `building:9999-100`
     - `unit:1728-452-18`
     - Internal `property:<hash>` for vacant multi-parcel clusters.
       Persist `subject_key` across entitlements, Stripe metadata, `cadastre.report_cache`, `ops.order_ext`, RustFS PDF paths, and API responses.
  2. Serve type-explicit canonical routes with `301` redirects from legacy merged URLs and `/predogled` aliases:
     - `/povzetek/{ko}/{st}` — land parcels (`PARCELA`, `KMETIJSKO`)
     - `/stavba/{ko}/{stavba}` — houses & commercial buildings (`HISA`, `POSLOVNO`), resolving merged parcels via `GP_NA_STAVBI_Z_AGG_PARCELAMI`
     - `/stanovanje/{ko}/{stavba}/{del}` — apartment/condo units (`STANOVANJE`)
  3. For multi-unit buildings (`units_count >= 2`), trigger a 2-step unit selector backed by `GET /api/buildings/{eid}/units`, grouping units by floor (`nadstropje`), showing usable vs. net area (`uporabna` vs. `neto m²`) and room breakdown (`SI.GURS.KN:PROSTORI`), plus an area-filter input and a direct `ID znak` escape hatch.
  4. **Strictly cadastral building scope:** `building:{eid}` covers only the parcels returned by `GP_NA_STAVBI_Z_AGG_PARCELAMI`. Adjacent unbuilt parcels (gardens, courtyards) are never inferred as part of the building. The GURS KN public view exposes no owner data, so common ownership can never be used as a signal.
  5. **Optional user-scoped bundle `building:{eid}+parcels:<hash>`:** The user may add adjacent parcels by entering parcel numbers. `<hash>` is a versioned hash (`v1`) over the sorted parcel IDs. The bundle is labelled in web and PDF as _"Obseg, ki ga je določil uporabnik, ni katastrski podatek"_. Bundle area is never merged into building data; it renders as a separate _"Sosednje parcele (niso del stavbe)"_ block. The bundle is part of `subject_key` and the `report_cache` key.
  6. **`PROSTORI` degradation:** `GET /api/buildings/{eid}/units` always lists every `DELI_STAVB` row and returns per-unit `prostori_completeness ∈ {complete, partial, none}` with field-level provenance. For `partial` and `none`: show only the official `DELI_STAVB` areas labelled _"uporabna površina (uradni podatek)"_, leave the room breakdown empty, never derive `neto` from `uporabna`, never sum partial rooms. Lumped cellar/balcony areas are flagged _"vključuje pomožne prostore"_ and excluded from ETN `€/m²` comparison. The selector never greys out units; it shows a _"omejeni podatki"_ chip. The PDF prints a visible banner on `partial`/`none` units and suppresses the ETN valuation band (see `ADR-05`).
  7. **ZVEtL _pripadajoče zemljišče_ flag (4 conditions, all required):** (a) `footprint_m2 / parcel_area_m2 > 0.85`; (b) `units_count >= 4` in `DELI_STAVB`; (c) building year in `1945–1991`; (d) building type is multi-dwelling (not a single-unit or row house). Any failed condition suppresses the flag. Output copy is always _"Možna zahteva po ZVEtL, preverite v katastru/zemljiški knjigi"_, never an ownership or legal conclusion. Ownership of surrounding parcels is not part of the rule because it is not available in the GURS KN public view.
- **Why This Solution Was Chosen:** Matches Slovenia's legal cadastre hierarchy (`Parcel` / `Building` / `BuildingUnit`), solves the real-world UX gap between street address and `del stavbe`, and gives every paid artifact an unambiguous key without presenting inferred facts as cadastral facts.

### ADR-05 — Snapshot-First Data Ingestion vs. Content-Addressed Caching

- **Initial Draft Proposal:** Mix local PostGIS tables with live WFS queries backed by short-lived TTL caches.
- **External Architecture Review Critique:** Paid reports must be `100 %` reproducible from a frozen `snapshot_id`, and time-based TTL expiration either serves stale data after a schema/rule change or needlessly evicts expensive orthophoto tiles.
- **Adopted Resolution:**
  1. **Scheduled Local Ingests (`apps/worker`):**
     - `eVRD + RNPD` (`~15 MB`, monthly)
     - `DELI_STAVB + PROSTORI` (monthly)
     - `ETN` sales + rentals (quarterly, strictly filtered, see item 4 below)
     - `MOL + 12 urban OPN EUP` (human-curated rules + monthly polygon hash check setting `status = 'needs_review'` if municipal geometry changes)
     - `GURS DMR` COGs in RustFS, precomputing `cadastre.parcel_terrain` for urban parcels where GERK is `null`.
  2. **Two-Phase ZKGJI Strategy:** Use live WFS → PostGIS snapshot-on-demand per bounding box in Sprints `S51`–`S52`, graduating to a national `0,5 m`-simplified ZKGJI PostGIS table for instant boundary distance queries + on-demand full-resolution WFS for DXF exports.
  3. **Content-Addressed Caching:** Replace TTL report invalidation with `cadastre.report_cache` keyed on `(subject_key, archetype, report_schema_version, section_set_hash, renderer_version, data_fingerprint)`. Store `DOF025` orthophoto tiles immutably at `dof025/{z}/{x}/{y}@{captureYmd}.jpg` with an 18-month RustFS lifecycle policy.
  4. **ETN comparable rules (tiered confidence for apartment `€/m²` bands):**
     - Sales only (rentals use a separate pipeline); `is_market = true`; non-related-party; single-unit; exclude records with parking/cellar bundled unless the record states a separate price for them (then subtract it; otherwise drop the record).
     - Window: last 24 months, fallback 36 months; older records are dropped.
     - Cohort: same building type, `year_built` within ±10 years, area within ±20 %.
     - Trim to the 10th–90th percentile (`P10–P90`); publish median and interquartile range (`IQR`), never a mean. Radius steps `500 m → 1 km → 2 km`, never crossing a statistical district boundary.
     - **3-tier sample-size confidence:**
       - `n >= 8` → `confidence: 'high'` (full ETN Median + IQR `P10–P90` statistical range, labeled _"Informativni statistični razpon (ni cenitev)"_).
       - `5 <= n <= 7` → `confidence: 'medium'` (ETN Median + IQR with explicit small-sample badge _"Omejen vzorec (n = X) — informativni razpon"_ + `GURS REN` secondary context).
       - `n < 5` → `confidence: 'low'` (suppress ETN band; fall back to `GURS REN` (`S50.1`) with valuation model date).
     - Suppressed entirely when the unit's `prostori_completeness != complete`.
     - Every rendered band prints `n`, date range, radius used, and exclusion counts.
- **Why This Solution Was Chosen:** Guarantees deterministic, reproducible paid reports without runtime WFS fragility and avoids unnecessary re-rendering or tile re-fetching.

### ADR-06 — Composable PDF v4 Two-Pass Layout Engine & Hard Invariants (`INV-01`..`INV-09`)

- **Initial Draft Proposal:** Add conditional `if (archetype === ...)` branches directly inside `unicode-analiza-pdf.ts`.
- **External Architecture Review Critique:** Monolithic branching inside a single imperative PDF builder caused the 5-parcel header/footer truncation (`Stran  od 10`) and cannot guarantee page-fill quality or geometry consistency across 5 archetypes.
- **Adopted Resolution:**
  1. Refactor `unicode-analiza-pdf.ts` into composable primitives: atomic `Block` + archetype-aware `Section` + `ReportTemplate`.
  2. Implement a **3-pass layout engine**:
     - _Pass 1:_ Plan map viewports and render/fetch deterministic map snapshots (`content_hash`).
     - _Pass 2:_ Measure block and section heights with `keepWithNext` and `minFillRatio >= 0.20`.
     - _Pass 3:_ Render final PDF pages with clean headers/footers (width-measured multi-line `wrapTextToWidth` wrapping on Page 1 hero titles, running headers `parcela ... | EID: ...`, and map corner pills across all **12 mestne občine** so long merged parcel lists never clip or overflow the right page margin; exact `"Stran X od Y"` with pre-encoded digits `0-9`).
       2a. **Long-table and Appendix A rule:** A table row (one regime record) is atomic and never splits across pages. A regime table renders at most its first 3 records inline plus a line _"in N več, glej Dodatek A"_; the remainder goes to **Appendix A**, the last section before the sources page. If the final page would fall below `minFillRatio`, Pass 2 first pulls the last block back onto the previous page by reducing inter-block spacing within a fixed bound, then merges Appendix A with the sources page. All of this is decided in Pass 2 from pinned font metrics, with no randomness. Map cards have a fixed aspect ratio and never resize with table height.
  3. Enforce CI-tested invariants `INV-01`..`INV-09`:
     - `INV-01`: `freeRect.area <= fullRect.area`
     - `INV-02`: `freeRect ⊆ buildable ⊆ parcel`
     - `INV-03`: `buildable ⊆ nrp_class.is_buildable`
     - `INV-04`: Every embedded map has a unique `content_hash` (no duplicate map renders)
     - `INV-05`: Zero orphan pages (`fillRatio >= 0.20` on all trailing pages)
     - `INV-06`: Zero template-side arithmetic (all values precomputed in the report model)
     - `INV-07`: Zero leaked `UNKNOWN`, `null`, or `NaN` strings in rendered text
     - `INV-08`: All utility distances computed from parcel boundary (`ST_Distance(parcel.geom, util.geom)`), never centroid.
     - `INV-09`: Every rendered section maps to a non-null `DatasetKey` in `provenance` with non-null `source` and `as_of` (see `ADR-08`).
- **Why This Solution Was Chosen:** Separates domain math from pagination, eliminates orphan/truncated pages, and turns spatial/rendering regressions into automated CI failures.

### ADR-07 — SKU × Archetype Packaging Matrix & Double Entitlement Gate

- **Initial Draft Proposal:** Introduce separate apartment SKUs in Stripe and Minimax (`GEO-STANOVANJE`, etc.).
- **External Architecture Review Critique:** Adding new SKUs fragments `pricing.price_version`, Stripe price IDs, and Minimax `GEO-PDF` item mapping unnecessarily when the core deliverable is still a property report.
- **Adopted Resolution:**
  1. Retain the exact 4 existing retail SKUs (`dxf_only` `9,90 €`, `pdf_report` `14,90 €`, `bundle` `19,90 €`, `deep_opn` `39,00 €`) and 3 B2B tiers (`Pro`, `Pro+`, `Studio`).
  2. For `STANOVANJE`, **hide** (never grey-out or show locked) `dxf_only`, `bundle`, and `deep_opn` on `/stanovanje/...` and `/cenik` context selectors—presenting `pdf_report` (`14,90 €`) as the clean retail product.
  3. Enforce a double entitlement gate on every export route:
     `authorized = SKU_ENTITLEMENTS[sku].includes(exportType) && archetypeAllows(exportType, archetype)`
- **Why This Solution Was Chosen:** Preserves clean Minimax/FURS accounting and Stripe SKU mapping while preventing users from buying or exporting land-only artifacts (`DXF`/`GPKG`/`deep_opn`) for an apartment.

### ADR-08 — Lean Dataset-Level Provenance, Data Currency & Legal-Claim Boundary

- **Gap found in review:** `ADR-05` makes reports reproducible from a frozen `snapshot_id`, but nothing tells the reader how old each dataset is. Ingest cadences differ (`DELI_STAVB` monthly, `eVRD` monthly, `ETN` quarterly, OPN EUP human-curated), and `eGraditev` and GURS KN carry no historical permit archive. A reproducible report can therefore be reproducibly out of date, and a buyer can read a multi-register PDF as a legal opinion. `classifier_version` is also missing from the cache key, so a classifier fix would serve a report with the wrong archetype. Meanwhile, attaching full provenance envelopes to every individual scalar field bloats the report model unnecessarily.
- **Adopted Resolution:**
  1. **Lean Dataset-Level Provenance:** Provenance is stored **once per report** in `provenance: Record<DatasetKey, { source, as_of, cadence_days, is_stale, confidence }>` and rendered in a dedicated _"Viri in svežina podatkov"_ table. `INV-06` extends to this: templates render `provenance` and claim metadata, never compute them.
  2. **Per-Claim Metadata on Synthesized Blocks Only:** Attach per-claim `{ confidence, basis, disclaimer }` **only** to synthesized/inferred blocks (`permit_regime`, `zvetl_risk`, `etn_band`, `utility_cost`). For `etn_band`, `confidence` uses the 3-tier ETN scale (`'high'` for `n >= 8`, `'medium'` for `5 <= n <= 7` with small-sample badge + `GURS REN` secondary context, `'low'` for `n < 5` suppressing the band in favor of `GURS REN` with valuation model date).
  3. **Page-1 Limitations Box & Legal-Claim Boundary:** Page 1 of every PDF has an _"Omejitve tega poročila"_ box summarizing dataset `as_of` dates, stating that the report is not a legal opinion, appraisal (_cenitev_), or land-registry extract, and listing inferred (`derived` / `user_supplied`) sections. An inferred legal conclusion is never displayed as fact; ZVEtL, GZ-1 presumption, and ETN bands use only _"možno"_ / _"informativno"_ wording.
  4. **Cache Key & `INV-09`:** Add `classifier_version` and the `parcels:<hash>` bundle to the `cadastre.report_cache` key. `INV-09` asserts that every rendered section maps to a non-null `DatasetKey` with non-null `source` and `as_of`.
  5. **Freshness Guard:** If a dataset's `as_of` is older than `2 × cadence_days` (`is_stale = true`), the corresponding section renders _"podatek morda ni aktualen"_ instead of failing silently.
- **Why This Solution Was Chosen:** The product is sold as a trustworthy report; the main exposure is stale or inferred data presented as authoritative. Dataset-level provenance plus targeted per-claim metadata on synthesized blocks gives full auditability without bloating every scalar field.

---

## 4. Portal-Wide Product & Content Integration

| Surface                                                 | v1.1 Changes                                                                                                                                                                                                                                                                                 |
| :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`/predogled`, `/povzetek`, `/stavba`, `/stanovanje`** | Free 1-page Web + 1-page PDF preview displaying the archetype-specific Hero KPI and locking paid sections cleanly without misleading GZ-1C alarms.                                                                                                                                           |
| **`/cenik`**                                            | Update `14,90 €` (_Poročilo o nepremičnini_) copy so buyers immediately see it covers parcels, houses, **and** apartments (`ETN primerljivi posli`, `ZVKD kulturna dediščina`, `ZVEtL`, `energetska izkaznica`, `GZ-1/GZ-1C`).                                                               |
| **`/slovar`**                                           | Add Slovenian glossary entries: _Etažna lastnina & del stavbe_, _Funkcionalno zemljišče (ZVEtL)_, _Evidenca trga nepremičnin (ETN)_, _Energetska izkaznica (EI)_, _eVRD & EŠD (spomenik / vplivno območje)_, _Domneva GD/UD po 150. čl. GZ-1 vs. GZ-1C_, and _Gradbena parcela (eGraditev)_. |
| **`/vodnik`**                                           | Publish two flagship guides: (1) apartment buying due diligence (_Nakup stanovanja: etažna lastnina, ZVEtL, rezervni sklad in ETN_) and (2) ZVKD cultural heritage renovation rules (_Prenova v območju kulturne dediščine: eVRD, EŠD in pogoji ZVKD_).                                      |
| **Admin Console (`:3003`)**                             | Add `Šifranti in pregled` tab (`cadastre.nrp_class` management, `OPN EUP` `needs_review` alerts, archetype revenue breakdown in `Analitika`) and automate monthly `job_archive` partitions (`2026-12`..`2027-12`).                                                                           |

---

## 5. Phased Roadmap (Sprints `S51`–`S54`)

### 5.1 Launch Strategy (Path B — Full v1.1 Launch)

`geopodatki.si` remains in `PAYMENT_MODE=test` (Stripe sandbox) until Sprints `S51`–`S54` complete. Staying in sandbox enables a strictly **bottom-up, zero-rework** execution sequence: a single consolidated database migration and worker ETL foundation in `S51`, followed by the pure domain engine and composable PDF v4 in `S52` (built once, with zero throwaway PDF v3 patches), canonical UI routes and selectors in `S53`, and content/admin/deployment/live cutover in `S54`.

### 5.2 Bottom-Up Sprint Sequence

- **Sprint `S51` — Ops Hygiene, Consolidated DB Migration & Worker ETL Ingests:**
  Ops hygiene (`S51.0`: automated monthly `job_archive` partitions `2026-12`..`2027-12`, Anže email `anze@sluga.me`, `RESEND_API_KEY` verification); single consolidated DB migration (`nrp_class`, `protection_regime`, `report_cache`, `etn_sales`, `etn_rentals`, `deli_stavb`, `prostori`, `parcel_terrain`); and scheduled `apps/worker` ETL ingests (`eVRD/RNPD` `~15 MB` monthly, `ETN` sales + rentals quarterly, `GURS DMR` COGs in RustFS + `parcel_terrain`, `DELI_STAVB/PROSTORI` monthly, and `MOL + 12 OPN` EUP curation with monthly polygon geometry-hash check setting `status = 'needs_review'`).
- **Sprint `S52` — Pure Domain Engine (`mod-cadastre`) & Composable 3-Pass PDF v4:**
  Pure domain engine in `packages/mod-cadastre`: universal `subject_key`, `classifyPropertyArchetype()` + `200`-subject golden test suite (`100 %` agreement, `UNKNOWN` operator fallback), `ADR-01` (remove GZ-1C hero KPI, two-row `< 2006` permit/legalization block), `ADR-02` (single-chain buildable clipping `free <= full`, boundary `ST_Distance`), `ADR-03` (`fn_regimes` ZVKD unification), `ADR-08` (lean dataset-level `provenance` + per-claim metadata + freshness guard), `PROSTORI` completeness degradation, 4-condition `ZVEtL`, and 3-tier ETN confidence (`high` / `medium` / `low`). Composable 3-pass PDF v4 (`Block` + `Section` + `ReportTemplate`, `Appendix A`, 5-parcel header/footer fix, `INV-01`..`INV-09`, content-addressed `cadastre.report_cache`, immutable `DOF025` tiles) — built once.
- **Sprint `S53` — Canonical UI Routes, 2-Step Unit Selector & Entitlement Gate:**
  `apps/ui` canonical routes (`/stavba/{ko}/{stavba}`, `/stanovanje/{ko}/{stavba}/{del}`, `301` redirects from legacy merged URLs and `/predogled` aliases), `GET /api/buildings/{eid}/units` + 2-step floor/area selector (`nadstropje`, `uporabna` vs. `neto m²`, `PROSTORI` room breakdown, `prostori_completeness`, area filter, `ID znak` escape hatch), explicit user-confirmed parcel bundle (`building:{eid}+parcels:<hash>`), archetype-aware `/povzetek` / `/analiza` / `/cenik`, and SKU × Archetype double entitlement gate (`ADR-07`).
- **Sprint `S54` — Statutory Pre-Emption, `/predlogi`, GEO/SEO Authority, Admin `Šifranti` & Polishing:**
  Delivered statutory pre-emption rights (_Zakonita predkupna pravica_: `ZUreP-3`, `ZKZ`, `ZG`, `ZVKD-1`, `ZON`, `ZV-1`) across all **212** municipalities; ground-level `TEREN_GEOM` aggregate multi-parcel _stavbišče_ `FZ` calculation (`ENRICHMENT_CACHE_SCHEMA_VERSION = 3`) and GURS WFS (`NASLOVI_HS` / `ULICE`) + PostGIS address/house-number search; composable 3-pass PDF v4 generator (`apps/ui/src/lib/pdf-v4/`); `/predlogi` feedback intake and refined `/kontakt`; `/llms.txt` + `/llms-full.txt`, **212** `/obcine/[slug]` SEO hub pages, `Schema.org` JSON-LD, expanded `/slovar` + **8** `/vodnik` guides, and site-wide Slovenian SEO metadata; plus Admin `:3003` _Šifranti in pregled_ (`cadastre.nrp_class`, `municipality_preemption`, `OPN EUP` `needs_review` alerts, and `report_cache` archetype analytics).

---

## 6. Blind Review Questions for External Principal Architect

The following six stress-test questions are designed for standalone external architecture review without requiring access to the application source code:

1. **Canonical `subject_key` & Multi-Parcel Clustering:** Does using `subject_key ∈ {parcel:<eid>, building:<eid>, unit:<eid>, property:<hash>}` cleanly bridge Slovenia's legal cadastre (`Parcel` / `Stavba` / `Del stavbe`) with multi-parcel _gradbena parcela_ groupings, or are there edge cases where a `building:<eid>` key breaks when two buildings share a parcel?
2. **2-Step Unit Selection UX (`DELI_STAVB`):** Because Slovenian RPE addresses end at _hišna številka_ and physical apartment doors rarely show GURS `del stavbe` numbers, is grouping `GET /api/buildings/{eid}/units` by `nadstropje` + `uporabna/neto m²` + `PROSTORI` room breakdown (with an area filter and `ID znak` escape hatch) sufficient to prevent wrong-unit purchases?
3. **Two-Phase ZKGJI Ingestion:** Is running live WFS → PostGIS snapshot-on-demand per bounding box in `S51`–`S52` before graduating to a national `0,5 m`-simplified ZKGJI PostGIS table + on-demand full-res WFS for DXF exports the right trade-off for latency vs. engineering effort?
4. **Content-Addressed `report_cache` & Immutable `DOF025` Tiles:** Does keying `cadastre.report_cache` on `(subject_key, archetype, report_schema_version, section_set_hash, renderer_version, data_fingerprint)` alongside `dof025/{z}/{x}/{y}@{captureYmd}.jpg` (18-month lifecycle) introduce any subtle staleness or cache-explosion risks?
5. **PDF v4 3-Pass Paginator & `INV-01`..`INV-09`:** Are invariants `INV-01`..`INV-09` (especially `free <= full`, `minFillRatio >= 0.20`, unique map `content_hash`, zero template-side arithmetic) sufficient to guarantee visual and spatial correctness across all 5 archetypes, or what additional invariant should be added?
6. **SKU × Archetype Double Gate & B2B Quotas:** When hiding `dxf_only`, `bundle`, and `deep_opn` for `STANOVANJE` while retaining the 4 retail SKUs and 3 B2B tiers (`Pro`, `Pro+`, `Studio`), how should B2B monthly bundle quotas treat `STANOVANJE` reports vs. `PARCELA` bundles (1:1 credit consumption vs. separate counter)?
