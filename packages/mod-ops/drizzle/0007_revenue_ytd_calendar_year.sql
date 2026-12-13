-- Restore calendar_year (timestamptz) and paid_orders columns on ops.revenue_ytd
-- while preserving ADR-0013 test-mode exclusion and tax_year compatibility.

DROP VIEW IF EXISTS ops.revenue_ytd;
CREATE VIEW ops.revenue_ytd AS
SELECT
  date_trunc('year', oe.paid_at) AS calendar_year,
  EXTRACT(YEAR FROM oe.paid_at AT TIME ZONE 'Europe/Ljubljana')::int AS tax_year,
  COALESCE(SUM(pv.amount), 0)::numeric(12, 2) AS ytd_eur,
  COUNT(*)::int AS paid_orders,
  COUNT(*)::int AS paid_orders_count
FROM ops.order_ext oe
JOIN pricing.price_version pv ON pv.id = oe.price_version_id
WHERE oe.paid_at IS NOT NULL
  AND COALESCE(oe.is_test_mode, false) = false
GROUP BY 1, 2;
