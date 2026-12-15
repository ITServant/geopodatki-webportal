-- Sprint S65: Seed pack_5, pack_10, and pdf_report_investor in pricing.product & pricing.price_version

INSERT INTO pricing.product (sku, segment, name_sl, active) VALUES
  ('pack_5', 'credits', 'Projektna zaloga 5× Celoten paket', true),
  ('pack_10', 'credits', 'Projektna zaloga 10× Celoten paket', true),
  ('pdf_report_investor', 'consumer', 'Investicijsko poročilo za stanovanje', true)
ON CONFLICT (sku) DO UPDATE SET
  segment = EXCLUDED.segment,
  name_sl = EXCLUDED.name_sl,
  active = EXCLUDED.active;

INSERT INTO pricing.price_version (sku, amount, currency, tax_regime, vat_rate, billing_period, published_by)
SELECT v.sku, v.amount, 'EUR', 'non_vat', NULL::numeric, v.billing_period, 's65-migration'
FROM (VALUES
  ('pack_5',               79.00::numeric, 'one_off'),
  ('pack_10',             139.00::numeric, 'one_off'),
  ('pdf_report_investor',  19.90::numeric, 'one_off')
) AS v(sku, amount, billing_period)
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv
  WHERE pv.sku = v.sku AND pv.amount = v.amount AND pv.billing_period = v.billing_period
);
