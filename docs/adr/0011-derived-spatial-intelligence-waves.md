# ADR-0011: Derived Spatial Intelligence — Wave A (Zero-Source) & Wave B (Open-Data Ingests)

## Status

Proposed (Wave A Target: Sprint `S43`; Wave B Schema in `S43` `0004_s43_s48_*.sql`, Ingests & Indices Target: Sprint `S48`).

## Context

Users evaluating a parcel need actionable planning and engineering metrics beyond raw GURS attributes (e.g., remaining buildable footprint, setback-aware buildable envelope, road frontage, landlocked risk, radon zone, and neighborhood context). Many high-value metrics can be derived immediately from already-ingested PostGIS tables (**Wave A**), while others require structured open-data ingests and routing engines (**Wave B**).

## Decision

Split derived spatial intelligence into two disciplined waves cached with an explicit `algo_version` tag:

### Wave A — 9 Zero-New-Source Calculations (Sprint `S43`)

Computed lazily in PostGIS / TypeScript from existing `cadastre.*` tables and cached in `cadastre.parcel_derived_metrics` (`PRIMARY KEY (parcel_eid, algo_version, snapshot_id)`, `algo_version = 'wave_a_v1'`):

1. **`fz_headroom_m2`**: Remaining permissible building footprint (`max_allowed_fz * area_m2 - existing_footprint_m2`), bounded by OPN `FZ` where `verbatim` or `curated`.
2. **`max_btp_m2`**: Maximum gross floor area (`BTP`) derived from `FI` (faktor izrabe) or `FZ * etaznost` when OPN parameters exist.
3. **`buildable_envelope` + Setback LIR**: Largest Inscribed Rectangle (`solveRotatedMaxInscribedRect` in `EPSG:3794`) computed inside the parcel polygon after applying OPN boundary setbacks (`odmiki`, default `4,0 m` when OPN omits explicit value, clearly marked as _informativni odmik_).
4. **`road_frontage_m`, `is_corner_parcel`, `landlocked_risk`**: Derived deterministically from `shared_boundary_m` (`ST_Length(ST_Intersection(ST_Boundary(p.geom), ST_Buffer(u.geom, 1.5)))`) and parcel boundary proximity to `road` geometries in `cadastre.fn_utility_profile(p_eid)`.
5. **`shape_compactness`**: Isoperimetric quotient (`4 * pi * A / P^2`) flagging irregular/sliver parcels.
6. **`radon_zone`**: Municipality-level radon classification covering the `24 + 27` priority Slovenian municipalities from UVPS/ARSO statutory tables.
7. **`data_completeness_pct`**: Deterministic `0–100 %` score reflecting how many canonical layers (`GURS KN`, `STAVBE`, `NRP`, `OPN EUP`, `DOF`, `DRSV`, `KGI`) resolved for the parcel.
8. **150 m Neighborhood Context**: Count and median footprint/height/NRP mix of buildings within `150 m` (`ST_DWithin(geom, ..., 150)`).
9. **Multi-Parcel Building Flag**: Boolean + linked parcel list when a building footprint (`STAVBE_PARCELE`) spans multiple parcel EIDs.

### Wave B — 4 Open-Data Ingests & 3 Composite Indices (Sprint `S48`)

Scheduled via `apps/worker` and cached in `cadastre.*` tables created in `0004_s43_s48_*.sql` (`algo_version = 'wave_b_v1'`, zero new DDL in `S48`):

1. **ETN 3-Year Realized Transaction Medians** (`CC BY 4.0`, GURS Evidenca trga nepremičnin): Municipality/KO-level `EUR/m²` medians for unbuilt building land and residential units (min sample-size threshold to prevent thin-sample distortion).
2. **Valhalla / OSRM Walk & Drive Isochrones**: Travel times (`min`) to nearest primary school (`OŠ`), kindergarten (`vrtec`), motorway junction, and health clinic (`ZD`).
3. **LiDAR / DMR Terrain & Solar**: True `> 15 %` and `> 25 %` slope area shares (`%`) per parcel and estimated roof PV potential (`kWp`).
4. **AKOS FTTH Fiber Coverage**: Parcel/address-level optical broadband availability.
5. **3 Published-Formula `0–100` Composite Indices**:
   - _Gradbeni potencial_ (`0–100`)
   - _Komunalna opremljenost in dostopnost_ (`0–100`)
   - _Okoljska varnost_ (`0–100`)
     Every index publishes its exact weights and component inputs transparently in `/vodnik` and `/analiza` (no black-box AI scores).

## Consequences

- Wave A delivers immediate engineering differentiation in `S43` with **zero new external data dependencies**.
- Lazy computation + `algo_version` invalidation keeps `/povzetek` and `/analiza` fast (`< 50 ms` on cache hit) while allowing deterministic recomputation when algorithms improve.

## Reversal Cost

Low: derived metrics are additive cache columns/tables and never mutate canonical GURS base tables.
