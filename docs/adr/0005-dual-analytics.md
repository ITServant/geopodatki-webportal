# ADR-0005: Dual Analytics: Anonymized Umami + Cookie-Free Checkout Attribution

## Status

Accepted.

## Context

Waitlist and checkout conversion attribution (`utm_*`, `referrer`) is needed for channel ROI, while public browsing must respect ePrivacy/GDPR without forcing cookie banners to break attribution on legitimate purchases.

## Decision

Use a dual analytics model:

1. Behavioral analytics via anonymized Umami (`@itservant/mod-telemetry`, gated by `@itservant/mod-consent`).
2. Cookie-free `acquisition` capture (`utm_*` + referrer) passed at checkout into `ops.order_ext.acquisition` and Stripe metadata (`order_id`, `price_version_id`, `acquisition`), with `utm_*` also captured on waitlist submissions.

## Consequences

- Accurate order-level attribution without tracking cookies or third-party ad pixels.
- Enforced by CI attribution presence gate.

## Reversal cost

Low: `acquisition` is a JSONB metadata field on `ops.order_ext` and Stripe checkout metadata; removing or extending it requires no schema migration.
