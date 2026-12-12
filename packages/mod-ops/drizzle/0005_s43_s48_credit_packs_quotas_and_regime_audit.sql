-- S43–S48 Credit Packs, Tightened B2B Quotas, FURS Open Data Registry, 3-Level Billing & Sandbox Isolation
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Projektna zaloga Credit Packs (ops.credit_pack_balance & ops.credit_pack_ledger)
CREATE TABLE IF NOT EXISTS ops.credit_pack_balance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  company_id uuid REFERENCES ops.company(id),
  price_version_id uuid NOT NULL REFERENCES pricing.price_version(id),
  sku text NOT NULL,
  credits_total integer NOT NULL CHECK (credits_total > 0),
  credits_remaining integer NOT NULL CHECK (credits_remaining >= 0 AND credits_remaining <= credits_total),
  order_id uuid UNIQUE REFERENCES ops.order_ext(order_id),
  is_test_mode boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_credit_pack_balance_user_idx
  ON ops.credit_pack_balance (user_id, is_test_mode, expires_at);

CREATE TABLE IF NOT EXISTS ops.credit_pack_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES ops.credit_pack_balance(id) ON DELETE CASCADE,
  parcel_eid text NOT NULL,
  delta integer NOT NULL,
  reversed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_pack_active_unlock
  ON ops.credit_pack_ledger (pack_id, parcel_eid)
  WHERE delta < 0 AND reversed_at IS NULL;

-- 2. B2B DXF Overage Metering (ops.b2b_usage_monthly)
ALTER TABLE ops.b2b_usage_monthly
  ADD COLUMN IF NOT EXISTS dxf_overage_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dxf_overage_unit_eur numeric(6, 2) NOT NULL DEFAULT 0.60;

-- 3. Zero-AJPES FURS Open Data Registry (strictly legal entities — never natural-person s.p.)
CREATE TABLE IF NOT EXISTS ops.furs_registry (
  tax_id text PRIMARY KEY,
  registration_no text,
  name text NOT NULL,
  name_normalized text NOT NULL,
  address text,
  postal_code text,
  city text,
  legal_form text,
  is_vat_payer boolean NOT NULL DEFAULT false,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_furs_registry_name_trgm_idx
  ON ops.furs_registry USING GIN (name_normalized gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ops_furs_registry_reg_no_idx
  ON ops.furs_registry (registration_no);

-- 4. 3-Level Billing: Customer Company Book (ops.user_company) & Subscription (ops.subscription)
CREATE TABLE IF NOT EXISTS ops.user_company (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, company_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_company_default
  ON ops.user_company (user_id)
  WHERE is_default = true;

CREATE TABLE IF NOT EXISTS ops.subscription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  billing_company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  stripe_subscription_id text UNIQUE,
  sku text NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'past_due', 'canceled', 'incomplete', 'trialing')),
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  is_test_mode boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ops.subscription
  ADD COLUMN IF NOT EXISTS billing_company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT false;

-- 5. Order Lifecycle, 3-Level Billing Snapshot, Immutability & Test Isolation (ops.order_ext, ops.accounting_outbox)
ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS parent_order_id uuid REFERENCES ops.order_ext(order_id),
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS proforma_status text
    CHECK (proforma_status IS NULL OR proforma_status IN ('not_applicable', 'awaiting_payment', 'reminded', 'paid', 'expired')),
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text,
  ADD COLUMN IF NOT EXISTS billing_company_id uuid REFERENCES ops.company(id),
  ADD COLUMN IF NOT EXISTS billing_snapshot_json jsonb,
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_ext_stripe_pi
  ON ops.order_ext (stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_order_ext_paid_billing_snapshot'
      AND conrelid = 'ops.order_ext'::regclass
  ) THEN
    ALTER TABLE ops.order_ext
      ADD CONSTRAINT chk_order_ext_paid_billing_snapshot
      CHECK (paid_at IS NULL OR billing_snapshot_json IS NOT NULL) NOT VALID;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops.fn_enforce_order_billing_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (OLD.paid_at IS NOT NULL OR OLD.proforma_status = 'paid') THEN
    IF NEW.billing_company_id IS DISTINCT FROM OLD.billing_company_id
       OR NEW.billing_snapshot_json IS DISTINCT FROM OLD.billing_snapshot_json THEN
      RAISE EXCEPTION 'Cannot mutate billing_company_id or billing_snapshot_json on paid order %; issue a credit note instead', OLD.order_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_ext_billing_immutability ON ops.order_ext;
CREATE TRIGGER trg_order_ext_billing_immutability
  BEFORE UPDATE ON ops.order_ext
  FOR EACH ROW
  EXECUTE FUNCTION ops.fn_enforce_order_billing_immutability();

ALTER TABLE ops.accounting_outbox
  ADD COLUMN IF NOT EXISTS is_test_mode boolean NOT NULL DEFAULT false;

-- Update ops.revenue_ytd to exclude test-mode orders (ADR-0013)
DROP VIEW IF EXISTS ops.revenue_ytd;
CREATE VIEW ops.revenue_ytd AS
SELECT
  EXTRACT(YEAR FROM oe.paid_at AT TIME ZONE 'Europe/Ljubljana')::int AS tax_year,
  COALESCE(SUM(pv.amount), 0)::numeric(12,2) AS ytd_eur,
  COUNT(*)::int AS paid_orders_count
FROM ops.order_ext oe
JOIN pricing.price_version pv ON pv.id = oe.price_version_id
WHERE oe.paid_at IS NOT NULL
  AND oe.is_test_mode = false
GROUP BY 1;
