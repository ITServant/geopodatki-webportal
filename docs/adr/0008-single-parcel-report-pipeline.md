# ADR-0008: Single `ParcelReportV1` Pipeline for Web, Vector PDF & GeoPackage (`EPSG:3794`)

## Status

Proposed (Target: Sprint `S43`).

## Context

Anže's end-to-end audit (`#33, #40, #43, #45, #48`) uncovered systemic data drift between three independent rendering paths:

1. **Web SSR & Client UI** (`apps/ui/src/lib/geo-summary.ts`, `/povzetek/[ko]/[st]`, `/analiza/[ko]/[st]`).
2. **Vector PDF Renderer** (`apps/ui/src/lib/unicode-analiza-pdf.ts`, `packages/mod-cadastre/src/pdf/analiza-report-pdf.ts`).
3. **GeoPackage / DXF Exporter** (`apps/ui/src/lib/analiza-cad-export.ts`, `apps/worker/python/export_dxf.py`).

Specifically, the separate paths produced conflicting values for the same parcel `eid`:

- **Municipality resolution (`#33`)**: Deriving municipality from `koName` instead of parcel-level `KN_PARCELE_X_RPE_OBCINE` caused cross-border k.o. parcels to display the wrong municipality.
- **Utility distances (`#40`)**: Centroid-based or `LIMIT 4`-truncated utility queries returned different nearest distances than boundary-to-geometry `ST_Distance`.
- **FZ & parcel number formatting (`#43, #48`)**: Web and PDF formatted `existingFz` differently (`0.856` vs `0,86 (85,6 %)`), and parcel identifiers diverged (`1736-412/3` vs `412/3 (k.o. Vič 1736)`).
- **Hazard polygon duplication (`#45`)**: Raw `Plazljiva območja` polygons were listed per feature with raw internal codes (`NUV1`) instead of being grouped and deduplicated by probability class.
- **GeoPackage CRS drift**: `buildings` and `utilities` layers in `.gpkg` lacked consistent `EPSG:3794` (`D96/TM`) SRS assignment alongside `parcels`.

## Decision

1. **Single Canonical Boundary (`ParcelReportV1`):**
   - Introduce a Zod-validated `ParcelReportV1` contract in `packages/mod-cadastre/src/contracts/parcel-report-v1.ts` (superseding fragmented ad-hoc projections while remaining backward-compatible with `ElaborateV1Schema` during migration).
   - Implement `buildParcelReport(eid: string, opts?: { mergedEids?: string[] }): Promise<ParcelReportV1>` as the **sole** data-assembly entry point consumed by:
     - Web `/povzetek/[ko]/[st]` & `/analiza/[ko]/[st]`
     - Vector PDF (`apps/ui/src/lib/unicode-analiza-pdf.ts` & `packages/mod-cadastre/src/pdf/analiza-report-pdf.ts`)
     - GeoPackage & DXF (`apps/ui/src/lib/analiza-cad-export.ts` & `apps/worker/python/export_dxf.py`)

2. **Canonical PostgreSQL Functions & Formatting Rules (`geopodatki_geo` migration `0004_s43_s48_report_pipeline_regime_and_derived.sql`):**
   - **`cadastre.fn_utility_profile(p_eid text)`**: Computes strictly boundary-to-geometry `ST_Distance(p.geom, u.geom)` across all utility kinds (`road`, `water`, `wastewater`, `electricity`, `gas`, `telecom`) with **zero `LIMIT 4`** truncation, returning exact distance in meters (`0,0 m` when intersecting), underground flag, operator, and `opuscenost`.
   - **Municipality resolution**: Resolve `municipality` strictly from parcel-level `KN_PARCELE_X_RPE_OBCINE` join (never inferred from `ko_name`).
   - **Single formatting helpers**:
     - `formatParcelNo(koName: string, koId: number, parcelNumber: string)` — single canonical Slovenian parcel label across Web, PDF, and GPKG metadata.
     - `formatFZ(ratio: number)` — unified format `0,86 (85,6 %)` using `formatDecimalSI`.
   - **Hazard polygon deduplication**: Group `cadastre.drsv_hazards_cache` / `Plazljiva območja` by probability class (`zelo majhna`, `majhna`, `srednja`, `velika`), sum unioned intersection area/share, and strip raw internal codes (`NUV1`, etc.) from user-facing labels.
   - **GeoPackage `EPSG:3794` enforcement**: All layers (`parcels`, `buildings`, `utilities`) in generated `.gpkg` files must declare `srs_id = 3794` (`EPSG:3794`) in `gpkg_geometry_columns` and `gpkg_contents`.

3. **Mandatory CI Golden Parity Gate:**
   - Extend `packages/mod-cadastre/src/__tests__/golden-60-parcels.test.ts` (and/or `report-parity-60.test.ts`) to assert exact `web === pdf === gpkg` equality across **14 canonical fields** (`eid`, `parcelLabel`, `municipality`, `areaOfficialM2`, `areaGeomM2`, `boundaryStatus`, `existingFzFormatted`, `nrpBreakdown`, `eupCode`, `utilityDistances`, `hazardClasses`, `legalizationEvidenceClass`, `legalizationStatus`, `crs`) on all 60 golden parcels.

## Consequences

- Eliminates web/PDF/GPKG contradiction bugs by construction: a bug fix in `buildParcelReport(eid)` fixes all three outputs simultaneously.
- Slightly increases initial `buildParcelReport` query cost if uncached, mitigated by `cadastre.parcel_report_cache` keyed by `(parcel_eid, algo_version, snapshot_id, legal_rules_sha256)`, with stale entries purged/invalidated immediately on `cadastre.regime.*` re-stamp in `S46`.
- Zero user-facing occurrences of `"elaborat"` or `"izvod"`; all copy uses formal Slovenian _vikanje_, decimal commas, European dates (`31. 12. 2026`), and metric units (`m`, `km`, `m²`, `ha`).

## Reversal Cost

Medium: reverting to separate per-renderer queries would reintroduce drift; keeping `ParcelReportV1` as a pure TypeScript/Zod boundary is low-risk and easy to evolve.
