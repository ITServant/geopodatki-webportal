# ADR-0007: Non-VAT Payer Regime (`nismo zavezanci za DDV`) & Threshold Switch

## Status

Accepted.

## Context

`geopodatki.si` launches as a Slovenian non-VAT payer (_nismo zavezanci za DDV_). Modeling 22 % SI DDV, VIES, OSS, or ZDDV-1 Art. 29 net/gross splits prematurely adds complexity and misstates unit economics (no input VAT deduction on gross costs, while keeping 100 % of consumer and B2B prices). At the same time, ZDavPR fiscalization (EOR on card payments) and ZIERDED e-invoicing (`1. 1. 2028`) still apply independently of VAT status, and crossing the annual VAT registration threshold (seeded at `60 000` EUR, _preveriti pri računovodji_) triggers mandatory registration mid-year.

## Decision

1. Model `pricing.price_version.tax_regime ∈ {'non_vat', 'vat'}` with `CHECK ((tax_regime = 'non_vat' AND vat_rate IS NULL) OR (tax_regime = 'vat' AND vat_rate > 0))` and `ops.order_ext.tax_regime`.
2. Launch with all `price_version` rows set to `tax_regime = 'non_vat'`, `vat_rate = NULL`, and render `Cena je končna. Nismo zavezanci za DDV.` on `/cenik/*` and invoices.
3. Monitor calendar-year cash-basis paid revenue via `ops.revenue_ytd` — summing `paid_at` cash receipts (including full upfront cash received for `Projektna zaloga` credit packs and 6-month prepaid plans) while strictly excluding `is_test_mode = true` orders — with early warning alerts in `admin.geopodatki.si` at `80 %` and `90 %` of the statutory `60.000 €` (`94. člen ZDDV-1`) small-business VAT threshold (`vat_threshold_eur`, _preveriti pri računovodji_).
4. Retain ZDavPR EOR fiscalization and ZIERDED readiness regardless of VAT status.

## Consequences

- Zero VAT, VIES, or OSS code paths at launch; +22 % / +25 %+ retained margin on consumer/B2B SKUs.
- Crossing the VAT threshold later requires only executing `tax_regime.switch` (publishing new `tax_regime = 'vat'` price versions and flipping the invoice template) with zero schema migration and zero impact on historical orders.
- All supplier/hosting/Stripe costs are modeled at gross cost (no input VAT deduction).

## Reversal cost

Minimal: transitioning to VAT-registered status is a planned data operation (`tax_regime.switch`), not an architectural reversal.
