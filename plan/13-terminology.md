# 13 — Platform Terminology & Internationalization

## 1. Universal Domain Terminology

The following definitions are standardized across the platform kernel and all modules:

- **Cart Item**: Server-resolved snapshot of a line item (`lineId`, `basePriceCents`, `quantity`, `taxCategory`).
- **Checkout Line Input**: Untrusted client-submitted selection (`itemId`, `quantity`, option keys). Never carries pricing.
- **Adjustment**: A deterministic modification to an order (discount, fee, surcharge) with explicit tax allocation.
- **Component**: A display / credit-note breakdown element derived from rate bucket allocation.
- **Rate Bucket**: Aggregated net, vat, and gross amounts grouped by unique tax category.
- **Config Envelope**: Canonical JSON containing module configuration, signed with an Ed25519 trust chain.
- **Epoch**: Monotonically increasing configuration sequence number.

## 2. Core I18n Structural Rules

1. **Locale-Prefixed Routing**: All client routes must reside under `/[locale]/` (`/sl/`, `/it/`, `/en/`). Unprefixed root redirects based on `Accept-Language` or preferred locale cookie.
2. **Translation Key Fallback Ban**: Translation keys must never fall back across languages at runtime (e.g., serving English text on an Italian route). Missing translations fail Gate S6.
3. **Sector Glossary Separation**: Sector-specific terminology (hospitality dishes, culinary allergens, off-plan real estate terms) lives strictly in downstream tenant dictionaries.
