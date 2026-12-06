# 02 — Architecture Decision Records (ADRs)

This document records the universal architectural decisions governing the core kernel and modular workspace packages.

> **`geopodatki.si` Project ADRs:** Project-specific ADRs (`0001-drop-strapi` through `0007-non-vat-regime`) live in [`docs/adr/`](../docs/adr/README.md).

## Universal Core Decisions

### ADR-001: Pure TypeScript Domain Layer

- **Context**: Mixing database queries, CMS API calls, and HTTP headers inside business rules caused high coupling and test brittleness downstream.
- **Decision**: Domain packages (`@repo/mod-commerce/domain`, `@repo/mod-geo/domain`, `@repo/mod-consent/domain`, `@repo/mod-forms/domain`) must be 100% pure TypeScript. Zero network I/O, zero database access, and zero reads of `process.env`.
- **Enforcement**: Gate S2 and S3 in CI.

### ADR-002: Hexagonal Ports & Adapters for Modularity

- **Context**: Downstream apps coupled cart and delivery logic directly to OSRM endpoints and database tables.
- **Decision**: Cross-module dependencies are forbidden. `@repo/mod-commerce` communicates with delivery and geo-routing solely through abstract server-side ports (`DeliveryQuoteProvider`, `CatalogResolver`, `DiscountResolver`). Concrete adapters are wired by the application shell.
- **Enforcement**: Gate S1 and ESLint domain import order rules.

### ADR-003: Deterministic Integer Currency & Pro-Rata Math (EU VAT Directive Art. 79)

- **Context**: Scalar discounting and floating-point arithmetic created rounding drift between displayed basket totals, tax breakdown sums, and invoice amounts.
- **Decision**: All money arithmetic operates in integer cents (`Cents` bounded by `MAX_CENTS`). VAT is computed once per tax rate bucket. Basket-wide discounts are apportioned via largest-remainder integer math (`allocateProRata`). Floating-point division and `Math.round` on money values are banned.
- **Enforcement**: Gate P7 (1,000 property runs + golden fixtures) and lint gate S16.

### ADR-004: Server-Authoritative Checkout Contract

- **Context**: Accepting line item prices or client-calculated totals in checkout payloads exposes systems to price forgery and VAT tampering.
- **Decision**: Checkout accepts item identifiers and option keys only (`CheckoutLineInputSchema`). The server re-resolves authoritative catalog pricing, tax categories, delivery quotes, and discounts. A mismatch with `expectedTotalGrossCents` returns HTTP `409 PRICE_CHANGED`.
- **Enforcement**: Gate P13.

### ADR-005: Ed25519-Signed Control Plane Envelopes

- **Context**: Centralized control planes can become single points of compromise if rogue or tampered configurations can alter payment gateways or security policies.
- **Decision**: Configuration is distributed as canonical JSON signed with Ed25519 root certificate chains. Tenants maintain a local Last-Known-Good (LKG) ring with atomic `rename(2)` and monotonic epoch floor ratchets. Security-critical parameters (C2) cannot be modified via envelope.
- **Enforcement**: Gate P14 and S13.

### ADR-006: E.164 Phone Normalization & Flat Namespaced Metadata

- **Context**: Free-form metadata caused prototype pollution vulnerabilities and serialization failures in transactional queues.
- **Decision**: Customer telephone numbers must strictly adhere to E.164 (`/^\+[1-9]\d{6,14}$/`). Custom metadata is restricted to flat primitive values with mandatory `<namespace>.<key>` keys.
- **Enforcement**: Vitest schema suites and Gate P13.
