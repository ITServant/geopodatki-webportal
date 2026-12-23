-- Sprint A — Minimax test draft audit trail columns & status CHECK widening (`ops.accounting_outbox`).
-- Idempotent additive migration. Safe to leave in DB if app/worker code rolls back.
BEGIN;

ALTER TABLE ops.accounting_outbox
  ADD COLUMN IF NOT EXISTS external_ref text,
  ADD COLUMN IF NOT EXISTS external_request_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS minimax_org_id text,
  ADD COLUMN IF NOT EXISTS document_stage text,
  ADD COLUMN IF NOT EXISTS last_http_status integer,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;

DO $$
DECLARE c name;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'ops.accounting_outbox'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE ops.accounting_outbox DROP CONSTRAINT IF EXISTS %I', c);
  END LOOP;
END $$;

ALTER TABLE ops.accounting_outbox
  ADD CONSTRAINT accounting_outbox_status_check
  CHECK (status IN ('pending', 'processing', 'draft_created', 'synced', 'awaiting_eor', 'failed', 'dead_letter'));

COMMIT;
