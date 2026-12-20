-- Sprint C (Phase 1) — OPN Staging, Dataset Pointer & Synthetic EID Cleanup (`geopodatki-geo-db`)
-- Idempotent (IF NOT EXISTS / safe DELETE / conditional duplicate cleanup).
-- Source of truth: docs/architecture/S70_SPRINT_C_EXECUTION_PLAN.md § Phase 1.

CREATE SCHEMA IF NOT EXISTS opn;

-- 1. Active OPN dataset version pointer (single-row invariant)
CREATE TABLE IF NOT EXISTS opn.dataset_pointer (
  id              smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  dataset_version text NOT NULL,
  row_count       integer NOT NULL DEFAULT 0,
  swapped_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      text NOT NULL DEFAULT 'system'
);

-- 2. Staging table for atomic OPN EUP zone swap (no ST_Union merge on conflict)
CREATE TABLE IF NOT EXISTS cadastre.opn_eup_zones_stg
  (LIKE cadastre.opn_eup_zones INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

-- 3. Remove synthetic duplicate cadastre.parcels rows:
--    - hyphenated synthetic IDs matching '^\d+-' (e.g., '1733-500/1')
--    - synthetic fallback EIDs matching '10010000%00001' (MapPortalClient fallback, <18 chars)
DELETE FROM cadastre.parcels
WHERE eid ~ '^\d+-'
   OR (eid LIKE '10010000%00001' AND length(eid) < 18);

-- 4. Remove any remaining stale duplicate (ko_id, parcel_number) rows, keeping the
--    newest row (preferring longer/numeric GURS EID, then highest ctid).
DELETE FROM cadastre.parcels p
USING (
  SELECT ctid
  FROM (
    SELECT
      ctid,
      row_number() OVER (
        PARTITION BY ko_id, parcel_number
        ORDER BY (eid ~ '^[0-9]+$') DESC, length(eid) DESC, ctid DESC
      ) AS rn
    FROM cadastre.parcels
  ) ranked
  WHERE ranked.rn > 1
) dup
WHERE p.ctid = dup.ctid;

-- 5. Partial unique index on real parcels (ko_id, parcel_number)
CREATE UNIQUE INDEX IF NOT EXISTS uq_cadastre_parcels_ko_parcel_number
  ON cadastre.parcels (ko_id, parcel_number)
  WHERE eid ~ '^[0-9]+$';

-- 6. Unique index on staging table matching production
CREATE UNIQUE INDEX IF NOT EXISTS opn_eup_zones_stg_municipality_code_eup_code_nrp_code_key
  ON cadastre.opn_eup_zones_stg (municipality_code, eup_code, nrp_code);
