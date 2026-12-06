# ADR-0003: Immutable `pricing.price_version` & `tax_regime` Versioning

## Status

Accepted.

## Context

Editing product prices or tax rules in place corrupts historical orders, custom offers, and accounting reconciliation, especially across a future transition from non-VAT (`nismo zavezanci za DDV`) to VAT-registered status.

## Decision

Store products in `pricing.product` and all prices in `pricing.price_version` (`amount`, `currency`, `tax_regime ∈ {'non_vat', 'vat'}`, `vat_rate`, `billing_period`, `effective_from`), protected by a PostgreSQL trigger blocking `UPDATE` and `DELETE`. Every order (`ops.order_ext.price_version_id`) and offer line (`ops.offer_line.price_version_id`) binds an immutable `price_version_id`. Price or tax-regime changes publish a new row via `price_version.publish` or `tax_regime.switch`. Public `/cenik/*` pages read exclusively from `pricing.price_version`; MDX files may not hardcode EUR prices.

## Consequences

- Historical orders, invoices, and offers always render the exact price and `tax_regime` valid at checkout time.
- Switching from `non_vat` to `vat` is a data publication (`tax_regime.switch`), not a schema migration.

## Reversal cost

Low-to-Medium: historical `price_version_id` foreign keys can remain intact, though removing immutability triggers would sacrifice historical price integrity.
