-- Sprint J1: READ-ONLY preview + safe cleanup SQL for the 10 legacy dev seed rows in cadastre.etn_sales.
-- DO NOT RUN AUTOMATICALLY. Review SELECT output first, take a table snapshot/backup, then run DELETE.

-- =============================================================================
-- 1. READ-ONLY PREVIEW (run this first on geopodatki_geo)
-- =============================================================================
SELECT
  id,
  external_tx_id,
  property_type,
  statistical_district,
  ko_id,
  price_eur,
  price_eur_m2,
  contract_date,
  snapshot_id,
  updated_at
FROM cadastre.etn_sales
WHERE external_tx_id ~* '^(seed|demo|test|mock|dev)'
   OR external_tx_id NOT SIMILAR TO '[0-9]+'
ORDER BY updated_at ASC, external_tx_id ASC;

-- Verify exact count before cleanup:
SELECT count(*)::int AS candidate_seed_rows
FROM cadastre.etn_sales
WHERE external_tx_id ~* '^(seed|demo|test|mock|dev)'
   OR external_tx_id NOT SIMILAR TO '[0-9]+';

-- =============================================================================
-- 2. SAFE CLEANUP (ONLY after confirming exactly 10 rows above & backup exists)
-- =============================================================================
-- BEGIN;
-- DELETE FROM cadastre.etn_sales
-- WHERE external_tx_id ~* '^(seed|demo|test|mock|dev)'
--    OR external_tx_id NOT SIMILAR TO '[0-9]+';
-- -- Confirm row count = 10 before COMMIT!
-- COMMIT;
