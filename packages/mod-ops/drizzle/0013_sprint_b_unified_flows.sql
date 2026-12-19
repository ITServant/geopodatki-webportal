-- Sprint B (B0) — Unified Flows: P0 Integrity & Schema Hotfixes (`geopodatki_app`)
-- Idempotent (IF NOT EXISTS / DO $$ guards). Source of truth:
-- docs/architecture/unified-flows-and-erp-blueprint.md §8 (B0) + locked §7.2 defaults.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Expand ops.order_ext.payment_state CHECK (D3)
--    Runtime already writes expired/expired_unpaid/partially_refunded/disputed/cancelled
--    (webhook/route.ts, sepa-proforma-lifecycle.ts, mark-order-paid.ts); the DB rejected them.
DO $$
DECLARE
  cname text;
BEGIN
  SELECT conname INTO cname
  FROM pg_constraint
  WHERE conrelid = 'ops.order_ext'::regclass
    AND contype = 'c'
    AND conname LIKE 'order_ext_payment_state%';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE ops.order_ext DROP CONSTRAINT %I', cname);
  END IF;
  ALTER TABLE ops.order_ext
    ADD CONSTRAINT order_ext_payment_state_check
    CHECK (payment_state IN (
      'pending', 'awaiting_bank_transfer', 'expired', 'expired_unpaid',
      'paid', 'failed', 'partially_refunded', 'refunded', 'disputed', 'cancelled'
    ));
END $$;

-- 2. ops.order_ext: RF payment reference + inbox-proof claim marker (blueprint §3.1)
ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS payment_reference_rf text,
  ADD COLUMN IF NOT EXISTS claimed_user_id text;

CREATE INDEX IF NOT EXISTS idx_order_ext_payment_reference_rf
  ON ops.order_ext (payment_reference_rf)
  WHERE payment_reference_rf IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_ext_claimed_user_id
  ON ops.order_ext (claimed_user_id)
  WHERE claimed_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_ext_buyer_email_unclaimed
  ON ops.order_ext (buyer_email_normalized, payment_state)
  WHERE claimed_user_id IS NULL;

-- 3. Sequence backing ISO 11649 RF references (SEPA proforma, D13)
CREATE SEQUENCE IF NOT EXISTS ops.payment_reference_seq START 1;

-- 4. Multi-seat B2B membership + append-only actor audit trail (blueprint §3.2)
CREATE TABLE IF NOT EXISTS ops.company_member (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  user_id           text,                                -- NULL while status = 'invited'
  invited_email     text NOT NULL,                        -- normalized lowercase
  role              text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  status            text NOT NULL CHECK (status IN ('active', 'invited', 'revoked')),
  invite_token_hash text,
  invited_by        text NOT NULL,
  invited_at        timestamptz NOT NULL DEFAULT now(),
  accepted_at       timestamptz,
  revoked_at        timestamptz,
  UNIQUE (company_id, invited_email)
);
CREATE INDEX IF NOT EXISTS idx_company_member_user
  ON ops.company_member (user_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS ops.company_audit_log (
  id            bigserial PRIMARY KEY,
  company_id    uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  actor_user_id text NOT NULL,
  action        text NOT NULL,
  target_ref    text,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_company_audit_log_company
  ON ops.company_audit_log (company_id, created_at DESC);

-- 5. Permanent per-parcel unlock idempotency (D11; on-parcel vpogled redemption, blueprint §3.3)
CREATE TABLE IF NOT EXISTS ops.parcel_unlock (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_key              text NOT NULL,
  company_id             uuid REFERENCES ops.company(id) ON DELETE CASCADE,
  user_id                text,
  actor_user_id          text NOT NULL,
  parcel_eid             text NOT NULL,
  tier_includes_deep_opn boolean NOT NULL DEFAULT false,
  source                 text NOT NULL CHECK (source IN ('subscription', 'credit_pack', 'order')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope_key, parcel_eid)
);
CREATE INDEX IF NOT EXISTS idx_parcel_unlock_parcel_eid
  ON ops.parcel_unlock (parcel_eid);
CREATE INDEX IF NOT EXISTS idx_parcel_unlock_scope
  ON ops.parcel_unlock (scope_key, created_at DESC);

-- 6. Post-delivery email attestation (unified mailer, §1.1 email_sent_at ownership)
CREATE TABLE IF NOT EXISTS ops.email_delivery_log (
  dedupe_key          text PRIMARY KEY,
  to_email            text NOT NULL,
  template            text,
  provider_message_id text,
  sent_at             timestamptz NOT NULL DEFAULT now(),
  error               text
);
CREATE INDEX IF NOT EXISTS idx_email_delivery_log_sent_at
  ON ops.email_delivery_log (sent_at DESC);

-- 7. Unmatched SEPA bank-transfer inbox (Revolut reconciler / manual review)
CREATE TABLE IF NOT EXISTS ops.unmatched_bank_tx (
  id               bigserial PRIMARY KEY,
  tx_id            text NOT NULL UNIQUE,
  amount_cents     integer NOT NULL CHECK (amount_cents >= 0),
  currency         char(3) NOT NULL DEFAULT 'EUR',
  reference        text,
  account_id       text,
  raw              jsonb NOT NULL DEFAULT '{}'::jsonb,
  matched_order_id uuid REFERENCES ops.order_ext(order_id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'matched', 'flagged', 'ignored')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_unmatched_bank_tx_status
  ON ops.unmatched_bank_tx (status, created_at DESC);

-- 8. Actor audit on credit_pack_ledger (blueprint §3.2); backfill then tighten
ALTER TABLE ops.credit_pack_ledger
  ADD COLUMN IF NOT EXISTS actor_user_id text;

UPDATE ops.credit_pack_ledger l
SET actor_user_id = COALESCE(b.user_id, 'system')
FROM ops.credit_pack_balance b
WHERE l.pack_id = b.id
  AND l.actor_user_id IS NULL;

UPDATE ops.credit_pack_ledger
SET actor_user_id = 'system'
WHERE actor_user_id IS NULL;

ALTER TABLE ops.credit_pack_ledger
  ALTER COLUMN actor_user_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_credit_pack_ledger_actor
  ON ops.credit_pack_ledger (actor_user_id)
  WHERE actor_user_id <> 'system';

-- 9. Rolling 12-month revenue view — locked §7.2 default (statutory 60.000 € window).
--    Column names kept backward-compatible so the Control Plane API keeps working.
DROP VIEW IF EXISTS ops.revenue_ytd;
CREATE VIEW ops.revenue_ytd AS
SELECT
  now() - interval '12 months'                 AS window_start,
  now()                                        AS window_end,
  date_trunc('year', now())                    AS calendar_year,
  EXTRACT(YEAR FROM now() AT TIME ZONE 'Europe/Ljubljana')::int AS tax_year,
  COALESCE(SUM(pv.amount), 0)::numeric(12, 2)  AS ytd_eur,
  COUNT(*)::int                                AS paid_orders,
  COUNT(*)::int                                AS paid_orders_count
FROM ops.order_ext oe
JOIN pricing.price_version pv ON pv.id = oe.price_version_id
WHERE oe.paid_at IS NOT NULL
  AND oe.paid_at >= now() - interval '12 months'
  AND COALESCE(oe.is_test_mode, false) = false;