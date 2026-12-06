-- Operator Control Plane (`ops.*`) & Pricing (`pricing.*`) Migration (`geopodatki_app`)

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS pricing;

CREATE TABLE IF NOT EXISTS ops.command (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command_name    text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  actor_id        text NOT NULL,
  actor_role      text NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL CHECK (status IN ('pending','awaiting_approval','executed','failed','rejected')),
  result          jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  executed_at     timestamptz
);

CREATE TABLE IF NOT EXISTS ops.command_event (
  id          bigserial PRIMARY KEY,
  command_id  uuid NOT NULL REFERENCES ops.command(id),
  event_type  text NOT NULL,
  actor_id    text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION ops.forbid_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only / immutable', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS ops_command_event_immutable ON ops.command_event;
CREATE TRIGGER ops_command_event_immutable
  BEFORE UPDATE OR DELETE ON ops.command_event
  FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

CREATE TABLE IF NOT EXISTS ops.command_approval (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id    uuid NOT NULL REFERENCES ops.command(id),
  approver_id   text NOT NULL,
  self_approved boolean NOT NULL DEFAULT false,
  decision      text NOT NULL CHECK (decision IN ('approved','rejected')),
  reason        text,
  decided_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (approver_id <> ''),
  UNIQUE (command_id, approver_id)
);

CREATE TABLE IF NOT EXISTS ops.order_ext (
  order_id         uuid PRIMARY KEY,
  tax_regime       text NOT NULL CHECK (tax_regime IN ('non_vat','vat')),
  payment_method   text NOT NULL CHECK (payment_method IN ('card','bank_transfer')),
  payment_state    text NOT NULL CHECK (payment_state IN ('pending','awaiting_bank_transfer','paid','failed','refunded')),
  price_version_id uuid NOT NULL,
  acquisition      jsonb NOT NULL DEFAULT '{}'::jsonb,
  company_id       uuid,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.policy (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO ops.policy (key, value, updated_by)
VALUES
  ('refund_approval_threshold_eur', '500'::jsonb, 'system'),
  ('refund_auto_limit_eur', '50'::jsonb, 'system'),
  ('bank_transfer_term_days', '15'::jsonb, 'system'),
  ('dxf_fair_use_per_day', '200'::jsonb, 'system'),
  ('vat_threshold_eur', '60000'::jsonb, 'system'),
  ('vat_threshold_alert_pct', '80'::jsonb, 'system'),
  ('require_second_approver', 'false'::jsonb, 'system')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS ops.company (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name          text NOT NULL,
  normalized_name     text NOT NULL,
  tax_number          text,
  is_vat_payer        boolean,
  registration_number text,
  legal_form          text,
  address             text,
  postal_code         text,
  city                text,
  country_code        char(2) NOT NULL DEFAULT 'SI',
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','verified','rejected','stale')),
  source              text NOT NULL CHECK (source IN ('manual','prs_public','customer_self','import')),
  verified_by         text,
  verified_at         timestamptz,
  contact_id          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (tax_number IS NULL OR country_code <> 'SI' OR tax_number ~ '^[0-9]{8}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS ops_company_country_tax_uidx
  ON ops.company (country_code, tax_number)
  WHERE tax_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS ops_company_normalized_name_trgm_idx
  ON ops.company USING gin (normalized_name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS pricing.product (
  sku        text PRIMARY KEY,
  segment    text NOT NULL CHECK (segment IN ('consumer','business','credits')),
  name_sl    text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pricing.price_version (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku            text NOT NULL REFERENCES pricing.product(sku),
  amount         numeric(10,2) NOT NULL CHECK (amount >= 0),
  currency       char(3) NOT NULL DEFAULT 'EUR',
  tax_regime     text NOT NULL CHECK (tax_regime IN ('non_vat','vat')),
  vat_rate       numeric(5,2),
  billing_period text CHECK (billing_period IN ('one_off','monthly','annual')),
  effective_from timestamptz NOT NULL DEFAULT now(),
  published_by   text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((tax_regime = 'non_vat' AND vat_rate IS NULL) OR (tax_regime = 'vat' AND vat_rate > 0))
);

DROP TRIGGER IF EXISTS pricing_price_version_immutable ON pricing.price_version;
CREATE TRIGGER pricing_price_version_immutable
  BEFORE UPDATE OR DELETE ON pricing.price_version
  FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

CREATE TABLE IF NOT EXISTS ops.offer (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token       text NOT NULL UNIQUE,
  company_id  uuid REFERENCES ops.company(id),
  status      text NOT NULL CHECK (status IN ('draft','sent','accepted','expired','cancelled')),
  valid_until timestamptz NOT NULL,
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.offer_line (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id         uuid NOT NULL REFERENCES ops.offer(id) ON DELETE CASCADE,
  price_version_id uuid NOT NULL REFERENCES pricing.price_version(id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  custom_note      text
);

CREATE TABLE IF NOT EXISTS pricing.promo (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE,
  discount_type   text NOT NULL CHECK (discount_type IN ('percent','fixed_eur')),
  discount_value  numeric(10,2) NOT NULL CHECK (discount_value > 0),
  max_redemptions integer,
  valid_from      timestamptz NOT NULL DEFAULT now(),
  valid_to        timestamptz,
  active          boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS pricing.promo_redemption (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_id    uuid NOT NULL REFERENCES pricing.promo(id),
  order_id    uuid NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (promo_id, order_id)
);

CREATE OR REPLACE VIEW ops.revenue_ytd AS
SELECT
  date_trunc('year', o.created_at) AS calendar_year,
  SUM(pv.amount)                   AS ytd_eur,
  COUNT(*)                         AS paid_orders
FROM ops.order_ext o
JOIN pricing.price_version pv ON pv.id = o.price_version_id
WHERE o.payment_state = 'paid'
GROUP BY 1;

INSERT INTO pricing.product (sku, segment, name_sl)
VALUES
  ('summary_free', 'consumer', 'Brezplačni informativni povzetek'),
  ('pdf_report', 'consumer', 'Poročilo o nepremičnini (PDF)'),
  ('dxf_only', 'consumer', 'Geodetski izvoz DXF + GPKG'),
  ('bundle_pdf_dxf', 'consumer', 'Paket: Poročilo + DXF + GPKG'),
  ('pack_3_bundles', 'consumer', 'Paket 3 × (Poročilo + DXF + GPKG)'),
  ('b2b_pro_monthly', 'business', 'Pro (mesečno)'),
  ('b2b_pro_plus_monthly', 'business', 'Pro+ (mesečno)'),
  ('b2b_studio_monthly', 'business', 'Studio (mesečno)'),
  ('credits_10', 'credits', 'Paket 10 kreditov'),
  ('credits_25', 'credits', 'Paket 25 kreditov')
ON CONFLICT (sku) DO NOTHING;

INSERT INTO pricing.price_version (sku, amount, currency, tax_regime, vat_rate, billing_period, published_by)
SELECT v.sku, v.amount, 'EUR', 'non_vat', NULL, v.billing_period, 'system'
FROM (
  VALUES
    ('summary_free', 0.00, 'one_off'),
    ('pdf_report', 14.90, 'one_off'),
    ('dxf_only', 9.90, 'one_off'),
    ('bundle_pdf_dxf', 19.90, 'one_off'),
    ('pack_3_bundles', 49.00, 'one_off'),
    ('b2b_pro_monthly', 49.00, 'monthly'),
    ('b2b_pro_plus_monthly', 99.00, 'monthly'),
    ('b2b_studio_monthly', 189.00, 'monthly'),
    ('credits_10', 129.00, 'one_off'),
    ('credits_25', 289.00, 'one_off')
) AS v(sku, amount, billing_period)
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv WHERE pv.sku = v.sku
);
