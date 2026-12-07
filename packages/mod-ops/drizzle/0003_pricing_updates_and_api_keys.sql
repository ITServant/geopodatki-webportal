-- Sprint S29: Seed b2b_pro_prepaid_6m, deactivate removed SKUs, add ops.promo_code & ops.api_key

UPDATE pricing.product
SET active = false
WHERE sku IN ('pack_3_bundles', 'credits_10', 'credits_25');

INSERT INTO pricing.product (sku, segment, name_sl, active)
VALUES ('b2b_pro_prepaid_6m', 'business', '6-mesečni predplačniški zakup Pro', true)
ON CONFLICT (sku) DO UPDATE
SET active = true,
    name_sl = EXCLUDED.name_sl;

INSERT INTO pricing.price_version (
  sku, amount, currency, tax_regime, vat_rate, billing_period, published_by
)
SELECT 'b2b_pro_prepaid_6m', 249.00, 'EUR', 'non_vat', NULL, 'one_off', 'system'
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv WHERE pv.sku = 'b2b_pro_prepaid_6m'
);

CREATE TABLE IF NOT EXISTS ops.promo_code (
  code         text PRIMARY KEY,
  discount_pct integer NOT NULL DEFAULT 100,
  max_uses     integer,
  used_count   integer NOT NULL DEFAULT 0,
  max_unlocks  integer NOT NULL DEFAULT 3,
  active       boolean NOT NULL DEFAULT true,
  expires_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.api_key (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       text NOT NULL,
  name          text NOT NULL,
  key_prefix    text NOT NULL,
  key_hash      text NOT NULL UNIQUE,
  request_count integer NOT NULL DEFAULT 0,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_api_key_user_idx
  ON ops.api_key (user_id, created_at DESC);
