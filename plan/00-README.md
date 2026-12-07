# Upstream Kernel Platform Plan (SSOT)

> **`geopodatki.si` Project Overlay:** For `geopodatki.si`, Strapi v5 (`05-cms-schemas.md`) is dropped in favor of **MDX-as-code** (`apps/ui/content/**/*.mdx` + Orama `search-index.json`) and **`packages/mod-ops`** (`ops.*` / `pricing.*`) on `apps/control-plane` (`admin.geopodatki.si`). See [`docs/MASTER_PLAN.md`](../docs/MASTER_PLAN.md), [`docs/IMPLEMENTATION_PLAN.md`](../docs/IMPLEMENTATION_PLAN.md), [`docs/DESIGN_SYSTEM.md`](../docs/DESIGN_SYSTEM.md), and [`docs/adr/README.md`](../docs/adr/README.md) (`ADR-0001`–`0007`).

This directory is the **single source of truth (SSOT)** for the `nextjs-stack-template` platform architecture, modular harvesting, and governance.

- Authoritative Master RFC: [`rfc-core-standardization-and-modular-harvesting.md`](./rfc-core-standardization-and-modular-harvesting.md)
- Master Execution Tracker: [`rfc-core-standardization-and-modular-harvesting.md#7-master-execution-tracker--phase-by-phase-tasklist`](./rfc-core-standardization-and-modular-harvesting.md#7-master-execution-tracker--phase-by-phase-tasklist)
- Operational Tracker Index: [`10-tracker.md`](./10-tracker.md)

## Upstream Kernel Mission

Provide an industry-agnostic, production-hardened platform kernel powering diverse downstream tenant implementations (hospitality, retail, luxury advisory) while preventing codebase drift through decoupled workspace packages (`@repo/core`, `@repo/mod-commerce`, `@repo/mod-geo`, `@repo/mod-consent`, `@repo/mod-forms`).

## The Governance Triad

| Role                          | Owns                                                              | Does NOT                               |
| :---------------------------- | :---------------------------------------------------------------- | :------------------------------------- |
| **Lead / System Architect**   | Data models, boundaries, ADRs, definitions of done, gate criteria | Write unreviewed application hacks     |
| **Module Author / Developer** | Pure domain logic, contract compliance, test suites, migrations   | Self-certify without gate verification |
| **Compliance Officer / DPO**  | Privacy fixtures, tax allocation review, ePrivacy transposition   | Write domain code                      |

## Reporting Protocol

Every claim must be reported with proof:

```text
Task ID | CMD | OUT (raw) | VERDICT
```

- Status vocabulary: `SPECIFIED` · `WRITTEN` · `COMMITTED` · `BUILT` · `DEPLOYED` · `VALIDATED`.
- Work is unlocked strictly by phase exit gates and dependency criteria, never by calendar dates.

## Plan Suite Directory Map

| File                                                                     | Scope & Purpose                                                                                            |
| :----------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| [`01-architecture.md`](./01-architecture.md)                             | 4-Plane Architecture, Docker/Coolify deployment topology, image immutability                               |
| [`02-decisions.md`](./02-decisions.md)                                   | Universal Architecture Decision Records (ADRs)                                                             |
| [`03-design-system.md`](./03-design-system.md)                           | 3-Layer Tailwind CSS v4 token pipeline, OKLCH gamut rules, accessibility                                   |
| [`04-shell-and-navigation.md`](./04-shell-and-navigation.md)             | Parameterized dual-layout pattern (Public Browse vs Transactional Portal)                                  |
| [`05-cms-schemas.md`](./05-cms-schemas.md)                               | Legacy Strapi v5 meta-types (superseded for `geopodatki.si` by MDX-as-code + `mod-ops`, `ADR-0001`/`0004`) |
| [`06-database-schema.md`](./06-database-schema.md)                       | PostgreSQL migration kernel (`packages/db`) and per-module ledger                                          |
| [`07-domain-layer.md`](./07-domain-layer.md)                             | Hexagonal architecture, pure domain contracts, `Result<T, E>` pattern                                      |
| [`08-seo-ai-accessibility.md`](./08-seo-ai-accessibility.md)             | `llms.txt`, JSON-LD schema generators, `410 Gone` proxy, hreflang                                          |
| [`09-conventions.md`](./09-conventions.md)                               | Naming rules, Conventional Commits, Changesets, pnpm catalog, flake policy                                 |
| [`10-tracker.md`](./10-tracker.md)                                       | Phase-by-phase execution tracker pointer and status matrix                                                 |
| [`11-site-intelligence.template.md`](./11-site-intelligence.template.md) | Template for sector-specific site intelligence downstream                                                  |
| [`12-dynamism-audit.md`](./12-dynamism-audit.md)                         | L0–L8 (runtime editable) vs L9 (hard-coded security/legal invariant) taxonomy                              |
| [`13-terminology.md`](./13-terminology.md)                               | Universal structural naming conventions and sector glossary separation                                     |
| [`14-incidents.md`](./14-incidents.md)                                   | Seeded post-mortems and preventative guards                                                                |
| [`15-privacy-and-consent.md`](./15-privacy-and-consent.md)               | L9 strict opt-in consent invariant and dual-layer verification gates                                       |
