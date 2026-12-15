-- Sprint A (Track A1): Payment integrity, idempotent payment events, and webhook processing state

ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS amount_charged_cents integer,
  ADD COLUMN IF NOT EXISTS currency char(3) NOT NULL DEFAULT 'EUR',
  ADD COLUMN IF NOT EXISTS buyer_email_normalized text,
  ADD COLUMN IF NOT EXISTS paid_via text,
  ADD COLUMN IF NOT EXISTS payment_evidence jsonb,
  ADD COLUMN IF NOT EXISTS access_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS zvpot1_waiver_at timestamptz,
  ADD COLUMN IF NOT EXISTS deep_opn_dataset_version text,
  ADD COLUMN IF NOT EXISTS deep_opn_covered_eids text[];

UPDATE ops.order_ext o
SET amount_charged_cents = COALESCE(ROUND(pv.amount * 100)::int, 0)
FROM pricing.price_version pv
WHERE o.price_version_id = pv.id
  AND o.amount_charged_cents IS NULL;

UPDATE ops.order_ext
SET buyer_email_normalized = lower(trim(acquisition->>'buyerEmail'))
WHERE buyer_email_normalized IS NULL
  AND acquisition->>'buyerEmail' IS NOT NULL
  AND trim(acquisition->>'buyerEmail') <> '';

CREATE TABLE IF NOT EXISTS ops.payment_event (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES ops.order_ext(order_id) ON DELETE RESTRICT,
  kind text NOT NULL,
  external_id text NOT NULL UNIQUE,
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ops_payment_event_order_id
  ON ops.payment_event (order_id);

CREATE TABLE IF NOT EXISTS ops.payment_audit (
  id bigserial PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  order_id uuid,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ops.stripe_webhook_event
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'received',
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS stripe_created_at timestamptz;
