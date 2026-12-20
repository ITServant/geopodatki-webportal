# S70 Phase 0 — Live Production DB Findings

**Date:** 2026-12-20
**Method:** Read-only `psql` queries directly on `coolify-db` (`geopodatki-geo-db` and `oxznwj4rri9ehqmcl0bdmmml` → `geopodatki_app`).

## 1. Geo DB (`geopodatki-geo-db`)

- **`opn.parcel_eligibility` reason codes (8 cached rows):**
  - `6` rows (`ineligible`): `{NON_CITY_MUNI,NO_EUP_INTERSECTION,NO_VERBATIM_ARTICLES,INSUFFICIENT_EUP_COVERAGE}` — confirms dropped urban EUP polygons (`NO_EUP_INTERSECTION`) and flags `NON_CITY_MUNI` for Phase 2 verification.
  - `2` rows (`ineligible`): `{GEOM_MISSING}` — confirms the fire-and-forget `persistParcelToPostgis()` race caching transient `GEOM_MISSING` for 24 h.
- **`cadastre.parcels` (`ko_id = 1733`, `parcel_number = '500/1'`):**
  - `2` rows: real GURS EID `100100000363715340` + **synthetic duplicate `1733-500/1`** (confirms synthetic-EID fallback bug, not GURS renumbering).

## 2. App DB (`geopodatki_app` on shared `oxznwj4rri9ehqmcl0bdmmml`)

- **DB Role:** `geopodatki_app` has `rolsuper = f`, `rolbypassrls = f` (non-superuser, cannot bypass RLS).
- **Shared DB Note:** Default `PUBLIC` privileges exist on `geopodatki_app` (harden with `REVOKE ALL ON DATABASE geopodatki_app FROM PUBLIC; GRANT CONNECT, TEMPORARY ON DATABASE geopodatki_app TO geopodatki_app;`).
- **Strapi numeric `user_id` leftovers in `ops.order_ext`:** `0` rows.
- **`ops.*` RLS status:** All **32 tables** have `relrowsecurity = f` and `relforcerowsecurity = f`.
- **Better Auth schema location:** `public."user"`, `public."session"`, `public."passkey"` (camelCase columns: `"emailVerified"`, `"userId"`, `"createdAt"` — **not** `core."user"`).
- **`"emailVerified"` distribution (`public."user"`):** `t` = `2`, `f` = `1`.
- **Admin accounts (`public."user"` where `role = 'admin'`):**
  - `op-andrej-sluga` (`mojsluga@gmail.com`): `role = 'admin'`, `emailVerified = t`, **2 Passkeys** (`geopodatki-admin`, created 2026-12-07) in `public."passkey"`.
  - `51e86509-87d0-467f-8dd2-c072f4d194ba` (`anzi.sluga@gmail.com`): `role = 'admin'`, `emailVerified = f`, **0 Passkeys**.
