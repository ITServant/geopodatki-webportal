-- S30–S34 additive ops & pricing schema (non_vat regime preserved)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Contact Inbox (S30) — replaces CRM-only write so mod-crm (signed kernel) stays untouched
CREATE TABLE IF NOT EXISTS ops.contact_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'splosno'
    CHECK (category IN ('splosno', 'narocilo', 'b2b_ponudba', 'podatki_opn', 'pravno_gdpr', 'tehnicno')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'resolved', 'archived')),
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  company_name text,
  subject text NOT NULL,
  message text NOT NULL,
  ko_id integer,
  parcel_number text,
  source_path text,
  user_id text,
  crm_contact_id uuid,
  ip_hash text,
  assigned_to text,
  internal_notes text,
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_contact_message_status_idx
  ON ops.contact_message (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_contact_message_email_idx
  ON ops.contact_message (lower(email), created_at DESC);

-- 2. Persistent Saved Parcels (S30/S32) — replaces/syncs localStorage gp_workspace_parcels_v1
CREATE TABLE IF NOT EXISTS ops.saved_parcel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  parcel_eid text NOT NULL,
  ko_id integer NOT NULL,
  ko_name text,
  parcel_number text NOT NULL,
  municipality text,
  area_m2 numeric(12, 2),
  label text,
  notes text,
  merged_group_id text,
  watch_alerts boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ko_id, parcel_number)
);

CREATE INDEX IF NOT EXISTS ops_saved_parcel_user_idx
  ON ops.saved_parcel (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS ops_saved_parcel_eid_idx
  ON ops.saved_parcel (parcel_eid);

-- 3. Partner Branding for Pro+ Co-Branding & Studio White-Labeling (S32/S33)
CREATE TABLE IF NOT EXISTS ops.partner_brand (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL UNIQUE,
  company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'co_brand'
    CHECK (mode IN ('co_brand', 'white_label')),
  display_name text NOT NULL,
  subtitle text,
  footer_contact text,
  accent_hex char(7) NOT NULL DEFAULT '#B4532A'
    CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  logo_s3_key text,
  logo_mime text CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg', 'image/webp')),
  logo_bytes integer CHECK (logo_bytes IS NULL OR (logo_bytes > 0 AND logo_bytes <= 524288)),
  logo_width_px integer,
  logo_height_px integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Transactional Accounting & Minimax Outbox (S34)
CREATE TABLE IF NOT EXISTS ops.accounting_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES ops.order_ext(order_id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE,
  invoice_number text,
  payment_method text NOT NULL CHECK (payment_method IN ('card', 'bank_transfer')),
  tax_regime text NOT NULL DEFAULT 'non_vat' CHECK (tax_regime IN ('non_vat', 'vat')),
  amount_eur numeric(10, 2) NOT NULL CHECK (amount_eur >= 0),
  sync_tier text NOT NULL DEFAULT 'tier_a_direct'
    CHECK (sync_tier IN ('tier_a_direct', 'tier_b_aggregate_posting')),
  eor_code text,
  zois_code text,
  revolut_tx_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'synced', 'awaiting_eor', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  minimax_external_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_accounting_outbox_poll_idx
  ON ops.accounting_outbox (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');

-- 5. Persistent Stripe Webhook Event Deduplication & Order Subscription Metadata (S32/S34)
CREATE TABLE IF NOT EXISTS ops.stripe_webhook_event (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  order_id uuid REFERENCES ops.order_ext(order_id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS stripe_customer_id text,
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text,
  ADD COLUMN IF NOT EXISTS stripe_invoice_id text,
  ADD COLUMN IF NOT EXISTS subscription_status text
    CHECK (subscription_status IS NULL OR subscription_status IN ('active', 'past_due', 'canceled', 'incomplete', 'trialing')),
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dunning_stage integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dunning_last_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS revolut_tx_id text,
  ADD COLUMN IF NOT EXISTS municipality_code text,
  ADD COLUMN IF NOT EXISTS deep_opn_applied boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS ops_order_ext_stripe_sub_idx
  ON ops.order_ext (stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ops_order_ext_user_state_idx
  ON ops.order_ext (user_id, payment_state, created_at DESC);

-- 6. Idempotent Per-Parcel Monthly Quota Ledger (prevents double-charging re-downloads, S31)
CREATE TABLE IF NOT EXISTS ops.b2b_usage_parcel_log (
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  period_ym char(7) NOT NULL,
  parcel_eid text NOT NULL,
  user_id text,
  first_unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_ym, parcel_eid)
);

-- 7. Pricing Catalog Updates (S31 — non_vat regime, immutable price_version append-only!)
INSERT INTO pricing.product (sku, segment, name_sl, active) VALUES
  ('bundle_deep_opn', 'consumer', 'Celoten paket z globinskim OPN (mestna občina)', true),
  ('b2b_pro_annual', 'business', 'Pro (letna naročnina, -20 %)', true),
  ('b2b_pro_plus_annual', 'business', 'Pro+ (letna naročnina, -20 %)', true),
  ('b2b_studio_annual', 'business', 'Studio (letna naročnina, -20 %)', true),
  ('topup_pro_single', 'business', 'Dokup paketa — naročnik Pro', true),
  ('topup_pro_plus_single', 'business', 'Dokup paketa — naročnik Pro+', true),
  ('topup_studio_single', 'business', 'Dokup paketa — naročnik Studio', true)
ON CONFLICT (sku) DO UPDATE SET name_sl = EXCLUDED.name_sl, active = EXCLUDED.active;

-- Ensure price_version_check allows annual B2B amounts up to 10000.00 EUR and non_vat NULL/0 vat_rate
ALTER TABLE pricing.price_version DROP CONSTRAINT IF EXISTS price_version_check;
ALTER TABLE pricing.price_version
  ADD CONSTRAINT price_version_check CHECK (
    amount >= 0 AND amount <= 10000.00
    AND ((tax_regime = 'non_vat' AND (vat_rate IS NULL OR vat_rate = 0)) OR (tax_regime = 'vat' AND vat_rate > 0))
  );

-- Append new immutable price versions (only if exact current amount not yet published)
INSERT INTO pricing.price_version (sku, amount, currency, tax_regime, vat_rate, billing_period, published_by)
SELECT v.sku, v.amount, 'EUR', 'non_vat', NULL::numeric, v.billing_period, 's31-migration'
FROM (VALUES
  ('bundle_deep_opn',       39.00::numeric, 'one_off'),
  ('b2b_studio_monthly',   199.00::numeric, 'monthly'),
  ('b2b_pro_annual',       470.40::numeric, 'annual'),
  ('b2b_pro_plus_annual',  950.40::numeric, 'annual'),
  ('b2b_studio_annual',   1910.40::numeric, 'annual'),
  ('topup_pro_single',      19.00::numeric, 'one_off'),
  ('topup_pro_plus_single', 14.00::numeric, 'one_off'),
  ('topup_studio_single',    9.00::numeric, 'one_off')
) AS v(sku, amount, billing_period)
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv
  WHERE pv.sku = v.sku AND pv.amount = v.amount AND pv.billing_period = v.billing_period
);
