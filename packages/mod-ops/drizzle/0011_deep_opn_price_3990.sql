INSERT INTO pricing.price_version (sku, amount, currency, tax_regime, vat_rate, billing_period, published_by)
SELECT 'bundle_deep_opn', 39.90::numeric, 'EUR', 'non_vat', NULL::numeric, 'one_off', 'deep-opn-3990-migration'
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv
  WHERE pv.sku = 'bundle_deep_opn' AND pv.amount = 39.90::numeric AND pv.billing_period = 'one_off'
);
