-- Migration 0016 (feat/STAR-102-j-alpha-2-provenance-failclosed-ingest):
-- Additive pipeline run audit table for fail-closed staging-swap ingests.
-- Referenced by pipeline_run_id in derived metric provenance sidecars.
-- Idempotent: safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS cadastre.pipeline_run (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_key    text NOT NULL,
  source_register text NOT NULL,
  datum_stanja   date,
  started_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz,
  row_count      integer,
  prev_row_count integer,
  status         text NOT NULL CHECK (
    status IN ('running', 'swapped', 'aborted_drop', 'failed')
  ),
  error_text     text
);

CREATE INDEX IF NOT EXISTS idx_pipeline_run_dataset_started
  ON cadastre.pipeline_run (dataset_key, started_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cadastre.pipeline_run TO geopodatki_app;
  END IF;
END $$;

COMMIT;
