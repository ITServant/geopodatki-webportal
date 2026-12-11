# ADR-0006: Bank Transfer Checkout & Tokenized Custom Offers (`/ponudba/[token]`)

## Status

Accepted.

## Context

Slovenian B2B customers (geodetic firms, architects, agencies, municipalities) frequently pay by bank transfer (_nakazilo na TRR_) rather than credit card and require custom-quoted multi-seat or volume offers (`b2b_enterprise`, custom bundles).

## Decision

1. Extend `ops.order_ext` with `payment_method ∈ {'card', 'bank_transfer'}` and `payment_state ∈ {'pending', 'awaiting_bank_transfer', 'paid', 'failed', 'refunded'}`. Bank transfer orders (**`"SEPA nakazilo na račun podjetja"`**, avoiding `"TRR"` where paired with `LT06...` IBAN) enter `awaiting_bank_transfer` with `bank_transfer_term_days` (`15` days seeded in `ops.policy`), generate standard European **EPC QR (`BCD` SCT)** payment slips (alongside accountant confirmation), and settle via `order.mark_bank_paid` in `mod-ops`.
2. Support custom offers via `ops.offer` + `ops.offer_line` (binding `price_version_id`), exposed at `/ponudba/[token]` (`noindex`, `Disallow` in `robots.ts`) and managed via `offer.create`, `offer.send`, `offer.accept`.

## Consequences

- B2B and public-sector buyers can purchase without corporate cards.
- Custom offers remain price-versioned, auditable, and unindexed by search engines.

## Reversal cost

Low: disabling `bank_transfer` or `/ponudba/[token]` is a feature/policy toggle while retaining historical `ops.order_ext` and `ops.offer` rows.
