-- Sprint G1 — Company member roles upgrade & accounting_outbox dismissed status.
-- Idempotent migration (DO $$ guards, safe to re-run).
-- Preserves idx_company_member_single_active_owner intact.

BEGIN;

-- 1. ops.company_member: extend role CHECK to ('owner', 'admin', 'moderator', 'member')
--    and migrate existing 'manager' rows to 'admin'.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'ops.company_member'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE ops.company_member DROP CONSTRAINT %I', rec.conname);
  END LOOP;
END $$;

UPDATE ops.company_member
SET role = 'admin'
WHERE role = 'manager';

ALTER TABLE ops.company_member
  ADD CONSTRAINT company_member_role_check
  CHECK (role IN ('owner', 'admin', 'moderator', 'member'));

-- Ensure partial unique index for single active owner remains present.
CREATE UNIQUE INDEX IF NOT EXISTS idx_company_member_single_active_owner
  ON ops.company_member (company_id)
  WHERE role = 'owner' AND status = 'active';

-- 2. ops.accounting_outbox: allow 'dismissed' status for single-row operator cleanup
--    of stale sandbox_noop test rows.
DO $$
DECLARE
  c name;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'ops.accounting_outbox'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE ops.accounting_outbox DROP CONSTRAINT IF EXISTS %I', c);
  END LOOP;
END $$;

ALTER TABLE ops.accounting_outbox
  ADD CONSTRAINT accounting_outbox_status_check
  CHECK (status IN ('pending', 'processing', 'draft_created', 'synced', 'awaiting_eor', 'failed', 'dead_letter', 'dismissed'));

COMMIT;
