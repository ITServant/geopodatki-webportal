# Architecture Refinements & Regulatory Guardrails (`geopodatki.si`)

## 1. Data & Register Reality (GURS KN)

- **Unified `KN` Layers Only:** All cadastre ingestion targets the unified GURS *Kataster nepremičnin* (`SI.GURS.KN:*`) model. Legacy `REN` (*Register nepremičnin*) schemas are explicitly excluded.
- **Pre-Joined Cross-Tables:** Use upstream `PARCELE_X_*` cross-tables where provided rather than expensive runtime spatial joins on every request.
- **Excluded Valuation Data:** `posplošena vrednost` (generalized market value) is **excluded from MVP** to avoid stale/misleading valuation disputes.
- **Strict PII Allow-List & Kill-Switch:**
  - Ingestion pipelines must use an explicit column allow-list per feature type (verified against `fixtures/wfs/*.xsd`).
  - A CI check and ETL pre-commit/runtime kill-switch must reject any schema, view, API serializer, or tile attribute matching `/(ime|priimek|lastnik|owner|davcna|emso)/i`.

---

## 2. GZ-1C (EPA 0256-X) Legalization Readiness Model

Legalization readiness is modeled as a **data-driven regulatory signal**, never hardcoded magic dates in application UI:

- **Metadata Table (`cadastre_meta.legalization_cutoff`):**
  - Stores statutory cutoff dates, statute references, and `status` (`'proposed'` | `'enacted'` | `'superseded'`).
  - Initial seed uses `status = 'proposed'` for **GZ-1C (EPA 0256-X)** until enacted in *Uradni list RS*.
- **Two Separate Statutory Tests:**
  1. **Art. 146.a(1) Existence-in-Same-Extent Test (`1.1.2005`):** Evaluates whether the building footprint existed in substantially the same extent before `2005-01-01`, with the statutory filing horizon through `2030-12-31`.
  2. **Permit Presumption Test (`1.1.2006`):** Evaluates buildings constructed prior to `2006-01-01` under the older permit-presumption regime.
- **Evidence Classes (`A / B / C / D`):**
  - `A`: Strong corroborating historical DOF + registered KN building/parts match.
  - `B`: Historical DOF footprint visible, partial/missing KN registration or minor geometry delta.
  - `C`: Ambiguous or post-cutoff DOF evidence / significant `footprint_delta_pct`.
  - `D`: Insufficient evidence or clear post-cutoff construction.
- **Unregistered / Mismatched Building Signals:**
  - `REGISTERED` — Building and parts registered in KN with matching footprint.
  - `REGISTERED_NO_PARTS` — Building polygon in KN (`NEP_STAVBE`), missing `NEP_DELI_STAVB` / `NEP_ETAZE`.
  - `UNREGISTERED_LIKELY` — Structure visible in DOF/LIDAR/external footprint without matching `NEP_STAVBE`.
  - `footprint_delta_pct` — Percentage delta between registered KN footprint and reference/DOF footprint.
- **`mnenjedajalci` Consent Triggers:**
  - Spatial intersection against protected zones (water/ARSO, cultural heritage/eVRD, forest/agricultural/GERK, infrastructure corridors) dynamically computes required *mnenjedajalci*.
  - **`OBCINA` (municipality) is always included** in the consent trigger list.
- **Mandatory Cost Warning & Safe-Harbor Copy:**
  - Surface explicit warnings for **komunalni prispevek** (municipal utility contribution) and **nadomestilo za degradacijo in uzurpacijo** (GZ-1 Art. 106).
  - All legalization readiness outputs must carry mandatory legal safe-harbor copy stating the result is an **informative spatial pre-check, not an official legal opinion or administrative decision**.

---

## 3. Minimax Accounting (`@itservant/mod-accounting-minimax`)

- **Single-Flight OAuth2 Token Manager:**
  - Token refresh is coordinated across worker/web instances using PostgreSQL advisory locks (`pg_try_advisory_lock`) so concurrent requests never stampede the Minimax OAuth2 endpoint.
- **Single Generic B2C Customer Record:**
  - All B2C orders map to one pre-created generic B2C customer in Minimax, reducing B2C invoicing to **2 API calls per order** (create draft + `CustomActionIssuedInvoice`).
- **ZDavPR EOR Fiscalization Gate:**
  - Stripe card payments require confirmed ZDavPR **EOR** retrieval/attachment before marking an invoice fiscally complete.
- **Rate-Limit Circuit Breaker (Tier A → Tier B):**
  - **Tier A (<900 calls / 24h):** Real-time per-order `IssuedInvoice` + fiscalization.
  - **Tier B (≥900 calls / 24h or upstream 429/outage):** Automatic circuit breaker switches to deferred `IssuedInvoicePosting` aggregate posting.
- **Nightly Reconciliation:**
  - Scheduled job in `apps/worker` compares `geopodatki_app` paid Stripe orders against Minimax issued/posted invoices and alerts on any drift.

---

## 4. Scale & Performance Architecture

- **Zero-DB Map Clicks:**
  - MapLibre vector clicks read parcel identifiers and summary attributes directly from PMTiles via `queryRenderedFeatures` — **zero PostgreSQL queries** on map pan/click.
- **Per-Parcel ISR Cache Tags:**
  - Public parcel pages (`/parcela/[ko]/[st]`) query `parcel_public_view` in `geopodatki_geo` and use Next.js ISR cache tags (`parcel:<eid>`) invalidated selectively on `activate_snapshot()` cutover.
- **Deterministic `ezdxf` Subprocess:**
  - `apps/worker` invokes a Python CLI subprocess using `ezdxf` targeting **AutoCAD R2018 / UTF-8** encoding.
  - Both the DXF generator and the Chromium PDF Elaborate generator consume the **single `ElaborateV1` Zod contract** as their sole source of truth.
