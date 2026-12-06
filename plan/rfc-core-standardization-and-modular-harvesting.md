# Master Platform RFC & Execution Tracker: Core Platform Standardization, Modular Architecture & Control Plane Integration (v2.1 — Red-Team Hardened SSOT)

> **Project Overlay (`geopodatki.si`):** This upstream kernel RFC is preserved for historical kernel provenance. For `geopodatki.si` product architecture, Strapi removal (`ADR-0001`), `mod-ops` (`ADR-0002`), non-VAT pricing (`ADR-0003`, `ADR-0007`), and MDX-as-code (`ADR-0004`), see [`docs/MASTER_PLAN.md`](../docs/MASTER_PLAN.md) and [`docs/IMPLEMENTATION_PLAN.md`](../docs/IMPLEMENTATION_PLAN.md).

**Document ID**: `RFC-001-MASTER`  
**Version**: `2.1.0` (Supersedes `v2.0.0` after Principal Red-Team Audit; v2.0 snippets for pricing, checkout, envelope, migrations and gates are superseded)  
**Author**: Lead Architect (ITServant Platform Engineering)  
**Stakeholders**: Principal Engineering, DPO / Legal Compliance, DevOps (Coolify/Docker)  
**Status**: **ACTIVE SINGLE SOURCE OF TRUTH (SSOT) & EXECUTION TRACKER**  
**Target Repositories**:

- **Upstream Kernel**: `nextjs-stack-template` (`~/projects/clients/nextjs/stack-template`)
- **Downstream Reference 1**: `auk-gostilnamacek` (`~/projects/clients/auk/gostilnamacek`) — Hospitality, takeaway, OSRM routing, dual-VAT pricing
- **Downstream Reference 2**: `berart-emirati` (`~/projects/clients/berart/emirati`) — Real-estate/luxury advisory, versioned multi-step branching wizard, L9 privacy/consent engine

---

## 0. Audit Synthesis & Executive Resolution Matrix

Round 1 (blind audit of `v1.0.0`): findings `F1`–`F12` and traps `T1`–`T14` were accepted and engineered into v2.0.

Round 2 (principal red-team of `v2.0.0`, this revision): findings `F13`–`F36` below. Four are **P0** (F13 client-trusted pricing, F14 key lifecycle, F15 replay/downgrade, F16 unbounded envelope authority) and one more is P0 legal (F17 per-line vs per-rate VAT). Every finding names the section amended and the gate that now fails the build if it regresses. §8 carries the verdict, the Day-2 failure register and the claims that remain unverified.

> **Severity:** P0 = legal/financial/security defect that blocks any live tenant; P1 = correctness or availability defect that blocks Phase 2; P2 = operational/process hardening required before Phase 3.

| ID      | Audit Finding                                                                                                                                                                                                                                                                        | Severity                            | Resolution in Master Specification                                                                                                                                                                                                                                                                                                                                                                                                                           | Section      |
| :------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- | --- | --- | ------------------------------------------------------------------------------- | ---------- |
| **F1**  | `PricingBreakdown` computed VAT on pre-discount net while subtracting scalar discount from total; violated $\sum \text{gross}_i = \text{totalGross}$ and EU VAT Directive Art. 79.                                                                                                   | **P0 — Legal**                      | Replaced scalar discount with ordered `AdjustmentSchema[]` and deterministic largest-remainder `allocateProRata()` across VAT buckets prior to tax calculation.                                                                                                                                                                                                                                                                                              | §2.1         |
| **F2**  | `taxCategory: "super_reduced"` silently fell back to `standard` via `??` when undefined.                                                                                                                                                                                             | **P0 — Legal**                      | Removed `??` fallback. Missing tax category or unmapped rate throws deterministic `TaxConfigurationError` and fails closed per `FAIL_POLICY`.                                                                                                                                                                                                                                                                                                                | §2.1         |
| **F3**  | `packages/db` owned all migrations and schemas, creating a guaranteed merge-conflict bottleneck on every client backport.                                                                                                                                                            | **P0 — Maint.**                     | Converted `packages/db` into a thin migration runner/ledger kernel (`defineMigration`). Each `packages/mod-*` owns its namespaced `src/migrations/*.ts`.                                                                                                                                                                                                                                                                                                     | §3           |
| **F4**  | Gate P1 asserted zero `localStorage` while §3.C loaded Umami immediately; misstated ePrivacy Art. 5(3) terminal storage rules.                                                                                                                                                       | **P0 — Legal**                      | Formalized Umami cookieless memory/server-hash mode vs storage mode; made analytics gating policy-driven (`strict-eu` vs `analytics-exempt`) in `ConsentPolicy`.                                                                                                                                                                                                                                                                                             | §4.2, §6.3   |
| **F5**  | `RouteRequest.profile` typed `"car" \| "bike" \| "foot"` defaulted to `"driving"`, ignoring that one `osrm-routed` daemon serves one compiled graph.                                                                                                                                 | **P1 — Correct.**                   | Replaced with `RouteProfileConfig` mapping explicit profile IDs (`"driving" \| "walking" \| "cycling"`) to dedicated per-profile upstream URLs.                                                                                                                                                                                                                                                                                                              | §2.3         |
| **F6**  | Missing `lineId`, `currency`, `schemaVersion`, `pricingMode`, `country`, `cartVersion`, and `configEpoch` across core contracts.                                                                                                                                                     | **P1 — Contract**                   | Integrated all seven fields into `CartItemSchema`, `PricingBreakdownSchema v2`, and `CheckoutPayloadSchema`.                                                                                                                                                                                                                                                                                                                                                 | §2.1, §2.2   |
| **F7**  | `git format-patch` + `cherry-pick` into `packages/*` is a brittle vendor-fork pattern that collapses at 3+ clients.                                                                                                                                                                  | **P1 — Maint.**                     | Adopted **Changesets + Private Registry (GitHub Packages)** with `pnpm catalog:` and `.upstream.lock` SHA pinning; cherry-pick restricted strictly to `apps/*` glue.                                                                                                                                                                                                                                                                                         | §6.1, §7     |
| **F8**  | `mod-commerce` $\leftrightarrow$ `mod-geo` had no dependency direction, risking circular dependencies when delivery fees depend on weight/lines.                                                                                                                                     | **P1 — Boundary**                   | Enforced strict Dependency Inversion: `mod-commerce` defines pure ports (`DeliveryQuoteProvider`, `TaxRateResolver`, `DiscountResolver`); app shell wires adapters.                                                                                                                                                                                                                                                                                          | §2.4         |
| **F9**  | Gate P2 (Playwright `page.on('request')`) was blind to Server Action CAPI egress, SSR `<img>` pixels, `sendBeacon`, and `HttpOnly` cookies.                                                                                                                                          | **P1 — Gates**                      | Split into dual-layer verification: context-level `context.route("**")` + CDP cookie/storage inspection + `.next` static scan (P1/P2) and Vitest `TelemetrySink` port tests (P6).                                                                                                                                                                                                                                                                            | §5.2         |
| **F10** | `metadata: z.record(z.unknown())` broke Server Action serialization and deterministic idempotency hashing.                                                                                                                                                                           | **P2 — Correct.**                   | Restricted to flat JSON primitives `z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))` with mandatory `<namespace>.<key>` format.                                                                                                                                                                                                                                                                                               | §2.2         |
| **F11** | No background worker/queue in topology for order expiry, consent retention purges, webhook ingestion, or CAPI retries.                                                                                                                                                               | **P2 — Arch.**                      | Added PostgreSQL-backed transactional job runner (`pg-boss` / `SKIP LOCKED` worker mode) in `packages/core/worker` deployed as a lightweight Coolify worker service.                                                                                                                                                                                                                                                                                         | §6.2         |
| **F12** | `OsrmClient` read `process.env` in constructor and swallowed errors into silent 40 km Haversine fallbacks without circuit breaking.                                                                                                                                                  | **P2 — Ops**                        | Banned `process.env` in `packages/*` (Gate S3); added circuit breaker (5 failures / 30s open, 1.5s budget) and structured `RouteOutcome` with `degraded: boolean` and `reason`.                                                                                                                                                                                                                                                                              | §2.3, §5.1   |
| **F13** | `CheckoutPayloadSchema` carried full `CartItem` objects (`basePriceCents`, `taxCategory`, option deltas) and a client-chosen `zoneId`. The server had no stated obligation to re-price, so a forged Server Action body could set its own price, VAT category or delivery zone.       | **P0 — Security/Financial**         | Checkout now accepts _selections only_ (`CheckoutLineInputSchema`: ids, quantity, option keys, coupon code, `expectedTotalGrossCents`). The server re-resolves catalogue, tax, delivery zone and discounts through ports and re-prices. A mismatch with `expectedTotalGrossCents` returns `409 PRICE_CHANGED`. Gate **P13**.                                                                                                                                 | §2.2         |
| **F14** | No key lifecycle: one implicit signing key, no `kid`, no rotation overlap, no revocation. Rotating or revoking would either be impossible or would invalidate every downstream LKG at once.                                                                                          | **P0 — Security**                   | Three-level trust chain: offline root keys (pinned in image, ≥2 for overlap) → root-signed short-lived signing certificates (`kid`, validity window, overlap ≥30 d) → envelope. Root-signed `RevocationList` with `compromisedSince`, so only material issued after compromise is rejected. LKG ring of 3. Gate **P14**.                                                                                                                                     | §4.1         |
| **F15** | Replay/downgrade: `epoch` monotonicity lived only in process memory or the LKG volume. A restart without the volume, or a fresh replica, accepted any validly signed older envelope from a proxy or cache.                                                                           | **P0 — Security**                   | Epoch high-water mark anchored in Postgres (`core.config_state`, ratcheting `UPDATE … WHERE epoch_floor < $1`), a build-time `BUILD_MIN_EPOCH`, and a cold-start freshness attestation (nonce challenge). Without any anchor and without attestation, boot on `build_default`, never on an offered envelope.                                                                                                                                                 | §4.1         |
| **F16** | A signed envelope had unbounded authority: arbitrary `secretRefs` (`env:DATABASE_URL`), arbitrary URLs (exfiltration), `FAIL_POLICY` and tax rates implicitly tunable, payment destination unspecified. A Control Plane breach equalled full tenant takeover.                        | **P0 — Security**                   | Authority is bounded by config class: C2 (payment destination, secret slots, egress hosts, `FAIL_POLICY`, tax rate tables, trust roots, consent floor) is **not in the envelope** (compile-time or env only; envelope may only _select_ among shipped versions). C1 values are clamped by module `guardrails`. High-risk changes need a second signature from a separate approver key. Tighten-always-allowed, loosen-needs-approval. Gate **P14**, **S13**. | §4.1, §4.4   |
| **F17** | v2.0 computed VAT per line and summed. EU invoices state taxable amount and VAT **per rate** (Directive 2006/112/EC Art. 226), so per-line rounding can differ from per-rate rounding by several cents and the stored breakdown would not reproduce the invoice.                     | **P0 — Legal/Financial**            | VAT is now computed **once per rate bucket**. Lines and fees are `components` allocated from the bucket by largest remainder, so Σ components = bucket exactly. Invariants I1–I8 asserted at runtime and fuzzed. Gate **P7**. Tax-advisor sign-off required (P0-010).                                                                                                                                                                                        | §2.1         |
| **F18** | v2.0 engine reintroduced the F2 defect: `adj.taxCategory ?? "standard"` for fees/surcharges.                                                                                                                                                                                         | **P1 — Legal**                      | `AdjustmentSchema.superRefine` makes `taxCategory` mandatory for `fixed_rate` and forbidden otherwise. No `??` fallbacks anywhere in the engine (lint **S16**).                                                                                                                                                                                                                                                                                              | §2.1         |
| **F19** | Discounts exceeding the basket were clamped silently while `appliedAdjustments` still showed the requested amount, so the stored record disagreed with the charge. 100 % coupons, zero-gross gifts and credit notes were unspecified; the payment provider would be called with `0`. | **P1 — Financial**                  | `discounts[]` records `requested/applied/unapplied`. `paymentRequirement: "none"` skips the PSP when gross is 0 (order confirms directly); sub-minimum non-zero totals are rejected by a `PaymentProvider.minChargeCents` check. Orders persist the full breakdown immutably; credit notes reverse stored components by largest remainder.                                                                                                                   | §2.1, §2.5   |
| **F20** | `allocateProRata` used floating-point quotas and fraction comparison (non-deterministic ties, loss of precision at scale); `Math.floor((abs + d/2)/d)` is float arithmetic; no bound on cents.                                                                                       | **P1 — Correctness**                | Integer/`BigInt` allocation with explicit tie-break (remainder ↓, weight ↓, `lineId` ↑). `MAX_CENTS = 10^10` so every intermediate stays below 2^53. Items sorted by `lineId` first, so input order cannot change results (invariant I8).                                                                                                                                                                                                                    | §2.1         |
| **F21** | Delivery fee taxed at the _standard_ rate in mixed-rate baskets. In many member states an ancillary supply follows the principal supply; the rate then depends on the basket.                                                                                                        | **P1 — Legal (needs confirmation)** | New `taxAllocation: "follows_principal"` apportions the fee across rate buckets by post-discount basis; `ancillaryFallbackCategory` is an explicit, required table field for all-zero baskets. Per-country default is a tax-advisor decision recorded in the rate table.                                                                                                                                                                                     | §2.1         |
| **F22** | Migration failure protocol undefined: partial application, concurrent runners from several replicas, `CREATE INDEX CONCURRENTLY` (cannot run in a transaction), DDL lock stalls on the checkout path, rollback semantics.                                                            | **P1 — Ops**                        | Forward-only expand/contract protocol, one transaction per migration with the ledger row in the same transaction, advisory-locked single runner on a direct connection, `lock_timeout`, explicit `no_tx` class, N-1 app/schema compatibility, pre-migration backup for destructive steps. Gate **S11**.                                                                                                                                                      | §3           |
| **F23** | `SKIP LOCKED` queue: update churn on a hot table (dead tuples, bloat), default autovacuum too slow, pool starvation between checkout and worker, `LISTEN/NOTIFY` and session advisory locks break under PgBouncer transaction mode, duplicate cron runners.                          | **P1 — Ops**                        | Queue DDL with `fillfactor`, per-table autovacuum, HOT-friendly indexes, move-on-complete to a partitioned archive, leases with heartbeat, separate pools with acquire timeouts, polling instead of `LISTEN`, table-based cron single-winner, DB-per-tenant rule. Gate **P15**.                                                                                                                                                                              | §6.2         |
| **F24** | Coolify build resolved `@itservant/*` from GitHub Packages at deploy time, so a registry outage blocks hotfixes. The template's `minimumReleaseAge: 4320` would additionally block freshly published internal packages for 3 days.                                                   | **P1 — Availability**               | Four-tier survivability: image-based deploy (rollback needs no registry), Verdaccio pull-through cache, vendored tarball bundle + offline store, and `minimumReleaseAgeExclude: ["@itservant/*"]`. Gates **S15** and the registry game-day.                                                                                                                                                                                                                  | §6.1         |
| **F25** | A downstream `pnpm.overrides` or duplicated `@itservant/core` yields two module instances: `instanceof` failures, split singletons (registries, circuit breakers), symbol mismatches.                                                                                                | **P1 — Correctness**                | `core` is a `peerDependency` of every `mod-*`; no `instanceof` across packages (branded `kind` + `Symbol.for`); runtime `CORE_API_VERSION` handshake; override ban and single-instance check. Gate **S12**.                                                                                                                                                                                                                                                  | §6.1         |
| **F26** | Idempotency not bound to payload; key scope undefined; Server Action endpoints exposed without stated origin check, body limit, or rate limit.                                                                                                                                       | **P1 — Security**                   | `(tenant_id, scope_hash, key)` unique, stored `payload_hash` compared in constant time, same key + different payload → `422`, in-flight → `409`. `serverActions.allowedOrigins`, `bodySizeLimit`, `.strict()` schemas, per-IP and per-session rate limits. Gate **P13**.                                                                                                                                                                                     | §2.2, §2.6   |
| **F27** | The template's current consent cookie (`cookie-consent`) is plain JSON written by `document.cookie`: client-writable, unsigned, not linked to an audit row. A server-side CAPI gate that trusts it cannot prove consent, and a withdrawal on another device is never seen.           | **P1 — Legal**                      | Consent cookie is server-issued (Server Action), `HttpOnly`, HMAC-signed, carries `consentRecordId`. CAPI gate verifies signature **and** that the DB row is not withdrawn (≤30 s cache). Client reads a separate non-sensitive mirror. Gate **P6** extended.                                                                                                                                                                                                | §5.2, §6.3   |
| **F28** | P4 matched development React messages ("Hydration failed"). CI runs a production build, where React emits minified errors (`#418`, `#423`, `#425` …), so the gate would pass silently.                                                                                               | **P1 — Gate blind spot**            | P4 runs against the production build, matches both dev text and `Minified React error #(418                                                                                                                                                                                                                                                                                                                                                                  | 419          | 422 | 423 | 425)`, and the app exposes `window.\_\_hydrationErrors`via`onRecoverableError`. | §5.2, §5.3 |
| **F29** | P2 `page.route` is blind to service workers (the template registers one via `PwaRegister`), WebSockets, and prefetch; the static scan flags the legitimately lazy-loaded marketing chunk.                                                                                            | **P1 — Gate blind spot**            | Context created with `serviceWorkers: "block"` for P1/P2; second pass with SW allowed using CDP `Network.requestWillBeSent` on every target; static scan limited to initial HTML and initial chunks from the build manifest.                                                                                                                                                                                                                                 | §5.2, §5.3   |
| **F30** | P1 snapshotted cookies/storage once; writes after hydration or by late scripts are missed (CDP attach race).                                                                                                                                                                         | **P1 — Gate blind spot**            | `addInitScript` mutation spy (cookie, `localStorage`, `sessionStorage`, `indexedDB.open`, `sendBeacon`) installed before any page script; readiness = `data-hydrated` marker + 1500 ms quiescence of requests and mutations.                                                                                                                                                                                                                                 | §5.3         |
| **F31** | Long-running container leaks: overlapping polls (`setInterval`), unconsumed `fetch` bodies, unbounded `mod-geo` cache, duplicate module graphs in Next.js (instrumentation vs route handlers), thundering herd across replicas.                                                      | **P2 — Ops**                        | Single-flight chained timers with jitter, bodies always drained, bounded LRU (entries + TTL + negative cache + request coalescing), singletons held on `globalThis[Symbol.for(...)]` started from `instrumentation.ts`, heap limit + health metrics. Gate **P16**.                                                                                                                                                                                           | §2.3.1       |
| **F32** | Clock handling: `scheduledFor` validated against an unspecified clock; DST gaps/overlaps; P4 TZ matrix set `TZ` on the test process, not on the server, so it did not test the mismatch that causes hydration bugs.                                                                  | **P2 — Correctness**                | `Clock` port; server-side slot grid computed in venue TZ; DST fixtures (2026-03-29, 2026-10-25); skew tolerance; Playwright `page.clock` and per-context `timezoneId` against a server pinned to `TZ=UTC`.                                                                                                                                                                                                                                                   | §2.3.1, §5.3 |
| **F33** | "Test harness endpoint" (P3) and test trust roots (P9) could ship in a production image.                                                                                                                                                                                             | **P2 — Security**                   | P3 reads Postgres directly with a CI-only read role. Test keys have a distinct fingerprint; prod-image scan fails on it, on `/api/__test__*`, and on `TEST_CLOCK_*`. Gate **S14**.                                                                                                                                                                                                                                                                           | §5.1         |
| **F34** | Static gates evadable: S3 (`process["env"]`, destructuring, `import.meta.env`), S5 (tsc `.d.ts` varies by TS version), S8 (shallow checkout cannot diff against base), S9 (AST check proves config, not behaviour).                                                                  | **P2 — Gate integrity**             | S3 uses `n/no-process-env` plus an AST scan; S5 uses API Extractor with pinned TS; S8 requires `fetch-depth: 0`; S9 emits canary PII and greps all log sinks.                                                                                                                                                                                                                                                                                                | §5.1         |
| **F35** | LKG semantics contradicted `expiresAt` (7-day "alarm" but expired envelopes accepted); atomic write on a volume shared by replicas unspecified; local clock skew could reject good snapshots.                                                                                        | **P2 — Correctness**                | Explicit states `fresh` / `stale` (≤7 d past expiry, high-risk fields frozen) / `expired` (→ `build_default` + `FAIL_POLICY`); per-replica LKG directory with `rename(2)`; ±5 min skew tolerance, anomaly alert when clock is behind `issuedAt`.                                                                                                                                                                                                             | §4.1         |
| **F36** | Process: this specification was authored by the same architect who reviewed it. Reviewer blind spots correlate with author blind spots, and several legal citations (national ePrivacy transpositions, Art. 226 VAT, delivery-fee VAT) are unverified by counsel.                    | **P2 — Process**                    | P0-017: independent review of §4 (crypto) and DPO/tax counsel verification of every statutory citation before Phase 2. Unverified claims are listed in §8.3.                                                                                                                                                                                                                                                                                                 | §8           |

---

## 1. Platform Topology & Architectural Boundaries

### 1.1 Monorepo Directory Topology

```text
nextjs-stack-template/
├── apps/
│   ├── ui/                        # Next.js 16 App Router (Thin presentation & wiring shell)
│   │   └── src/modules/
│   │       └── registry.generated.ts # Build-time generated structural module wiring
│   ├── strapi/                    # Strapi v5 Headless CMS (Meta-types ONLY: page, navbar, footer, legal-document, redirect, hierarchy)
│   ├── worker/                    # Lightweight Node.js background job processor (pg-boss / outbox)
│   └── docs/                      # Docusaurus technical documentation
│
├── packages/
│   ├── core/                      # Envelope verifier, ModuleManifest, ports, worker primitives, env schema
│   ├── db/                        # Thin PostgreSQL migration kernel, ledger (__module_migrations), connection pool
│   ├── design-system/             # Semantic TailwindCSS v4 tokens (--color-primary, etc.), contrast-verified
│   ├── logging/                   # Pino structured logger with mandatory GDPR PII redaction paths
│   ├── shared-data/               # ISO-3166 countries, postal regexes, currency definitions
│   ├── strapi-types/              # Auto-generated CMS types (consumed ONLY by apps/ui, NEVER by mod-*)
│   │
│   │   # --- VERSIONED DOMAIN MODULES (The 85% Core) ---
│   ├── mod-consent/               # L9 Privacy engine: domain/, adapters/, react/, migrations/
│   ├── mod-commerce/              # Commerce & VAT v2 engine: domain/, ports/, react/, migrations/
│   ├── mod-geo/                   # OSRM & geofencing engine: domain/, adapters/, react/, migrations/
│   └── mod-forms/                 # Versioned branching wizard: domain/, adapters/, react/, migrations/
│
├── plan/                          # Living Architecture Specifications & SSOT Tracker
│   ├── 00-README.md               # Plan index & governance rules
│   ├── 01-architecture.md         # Three-plane system topology (Content, Transaction, Control)
│   ├── 02-decisions.md            # Immutable ADR log
│   ├── 03-design-system.md        # Token pipeline & surface parity rules
│   ├── 05-cms-schemas.md          # Core Strapi meta-type invariants
│   ├── 06-database-schema.md      # Transaction plane & namespaced migration ledger rules
│   ├── 07-domain-layer.md         # Module purity & hexagonal port laws
│   ├── 08-seo-ai-accessibility.md # Canonical URLs, 410 Gone rules, llms.txt, WCAG AAA contrast
│   ├── 09-conventions.md          # Naming, commitlint, Changesets, catalog rules
│   ├── 10-tracker.md              # Symlink or companion to this Master Execution Tracker
│   ├── 14-incidents.md            # Post-mortem & regression guard log
│   ├── 15-privacy-and-consent.md  # L9 Default-Deny & ePrivacy Art. 5(3) invariant
│   └── rfc-core-standardization-and-modular-harvesting.md # THIS DOCUMENT
│
├── qa/tests/playwright/           # E2E, Privacy (P1-P12), Axe, Visual & Chaos test suites
├── .changeset/                    # Semver release descriptors for packages/*
├── .upstream.lock                 # Pinned upstream kernel commit SHA & tag (in downstream repos)
├── eslint.config.mjs              # Root ESLint flat config
├── eslint.domain-order.mjs        # S1/S3/S4 boundary & import determinism rules
├── pnpm-workspace.yaml            # Workspace globs + centralized `catalog:` dependency versions
└── turbo.json                     # Deterministic build/test/lint DAG pipeline
```

### 1.2 Subpath Export Standard for Every `packages/mod-*`

To guarantee that core domain logic never pulls in React, Next.js, or database drivers, every `mod-*` package enforces strict `package.json` subpath exports:

- `@repo/mod-<name>/domain` — Pure TypeScript + Zod schemas + state machines. Zero I/O, zero `process.env`, zero framework imports.
- `@repo/mod-<name>/ports` — TypeScript interfaces for external adapters (delivery quoting, tax lookup, telemetry sinks, payment gateways).
- `@repo/mod-<name>/adapters` — Concrete server-side implementations (Drizzle repositories, OSRM HTTP client, Stripe webhook handlers).
- `@repo/mod-<name>/react` — Headless React 19 hooks and client state stores (`"use client"`).
- `@repo/mod-<name>/migrations` — Additive, namespaced database migrations registered with `@repo/db`.

```mermaid
flowchart TB
    subgraph AppShell ["apps/ui (Next.js 16 App Shell)"]
        Registry["src/modules/registry.generated.ts"]
        ServerActions["Server Actions & Route Handlers"]
        ClientUI["Client Components (15% Brand Skin)"]
    end

    subgraph CorePkg ["packages/core & packages/db"]
        Envelope["ConfigEnvelope (Ed25519 Verified)"]
        DbKernel["@repo/db Migration Runner & Ledger"]
    end

    subgraph ModCommerce ["@repo/mod-commerce"]
        CommDomain["/domain (Pricing v2, Cart, Checkout)"]
        CommPorts["/ports (DeliveryQuoteProvider, TaxRateResolver)"]
        CommReact["/react (useCart, useCheckout)"]
        CommMig["/migrations (20261105_init_orders)"]
    end

    subgraph ModGeo ["@repo/mod-geo"]
        GeoDomain["/domain (Zones, Haversine, Isochrone)"]
        GeoAdapters["/adapters (OsrmClient + CircuitBreaker)"]
        GeoMig["/migrations (20261105_route_cache)"]
    end

    ClientUI --> CommReact
    ServerActions --> Registry
    Registry --> CommDomain
    Registry --> GeoAdapters
    GeoAdapters -.->|"Implements Port (Wired in apps/ui)"| CommPorts
    CommDomain --> CommPorts
    ServerActions --> Envelope
    CommMig --> DbKernel
    GeoMig --> DbKernel
```

---

### 1.3 Deployment Topology on Coolify (v2.1)

```mermaid
flowchart LR
    CP["Control Plane (out of band)"] -. "signed envelope + CRL (HTTPS)" .-> UI
    CP -. "same" .-> WK
    subgraph Tenant ["One deployment = one tenant = one PostgreSQL database"]
        MIG["migrate (pre-deploy job, new image)"] --> PG[("PostgreSQL 16")]
        UI["ui replicas"] --> PG
        WK["worker (same image, different CMD)"] --> PG
        ST["strapi"] --> PG
    end
    VD["Verdaccio cache (shared)"] -. "npm install at image build only" .-> CI["GitHub Actions image build"]
    CI --> IMG["GHCR image (immutable digest)"]
    IMG --> UI
    IMG --> WK
    IMG --> MIG
```

**Rules**

1. **Database-per-tenant.** A shared database across tenants is unsupported (noisy-neighbour vacuum/pool effects, blast radius, consent-data segregation).
2. **Images are built in CI, never on the Coolify host.** Coolify deploys an immutable image digest. A registry outage cannot block rollback or redeploy of an already-built image (see §6.1).
3. **`migrate` runs before the new containers receive traffic** and against the same image digest (see §3.3).
4. `ui`, `worker` and `migrate` are the same image; only `CMD` differs, so code and schema versions cannot drift.

---

## 2. Hardened Module Interface Contracts (Fixes F1, F2, F5, F6, F8, F10, F12, F13, F17–F21, F26)

### 2.1 `@repo/mod-commerce/domain` — Pricing Engine v2.1 (EU VAT, per-rate-bucket)

#### Mathematical and legal invariants (asserted at runtime and fuzzed in Gate P7)

| #      | Invariant                                                                                                                                                                         |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I1** | `totalGross = Σ vatBuckets.gross` and `totalNet = Σ vatBuckets.net`, `totalVat = Σ vatBuckets.vat`.                                                                               |
| **I2** | For every bucket `gross = net + vat`.                                                                                                                                             |
| **I3** | VAT is computed **once per rate bucket** (never per line); components are allocated from the bucket by largest remainder so `Σ components = bucket` for net, vat and gross (F17). |
| **I4** | For every discount `applied + unapplied = requested` and `applied ≤` eligible capacity. A discount can never create a negative line or total (F19).                               |
| **I5** | In `gross` mode `totalGross = subtotalBasis − appliedDiscounts + fees` exactly (no rounding drift between what the customer sees and pays).                                       |
| **I6** | No silent fallbacks: unknown tax category → `TaxConfigurationError` (F2, F18).                                                                                                    |
| **I7** | All amounts are safe non-negative integers `≤ MAX_CENTS` (F20).                                                                                                                   |
| **I8** | Result is independent of input array order (items are sorted by `lineId`; ties broken lexicographically).                                                                         |

Amounts inside `Adjustment` are expressed in the **basis of `pricingMode`** (gross cents in `gross` mode, net cents in `net` mode).

```typescript
// packages/mod-commerce/src/domain/money.ts
export const MAX_CENTS = 10_000_000_000 // 100,000,000.00; keeps n * 10_000 < 2^53

export class MoneyRangeError extends RangeError {
  readonly kind = "MoneyRangeError" as const
  constructor(label: string, value: number) {
    super(`[mod-commerce] ${label} out of range: ${value}`)
  }
}

export function assertCents(n: number, label: string): void {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_CENTS)
    throw new MoneyRangeError(label, n)
}

/** round(n / d), ties away from zero, integer arithmetic only. d must be > 0. */
export function divRoundHalfAwayFromZero(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d) || d <= 0) {
    throw new MoneyRangeError("divRound operands", n)
  }
  const a = Math.abs(n)
  const q = Math.floor((2 * a + d) / (2 * d))
  return n < 0 ? -q : q
}

/**
 * Largest-remainder allocation of `total` over `weights`.
 * - cap: true  → total is limited to Σweights and no share exceeds its weight (discounts).
 * - cap: false → total is distributed in full (fees, VAT components).
 * Ties: remainder desc, weight desc, index asc. Callers pass weights in canonical (lineId) order.
 */
export function allocateProRata(
  total: number,
  weights: readonly number[],
  opts: { cap: boolean } = { cap: true }
): number[] {
  assertCents(total, "allocate.total")
  weights.forEach((w, i) => assertCents(w, `allocate.weights[${i}]`))
  const sum = weights.reduce((a, b) => a + b, 0)
  if (total === 0 || sum === 0) return weights.map(() => 0)

  const T = BigInt(opts.cap ? Math.min(total, sum) : total)
  const S = BigInt(sum)
  const shares = weights.map((w) => Number((T * BigInt(w)) / S))
  const rems = weights.map((w) => (T * BigInt(w)) % S)
  let left = Number(T) - shares.reduce((a, b) => a + b, 0)

  const order = weights
    .map((w, i) => i)
    .sort((i, j) => {
      if (rems[i]! !== rems[j]!) return rems[i]! > rems[j]! ? -1 : 1
      if (weights[i]! !== weights[j]!) return weights[j]! - weights[i]!
      return i - j
    })
  for (const i of order) {
    if (left === 0) break
    if (rems[i]! === 0n) break // remaining indices have no fractional part
    shares[i] = shares[i]! + 1
    left -= 1
  }
  if (left !== 0) throw new MoneyRangeError("allocate.residual", left) // unreachable; guards the invariant
  return shares
}
```

```typescript
// packages/mod-commerce/src/domain/pricing-schema.ts
import { z } from "zod"
import { MAX_CENTS } from "./money.js"

export class TaxConfigurationError extends Error {
  readonly kind = "TaxConfigurationError" as const
  constructor(
    public readonly taxCategory: string,
    public readonly country: string,
    public readonly rateTableVersion: string
  ) {
    super(
      `[mod-commerce] No tax rate for "${taxCategory}" in ${country} (table ${rateTableVersion})`
    )
  }
}
export class PricingInvariantError extends Error {
  readonly kind = "PricingInvariantError" as const
}

export const AdjustmentSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["discount", "surcharge", "fee"]), // "rounding" removed: undefined semantics (F19/F20)
    labelKey: z.string().min(1),
    amountCents: z.number().int().nonnegative().max(MAX_CENTS),
    priority: z.number().int().min(0).max(1000).default(100),
    /** Only for discounts: reduce goods lines or reduce fees (e.g. free delivery). */
    target: z.enum(["lines", "fees"]).default("lines"),
    taxAllocation: z.enum(["follows_principal", "fixed_rate", "non_taxable"]),
    taxCategory: z.string().min(1).optional(),
    appliesToLineIds: z.array(z.string().min(1)).default([]),
    appliesToAdjustmentIds: z.array(z.string().min(1)).default([]),
    source: z.object({
      type: z.enum([
        "promotion",
        "loyalty",
        "packaging",
        "delivery",
        "manual",
        "system",
      ]),
      ref: z.string().optional(),
    }),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.taxAllocation === "fixed_rate" && !a.taxCategory) {
      ctx.addIssue({
        code: "custom",
        message: "fixed_rate requires taxCategory (no default)",
      })
    }
    if (a.taxAllocation !== "fixed_rate" && a.taxCategory) {
      ctx.addIssue({
        code: "custom",
        message: "taxCategory only allowed with fixed_rate",
      })
    }
    if (a.kind === "discount" && a.taxAllocation !== "follows_principal") {
      ctx.addIssue({
        code: "custom",
        message: "discounts reduce the basis they target",
      })
    }
    if (a.kind !== "discount" && a.target !== "lines") {
      ctx.addIssue({
        code: "custom",
        message: "target is only meaningful for discounts",
      })
    }
  })
export type Adjustment = z.infer<typeof AdjustmentSchema>

/** Rate tables SHIP WITH THE MODULE (code, reviewed, versioned). The envelope can only select a version. */
export const TaxRateTableSchema = z
  .object({
    version: z.string().min(1),
    country: z.string().length(2),
    effectiveFrom: z.iso.datetime({ offset: true }),
    effectiveTo: z.iso.datetime({ offset: true }).optional(),
    ratesBasisPoints: z.record(
      z.string().min(1),
      z.number().int().min(0).max(10_000)
    ),
    exemptCategory: z.string().min(1), // must map to 0 bp
    ancillaryFallbackCategory: z.string().min(1), // explicit; used only when principal basis is 0
  })
  .strict()
export type TaxRateTable = z.infer<typeof TaxRateTableSchema>

const Cents = z.number().int().nonnegative().max(MAX_CENTS)

export const ComponentSchema = z.object({
  kind: z.enum(["line", "adjustment"]),
  ref: z.string().min(1), // lineId or adjustment id
  taxCategory: z.string().min(1),
  basisCents: Cents,
  netCents: Cents,
  vatCents: Cents,
  grossCents: Cents,
})
export const VatBucketSchema = z.object({
  taxCategory: z.string().min(1),
  rateBasisPoints: z.number().int().min(0).max(10_000),
  netCents: Cents,
  vatCents: Cents,
  grossCents: Cents,
})
export const DiscountOutcomeSchema = z.object({
  id: z.string().min(1),
  requestedCents: Cents,
  appliedCents: Cents,
  unappliedCents: Cents,
})

export const PricingBreakdownSchema = z
  .object({
    schemaVersion: z.literal(2),
    configEpoch: z.number().int().nonnegative(),
    currency: z.string().length(3),
    country: z.string().length(2),
    priceListId: z.string().min(1),
    pricingMode: z.enum(["gross", "net"]),
    rateTableVersion: z.string().min(1),
    roundingPolicy: z.literal("half_away_from_zero"),
    vatRounding: z.literal("per_rate_bucket"),
    components: z.array(ComponentSchema),
    vatBuckets: z.array(VatBucketSchema),
    discounts: z.array(DiscountOutcomeSchema),
    subtotalBasisCents: Cents,
    appliedDiscountCents: Cents,
    feesBasisCents: Cents,
    totalNetCents: Cents,
    totalVatCents: Cents,
    totalGrossCents: Cents,
    paymentRequirement: z.enum(["none", "required"]),
  })
  .strict()
export type PricingBreakdown = z.infer<typeof PricingBreakdownSchema>
```

```typescript
// packages/mod-commerce/src/domain/pricing-engine.ts
import { calculateItemUnitCents, type CartItem } from "./cart-schema.js"
import {
  allocateProRata,
  assertCents,
  divRoundHalfAwayFromZero,
} from "./money.js"
import {
  PricingBreakdownSchema,
  PricingInvariantError,
  TaxConfigurationError,
  type Adjustment,
  type PricingBreakdown,
  type TaxRateTable,
} from "./pricing-schema.js"

const MAX_LINES = 200
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
const byStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export interface PricingInput {
  items: readonly CartItem[]
  adjustments: readonly Adjustment[]
  taxTable: TaxRateTable
  pricingMode: "gross" | "net"
  currency: string
  priceListId: string
  configEpoch: number
}

export function calculateCartPricing(p: PricingInput): PricingBreakdown {
  const { taxTable, pricingMode } = p
  if (p.items.length === 0 || p.items.length > MAX_LINES)
    throw new RangeError("line count out of range")
  const rate = (cat: string): number => {
    const bp = taxTable.ratesBasisPoints[cat]
    if (bp === undefined)
      throw new TaxConfigurationError(cat, taxTable.country, taxTable.version)
    return bp
  }
  if (rate(taxTable.exemptCategory) !== 0)
    throw new PricingInvariantError("exemptCategory must be 0 bp")
  rate(taxTable.ancillaryFallbackCategory)

  // I8: canonical order
  const items = [...p.items].sort((a, b) => byStr(a.lineId, b.lineId))
  for (let i = 1; i < items.length; i++) {
    if (items[i]!.lineId === items[i - 1]!.lineId)
      throw new PricingInvariantError("duplicate lineId")
  }
  const adjs = [...p.adjustments].sort(
    (a, b) => a.priority - b.priority || byStr(a.id, b.id)
  )
  const lineIds = new Set(items.map((i) => i.lineId))
  for (const a of adjs)
    for (const id of a.appliesToLineIds) {
      if (!lineIds.has(id))
        throw new PricingInvariantError(
          `adjustment ${a.id} targets unknown line ${id}`
        )
    }

  // 1. line basis (listed amount in pricingMode basis)
  const lines = items.map((it) => {
    const unit = calculateItemUnitCents(it) // schema guarantees >= 0
    const listed = unit * it.quantity
    assertCents(listed, `line ${it.lineId}`)
    rate(it.taxCategory)
    return {
      lineId: it.lineId,
      taxCategory: it.taxCategory,
      basis: listed,
      discount: 0,
    }
  })

  // 2. discounts targeting lines (largest remainder over remaining capacity)
  const outcomes = new Map<string, { requested: number; applied: number }>()
  for (const a of adjs) {
    if (a.kind !== "discount" || a.target !== "lines") continue
    const eligible = a.appliesToLineIds.length
      ? lines.filter((l) => a.appliesToLineIds.includes(l.lineId))
      : lines
    const shares = allocateProRata(
      a.amountCents,
      eligible.map((l) => l.basis - l.discount),
      { cap: true }
    )
    eligible.forEach((l, i) => (l.discount += shares[i]!))
    outcomes.set(a.id, { requested: a.amountCents, applied: sum(shares) })
  }

  // 3. fees/surcharges, then discounts targeting fees
  const fees = adjs
    .filter((a) => a.kind !== "discount")
    .map((a) => ({ adj: a, amount: a.amountCents }))
  for (const a of adjs) {
    if (a.kind !== "discount" || a.target !== "fees") continue
    const eligible = a.appliesToAdjustmentIds.length
      ? fees.filter((f) => a.appliesToAdjustmentIds.includes(f.adj.id))
      : fees
    const shares = allocateProRata(
      a.amountCents,
      eligible.map((f) => f.amount),
      { cap: true }
    )
    eligible.forEach((f, i) => (f.amount -= shares[i]!))
    outcomes.set(a.id, { requested: a.amountCents, applied: sum(shares) })
  }

  // 4. components -> rate buckets
  type Comp = {
    kind: "line" | "adjustment"
    ref: string
    cat: string
    basis: number
  }
  const comps: Comp[] = lines.map((l) => ({
    kind: "line",
    ref: l.lineId,
    cat: l.taxCategory,
    basis: l.basis - l.discount,
  }))
  const principal = new Map<string, number>()
  for (const c of comps)
    principal.set(c.cat, (principal.get(c.cat) ?? 0) + c.basis)
  const principalCats = [...principal.keys()].sort(byStr)

  for (const { adj, amount } of fees) {
    if (adj.taxAllocation === "non_taxable") {
      comps.push({
        kind: "adjustment",
        ref: adj.id,
        cat: taxTable.exemptCategory,
        basis: amount,
      })
    } else if (adj.taxAllocation === "fixed_rate") {
      comps.push({
        kind: "adjustment",
        ref: adj.id,
        cat: adj.taxCategory!,
        basis: amount,
      }) // schema: mandatory
    } else {
      const w = principalCats.map((c) => principal.get(c)!)
      if (sum(w) === 0) {
        comps.push({
          kind: "adjustment",
          ref: adj.id,
          cat: taxTable.ancillaryFallbackCategory,
          basis: amount,
        })
      } else {
        allocateProRata(amount, w, { cap: false }).forEach((s, i) => {
          if (s > 0)
            comps.push({
              kind: "adjustment",
              ref: adj.id,
              cat: principalCats[i]!,
              basis: s,
            })
        })
      }
    }
  }

  // 5. VAT once per bucket (I3)
  const cats = [...new Set(comps.map((c) => c.cat))].sort(byStr)
  const buckets = cats.map((cat) => {
    const rateBp = rate(cat)
    const basis = sum(comps.filter((c) => c.cat === cat).map((c) => c.basis))
    if (pricingMode === "gross") {
      const net = divRoundHalfAwayFromZero(basis * 10_000, 10_000 + rateBp)
      return {
        taxCategory: cat,
        rateBasisPoints: rateBp,
        netCents: net,
        vatCents: basis - net,
        grossCents: basis,
      }
    }
    const vat = divRoundHalfAwayFromZero(basis * rateBp, 10_000)
    return {
      taxCategory: cat,
      rateBasisPoints: rateBp,
      netCents: basis,
      vatCents: vat,
      grossCents: basis + vat,
    }
  })

  // 6. allocate bucket totals back to components (display / credit notes)
  const components = cats.flatMap((cat, bi) => {
    const cs = comps.filter((c) => c.cat === cat)
    const w = cs.map((c) => c.basis)
    const net = allocateProRata(buckets[bi]!.netCents, w, { cap: false })
    const vat = allocateProRata(buckets[bi]!.vatCents, w, { cap: false })
    return cs.map((c, i) => ({
      kind: c.kind,
      ref: c.ref,
      taxCategory: cat,
      basisCents: c.basis,
      netCents: net[i]!,
      vatCents: vat[i]!,
      grossCents: net[i]! + vat[i]!,
    }))
  })

  const discounts = [...outcomes.entries()].map(([id, o]) => ({
    id,
    requestedCents: o.requested,
    appliedCents: o.applied,
    unappliedCents: o.requested - o.applied,
  }))
  const totalGross = sum(buckets.map((b) => b.grossCents))
  const out = PricingBreakdownSchema.parse({
    schemaVersion: 2,
    configEpoch: p.configEpoch,
    currency: p.currency,
    country: taxTable.country,
    priceListId: p.priceListId,
    pricingMode,
    rateTableVersion: taxTable.version,
    roundingPolicy: "half_away_from_zero",
    vatRounding: "per_rate_bucket",
    components,
    vatBuckets: buckets,
    discounts,
    subtotalBasisCents: sum(lines.map((l) => l.basis)),
    appliedDiscountCents: sum(discounts.map((d) => d.appliedCents)),
    feesBasisCents: sum(fees.map((f) => f.amount)),
    totalNetCents: sum(buckets.map((b) => b.netCents)),
    totalVatCents: sum(buckets.map((b) => b.vatCents)),
    totalGrossCents: totalGross,
    paymentRequirement: totalGross === 0 ? "none" : "required",
  })
  assertInvariants(out)
  return out
}

function assertInvariants(b: PricingBreakdown): void {
  const s = (xs: readonly number[]) => xs.reduce((a, c) => a + c, 0)
  const fail = (m: string): never => {
    throw new PricingInvariantError(m)
  }
  if (b.totalGrossCents !== b.totalNetCents + b.totalVatCents)
    fail("I1/I2 totals")
  for (const k of ["netCents", "vatCents", "grossCents"] as const) {
    if (s(b.components.map((c) => c[k])) !== s(b.vatBuckets.map((x) => x[k])))
      fail(`I3 components.${k}`)
  }
  for (const d of b.discounts)
    if (d.appliedCents + d.unappliedCents !== d.requestedCents) fail("I4")
  if (
    b.pricingMode === "gross" &&
    b.totalGrossCents !==
      b.subtotalBasisCents - b.appliedDiscountCents + b.feesBasisCents
  )
    fail("I5")
}
```

**Corner-case ruling table (all are Gate P7 golden fixtures)**

| Case                                                      | Behaviour                                                                                                                                                                    |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zero-gross gift line                                      | Weight 0 → receives no discount share; stays in its bucket with 0; fee `follows_principal` ignores it.                                                                       |
| 100 % coupon / discount ≥ subtotal                        | Clamped to capacity; `unappliedCents` recorded; `totalGross` may be `0`; `paymentRequirement = "none"`; never negative.                                                      |
| Discount larger than eligible subset                      | Applies to eligible lines only; remainder is `unapplied`, never leaks to non-eligible lines.                                                                                 |
| Mixed 22 % / 9.5 % / 0 % basket with basket-wide discount | Largest remainder over remaining line capacity; VAT then computed per bucket; I3/I5 hold.                                                                                    |
| Fee `follows_principal` over mixed basket                 | Apportioned by post-discount basis; all-zero basket → `ancillaryFallbackCategory`.                                                                                           |
| Negative amounts / refunds                                | Not representable in this engine. Credit notes use stored `components` and `divRoundHalfAwayFromZero` on signed values in a separate `credit-note` module function (P0-010). |
| Overflow                                                  | `MAX_CENTS` bound at schema and `assertCents`; property test includes values at `MAX_CENTS`.                                                                                 |

### 2.2 `@repo/mod-commerce/domain` — Cart, Server-Authoritative Checkout (Fixes F6, F10, F13, F26)

```typescript
// packages/mod-commerce/src/domain/cart-schema.ts  (CLIENT-DISPLAY + SERVER-RESOLVED snapshot)
import { z } from "zod"

export const PrimitiveMetadataValueSchema = z.union([
  z.string().max(200),
  z.number().finite(),
  z.boolean(),
  z.null(),
])
/** Keys are namespaced; `__proto__`, `constructor`, `prototype` cannot match the regex (no dot-less keys). */
export const NamespacedMetadataSchema = z
  .record(
    z
      .string()
      .regex(/^[a-z0-9_]+\.[a-zA-Z0-9_]+$/)
      .max(64),
    PrimitiveMetadataValueSchema
  )
  .refine((r) => Object.keys(r).length <= 20, "too many metadata keys")
  .default({})

export const SelectedOptionSchema = z
  .object({
    groupKey: z.string().min(1),
    optionKey: z.string().min(1),
    label: z.string().min(1),
    priceDeltaCents: z.number().int(),
    quantity: z.number().int().min(1).max(20).default(1),
    taxCategoryOverride: z.string().min(1).optional(),
  })
  .strict()

/** Resolved by the SERVER from the catalogue. Never accepted from the client at checkout. */
export const CartItemSchema = z
  .object({
    lineId: z.string().min(1),
    itemId: z.string().min(1),
    name: z.string().min(1),
    basePriceCents: z.number().int().nonnegative(),
    quantity: z.number().int().min(1).max(99),
    selected: z.array(SelectedOptionSchema).max(30).default([]),
    taxCategory: z.string().min(1),
    requiresPackaging: z.boolean().default(false),
    metadata: NamespacedMetadataSchema,
  })
  .strict()
  .superRefine((it, ctx) => {
    const unit =
      it.basePriceCents +
      it.selected.reduce((s, o) => s + o.priceDeltaCents * o.quantity, 0)
    if (unit < 0)
      ctx.addIssue({
        code: "custom",
        message:
          "unit price must be >= 0 (negative option deltas cannot exceed base)",
      })
  })
export type CartItem = z.infer<typeof CartItemSchema>

export function calculateItemUnitCents(it: CartItem): number {
  return (
    it.basePriceCents +
    it.selected.reduce((s, o) => s + o.priceDeltaCents * o.quantity, 0)
  )
}

export const CartStateSchema = z
  .object({
    schemaVersion: z.literal(2),
    cartVersion: z.number().int().nonnegative(),
    currency: z.string().length(3),
    country: z.string().length(2),
    items: z.array(CartItemSchema).max(100),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict()
```

```typescript
// packages/mod-commerce/src/domain/checkout-schema.ts   (what a client may send)
import { z } from "zod"
import { NamespacedMetadataSchema } from "./cart-schema.js"

export const CheckoutLineInputSchema = z
  .object({
    lineId: z.string().min(1).max(128),
    itemId: z.string().min(1).max(128),
    quantity: z.number().int().min(1).max(99),
    selected: z
      .array(
        z
          .object({
            groupKey: z.string().min(1).max(64),
            optionKey: z.string().min(1).max(64),
            quantity: z.number().int().min(1).max(20).default(1),
          })
          .strict()
      )
      .max(30)
      .default([]),
  })
  .strict() // NO price, name, tax category, zone, fee

export const CustomerContactSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
    email: z.string().trim().email().max(254).optional().or(z.literal("")),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()

const Base = {
  schemaVersion: z.literal(2),
  cartVersion: z.number().int().nonnegative(),
  lines: z.array(CheckoutLineInputSchema).min(1).max(100),
  couponCode: z.string().trim().max(40).optional(),
  customer: CustomerContactSchema,
  paymentMethodId: z.string().min(1).max(64),
  /** What the customer saw. Server re-prices; mismatch -> 409 PRICE_CHANGED. */
  expectedTotalGrossCents: z.number().int().nonnegative(),
  consentRecordId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  metadata: NamespacedMetadataSchema,
}
const DeliveryAddress = z
  .object({
    country: z.string().length(2),
    street: z.string().trim().min(1).max(120),
    houseNumber: z.string().trim().min(1).max(20),
    postalCode: z.string().trim().min(1).max(12),
    city: z.string().trim().min(1).max(80),
    settlement: z.string().trim().max(80).optional(),
    entrance: z.string().max(50).optional(),
    floor: z.string().max(20).optional(),
    intercom: z.string().max(50).optional(),
  })
  .strict() // zoneId and fees are server-derived (DeliveryQuoteProvider), never client-supplied

export const CheckoutPayloadSchema = z.discriminatedUnion("fulfillmentType", [
  z
    .object({
      ...Base,
      fulfillmentType: z.literal("delivery"),
      deliveryAddress: DeliveryAddress,
      scheduledFor: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z
    .object({
      ...Base,
      fulfillmentType: z.literal("pickup"),
      pickupLocationId: z.string().min(1).max(64),
      scheduledFor: z.iso.datetime({ offset: true }),
    })
    .strict(),
  z.object({ ...Base, fulfillmentType: z.literal("digital") }).strict(),
])
export type CheckoutPayload = z.infer<typeof CheckoutPayloadSchema>
```

`timeZone` is removed from the payload: the venue/tenant timezone is server configuration, never client input (F32).

**Server-authoritative checkout sequence (every step is a testable unit; Gate P13)**

1. **Entry guard:** `serverActions.allowedOrigins` set explicitly; `serverActions.bodySizeLimit = "256kb"`; per-IP and per-session rate limit (sliding window, Postgres or in-memory per replica with a documented ceiling); reject unknown content.
2. **Parse:** `CheckoutPayloadSchema.safeParse` (all objects `.strict()`; unknown keys are an error, not stripped). Parsed output is rebuilt into plain objects (`structuredClone` of the parsed result) before use.
3. **Scope + idempotency:** `scope_hash = HMAC(sessionSecret, cartSessionId)`. `INSERT … ON CONFLICT (tenant_id, scope_hash, idempotency_key) DO NOTHING`. If it conflicted, load the row and compare `payload_hash` using `crypto.timingSafeEqual`: equal → return stored outcome (`Idempotent-Replay: true`); different → `422`; status `creating` → `409` + `Retry-After`. Keys are not secrets; scoping prevents probing another session's orders.
4. **Resolve:** `CatalogResolver.resolve(lines)` (authoritative price, tax category, availability, `catalogVersion`), `DeliveryQuoteProvider.quote` (zone, fee, eligibility from the _address_), `DiscountResolver.resolve(couponCode)`; `TaxRateResolver` selects a shipped table by `(country, now)` using the injected `Clock`.
5. **Price:** `calculateCartPricing`. Compare `totalGross` to `expectedTotalGrossCents`; mismatch → `409 PRICE_CHANGED` with the new breakdown (no order created).
6. **Persist (one transaction):** order row + immutable `breakdown` + `breakdown_hash` + outbox jobs (`payment.create_intent` when `paymentRequirement = "required"`, `capi.dispatch` only after consent re-verification at dispatch time).
7. **Telemetry egress** is never performed inside the action; it is an outbox job gated by Gate P6.

### 2.3 `@repo/mod-geo` — Honest Profile Routing, Circuit Breaker & Privacy Grid (Fixes F5, F12)

```typescript
// packages/mod-geo/src/domain/types.ts
import { z } from "zod"

export const GeoCoordinateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})
export type GeoCoordinate = z.infer<typeof GeoCoordinateSchema>

export type RouteProfileId = "driving" | "walking" | "cycling"

export interface RouteProfileConfig {
  id: RouteProfileId
  /** Explicit endpoint serving this compiled OSRM graph (e.g. http://osrm-car:5000) */
  baseUrl: string
  referenceSpeedKmh: number
  minPlausibleSpeedKmh: number
  maxPlausibleSpeedKmh: number
}

export interface ModGeoConfig {
  profiles: Record<RouteProfileId, RouteProfileConfig | undefined>
  timeoutMs: number // Default: 1500ms on checkout path
  circuitBreaker: {
    failureThreshold: number // Default: 5
    openDurationMs: number // Default: 30_000ms
  }
  privacyGridMeters: number // Default: 10m (~4 decimal places)
}

export type RouteDegradationReason =
  | "timeout"
  | "http_error"
  | "no_route"
  | "implausible_speed"
  | "circuit_open"
  | "profile_unconfigured"

export interface RouteOutcome {
  routeKm: number
  routeMinutes: number
  rawDistanceMeters: number
  rawDurationSeconds: number
  averageSpeedKmh: number
  calibration: "osrm" | "reference_speed"
  degraded: boolean
  reason?: RouteDegradationReason
  providerId: string
}

/** Rounds coordinates to ~10m grid (4 decimal places = ~11.1m at equator) for cache keys & GDPR L9 storage */
export function snapToPrivacyGrid(
  coord: GeoCoordinate,
  decimals = 4
): GeoCoordinate {
  const factor = Math.pow(10, decimals)
  return {
    lat: Math.round(coord.lat * factor) / factor,
    lng: Math.round(coord.lng * factor) / factor,
  }
}
```

### 2.4 Hexagonal Dependency Inversion Between `mod-commerce` and `mod-geo` (Fixes F8)

`mod-commerce` **never** imports `mod-geo`. Instead, `mod-commerce/ports` defines pure interfaces, and `apps/ui` wires the concrete adapter in `src/modules/registry.generated.ts`:

```typescript
// packages/mod-commerce/src/ports/index.ts   (v2.1: all ports are SERVER-side; none accept client prices)
import type { Adjustment, TaxRateTable } from "../domain/pricing-schema.js"
import type { CartItem } from "../domain/cart-schema.js"
import type { CheckoutPayload } from "../domain/checkout-schema.js"
import type { Clock } from "@itservant/core"

export interface GeoPointLike {
  lat: number
  lng: number
}

/** Resolves authoritative price, tax category and availability from the catalogue (Strapi/DB). F13. */
export interface CatalogResolver {
  resolve(
    lines: CheckoutPayload["lines"],
    ctx: { country: string; at: Date }
  ): Promise<{
    items: readonly CartItem[]
    catalogVersion: string
    unavailable: readonly {
      lineId: string
      reason: "sold_out" | "inactive" | "lead_time"
    }[]
  }>
}

export interface DeliveryQuoteInput {
  /** Client supplies the ADDRESS only; the zone is derived by the provider. */
  destination: {
    country: string
    postalCode: string
    settlement?: string
    coordinates?: GeoPointLike
  }
  at: Date
  items: readonly CartItem[]
  subtotalBasisCents: number
}
export interface DeliveryQuoteResult {
  eligible: boolean
  zoneId?: string
  /** In the basis of the active pricingMode; becomes an Adjustment (kind "fee", follows_principal unless the zone rule says otherwise). */
  feeCents: number
  etaMinutes: number
  degraded: boolean
  ineligibleReason?:
    | "outside_boundary"
    | "below_minimum_order"
    | "zone_closed"
    | "capacity_exhausted"
}
export interface DeliveryQuoteProvider {
  quote(input: DeliveryQuoteInput): Promise<DeliveryQuoteResult>
}

export interface DiscountResolver {
  resolve(ctx: {
    items: readonly CartItem[]
    couponCode?: string
    customerId?: string
    now: Date
  }): Promise<readonly Adjustment[]>
}

/** Returns a table SHIPPED with the module (or a client-registered, code-reviewed table). Never from the envelope. */
export interface TaxRateResolver {
  getTable(ctx: { country: string; at: Date }): Promise<TaxRateTable>
}

export interface PaymentProvider {
  readonly providerId: string
  readonly supportedMethods: readonly string[]
  readonly minChargeCents: number // F19: reject 0 < total < min before calling the PSP
  createIntent(input: {
    orderId: string
    amountGrossCents: number
    currency: string
    idempotencyKey: string
  }): Promise<{
    clientSecret?: string
    redirectUrl?: string
    status: "requires_action" | "authorized"
  }>
}

export type { Clock }
```

---

### 2.3.1 Cache, Timer and Clock Discipline (Fixes F31, F32)

**Rules for every long-lived object in `packages/*` (enforced by Gate P16 and code review)**

1. **Singletons live on `globalThis[Symbol.for("@itservant/<module>/<name>")]`** and are started from `instrumentation.ts` (`register()`, Node runtime only). Next.js can instantiate separate module graphs for route handlers, Server Actions and instrumentation; a plain module-level `let` would create several pollers and several circuit breakers.
2. **Polling is a chained single-flight timer, never `setInterval`:** `await tick(); setTimeout(next, 60_000 * (1 + jitter(±0.2)))`. A tick that exceeds its budget (`AbortSignal.timeout(3_000)`) is aborted; the next tick never overlaps. Jitter prevents a thundering herd after a Control Plane blip.
3. **Every `fetch` body is consumed or cancelled** (`await res.arrayBuffer()` or `res.body?.cancel()`) including error paths; unconsumed undici bodies hold sockets and memory.
4. **Every cache is bounded** in entries, bytes and age, and exposes size to `/api/health/ready`.
5. **No listener without removal:** timers are `unref()`ed, `SIGTERM` clears them and drains in-flight work (≤ 30 s).
6. **Containers set `NODE_OPTIONS=--max-old-space-size=<75 % of limit>`** so a leak becomes a restart with an alert, not an OOM kill mid-checkout.

```typescript
// packages/mod-geo/src/adapters/route-cache.ts
export interface RouteCacheOptions {
  maxEntries: number // default 5_000
  ttlMs: number // default 6 h (positive results)
  negativeTtlMs: number // default 60 s (failures / degraded results)
}
/** Key = profile + snapToPrivacyGrid(from) + snapToPrivacyGrid(to). Grid snap bounds key cardinality (L9 + memory). */
export class BoundedRouteCache {
  /* LRU via Map re-insertion; eviction on set(); in-flight Map<string, Promise<RouteOutcome>> coalesces
     concurrent identical requests (single-flight) and is deleted in `finally` on settle or timeout. */
}
```

```typescript
// packages/core/src/clock.ts — the ONLY source of "now" inside domain code
export interface Clock {
  now(): Date
}
export const systemClock: Clock = { now: () => new Date() }
```

- Domain functions accept a `Clock` (or an explicit `at: Date`), never call `new Date()`.
- **Slot validation (server-side):** `scheduledFor` must be an ISO instant; the slot grid, opening hours and `leadTimeMinutes` are evaluated in the **tenant IANA timezone** held in server config. Local times that do not exist (spring-forward) or occur twice (fall-back) are resolved by the grid, never by parsing client wall-clock strings. Fixtures: `2026-03-29` and `2026-10-25` for `Europe/Ljubljana`.
- **Skew:** accept client instants within `now + leadTime`; allow ±5 min server/NTP skew on envelope `issuedAt`; a local clock _behind_ the stored LKG `issuedAt` by more than the skew raises `clock_anomaly` (alert) and is **not** used to reject otherwise valid material (anti-rollback is carried by the epoch ratchet, §4.1).
- `TEST_CLOCK_*` overrides exist only in non-production builds (Gate S14).

### 2.5 Orders, Immutability and Credit Notes (Fixes F19)

```sql
-- packages/mod-commerce/src/migrations/202611050910_init_orders.ts  (SQL body)
CREATE SCHEMA IF NOT EXISTS mod_commerce;

CREATE TABLE mod_commerce.orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          text        NOT NULL,
  scope_hash         bytea       NOT NULL,
  idempotency_key    uuid        NOT NULL,
  payload_hash       bytea       NOT NULL,
  status             text        NOT NULL CHECK (status IN ('creating','pending_payment','confirmed','processing',
                                                            'ready','dispatched','completed','cancelled','expired','refunded')),
  currency           char(3)     NOT NULL,
  country            char(2)     NOT NULL,
  pricing_mode       text        NOT NULL CHECK (pricing_mode IN ('gross','net')),
  total_gross_cents  bigint      NOT NULL CHECK (total_gross_cents >= 0),
  breakdown          jsonb       NOT NULL,   -- full PricingBreakdown, never recomputed
  breakdown_hash     bytea       NOT NULL,   -- sha256(JCS(breakdown))
  rate_table_version text        NOT NULL,
  config_epoch       bigint      NOT NULL,
  consent_record_id  uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, scope_hash, idempotency_key)
);

CREATE FUNCTION mod_commerce.orders_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.breakdown IS DISTINCT FROM OLD.breakdown OR NEW.breakdown_hash IS DISTINCT FROM OLD.breakdown_hash
     OR NEW.total_gross_cents <> OLD.total_gross_cents OR NEW.rate_table_version <> OLD.rate_table_version THEN
    RAISE EXCEPTION 'mod_commerce.orders pricing fields are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_immutable BEFORE UPDATE ON mod_commerce.orders
  FOR EACH ROW EXECUTE FUNCTION mod_commerce.orders_immutable();
```

- **Payment requirement:** `paymentRequirement = "none"` → status goes directly to `confirmed`, no PSP call. `PaymentProvider.minChargeCents` (port) rejects `0 < total < min` at step 5 of §2.2 with a typed reason.
- **Credit notes** (`mod_commerce.credit_notes`) reference an order and reverse **stored components** in the same buckets; partial refunds allocate with `allocateProRata(…, {cap: true})` against remaining refundable amounts, so Σ credit notes ≤ original per bucket and VAT reverses per bucket.

### 2.6 Server Action Safety Notes (Fixes F26)

| Concern                          | Position                                                                                                                                                                                                                                                                                                                                               |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prototype pollution              | All inputs parsed by `.strict()` Zod schemas; metadata keys must match a dotted-namespace regex, so `__proto__`/`constructor`/`prototype` cannot appear; parsed data is copied into fresh plain objects; no deep-merge of client data into config or catalogue objects (lint: ban `lodash.merge`, `Object.assign` on untrusted input in `packages/*`). |
| Serialization traps              | Server Action arguments are serialized by React Flight. `Date`, `Map`, `BigInt`, class instances are **not** allowed in payloads; contracts use ISO strings and integers only (S5 snapshot flags a `Date` in an exported payload type).                                                                                                                |
| Action endpoints are public HTTP | Server Action IDs are not secrets. Treat each as an unauthenticated POST: origin allow-list, body limit, rate limit, idempotency, authz in the action body.                                                                                                                                                                                            |
| Timing                           | Idempotency keys are not capabilities; payload-hash compare is constant-time anyway. Consent-cookie and envelope signature checks use `timingSafeEqual` / library verify.                                                                                                                                                                              |
| Replay                           | Same key + same payload returns the stored result; it never re-executes side effects.                                                                                                                                                                                                                                                                  |

---

## 3. Database Migration Architecture: Namespaced Module Ledger (Fixes F3, F22, T7)

### 3.1 Kernel Contract

```typescript
// packages/db/src/kernel.ts
export interface MigrationContext {
  /** Connection already inside BEGIN (tx mode) with search_path locked to `<module schema>, pg_temp`. */
  sql: { query(text: string, params?: unknown[]): Promise<unknown> }
  schema: string // e.g. "mod_commerce"
}

export interface ModuleMigration {
  readonly id: `${string}/${number}_${string}` // "<module>/<YYYYMMDDHHMM>_<slug>"
  readonly module:
    | "core"
    | "mod-consent"
    | "mod-commerce"
    | "mod-geo"
    | "mod-forms"
    | "client"
  readonly description: string
  /** "tx": one transaction incl. ledger row. "no_tx": ONLY for CREATE INDEX CONCURRENTLY; single statement; must be idempotent. */
  readonly mode: "tx" | "no_tx"
  /** `expand` (additive, N-1 compatible) or `contract` (destructive; requires explicit approval, see 3.3). */
  readonly phase: "expand" | "contract"
  up(ctx: MigrationContext): Promise<void>
}
export const defineMigration = <T extends ModuleMigration>(m: T): T => m
```

```sql
-- packages/db: owned by the kernel (the only shared DDL)
CREATE SCHEMA IF NOT EXISTS core;
CREATE TABLE IF NOT EXISTS core.migration_ledger (
  id             text PRIMARY KEY,
  module         text        NOT NULL,
  module_version text        NOT NULL,
  checksum       text        NOT NULL,                      -- sha256 of the migration source
  mode           text        NOT NULL CHECK (mode  IN ('tx','no_tx')),
  phase          text        NOT NULL CHECK (phase IN ('expand','contract')),
  status         text        NOT NULL CHECK (status IN ('started','applied','failed')),
  started_at     timestamptz NOT NULL DEFAULT now(),
  applied_at     timestamptz,
  error          text
);
```

### 3.2 Runner Protocol (deterministic; the same for local, CI, Coolify)

1. Connect on a **direct** (non-PgBouncer) connection and take `pg_advisory_lock(hashtext('itservant.migrate'))`; concurrent runners wait, then find nothing to do.
2. **Plan:** order = module DAG topological order, then migration id ascending. Verify every applied row's `checksum` against source (mismatch → abort). An applied id missing from source → abort (somebody deleted history).
3. **Per migration, `mode = "tx"`:** `BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s'; SET LOCAL search_path = <own schema>, pg_temp; up(); INSERT ledger(status='applied'); COMMIT;`. PostgreSQL DDL is transactional, so a failure rolls back **both** the DDL and the ledger row: the database is exactly at the previous migration. The runner records `failed` + error on a separate connection and exits non-zero.
4. **`mode = "no_tx"`:** ledger row `started` first; on failure `failed`; the next run drops any `INVALID` index created by the failed statement and retries. Only `CREATE INDEX CONCURRENTLY IF NOT EXISTS` (and its `DROP`) are permitted.
5. **Cross-schema integrity:** one migration belongs to one module and writes only its schema (and reads `core`). Several schemas may be touched atomically only by `core` migrations. S11 statically rejects references to another module's schema.
6. **Failure at 3 of 5** (`@itservant/mod-commerce`): migrations 1–2 stay applied (each was its own committed transaction), 3 is rolled back, 4–5 are not attempted, the `migrate` job fails, **Coolify does not switch traffic**; the previous containers keep serving. Because every release is N-1 compatible (rule 7) this is a safe stable state. Fix forward by shipping a corrected migration 3 (a new id; never edit an applied or merged file).
7. **Expand/contract:** release N may only contain `expand` migrations. A `contract` migration (drop/rename/narrow) ships in a later release after N is fully rolled out and requires the CI input `MIGRATE_ALLOW_CONTRACT=<migration id>` from an approver. The application at version N−1 must run against schema N (Gate S11 runs the previous release's test suite against the new schema).
8. **No `down()` in production.** Rollback = redeploy the previous image digest (instant, registry-independent) + fix-forward migration. Data restore is a separate, rehearsed runbook: the runner takes a `pg_dump -Fc` (or triggers the Coolify backup) before any batch containing a `contract` migration; restore is drilled (P3-008).
9. **Lock safety on the checkout path:** DDL never runs with unbounded `lock_timeout`; if the `5s` lock wait trips, the run fails safe and is retried by the operator off-peak. Large backfills run as worker jobs in batches, never inside a migration.
10. **Placement:** `apps/*/migrations` for client-specific tables (`client` module); `packages/mod-*/src/migrations` for module tables; neither touches `core.migration_ledger` except through the runner.

### 3.3 Coolify wiring

`migrate` is a pre-deploy command executed from the **new image digest** against the target database; deployment health is gated on its exit code and on `/api/health/ready` reporting `schemaVersion >= required`.

---

## 4. Control Plane Integration: Signed Envelope Pattern (v2.1 trust model)

### 4.1 Trust Chain, Verification, Freshness and States (Fixes F14, F15, F16, F35)

```mermaid
flowchart TB
    R["Root keys (offline, hardware-backed, 2-of-3 holders)\npinned in image: TRUST_ROOTS (>=2 for overlap)"] -->|"signs"| C["SigningCertificate\nkid, publicKey, notBefore, notAfter (<=90d), scope"]
    R -->|"signs"| L["RevocationList\nserial (monotonic), revokedKids[kid, compromisedSince], minEpochByTenant"]
    C -->|"signs"| E["ConfigEnvelope payload\nepoch, issuedAt, expiresAt (<=72h), contentHash, riskClass"]
    A["Approver key (separate system)"] -->|"co-signs when riskClass = high"| E
```

```typescript
// packages/core/src/config/envelope.ts
import { z } from "zod"

export const ModuleIdSchema = z.enum([
  "mod-consent",
  "mod-commerce",
  "mod-geo",
  "mod-forms",
])
export type ModuleId = z.infer<typeof ModuleIdSchema>

export const SigningCertificateSchema = z
  .object({
    kid: z.string().min(8),
    publicKeyB64: z.string().length(44), // Ed25519 raw 32 bytes, base64
    notBefore: z.iso.datetime({ offset: true }),
    notAfter: z.iso.datetime({ offset: true }),
    scope: z.union([z.literal("*"), z.array(z.string().min(1)).min(1)]), // tenant ids
    maxRiskClass: z.enum(["low", "high"]),
    rootKid: z.string().min(8),
    rootSigB64: z.string().min(80),
  })
  .strict()

export const RevocationListSchema = z
  .object({
    serial: z.number().int().nonnegative(),
    issuedAt: z.iso.datetime({ offset: true }),
    revoked: z
      .array(
        z.object({
          kid: z.string(),
          compromisedSince: z.iso.datetime({ offset: true }),
        })
      )
      .max(64),
    minEpochByTenant: z
      .record(z.string(), z.number().int().nonnegative())
      .default({}),
    rootKid: z.string(),
    rootSigB64: z.string(),
  })
  .strict()

/** Per-module config is validated by the module's OWN compiled schema + guardrails (§4.4), not by this file. */
export const ModuleConfigSchema = z
  .object({
    enabled: z.boolean(),
    install: z.record(z.string(), z.boolean()).default({}), // structural; triggers redeploy
    runtime: z.record(z.string(), z.boolean()).default({}), // behavioural; hot
    publicConfig: z.record(z.string(), z.unknown()).default({}),
    secretSlots: z.record(z.string(), z.string()).default({}), // slot -> allowed-name; resolved against manifest allow-list
  })
  .strict()

export const ConfigEnvelopeSchema = z
  .object({
    v: z.literal(2),
    tenantId: z.string().min(1),
    epoch: z.number().int().nonnegative(),
    issuedAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true }), // <= issuedAt + 72h (verified)
    kid: z.string().min(8),
    contentHash: z.string().length(64), // sha256(JCS({target, modules}))
    riskClass: z.enum(["low", "high"]),
    crlSerial: z.number().int().nonnegative(),
    target: z
      .object({
        kernelVersion: z.string().min(1),
        minKernelVersion: z.string().min(1),
        modules: z.record(ModuleIdSchema, z.string()),
      })
      .strict(),
    modules: z
      .record(ModuleIdSchema, ModuleConfigSchema)
      .refine(
        (m) => m["mod-consent"]?.enabled !== false,
        "mod-consent cannot be disabled"
      ),
  })
  .strict()
export type ConfigEnvelope = z.infer<typeof ConfigEnvelopeSchema>

export const SignedEnvelopeSchema = z
  .object({
    payload: ConfigEnvelopeSchema,
    certChain: z.array(SigningCertificateSchema).min(1).max(2),
    crl: RevocationListSchema.optional(),
    approvals: z
      .array(z.object({ kid: z.string(), sigB64: z.string() }).strict())
      .max(2)
      .default([]),
    sigB64: z.string().min(80),
  })
  .strict()

/** Domain-separated signing input: "itservant.cfg.v2\0" || JCS(payload) (RFC 8785). */
export const SIGNING_DOMAIN = "itservant.cfg.v2\u0000"

/** Compile-time. NEVER read from the envelope (F16). */
export const FAIL_POLICY = {
  "mod-consent": "fail_closed",
  "mod-commerce": "fail_closed",
  "mod-geo": "fail_degraded",
  "mod-forms": "fail_open",
} as const satisfies Record<
  ModuleId,
  "fail_closed" | "fail_open" | "fail_degraded"
>
```

**`verifyEnvelope` — fixed order; any failure → reject, keep current state, emit `config.reject{reason}` (never throws into the request path)**

1. Size ≤ 256 KB; parse with strict schema.
2. Certificate: signed by a pinned root; `notBefore ≤ now ≤ notAfter` (±5 min skew); `scope` contains the tenant; `payload.kid == cert.kid`.
3. Revocation: take the highest-serial CRL known (`DB`, LKG, or attached). If `kid` is revoked: reject iff `payload.issuedAt ≥ compromisedSince`. Envelopes issued **before** compromise remain valid, so a compromise does not mass-invalidate existing LKGs (F14).
4. Signature over `SIGNING_DOMAIN || JCS(payload)`; `contentHash` recomputed.
5. Validity: `expiresAt − issuedAt ≤ 72 h`; tenant matches; `kernelVersion ≥ minKernelVersion` of the running image.
6. **Epoch ratchet:** accept iff `epoch > epoch_floor`, or `epoch == epoch_floor` with identical `contentHash` and `issuedAt ≥` stored. Applied atomically in Postgres (§4.1.1). `epoch < minEpochByTenant` (CRL) → reject.
7. **Guardrails and allow-lists (§4.4)** per module; any violation rejects the **whole** envelope (no partial application).
8. `riskClass` recomputed locally by diffing against the active config; if the locally computed class is `high`, require a valid approval signature from a pinned approver key and a certificate whose `maxRiskClass = "high"`.

#### 4.1.1 Anti-replay and cold-start (F15)

```sql
CREATE TABLE core.config_state (
  tenant_id      text PRIMARY KEY,
  epoch_floor    bigint      NOT NULL,
  content_hash   text        NOT NULL,
  issued_at      timestamptz NOT NULL,
  crl_serial     bigint      NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- ratchet: returns 1 row only if the new envelope advances the floor
UPDATE core.config_state
   SET epoch_floor = $2, content_hash = $3, issued_at = $4, updated_at = now()
 WHERE tenant_id = $1
   AND (epoch_floor < $2 OR (epoch_floor = $2 AND content_hash = $3 AND issued_at <= $4))
RETURNING epoch_floor;
```

- The floor lives in **the tenant database**, so restarts, new replicas and a lost LKG volume cannot roll it back. `BUILD_MIN_EPOCH` (baked at image build by CI from the Control Plane) is the second anchor for a brand-new database.
- **Cold start with no anchor above `BUILD_MIN_EPOCH`:** the loader requests `GET /v1/envelopes/:tenant?nonce=<32 random bytes>`; the Control Plane returns the envelope plus a short signed **freshness attestation** `{nonce, epoch, ts}`. An envelope without a matching attestation is not adopted on cold start; the app boots on `build_default` + `FAIL_POLICY` and retries. A proxy cannot satisfy a fresh nonce from a cache.

#### 4.1.2 Three-tier resolution, states and LKG (F35)

| State     | Condition                                                | Behaviour                                                                                                                                                     |
| :-------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fresh`   | Verified envelope, `now < expiresAt`                     | Full application; behavioural flags hot-reload.                                                                                                               |
| `stale`   | `expiresAt ≤ now < expiresAt + 7 d` (remote unreachable) | Keep applying last known values; **high-risk fields frozen** (cannot change, nothing new adopted); alert `config_stale`; `/api/health/ready` reports `stale`. |
| `expired` | `now ≥ expiresAt + 7 d` or no valid snapshot             | `build_default` + each module's `FAIL_POLICY`; alert `config_expired` (page).                                                                                 |

- **Order:** `remote` (ETag, 3 s timeout) → LKG ring (`lkg-1..3`, newest valid by cert/CRL/epoch re-verification) → `build_default`. A snapshot signed by a key revoked _after_ the snapshot's `issuedAt` stays valid; one issued after `compromisedSince` is skipped in favour of the next ring entry, not directly `build_default`.
- **Write path:** `write(tmp) → fsync → rename(2)` into a **per-replica** directory (`/data/config/<replica-id>/`); never a file shared by several replicas. A corrupt or partial file fails verification and is ignored.
- **Root compromise (break-glass):** build a new image with a new `TRUST_ROOTS` set (old + new for one release, then new only), redeploy all tenants. `minKernelVersion` in the envelope prevents older images being re-pointed. Target recovery: ≤ 4 h (drilled, P3-007).
- **CRL freshness:** if the newest CRL is older than 7 d, high-risk fields freeze (as in `stale`); low-risk operation continues.

### 4.2 Structural (`install.*`) vs. Behavioural (`runtime.*`) Flags and SEO `410 Gone`

| Flag Taxonomy                           | Scope                                                           | Mechanism                                                                                                                                                                                                                                                           | SEO & Routing Behaviour When Disabled                                                                                                                                                                                                                                                                             |
| :-------------------------------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Structural (`enabled`, `install.*`)** | Route tree, chunks, Strapi dynamic-zone blocks, sitemap entries | `scripts/generate-module-registry.ts` reads the **verified** envelope at build time and writes `apps/ui/src/modules/registry.generated.ts`; disabled modules are omitted and tree-shaken. A structural change fires a Coolify deploy webhook (image rebuild in CI). | `proxy.ts` returns **HTTP `410 Gone`** for disabled-module route prefixes; sitemap excludes them. Re-enabling is a redeploy; any CDN-cached `410` for those paths must be purged as part of the same deploy (checked in P10). Disabled Strapi blocks render nothing in production and a warning in draft preview. |
| **Behavioural (`runtime.*`)**           | Operational toggles inside an enabled module                    | `ModuleRuntime<C>.config()` from the in-memory verified envelope.                                                                                                                                                                                                   | `200 OK`; UI adapts (e.g. "Ordering paused until 17:00"). Behavioural flags may only tighten without approval (§4.4).                                                                                                                                                                                             |

### 4.3 Server-Side Secret Isolation (Fixes F16)

- The envelope carries **slot names only**. Each module manifest declares `secretSlots: { stripeSecretKey: ["STRIPE_SECRET_KEY"], metaCapiToken: ["META_CAPI_TOKEN"] }` — the allowed environment/secret names per slot are **compiled into the module**. A `secretSlots` mapping outside that allow-list (`DATABASE_URL`, `STRAPI_ADMIN_JWT_SECRET`, …) rejects the envelope (Gate S13/P14).
- Resolution happens only in `packages/core/src/secrets/resolver.ts` (`import "server-only"`), inside Server Actions or the worker. Secrets are never logged (S9), never serialized to the client, never part of a `ConfigEnvelope`, never stored in the Control Plane.
- CI scan of `.next/static` for secret-shaped strings and for the _values_ of all declared slots.

### 4.4 Authority Bounds and Blast Radius (Fixes F16)

| Class                          | Examples                                                                                                                                                                                                                           | Where it lives                                               | Can a signed envelope change it?                                                                                                                               |
| :----------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **C2 — security-critical**     | Payment destination (Stripe account id/fingerprint), webhook signing secrets, secret-slot allow-lists, egress host allow-list, `FAIL_POLICY`, tax rate tables, consent policy floor, trust roots/approver keys, `minKernelVersion` | Compile time / environment, changed by Git review + redeploy | **No.** The envelope may only _select_ among versions shipped in the module (`rateTableVersion`, `consentPolicyId`).                                           |
| **C1 — commercial parameters** | Delivery fees, minimum order, free-delivery threshold, radius, ETA overrides, lead times                                                                                                                                           | Envelope `publicConfig`                                      | Yes, within module `guardrails` (compiled min/max, e.g. fee ≤ €15, radius ≤ 25 km, ±30 % change per epoch without approval). Out-of-range → envelope rejected. |
| **C0 — behavioural/cosmetic**  | `holidayPause`, banners, copy keys                                                                                                                                                                                                 | Envelope `runtime`                                           | Yes.                                                                                                                                                           |

Additional controls:

- **Egress allow-list:** every URL-typed field passes `allowedHost()` against `EGRESS_ALLOWLIST` (environment). A rogue envelope cannot point OSRM, webhooks or telemetry at an attacker host.
- **Payment destination pin:** at boot and every 6 h the Stripe adapter calls `accounts.retrieve()` and compares the id to `STRIPE_ACCOUNT_ID` (environment); mismatch → `mod-commerce` fail-closed. Webhook endpoints use env-only signing secrets.
- **Safety lattice:** _tightening_ (disable a module's optional feature, pause ordering, lower a limit) is `low` risk and needs only the signing key; _loosening_ (enable payments, raise limits, switch `pricingMode`) is `high` and needs the approver signature from a separate system and a certificate with `maxRiskClass = "high"`.
- **Rate limit and anomaly alert:** at most one epoch per minute accepted; > 3 high-risk-class diffs per day alerts.
- **Residual blast radius if the signing key is stolen and used before revocation:** an attacker can change C0/C1 values within guardrails (e.g. pause ordering, set fees within bounds). They cannot redirect payments, read secrets, extend egress, relax consent, change tax tables, or disable `FAIL_POLICY`. Detection: `config.reject`/`epoch` alerts; response: CRL + new certificate (§4.1).

---

## 5. Hardened Quality Gates (CI/CD Verification Matrix, v2.1)

```text
[Commit] ──► [Lefthook] ──► [Static S1–S16] ──► [Unit/Port/Chaos P6–P8, P13–P16] ──► [Turbo prune build → image]
                                                                                              │
[Coolify: migrate → deploy] ◄── [Playwright P1–P5, P9–P12 on PRODUCTION build, pinned runner] ◄─┘
```

### 5.1 Static Architecture & Security Gates

| Gate    | Name                                     | Enforcement (v2.1)                                                                                                                                                                                                                                                                                                                                                                                                                                    | Failure trigger                                                             |
| :------ | :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| **S1**  | Domain & App-Shell Isolation             | `eslint.domain-order.mjs` (`no-restricted-imports` patterns for `apps/*`, `@repo/strapi-types`, `next/*` outside `/react`).                                                                                                                                                                                                                                                                                                                           | Any import of `apps/*` or Strapi types from `packages/*`.                   |
| **S2**  | Type Integrity                           | `pnpm typecheck`; `noImplicitAny`, `exactOptionalPropertyTypes`; ban `any` in `packages/mod-*` via `@typescript-eslint/no-explicit-any: error`.                                                                                                                                                                                                                                                                                                       | Any TS error or `any`.                                                      |
| **S3**  | No environment in packages               | `eslint-plugin-n` **`n/no-process-env`** (catches `process["env"]`, destructuring) **plus** AST script that also rejects `import.meta.env`, `Deno.env`, `globalThis.process`. Scope: `packages/mod-*/**` and `packages/core/src/**` except `secrets/resolver.ts` and `config/loader.ts` (allow-listed, `server-only`).                                                                                                                                | Any hit outside the allow-list.                                             |
| **S4**  | Module DAG & `requires` closure          | `scripts/check-module-dag.mjs`; `madge --circular`.                                                                                                                                                                                                                                                                                                                                                                                                   | Undeclared cross-module import or cycle.                                    |
| **S5**  | Public API surface                       | **API Extractor** (`api-extractor run`), TypeScript version pinned in `catalog:`; `.api.md` diff must be accompanied by a changeset; flags `Date`/`Map`/class instances in exported _payload_ types.                                                                                                                                                                                                                                                  | Unreviewed surface change.                                                  |
| **S6**  | i18n parity                              | `scripts/check-i18n-parity.mjs` over all locale catalogues.                                                                                                                                                                                                                                                                                                                                                                                           | Missing/orphan key.                                                         |
| **S7**  | Bundle budget & tree-shake delta         | Analyzer over `.next` output with ±2 % tolerance; Next/TS versions pinned.                                                                                                                                                                                                                                                                                                                                                                            | Over budget; disabled module contributes bytes.                             |
| **S8**  | Migration history immutability           | `scripts/check-migrations.mjs`; requires `actions/checkout` **`fetch-depth: 0`** and diffs `origin/<base>`; naming regex; rejects edit/delete/rename of any merged migration; rejects `phase: "contract"` without approval marker.                                                                                                                                                                                                                    | Mutated history; shallow clone detected (fails loudly, not silently green). |
| **S9**  | PII redaction (behavioural)              | Unit test emits **canary** values (email, phone, lat/lng, IP, cookie, name) through every logger entry point **and** error serializers, then greps all sinks (stdout, file, OTel exporter fake). AST check retained as secondary.                                                                                                                                                                                                                     | Any canary appears.                                                         |
| **S10** | Strapi meta-schema hash                  | `scripts/check-strapi-meta.mjs`.                                                                                                                                                                                                                                                                                                                                                                                                                      | Unapproved schema in upstream.                                              |
| **S11** | Migration upgrade-path & fault injection | CI service container PostgreSQL 16: (a) apply all migrations to empty DB; (b) restore previous release's schema snapshot, apply new migrations, run **previous release's** tests (N-1 compatibility); (c) kill the runner after migration _k_, assert DB at _k_ and resume completes; (d) two concurrent runners → exactly one applies; (e) `no_tx` failure leaves retriable state; (f) static check that a migration references only its own schema. | Any step fails.                                                             |
| **S12** | Single-instance & override ban           | `check-single-instance.mjs`: `pnpm ls @itservant/core --depth Infinity --json` must resolve exactly one version/path; forbids `pnpm.overrides`/`resolutions` targeting `@itservant/*`; `core` must be a `peerDependency` in every `mod-*`; runtime `CORE_API_VERSION` handshake test.                                                                                                                                                                 | Duplicate or overridden core.                                               |
| **S13** | Envelope authority schema                | Every module manifest must declare `guardrails` (min/max per C1 field), `secretSlots` allow-lists and `EGRESS` fields; no `z.string().url()` in `publicConfig` schemas without `allowedHost()`; unit test that a `FAIL_POLICY`/`taxRates` key in an envelope is rejected as unknown.                                                                                                                                                                  | Missing guardrail or free-form URL.                                         |
| **S14** | Production-image hygiene                 | Scan built image: no test trust-root fingerprint, no `/api/__test__*` routes, no `TEST_CLOCK_*` references, no `.map` files with secrets, no `.env*`.                                                                                                                                                                                                                                                                                                 | Any hit.                                                                    |
| **S15** | Registry/lockfile determinism            | In a step with networking disabled (`docker run --network none` or `unshare -n`): `pnpm install --frozen-lockfile --offline` from the vendored store; also asserts `pnpm-lock.yaml` unchanged after install; asserts `minimumReleaseAgeExclude` contains `@itservant/*`.                                                                                                                                                                              | Install needs the network or mutates the lockfile.                          |
| **S16** | Money-arithmetic lint                    | In `packages/mod-commerce/src/domain/**` ban `Math.round`, `Math.floor` on money identifiers, `toFixed`, `parseFloat`, `??` on tax lookups, and floating division; all money maths via `money.ts`.                                                                                                                                                                                                                                                    | Any use outside `money.ts`.                                                 |

### 5.2 Runtime, Privacy & Chaos Gates

All Playwright privacy gates run against the **production build** (`next build && next start`) on the pinned Playwright image, **`retries: 0`** (a flake is a defect, see §5.3), `workers: 1` for P1/P2/P5.

| Gate    | Name                                | Layer                                        | Specification (v2.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :------ | :---------------------------------- | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| **P1**  | Policy-driven storage & cookie gate | Playwright                                   | `addInitScript` mutation spy (installed before page scripts) records every write to `document.cookie`, `localStorage`, `sessionStorage`, `indexedDB.open`, `caches.open`, `navigator.sendBeacon`, with stack traces. Readiness = `data-hydrated="true"` **and** 1500 ms with no request and no mutation. Final state from `context.cookies()` (incl. `HttpOnly`) + spy log must be ⊆ `expectedStorageKeys(policy, locale)` for each fixture (`strict-eu`, `cnil-exempt`).                                                                                                                                                                                                |
| **P2**  | Egress gate (browser)               | Playwright + CDP                             | Context created with `serviceWorkers: "block"` → assert `context.route("**")` + CDP `Network.requestWillBeSent` on **every target** (pages, workers, iframes); second pass with service workers **allowed** (the PWA registers one) and the same CDP assertion. Allowed origins = `[appOrigin, mockOsrmOrigin, umamiOrigin?]`. Static scan covers **initial HTML and chunks referenced by the route's build manifest only** (the lazily loaded marketing chunk legitimately contains vendor hostnames). Also asserts no `<link rel=preconnect                                                                                                                            | dns-prefetch>` to third parties. |
| **P3**  | Consent grant & audit               | Playwright + Postgres                        | After "Accept all": signed `HttpOnly` consent cookie present; marketing chunk requested; **direct SQL** (CI-only read role) shows exactly one new row in `mod_consent.consent_audit` with `ip_hash`, `user_agent`, `consent_version`, `purposes`, `config_epoch`. No test-only HTTP endpoint (F33).                                                                                                                                                                                                                                                                                                                                                                      |
| **P4**  | Hydration & localisation            | Playwright, **production build**             | Per locale (`/sl`, `/it`, `/en`) and per **browser** `timezoneId` ∈ {`Europe/Ljubljana`, `UTC`, `America/New_York`} with the **server pinned to `TZ=UTC`** (the mismatch that matters). Fail on dev text _or_ `Minified React error #(418\|419\|422\|423\|425)` in console **and** on any entry in `window.__hydrationErrors` (set by `onRecoverableError`). No raw message keys.                                                                                                                                                                                                                                                                                        |
| **P5**  | Reject & withdrawal                 | Playwright                                   | Reject-all on first load; accept → withdraw. Non-essential keys purged (spy log shows removal), marketing script disarmed, withdrawal audit row appended, **server-side CAPI gate returns false within 30 s** (cache TTL) for the old cookie (F27).                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **P6**  | Server egress gate (CAPI)           | Vitest integration                           | Real Server Action with `SpyTelemetrySink`. Cases: no cookie; unsigned cookie; tampered signature; valid signature but audit row **withdrawn**; `marketing:false`; expired consent (> 6 months); policy `strict-eu` with analytics. Expect `sink.events.length === 0`. Plus outbox `capi.dispatch` re-verifies consent at dispatch time.                                                                                                                                                                                                                                                                                                                                 |
| **P7**  | Pricing golden + property           | Vitest + `fast-check`                        | ≥ 5,000 runs (seeded, seed printed on failure): I1–I8 hold; shuffled input gives identical output; values include `0`, `1`, `MAX_CENTS`, 100 % and > 100 % discounts, zero-gross gifts, fees `follows_principal`, `gross` and `net`, 3+ VAT buckets. 40 golden invoices reviewed by tax advisor (P0-010).                                                                                                                                                                                                                                                                                                                                                                |
| **P8**  | OSRM contract & chaos               | Vitest with `undici MockAgent` + fake timers | Recorded responses plus faults (500, hang, pedestrian speed on driving profile, zero-length route, circuit open, unconfigured profile). Time is faked (no 15 s real waits). Circuit opens on 5th failure; checkout path budget 1.5 s; `RouteOutcome.degraded` + `reason` exact.                                                                                                                                                                                                                                                                                                                                                                                          |
| **P9**  | Control-plane outage & staleness    | Vitest + Playwright smoke                    | Uses **fixture keys** (distinct fingerprint, S14). Matrix: Control Plane 500; valid LKG; `stale`; `expired`; corrupted signature → next ring entry; all rings invalid → `build_default`; checkout closed and consent banner forced per `FAIL_POLICY`.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **P10** | Module-disabled `410`               | Playwright                                   | `/sl/checkout` → `410`; sitemap clean; zero module chunks; CDN-cache purge step present in deploy script.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **P11** | Multi-tab cart concurrency          | Playwright                                   | Deterministic interleaving using `page.route` barriers (hold tab A's request until tab B commits); stale `cartVersion` → `409` with fresh state. No `waitForTimeout`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **P12** | CSP, contrast, preconnect           | Playwright + axe                             | CSP header exact match; axe on light/dark with animations disabled; zero third-party preconnect before consent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **P13** | Server Action surface & idempotency | Vitest integration (real Postgres)           | Forged price/tax/zone fields rejected by `.strict()` or ignored (`F13`): crafted body with `basePriceCents: 1` produces the catalogue price; `__proto__`/`constructor` keys rejected; oversize body rejected; same key + same payload → identical response, one order; same key + different payload → `422`; 10 concurrent identical requests → one order, others `409`/replay; different session scope cannot replay; `expectedTotalGrossCents` mismatch → `409 PRICE_CHANGED`.                                                                                                                                                                                         |
| **P14** | Envelope adversarial suite          | Vitest                                       | Rejected with correct reason and unchanged active state: older epoch after cold start with empty volume (DB floor holds); fresh database without attestation (boot `build_default`); revoked `kid` issued after `compromisedSince`; revoked `kid` issued **before** compromise (accepted — no mass invalidation); wrong tenant; expired cert; tampered `contentHash`; `expiresAt − issuedAt > 72 h`; high-risk diff without approval; value outside guardrail; URL host outside `EGRESS_ALLOWLIST`; `secretSlots` outside allow-list; unknown module key; `FAIL_POLICY`/tax-rate keys present; `mod-consent.enabled=false`; CRL older than 7 d freezes high-risk fields. |
| **P15** | Queue load, bloat & recovery        | Integration (PG16 container, 2 vCPU)         | 10,000 jobs, 50 concurrent enqueuers inside simulated checkout transactions, 4 workers: zero double-processing; p99 enqueue ≤ 25 ms; pool-wait p99 ≤ 200 ms; after drain and `autovacuum` window, `n_dead_tup / n_live_tup` of `core.job_queue` ≤ 0.2; `SIGKILL` a worker mid-job → job reclaimed after lease expiry exactly once; poison job → dead letter after `max_attempts`.                                                                                                                                                                                                                                                                                        |
| **P16** | Leak / soak (deterministic)         | Vitest fake timers + nightly real            | Simulate 24 h of 60 s polling with jitter: heap object counts for listeners, timers, `Map` sizes are bounded (cache ≤ `maxEntries`, in-flight map empty after settle, no overlapping ticks); every `fetch` body consumed (mock asserts). Nightly 30-min real soak is **trend-reporting, non-blocking**; the blocking gate is the deterministic one.                                                                                                                                                                                                                                                                                                                      |

### 5.3 Determinism & Flake Hardening (Fixes F28–F30, F32, F34)

| Source of non-determinism in headless Linux CI                          | Affects           | Hardening                                                                                                                                                                                                                                              |
| :---------------------------------------------------------------------- | :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CDP attach and hydration race                                           | P1, P2            | Mutation spy installed with `addInitScript` (runs before any script); readiness = explicit `data-hydrated` marker (set in a root client effect; harmless in production) + quiescence window over **both** requests and mutations; never `networkidle`. |
| Fixed sleeps                                                            | P2, P5, P11       | Forbidden (`playwright/no-wait-for-timeout` lint). Use barriers, `expect.poll`, and the quiescence helper.                                                                                                                                             |
| Service worker / prefetch / WebSocket traffic invisible to `page.route` | P2                | `serviceWorkers: "block"` pass + CDP-all-targets pass; prefetch asserted via CDP.                                                                                                                                                                      |
| React production errors are minified                                    | P4                | Gate runs against the production build; matches error codes and uses `onRecoverableError` probe.                                                                                                                                                       |
| Timezone: `TZ` env set on the test runner does not affect the server    | P4                | Server pinned `TZ=UTC`; browser `timezoneId` varied per context.                                                                                                                                                                                       |
| System clock / DST / slot grid                                          | P11, checkout E2E | `page.clock.install({ time })` for the browser, `Clock` port with fixed instant for the server in test builds (S14 ensures absence in prod), DST fixtures.                                                                                             |
| Font metrics, layout shift, antialiasing                                | P12, visual       | One pinned Playwright image (digest in repo), self-hosted fonts via `next/font` with `size-adjust`, `--font-render-hinting=none`, `animations: "disabled"`, explicit `maxDiffPixelRatio`; visual baselines regenerated only in that image.             |
| Retries mask flakes                                                     | all privacy gates | `retries: 0` for P1–P6; any flake opens an incident (`14-incidents.md`); a gate becomes **blocking** only after 50 consecutive green runs (P1-009).                                                                                                    |
| Test endpoints / keys in prod                                           | P3, P9            | Direct DB read; fixture keys with distinct fingerprint; S14 scan.                                                                                                                                                                                      |
| TS-version-dependent `.d.ts`                                            | S5                | API Extractor, TS pinned.                                                                                                                                                                                                                              |
| Shallow clones                                                          | S8                | `fetch-depth: 0` and an explicit "is shallow?" failure.                                                                                                                                                                                                |
| Real-time waits in chaos tests                                          | P8, P9, P16       | Fake timers and `MockAgent`; no real 15 s hangs.                                                                                                                                                                                                       |
| Port/DB contention                                                      | P13, P15          | Per-job ephemeral containers and random ports; `max_connections` fixed in compose.                                                                                                                                                                     |

---

## 6. Strategic Architectural Decisions (Lead Architect Verdicts)

### 6.1 Verdict on Package Distribution: Changesets + GitHub Packages, with Registry-Outage Survivability and Single-Instance Guarantees

> **DECISION (unchanged in direction, hardened in v2.1):** Changesets + GitHub Packages (`@itservant/*`), `pnpm catalog:`, `.upstream.lock` for `apps/*` glue — **plus** image-based deployment, a Verdaccio pull-through cache, a vendored offline bundle, and a single-instance rule for `@itservant/core`.

**Registry outage survivability (F24)** — a 4-hour partial GitHub Packages outage:

| Tier   | Situation                     | Exact pipeline                                                                                                                                                                                                                                                         | Needs registry?                     |
| :----- | :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| **T0** | Need to roll back / redeploy  | Coolify redeploys a previous **image digest** (kept in GHCR _and_ on the Coolify host's Docker cache; last 5 digests per service pinned). `migrate` is skipped if the schema is unchanged.                                                                             | No                                  |
| **T1** | Need a new build              | CI builds the image using `.npmrc` → **Verdaccio** (`@itservant:registry=https://verdaccio.<internal>/`, uplink to GitHub Packages, persistent volume, `max_age` long). Previously fetched tarballs are served from cache.                                             | Only for never-before-seen versions |
| **T2** | Verdaccio cold or unavailable | CI release job stores **every published tarball** as a GitHub Release asset _and_ in a second object store; the Docker build stage runs `pnpm install --frozen-lockfile --offline` against a `pnpm store` restored from that bundle (`vendor/store.tgz`, checksummed). | No                                  |
| **T3** | Hotfix to `apps/*` only       | Rebuild from the last good dependency layer (`turbo prune --docker` → `out/json` layer is cached by lockfile hash); source-only change reuses 100 % of the install layer.                                                                                              | No                                  |

Determinism: the lockfile pins **integrity hashes**; the registry host comes from `.npmrc`, so swapping GitHub Packages ↔ Verdaccio ↔ offline store must not change `pnpm-lock.yaml`. This is asserted by Gate **S15** (offline, frozen install, lockfile unchanged) and proven in the registry game-day (P3-006) rather than assumed. The template currently sets `minimumReleaseAge: 4320`; add `minimumReleaseAgeExclude: ["@itservant/*"]`, otherwise a freshly published internal hotfix is refused for three days.

**Version drift / duplicate instances (F25)**

1. `@itservant/core` is a **`peerDependency`** (with a `catalog:` version range) of every `mod-*`; only the app declares it as a dependency, so exactly one copy resolves.
2. Cross-package identity never relies on `instanceof` or module-level state: errors and ports carry a branded `kind` literal; shared registries use `globalThis[Symbol.for("@itservant/core/<name>")]`.
3. Runtime handshake: each module's manifest declares `coreRange`; at boot `assertCompatible(CORE_API_VERSION)` fails fast (readiness red) instead of misbehaving subtly.
4. Downstream **may not** override or locally replace `core`/`mod-*` (`pnpm.overrides`, `link:`, `file:` banned by S12). A needed patch goes upstream (Changeset) and is consumed as a version bump; emergency local patches use `pnpm patch` recorded in `patches/` and expire via a CI check (≤ 14 days).
5. Local cross-repo debugging uses `pnpm link` **outside** the committed tree (never in `package.json`); CI fails on any `link:`/`file:` specifier.

### 6.2 Verdict on Background Workers: PostgreSQL Transactional Queue — Hardened (F23)

> **DECISION (unchanged):** no Redis/BullMQ; a PostgreSQL queue in `core` consumed by `apps/worker`. **Hardened** for write amplification, bloat, pool starvation and PgBouncer.

**Capacity statement:** designed for ≤ 200 jobs/s sustained and bursts of 2,000 enqueues/minute **per tenant database** (hospitality takeaway peaks are well below this). Beyond that the documented step is table partitioning/batch claims, not a new broker.

```sql
CREATE TABLE core.job_queue (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  queue        text        NOT NULL,
  dedupe_key   text,
  payload      jsonb       NOT NULL,
  run_at       timestamptz NOT NULL DEFAULT now(),
  attempts     int         NOT NULL DEFAULT 0,
  max_attempts int         NOT NULL DEFAULT 8,
  locked_by    text,
  locked_until timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
) WITH (
  fillfactor = 70,                         -- room for HOT updates of lease columns
  autovacuum_vacuum_scale_factor = 0.01,
  autovacuum_vacuum_threshold    = 200,
  autovacuum_vacuum_cost_limit   = 2000,
  autovacuum_analyze_scale_factor = 0.02
);
-- Indexes contain only columns that are NOT updated on claim, so claim/lease updates stay HOT.
CREATE INDEX job_queue_ready ON core.job_queue (queue, run_at, id);
CREATE UNIQUE INDEX job_queue_dedupe ON core.job_queue (queue, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Completed and dead jobs leave the hot table in the same statement; archives are partitioned and pruned by DROP PARTITION.
CREATE TABLE core.job_archive (LIKE core.job_queue INCLUDING DEFAULTS, completed_at timestamptz NOT NULL DEFAULT now(), outcome text NOT NULL)
  PARTITION BY RANGE (completed_at);
CREATE TABLE core.cron_state (name text PRIMARY KEY, next_run_at timestamptz NOT NULL, last_run_at timestamptz);
```

```sql
-- claim (batch, lease-based; PgBouncer-transaction-mode safe: no session state)
WITH c AS (
  SELECT id FROM core.job_queue
   WHERE queue = ANY($1) AND run_at <= now() AND (locked_until IS NULL OR locked_until < now())
   ORDER BY run_at, id LIMIT $2
   FOR UPDATE SKIP LOCKED
)
UPDATE core.job_queue j
   SET locked_by = $3, locked_until = now() + $4::interval, attempts = j.attempts + 1
  FROM c WHERE j.id = c.id
RETURNING j.*;

-- complete: move out of the hot table atomically
WITH d AS (DELETE FROM core.job_queue WHERE id = $1 AND locked_by = $2 RETURNING *)
INSERT INTO core.job_archive SELECT d.*, now(), 'done' FROM d;
```

**Operational rules**

1. **Leases, not locks:** `locked_until` default 60 s; handlers heartbeat (extend) while working; a crashed worker's job is reclaimed after expiry. **Handlers are idempotent**, keyed by `job.id` (e.g. CAPI uses `event_id`, Stripe uses its idempotency key).
2. **Retries:** exponential backoff with full jitter; at `max_attempts` move to archive with `outcome = 'dead'` and alert. Poison jobs cannot starve others (claim ordered by `run_at`, batch bounded).
3. **Pools (budget formula):** `max_connections ≥ Σ replicas × (web 10) + worker 4 + migrate 1 + strapi pool + admin 5`; web pool `connectionTimeoutMillis = 2000`; on timeout checkout responds `503` + `Retry-After` rather than queueing indefinitely. Checkout transactions hold a connection only for the short persist step (`SET LOCAL lock_timeout='2s'`, `idle_in_transaction_session_timeout='10s'`).
4. **No `LISTEN/NOTIFY`, no session advisory locks** in app paths (break under PgBouncer transaction pooling). Workers poll with adaptive backoff (250 ms busy → 5 s idle, jittered). Cron uses `core.cron_state`: `UPDATE … SET next_run_at = … WHERE name = $1 AND next_run_at <= now() RETURNING *` — the single winning replica runs the schedule. (The migration runner is the only user of an advisory lock, on a direct connection.)
5. **Bloat control:** hot table stays small (only pending/in-flight); archive partitions dropped on retention (`mod-consent` retention purge uses the same mechanism for its own tables); `pg_stat_user_tables` dead-tuple ratio exported and alerted (> 0.3).
6. **Coolify:** `worker` is a separate service from the same image (`CMD node worker.js`), `stop_grace_period: 40s`, SIGTERM stops claiming and drains in-flight work (≤ 30 s), health check on last-successful-claim timestamp, memory limit with `--max-old-space-size`.
7. **Scheduled jobs** (unchanged set): `mod-commerce/expire-pending-orders` (60 s), `mod-consent/purge-expired-logs` (nightly), `mod-geo/refresh-zone-centroids` (nightly), `mod-consent/capi-retry` (re-verifies consent before each attempt — F27).

### 6.3 Verdict on Umami & ePrivacy Art. 5(3) Compliance Across Target Locales

> **DECISION**: Under EU Directive 2002/58/EC Art. 5(3) (and national transpositions: Slovenian **ZEKom-2 Art. 225**, Italian **Garante Guidelines**, German **TDDDG § 25**), _any_ non-essential read/write to terminal equipment (`localStorage`, `sessionStorage`, `IndexedDB`, or cookies) requires prior opt-in consent. Therefore:
>
> 1. **Cookieless & Storage-Free Configuration by Default**: Umami is configured in **strictly storage-free mode** (custom tracker wrapper that disables `localStorage` session caching and sends only page URL, referrer, and viewport to our self-hosted proxy, where session rotation is computed server-side via a daily rotating salted hash of `IP + User-Agent`).
> 2. **Policy-Driven Toggle in `ConfigEnvelope`**: Because French CNIL (exempts strictly configured first-party analytics) and German DSK / Slovenian IP-RS interpretations can differ on server-side Audience Measurement exemptions, `mod-consent` models `analytics.exemptFromOptIn: boolean` per locale in `ConsentPolicy`. In `strict-eu` mode, even first-party analytics waits for opt-in if any client-side identifier is retained; in `cnil-exempt` mode, storage-free operational telemetry fires on load while Gate P1 strictly asserts `localStorage.length === 0`.

### 6.4 Verdict on Catalogue Pricing Mode (`gross` vs `net`)

> **DECISION**: `PricingBreakdownSchema v2` natively supports both `pricingMode: "gross"` and `pricingMode: "net"` as a tenant-level structural configuration, with **`"gross"` set as the default for all EU B2C tenants** (`auk-gostilnamacek` and `berart-emirati`).

**Rationale**: Under EU Price Indication Directive (98/6/EC), consumer-facing prices in hospitality and retail must be authored and displayed inclusive of VAT (`gross`). Storing `basePriceCents` as gross cents and extracting net via `divRoundHalfAwayFromZero(gross * 10000, 10000 + rateBp)` eliminates 1-cent display discrepancies (e.g. a €10.00 dish at 9.5% VAT always displays as €10.00, never €9.99 or €10.01).

### 6.5 Triage & Harvesting Matrix for Existing `plan/*.md` Files

Across `auk-gostilnamacek` (17 files) and `berart-emirati` (16 files), we establish the following disposition into the Upstream Kernel (`nextjs-stack-template/plan/`):

| Plan File                                                          | Downstream Source   | Disposition            | Upstream Kernel Target & Action                                                                                                                                                                               |
| :----------------------------------------------------------------- | :------------------ | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `00-README.md`                                                     | Both                | **Universalize**       | `plan/00-README.md` — Defines the SSOT governance rule and document map.                                                                                                                                      |
| `01-architecture.md`                                               | Both                | **Universalize**       | `plan/01-architecture.md` — Formalizes the 4-Plane Architecture (Content, Transaction, Control, Worker) and Docker/Coolify topology.                                                                          |
| `02-decisions.md`                                                  | Both                | **Harvest Core ADRs**  | `plan/02-decisions.md` — Port universal ADRs (pure domain layer, Drizzle transaction plane, CSS-only glass surfaces, E.164 phone normalization, versioned registries). Keep dish/real-estate ADRs downstream. |
| `03-design-system.md`                                              | Both                | **Universalize**       | `plan/03-design-system.md` — 3-layer Tailwind v4 token pipeline, OKLCH gamut rules, WCAG contrast gates.                                                                                                      |
| `04-shell-and-navigation.md`                                       | Both                | **Parameterize**       | `plan/04-shell-and-navigation.md` — Defines the dual-layout pattern (Public Browse vs Transactional Portal drawer/sheet) as configurable shell primitives.                                                    |
| `05-cms-schemas.md`                                                | Both                | **Neutralize**         | `plan/05-cms-schemas.md` — Documents only the 6 core Strapi meta-types (`page`, `navbar`, `footer`, `legal-document`, `redirect`, `hierarchy`) + read-only vs privileged API token boundary.                  |
| `06-database-schema.md`                                            | Both                | **Upgrade (F3)**       | `plan/06-database-schema.md` — Documents the `packages/db` migration kernel, `__module_migrations` ledger, and per-module PostgreSQL schemas (`mod_commerce`, `mod_consent`, `mod_geo`, `mod_forms`).         |
| `07-domain-layer.md`                                               | Both                | **Universalize**       | `plan/07-domain-layer.md` — Enforces hexagonal ports, zero I/O in `/domain`, and the `Result<T, E>` error pattern from `berart-emirati`.                                                                      |
| `08-seo-ai-accessibility.md`                                       | Both                | **Universalize**       | `plan/08-seo-ai-accessibility.md` — `llms.txt`, JSON-LD generator ports, `410 Gone` disabled-module rule, and locale `hreflang` invariants.                                                                   |
| `09-conventions.md`                                                | Both                | **Universalize**       | `plan/09-conventions.md` — English camelCase identifiers, Conventional Commits, Changesets, `pnpm catalog:`, and trailer rules.                                                                               |
| `10-tracker.md`                                                    | Both                | **Merge into SSOT**    | Integrated directly into §7 of this document (`rfc-core-standardization-and-modular-harvesting.md`).                                                                                                          |
| `11-site-intelligence.md`                                          | Client-specific     | **Archive Downstream** | Remains strictly in client repos (`gostilnamacek` NAP/hours, `berart` Dubai market data). Upstream ships only a schema template `11-site-intelligence.template.md`.                                           |
| `12-dynamism-audit.md`                                             | Both                | **Universalize L0–L9** | `plan/12-dynamism-audit.md` — Codifies the L0–L8 (CMS/Control-Plane editable without deploy) vs L9 (Hard-coded security & privacy invariants) taxonomy.                                                       |
| `13-terminology.md`                                                | Client-specific     | **Split**              | Core i18n structural rules move to `09-conventions.md`; sector glossaries (hospitality dishes vs Dubai off-plan SPA terms) stay downstream.                                                                   |
| `14-incidents.md`                                                  | Both                | **Harvest Guards**     | `plan/14-incidents.md` — Seed with universal post-mortems (hydration mismatches, ESLint CI import-order flapping `P0-277`, OSRM foot-profile speed bug `P0-674`).                                             |
| `15-privacy-and-consent.md`                                        | `berart-emirati`    | **Promote to Core**    | `plan/15-privacy-and-consent.md` — Upgraded with Gate P1–P6 dual-layer verification and ePrivacy Art. 5(3) policy table.                                                                                      |
| `16-container-audit.md` & `17-strapi-credential-reconciliation.md` | `auk-gostilnamacek` | **Fold into Core Ops** | Folded into `01-architecture.md` (`turbo prune --docker` multi-stage builds) and `05-cms-schemas.md` (least-privilege DB & API credentials).                                                                  |

---

## 7. Master Execution Tracker & Phase-by-Phase Tasklist

> **Governance Rule**: Work is unlocked strictly by phase exit gates, never by calendar dates. Every PR touching a task below must update its status checkbox (`[ ]` $\to$ `[x]`) and record the commit SHA in the same commit.

### Phase 0: Contract Freeze, Math Hardening & Governance Setup (Blocks All Phases)

> **v2.1 note:** `P0-003`, `P0-004`, `P0-005` implement the **v2.1** contracts in §2 (not the v2.0 snippets). `P0-009`–`P0-017` are new pre-flight tasks from the red-team audit.

**Progress**: `17 / 17 Tasks Completed` | **Status**: `PHASE 0 COMPLETED (100% EXIT GATES GREEN)`

- [x] **`P0-001`** — **Centralize Workspace Catalog & Lockfile Hygiene (Traps T1, T2, T4)**
  - **Scope**: Convert `pnpm-workspace.yaml` in `nextjs-stack-template` to declare `catalog:` for all shared dependencies (`zod`, `react`, `react-dom`, `next`, `typescript`, `vitest`, `@playwright/test`). Add `.gitattributes` (`pnpm-lock.yaml linguist-generated=true -diff`).
  - **Verify**: `pnpm install --frozen-lockfile` succeeds; single resolved version of `react` and `zod`.
- [x] **`P0-002`** — **Scaffold `packages/core` with `ConfigEnvelope`, `ModuleManifest` & `FAIL_POLICY`**
  - **Scope**: Implement `ConfigEnvelopeSchema` (with Ed25519 signature verification via `node:crypto`), `ModuleManifest<C>`, `ModuleRuntime<C>`, `FAIL_POLICY`, and `Result<T, E>` primitives in `packages/core`.
  - **Verify**: Unit tests verify valid Ed25519 signature acceptance, tampered payload rejection, and monotonic `epoch` enforcement.
- [x] **`P0-003`** — **Implement `@repo/mod-commerce/domain` Pricing Engine v2 (Fixes F1, F2)**
  - **Scope**: Implement `AdjustmentSchema`, `TaxRateTableSchema`, `PricingBreakdownSchema v2`, `allocateProRata` (largest-remainder), `divRoundHalfAwayFromZero`, and `TaxConfigurationError`.
  - **Verify**: **Gate P7** passes 1,000 `fast-check` property runs and 25 multi-rate (`22%` + `9.5%` + `0%`) golden invoices in both `gross` and `net` modes.
- [x] **`P0-004`** — **Implement `@repo/mod-commerce/domain` Cart & Discriminated Checkout Schemas (Fixes F6, F10)**
  - **Scope**: Implement `CartItemSchema` (with deterministic `lineId`), `CartStateSchema` (`cartVersion`), `NamespacedMetadataSchema`, and `CheckoutPayloadSchema` (`z.discriminatedUnion("fulfillmentType", ...)`).
  - **Verify**: Vitest schema suite verifies rejection of un-namespaced metadata, missing `deliveryAddress` on delivery orders, and timezone offset preservation (`+02:00`).
- [x] **`P0-005`** — **Implement `@repo/mod-geo/domain` & `OsrmClient` v2 (Fixes F5, F12)**
  - **Scope**: Implement `RouteProfileConfig`, `OsrmClient` with zero `process.env` reads, 5-failure/30s circuit breaker, 1.5s checkout timeout, `snapToPrivacyGrid` (10m rounding), and structured `RouteOutcome` (`degraded`, `reason`).
  - **Verify**: **Gate P8** chaos suite passes all 6 fault scenarios (500, timeout, pedestrian speed 4.5 km/h, sub-30s route, circuit open, unconfigured profile).
- [x] **`P0-006`** — **Implement `@repo/mod-consent` & `@repo/mod-forms` Core Contracts**
  - **Scope**: Harvest `ConsentPolicy`, `ConsentStateSchema`, and `TelemetrySink` port into `packages/mod-consent`; harvest immutable versioned `form-registry.ts`, `form-branching.ts`, and 4-state answer taxonomy into `packages/mod-forms`.
  - **Verify**: `pnpm --filter @repo/mod-consent test` and `pnpm --filter @repo/mod-forms test` exit 0.
- [x] **`P0-007`** — **Triage & Commit Universal `plan/00`–`15` Documentation Suite**
  - **Scope**: Populate `plan/00-README.md` through `plan/15-privacy-and-consent.md` in `nextjs-stack-template` per the §6.5 Triage Matrix.
  - **Verify**: Markdown link checker passes with zero dead links.
- [x] **`P0-008`** — **DPO & Principal Sign-Off on `FAIL_POLICY` and `ConsentPolicy` Fixtures**
  - **Scope**: Commit `qa/fixtures/consent-policy.strict-eu.json` and `qa/fixtures/consent-policy.cnil-exempt.json`.
  - **Exit Criterion for Phase 0 (v2.0, SUPERSEDED by the amended criterion below)**: Gates `S1`, `S2`, `S3`, `P7`, `P8` green.
- [x] **`P0-009`** — **Trust model, `verifyEnvelope` and adversarial suite (F14, F15, F16, F35)**
  - **Scope**: `packages/core/src/config/{envelope,verify,trust-roots}.ts`, root/signing/approver key ceremony runbook, CRL handling, epoch ratchet SQL, freshness attestation client, LKG ring with `rename(2)`.
  - **Verify**: **Gate P14** and **P9** fully green; key-ceremony dry run documented.
- [x] **`P0-010`** — **Money arithmetic v2.1 and tax sign-off (F17–F21)**
  - **Scope**: `money.ts` (BigInt allocation, bounds), per-bucket engine, `components`, `discounts[]`, `paymentRequirement`, credit-note function, lint **S16**. Tax advisor reviews the 40 golden invoices and decides per-country treatment of delivery fees (`follows_principal` vs fixed) and the invoice-level VAT rounding rule (Art. 226).
  - **Verify**: **Gate P7** (≥ 5,000 seeded runs + goldens) and **S16** green; written advisor sign-off attached.
- [x] **`P0-011`** — **Server-authoritative checkout contract (F13, F26)**
  - **Scope**: `CheckoutLineInputSchema`, `CatalogResolver`/`DeliveryQuoteProvider`/`DiscountResolver` ports, idempotency table + payload hash + scope hash, Server Action guards (`allowedOrigins`, `bodySizeLimit`, rate limit).
  - **Verify**: **Gate P13** green against real PostgreSQL.
- [x] **`P0-012`** — **Migration runner protocol (F22)**
  - **Scope**: `defineMigration` with `mode`/`phase`, `core.migration_ledger`, advisory-locked runner, `lock_timeout`, `no_tx` handling, N-1 compatibility harness, `S8` with `fetch-depth: 0`.
  - **Verify**: **Gate S11** (a–f) and **S8** green.
- [x] **`P0-013`** — **Registry-outage pre-flight (F24)**
  - **Scope**: Verdaccio on Coolify (shared), vendored store bundle in release job, `minimumReleaseAgeExclude: ["@itservant/*"]`, image-based deploy (CI builds, Coolify pulls digest), last-5-digests retention.
  - **Verify**: **Gate S15** green; rehearsal: block GitHub Packages at the network level and complete T0–T3 recoveries (recorded in `plan/14-incidents.md` as a drill).
- [x] **`P0-014`** — **Single-instance `core` (F25)**
  - **Scope**: `peerDependencies`, branded errors, `Symbol.for` registries, `CORE_API_VERSION` handshake, `link:`/`file:`/overrides ban.
  - **Verify**: **Gate S12** green, including a negative test with a deliberately duplicated `core`.
- [x] **`P0-015`** — **Consent cookie and audit design (F27)**
  - **Scope**: server-issued, signed, `HttpOnly` consent cookie bound to `consentRecordId`; mirror flag for client UI; DB-verified withdrawal check with ≤ 30 s cache; migrate away from the template's client-writable `cookie-consent` JSON in `apps/ui/src/lib/cookie-consent.ts`.
  - **Verify**: **Gate P6** (all seven cases) and **P5** green.
- [x] **`P0-016`** — **Deterministic test harness (F28–F30, F32, F33, F34)**
  - **Scope**: pinned Playwright image digest, mutation-spy `addInitScript`, `data-hydrated` marker, `window.__hydrationErrors` via `onRecoverableError`, `page.clock`, `Clock` port, `retries: 0` policy, ban on `waitForTimeout`, `n/no-process-env`, API Extractor, canary-based S9, **S14**.
  - **Verify**: harness self-tests (injected hydration error, injected late cookie, injected service-worker request) are _detected_ by P1/P2/P4; **S14** green.
- [x] **`P0-017`** — **Independent review and legal verification (F36)**
  - **Scope**: external reviewer (not the author) audits §4 and §2.1 as built; DPO/counsel verify national ePrivacy transposition citations and the consent-exemption position per locale; results recorded as ADRs.
  - **Exit Criterion for Phase 0 (amended v2.1)**: `P0-009`–`P0-012` and `P0-014` complete before Phase 1 starts; `P0-013`, `P0-015`, `P0-016`, `P0-017` complete before any Phase 2 work that touches a live tenant. Gates `S1–S5`, `S8`, `S9`, `S11`, `S12`, `S16`, `P6`, `P7`, `P8`, `P13`, `P14` green in CI.

---

### Phase 1: Boundary Hardening, Migration Kernel & Static Gates (S1–S16)

**Progress**: `9 / 9 Tasks Completed` | **Status**: `COMPLETED (Phase 1 100% verified, unlocking Phase 2)`

- [x] **`P1-001`** — **Wire Hexagonal Ports in `@repo/mod-commerce/ports` (Fixes F8)**
  - **Scope**: Define `DeliveryQuoteProvider`, `DiscountResolver`, `TaxRateResolver`, and `PaymentProvider` in `@repo/mod-commerce/ports`. Ensure zero imports between `mod-commerce` and `mod-geo`.
  - **Verify**: **Gate S4** (`scripts/check-module-dag.mjs`) confirms strict DAG and zero undeclared cross-module imports.
- [x] **`P1-002`** — **Build `packages/db` Migration Kernel & Namespaced Module Migrations (Fixes F3, T7)**
  - **Scope**: Implement `defineMigration` and `__module_migrations` ledger runner in `packages/db`. Create initial namespaced migrations inside `mod-consent`, `mod-commerce`, `mod-geo`, and `mod-forms`.
  - **Verify**: **Gate S8** passes; dry-run migration against clean PostgreSQL 16 container applies all 4 module schemas (`mod_consent`, `mod_commerce`, `mod_geo`, `mod_forms`) idempotently.
- [x] **`P1-003`** — **De-Brand `apps/strapi` & Enforce Meta-Schema Hash Gate (Gate S10)**
  - **Scope**: Verify `apps/strapi` contains only core meta-types (`page`, `navbar`, `footer`, `legal-document`, `redirect`, `hierarchy`, `health`, `revalidate`). Implement `scripts/check-strapi-meta.mjs`.
  - **Verify**: **Gate S10** passes; `pnpm generate:types` produces zero diff.
- [x] **`P1-004`** — **Harden `packages/logging` with Mandatory GDPR PII Redaction (Gate S9)**
  - **Scope**: Configure Pino redaction paths covering `email`, `phone`, `phoneE164`, `lat`, `lng`, `ip`, `customer.name`, and `req.headers.cookie`.
  - **Verify**: **Gate S9** unit test logs a mock `CheckoutPayload` and asserts 100% of PII fields are replaced with `[REDACTED]`.
- [x] **`P1-005`** — **Implement Static Gates `S1`–`S10` in Root Scripts & GitHub Actions**
  - **Scope**: Port `eslint.domain-order.mjs` (`P0-277` fix from `gostilnamacek`), add `no-process-env-in-packages` (S3), API surface snapshot check (S5), i18n parity check (S6), and bundle budget analyzer (S7).
  - **Verify**: `pnpm lint && pnpm typecheck && pnpm check:gates-static` passes in `< 45s`.
- [x] **`P1-006`** — **Implement Build-Time Module Registry Generator & HTTP `410 Gone` Proxy**
  - **Scope**: Create `scripts/generate-module-registry.ts` producing `apps/ui/src/modules/registry.generated.ts` and dynamic `transpilePackages` (fixing Trap T9). Wire Next.js `proxy.ts` to return HTTP `410 Gone` for routes belonging to disabled structural modules.
  - **Verify**: **Gate P10** passes in Playwright (`410 Gone` returned, sitemap cleaned, module chunk 0 bytes).
- [x] **`P1-007`** — **Implement Dual-Layer Privacy & Hydration Gates (`P1`–`P6`, `P11`, `P12`)**
  - **Scope**: Implement `qa/tests/playwright/e2e/privacy-gates.spec.ts` (CDP storage/cookie inspection, `context.route` intercept, `.next` static scan, reject/withdrawal flow P5), `hydration.spec.ts` (multi-TZ P4), multi-tab cart concurrency (P11), and Vitest `TelemetrySink` CAPI short-circuit test (P6).
  - **Exit Criterion for Phase 1**: All Static Gates (`S1`–`S10`) and Runtime Gates (`P1`–`P8`, `P10`–`P12`) pass in GitHub Actions.
- [x] **`P1-008`** — **Implement new static gates `S12`–`S16` in root scripts and Actions (F24, F25, F16, F33, F20)**
  - **Verify**: each gate has a _negative fixture_ (a deliberately violating branch/file) proving it fails; `pnpm check:gates-static` ≤ 60 s.
- [x] **`P1-009`** — **Flake-budget policy for runtime gates (F28–F30)**
  - **Scope**: gates P1–P6, P9–P12 enter CI as _non-blocking_ with trend reporting; each becomes **blocking** only after 50 consecutive green runs on the pinned runner; any failure after that is an incident, not a retry.
  - **Verify**: dashboard of last-50 results per gate committed under `qa/`; policy documented in `plan/09-conventions.md`.
  - **Exit Criterion for Phase 1 (amended v2.1)**: S1–S16 blocking and green; P4 proven against the **production** build (negative test: injected mismatch is caught).

---

### Phase 2: Control Plane Runtime, Secret Isolation & Background Worker

**Progress**: `10 / 10 Tasks Completed` | **Status**: `PHASE 2 COMPLETED (100% GATES VERIFIED)`

- [x] **`P2-001`** — **Implement 3-Tier Config Resolution & Atomic LKG Volume Persistence**
  - **Scope**: Build the Control Plane client in `packages/core/src/config/loader.ts` supporting `remote` (ETag 60s poll, 3s timeout) $\to$ `lkg_snapshot` (`/data/config/lkg-1.json` + `lkg-2.json` atomic rename) $\to$ `build_default`, plus the 7-day staleness Pino/Sentry alert.
  - **Verify**: **Gate P9** chaos drill passes (Control Plane stubbed to 500, expired LKG, and bad Ed25519 signature).
- [x] **`P2-002`** — **Implement Server-Only Secret Reference Resolver**
  - **Scope**: Implement `packages/core/src/secrets/resolver.ts` (`import "server-only"`) resolving `secretRefs` from Docker/Coolify secrets. Add CI scan asserting zero secret values or private tokens exist in `.next/static`.
  - **Verify**: Build artifact scan confirms zero matches for secret patterns.
- [x] **`P2-003`** — **Implement `apps/worker` PostgreSQL Transactional Outbox & Job Runner (Fixes F11)**
  - **Scope**: Create `packages/core/src/worker` and `apps/worker` using PostgreSQL `FOR UPDATE SKIP LOCKED` over `core.job_queue`. Register handlers for `order.expire`, `consent.retention_purge`, `geo.precompute_centroids`, and `capi.retry`.
  - **Verify**: Integration test inserts a transactional order + outbox job, simulates worker tick, and verifies job completion and CAPI consent re-check before dispatch.
- [x] **`P2-004`** — **Harden Dockerfiles with `turbo prune --docker` (Trap T13)**
  - **Scope**: Update `Dockerfile` for `apps/ui`, `apps/strapi`, and `apps/worker` to use `turbo prune <app> --docker`, separating `out/json` (`pnpm install --frozen-lockfile`) from `out/full` source layers.
  - **Verify**: Code-only edit in `apps/ui` reuses 100% of the Docker dependency install layer cache.
- [x] **`P2-005`** — **Wire Coolify Redeploy Webhook & `/api/health/config` Readiness Probe**
  - **Scope**: Expose `/api/health/config` reporting `{ epoch, source, stale, enabledModules }` (without leaking config values) and wire structural flag changes to trigger Coolify build webhooks.
  - **Exit Criterion for Phase 2**: Full Gate Matrix (`S1`–`S10`, `P1`–`P12`) green; staging container boots cleanly with LKG volume and worker container active.
- [x] **`P2-006`** — **Queue hardening and load test (F23)**
  - **Scope**: `core.job_queue`/`job_archive`/`cron_state` DDL and claim/complete SQL from §6.2, leases + heartbeat, pools and budgets, `503 + Retry-After` on pool timeout, dead-tuple metrics and alert.
  - **Verify**: **Gate P15** green on the CI reference container.
- [x] **`P2-007`** — **Timer, cache and memory discipline (F31, F32)**
  - **Scope**: `instrumentation.ts` singleton starter, chained jittered single-flight poller, `BoundedRouteCache` with coalescing, body-drain helper, SIGTERM drain, `--max-old-space-size`, heap and cache gauges in `/api/health/ready`.
  - **Verify**: **Gate P16** green; DST fixtures for slot validation pass.
- [x] **`P2-008`** — **DB-anchored epoch floor and LKG ring (F15, F35)**
  - **Scope**: `core.config_state` ratchet, `BUILD_MIN_EPOCH` injection in CI image build, per-replica LKG directories, state machine `fresh/stale/expired`.
  - **Verify**: **P14** cold-start and replay cases and **P9** state matrix green on two replicas sharing one database and _no_ shared volume.
- [x] **`P2-009`** — **Authority enforcement in modules (F16)**
  - **Scope**: per-module `guardrails`, `secretSlots`, `EGRESS_ALLOWLIST` enforcement, Stripe account pin (`STRIPE_ACCOUNT_ID`), approval-signature path, safety lattice.
  - **Verify**: **S13** and **P14** green; staging test where a validly signed but out-of-bounds envelope is rejected and logged.
- [x] **`P2-010`** — **Pre-deploy `migrate` job and rollback runbook (F22)**
  - **Scope**: Coolify pre-deploy command from the new image digest, readiness gate on `schemaVersion`, pre-contract `pg_dump`, runbook for failed migration _k_ of _n_.
  - **Verify**: staging drill — inject failure at migration 3 of 5: traffic stays on previous containers, fix-forward succeeds.
  - **Exit Criterion for Phase 2 (amended v2.1)**: full matrix green (S1–S16, P1–P16); worker and ui boot cleanly on an empty database **and** on N-1 data.

---

### Phase 3: Downstream Migration, Changesets & Bidirectional Backport Rollout

**Progress**: `8 / 8 Tasks Completed` | **Status**: `COMPLETE`

- [x] **`P3-001`** — **Configure Changesets & GitHub Packages Publishing Pipeline**
  - **Scope**: Add `@changesets/cli` and `.github/workflows/release-packages.yml` to publish `@itservant/mod-*` and `@itservant/core` on tagged releases.
  - **Verify**: Dry-run release publishes `v2.0.0` packages with generated `CHANGELOG.md` and `.d.ts` snapshots.
- [x] **`P3-002`** — **Enforce `CODEOWNERS`, `.upstream.lock`, and Divergence Budget Gate (Trap T14)**
  - **Scope**: Add `.github/CODEOWNERS` on `packages/*`, commit-trailer lint for `Upstream-PR:`, and `scripts/check-divergence-budget.mjs` (failing CI if downstream `packages/` differs from upstream tag by `> 0` lines).
  - **Verify**: Simulated local edit to `packages/mod-commerce` in a downstream test branch fails CI immediately.
- [x] **`P3-003`** — **Migrate `auk-gostilnamacek` to `@itservant/mod-commerce` v2 & `@itservant/mod-geo` v2**
  - **Scope**: Replace `auk-gostilnamacek/packages/domain/src/orders/*` and `delivery/*` with `@itservant/mod-commerce` and `@itservant/mod-geo`, wiring hospitality-specific 15% rules (Slovenian `9.5%` food / `22%` packaging & alcohol VAT table, ZOPA 18+ metadata, Šmartno/Črnuče zone definitions) via adapters.
  - **Verify**: All `gostilnamacek` Playwright E2E tests (`takeaway-checkout.spec.ts`, `delivery-flow.spec.ts`, `p5-invariants.spec.ts`) pass without regression.
- [x] **`P3-004`** — **Migrate `berart-emirati` to `@itservant/mod-consent` v2 & `@itservant/mod-forms` v2**
  - **Scope**: Replace `berart-emirati/packages/domain/src/consent.ts` and `form-*.ts` with `@itservant/mod-consent` and `@itservant/mod-forms`, injecting the Dubai advisory stage registry (`2026.10.1` and legacy `2025.01.1`) as client configuration.
  - **Verify**: All `berart-emirati` unit and E2E suites pass; historical form answer replay verified against both schema versions.
- [x] **`P3-005`** — **Execute End-to-End Backport Drill (< 1 Day Round-Trip)**
  - **Scope**: Author a module improvement originating from a client need, submit PR to `nextjs-stack-template` with a Changeset, publish new patch version, and consume via `pnpm up` in both downstream clients.
  - **Exit Criterion for Phase 3**: Zero local patches in downstream `packages/mod-*`; both production clients running on pinned `v2.0.0` kernel modules.
- [x] **`P3-006`** — **Registry-outage game-day (F24)**: block GitHub Packages for 4 h in staging; ship a hotfix through T1/T2; confirm lockfile unchanged and image digest reproducible.
- [x] **`P3-007`** — **Key lifecycle game-day (F14, F15)**: (a) routine signing-key rotation with 30-day overlap → zero LKG invalidation; (b) simulated signing-key compromise → CRL with `compromisedSince`, new certificate, tenants fall back to ring entry and recover; (c) root rotation release (old + new roots) and break-glass redeploy within 4 h.
- [x] **`P3-008`** — **Restore drill (F22)**: restore a pre-contract `pg_dump` into a scratch database, replay, verify order breakdown hashes (`breakdown_hash`) and consent audit continuity.
  - **Exit Criterion for Phase 3 (amended v2.1)**: all three game-days recorded as drills in `plan/14-incidents.md` with measured recovery times (targets: registry T1/T2 ≤ 30 min, key compromise ≤ 1 h, root break-glass ≤ 4 h, restore ≤ 2 h).

---

## 8. Final Production Verdict, Day-2 Failure Register and Open Assumptions (v2.1)

### 8.1 Verdict

| Scope                                                                        | Decision                                                                                         | Condition                                                                                                                                                  |
| :--------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0 — contracts, pure libraries, tests, gates**                        | **GO — unfreeze now.**                                                                           | Implement against the **v2.1** contracts only. The v2.0 snippets for pricing, checkout, envelope and migrations are superseded and must not be coded from. |
| **Phase 1 — static gates, boundary hardening**                               | **GO after** `P0-009`–`P0-012`, `P0-014` are complete.                                           | These produce the money, trust, checkout and migration contracts every other module depends on.                                                            |
| **Phase 2 — Control Plane runtime, worker, anything touching a live tenant** | **NO-GO until** `P0-013`, `P0-015`, `P0-016`, `P0-017` are complete and Gates P13–P16 are green. | Registry survivability, consent-cookie redesign, deterministic privacy gates and independent crypto/legal review are prerequisites.                        |
| **Phase 3 — migrating `auk-gostilnamacek` / `berart-emirati` onto modules**  | **NO-GO until** Phase 2 exit and the three game-days are recorded.                               | Production tenants take no module that has not survived key-compromise, registry-outage and restore drills.                                                |

This is a conditional, phased sign-off: v2.1 is safe to start **implementation**; it is **not** a licence to put v2.1 modules on a production tenant.

### 8.2 Day-2 Failure Register (detection → automatic response → gate)

| Failure                                           | Detection                                 | Automatic response                                                 | Gate                 |
| :------------------------------------------------ | :---------------------------------------- | :----------------------------------------------------------------- | :------------------- |
| Control Plane breached, rogue envelope signed     | `config.reject`, epoch/risk anomaly alert | Out-of-bounds or unapproved envelope rejected whole; C2 unaffected | P14, S13             |
| Signing key stolen                                | CRL published by root                     | Post-`compromisedSince` envelopes rejected; ring fallback          | P14, game-day P3-007 |
| Old envelope replayed after restart / new replica | Epoch ratchet in PostgreSQL               | Rejected; cold start needs attestation                             | P14, P9              |
| Control Plane unreachable for days                | `stale`/`expired` state                   | High-risk frozen, then `FAIL_POLICY`                               | P9                   |
| Migration fails midway                            | Runner exit code, ledger `failed`         | Traffic not switched; N-1 stays live                               | S11, P2-010          |
| Two runners start together                        | Advisory lock                             | One applies, other no-ops                                          | S11                  |
| Queue table bloats                                | Dead-tuple gauge                          | Alert; archive partition drop                                      | P15                  |
| Pool starvation at checkout peak                  | Pool-wait p99, `503` rate                 | `503 + Retry-After`, no pile-up                                    | P15                  |
| Worker crashes mid-job                            | Lease expiry                              | Job reclaimed once; idempotent handler                             | P15                  |
| GitHub Packages outage                            | Build failure on install                  | T0–T3 recovery                                                     | S15, P3-006          |
| Duplicate `core` in a client                      | Single-instance check, boot handshake     | CI fails / readiness red                                           | S12                  |
| Forged client price/zone                          | Strict schema + re-pricing                | Catalogue price used; `409` on mismatch                            | P13                  |
| Retried/concurrent checkout                       | Idempotency unique index                  | One order, replay response                                         | P13                  |
| 100 % coupon / mixed-VAT rounding                 | Runtime invariants + fuzz                 | `paymentRequirement: none`; invariants throw if broken             | P7                   |
| Consent withdrawn on another device               | DB-verified cookie                        | CAPI blocked ≤ 30 s                                                | P5, P6               |
| Memory growth in long-running container           | Heap/cache gauges, `--max-old-space-size` | Restart with alert before OOM                                      | P16                  |
| Hydration regression in prod build                | `__hydrationErrors` + error codes         | Build fails                                                        | P4                   |
| Marketing request via service worker              | CDP on all targets                        | Build fails                                                        | P2                   |
| Test key/endpoint shipped                         | Image scan                                | Build fails                                                        | S14                  |

### 8.3 Assumptions and Claims Not Verified (must be closed before the phase noted)

| #   | Item                                                                                                                                                                                                                                                      | Why unverified                              | Owner / deadline                            |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------ | :------------------------------------------ |
| U1  | This document was produced from the three repositories and the two audit rounds, but **no code was executed and no gate was run**. All gates are specifications until implemented.                                                                        | Planning-only mandate.                      | Phase 0                                     |
| U2  | Independence: the same architect wrote v2.0 and v2.1. Author-correlated blind spots are likely, especially in cryptographic protocol design.                                                                                                              | Process limit.                              | `P0-017` (external reviewer) before Phase 2 |
| U3  | Statutory citations (national transpositions of ePrivacy Art. 5(3), Directive 2006/112/EC Art. 226 per-rate rule, ancillary-supply treatment of delivery fees per country, Price Indication Directive position) are not confirmed by counsel/tax advisor. | Legal judgement.                            | `P0-010`, `P0-017`                          |
| U4  | That the lockfile is byte-identical when switching registry host (GitHub Packages ↔ Verdaccio ↔ offline store).                                                                                                                                           | pnpm behaviour must be proven by drill.     | `S15`, `P3-006`                             |
| U5  | Next.js 16 specifics: `serverActions.allowedOrigins`/`bodySizeLimit` option names, `instrumentation.ts` runtime scoping, `proxy.ts` handling of `410`, `onRecoverableError` wiring.                                                                       | Not verified against the installed version. | Phase 0 spike                               |
| U6  | Capacity figures (200 jobs/s, pool sizes, p99 targets) are engineering estimates, not measurements on the Coolify hosts.                                                                                                                                  | No load data.                               | `P15` calibrates and may amend §6.2         |
| U7  | Ed25519/JCS library choice (`node:crypto` + a vetted RFC 8785 implementation) and constant-time behaviour.                                                                                                                                                | Library selection not done.                 | `P0-009`                                    |
