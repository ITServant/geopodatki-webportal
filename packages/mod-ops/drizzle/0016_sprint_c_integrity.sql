-- Sprint C (Phase 1) — Integrity, Roles, Consent & Lookup-Before-Create (`geopodatki_app`)
-- Idempotent (IF NOT EXISTS / DROP ... IF EXISTS / DO $$ guards).
-- Source of truth: docs/architecture/S70_SPRINT_C_EXECUTION_PLAN.md § Phase 1.

-- 1. ops.company_member: migrate role 'admin' -> 'manager', update CHECK constraint (D1)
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
SET role = 'manager'
WHERE role = 'admin';

ALTER TABLE ops.company_member
  ADD CONSTRAINT company_member_role_check
  CHECK (role IN ('owner', 'manager', 'member'));

-- 2. ops.company_member: enforce single active owner per company_id (D1)
CREATE UNIQUE INDEX IF NOT EXISTS idx_company_member_single_active_owner
  ON ops.company_member (company_id)
  WHERE role = 'owner' AND status = 'active';

-- 3. ops.company_audit_log: attach append-only trigger using existing ops.forbid_mutation() (D1)
DROP TRIGGER IF EXISTS ops_company_audit_log_immutable ON ops.company_audit_log;
CREATE TRIGGER ops_company_audit_log_immutable
  BEFORE UPDATE OR DELETE ON ops.company_audit_log
  FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

-- 4. ops.order_ext: ZVPot-1 consent evidence, country signals (D7), and nullable e-SLOG address
ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS consent_ip_hmac text,
  ADD COLUMN IF NOT EXISTS consent_text_sha256 text,
  ADD COLUMN IF NOT EXISTS buyer_country_card text,
  ADD COLUMN IF NOT EXISTS buyer_country_ip text,
  ADD COLUMN IF NOT EXISTS e_naslov text;

-- 5. ops.order_ext: block payment_method changes once payment_state <> 'pending'
--    or an ops.accounting_outbox row exists for order_id
CREATE OR REPLACE FUNCTION ops.fn_enforce_order_payment_method_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    IF OLD.payment_state <> 'pending' THEN
      RAISE EXCEPTION 'Cannot mutate payment_method on order % once payment_state is %',
        OLD.order_id, OLD.payment_state;
    END IF;
    IF EXISTS (
      SELECT 1 FROM ops.accounting_outbox ao WHERE ao.order_id = OLD.order_id
    ) THEN
      RAISE EXCEPTION 'Cannot mutate payment_method on order % once an accounting_outbox row exists',
        OLD.order_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_ext_payment_method_immutability ON ops.order_ext;
CREATE TRIGGER trg_order_ext_payment_method_immutability
  BEFORE UPDATE OF payment_method ON ops.order_ext
  FOR EACH ROW
  EXECUTE FUNCTION ops.fn_enforce_order_payment_method_immutability();

-- 6. ops.accounting_outbox: lookup-before-create idempotency columns
ALTER TABLE ops.accounting_outbox
  ADD COLUMN IF NOT EXISTS external_ref text,
  ADD COLUMN IF NOT EXISTS external_request_started_at timestamptz;
