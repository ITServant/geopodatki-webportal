# nextjs-stack-template — v2.1 Modular Kernel Architecture

> **Next.js 16 (App Router) · React 19 · Strapi v5 · Turborepo · pnpm catalog · Coolify · PostgreSQL 16**

An enterprise-grade Upstream Kernel designed for modular scalability and multi-tenant client deployments (`client-alpha`, `client-beta`). Governed by strict architectural boundaries, hexagonal ports/adapters, and automated CI/CD verification gates. See [Architecture & Growth Playbook](docs/ARCHITECTURE_AND_GROWTH_PLAYBOOK.md) for the full Stage 1–4 kernel, outbox, entitlements, telemetry, and Control Plane reference.

---

## 🏛️ The 85/15 Governance Rule

We enforce a strict separation between universal business capabilities and client-specific presentation:

- **The 85% Core Platform (Upstream Kernel)**: Universal commercial, geo, consent, and form logic is harvested into isolated, versioned packages (`packages/mod-*`). Modules maintain zero circular dependencies, depend on `@repo/core` as a `peerDependency`, and interact strictly through typed interfaces (hexagonal ports).
- **The 15% Client Layer (Downstream Tenants)**: Sector-specific branding, CSS variables (Tailwind tokens), custom adapters (Stripe, OSRM endpoints, Meta CAPI), and page-builder dynamic zones.

---

## 🏗️ Monorepo Topology

```text
nextjs-stack-template/
├── apps/
│   ├── ui/                    # Next.js 16 App Router (Core shell, minimal routing, port 3000)
│   ├── strapi/                # Strapi v5 CMS (Core meta-types only, port 1337)
│   ├── worker/                # Background transactional job, outbox & telemetry processor
│   ├── control-plane/         # Central Control Plane hub (Tenant registry, heartbeats, Advisory Radar)
│   └── docs/                  # Docusaurus documentation site (port 3300)
│
├── packages/
│   ├── core/                  # Canonical JSON (RFC 8785), Ed25519 envelopes, FAIL_POLICY, single-instance
│   ├── db/                    # Advisory-locked migration runner, core.migration_ledger, tx/no_tx DDL
│   ├── design-system/         # Tailwind CSS v4 tokens, glassmorphism utilities, editor styles
│   ├── logging/               # Structured Pino logging + OpenTelemetry + GDPR PII redaction
│   ├── shared-data/           # Shared constants, types, and URL utilities
│   ├── strapi-types/          # Auto-generated TypeScript types from Strapi schemas
│   │
│   │   # --- TARGET EXTRACTION MODULES (The 85% Domain Logic) ---
│   ├── mod-commerce/          # EU VAT Art. 79/226 pricing engine, carts, credit notes, server checkout
│   ├── mod-consent/           # ePrivacy Art. 5(3) signed HttpOnly cookie, DB audit verifier, CAPI gate
│   ├── mod-geo/               # Privacy-grid rounding (~10m), haversine, zero-env OsrmClient, circuit breaker
│   ├── mod-forms/             # Dynamic questionnaire registry, stage branching, 4-state answer taxonomy
│   ├── mod-crm/               # Idempotent first-party CRM projection & outbox replay/pruning
│   ├── mod-telemetry/         # Zero-PII k-anonymity (k=5) collector & signed heartbeat transmitter
│   ├── mod-admin-ui/          # Capability-gated admin UI slots (<CrmContextDrawer />)
│   ├── mod-accounting-vasco/  # Vasco accounting batch mapping & EU B2B reverse-charge helpers
│   ├── mod-rental/            # Rental pricing & booking outbox helpers
│   └── mod-reservations/      # Asset allocation state machine, TTL sweep & driver eligibility
│
├── qa/
│   ├── fixtures/              # Statutory consent policies (strict-eu, cnil-exempt)
│   └── tests/playwright/      # Deterministic privacy gates (P1-P6), CDP storage spy, axe, SEO
│
└── scripts/                   # Automated static architecture gates (S1–S16)
```

---

## 🚀 Modern Stack

| Layer                     | Technology            | Specification / Standard                                                  |
| :------------------------ | :-------------------- | :------------------------------------------------------------------------ |
| **Frontend Shell**        | Next.js 16 App Router | React 19, Server Actions, Turbopack, dynamic module proxy                 |
| **CMS**                   | Strapi v5             | Core meta-types only (`page`, `navbar`, `footer`, `legal-document`, etc.) |
| **Worker Queue**          | Node.js Worker        | PostgreSQL `core.job_queue` with `SKIP LOCKED`, leases, HOT updates       |
| **Database & Migrations** | PostgreSQL 16         | Advisory locks (`itservant.migrate`), modular timestamped migrations      |
| **Package Management**    | pnpm 11.8+            | Centralized `catalog:`, workspace protocols, supply-chain verification    |
| **Build & Orchestration** | Turborepo             | Remote caching, task DAG, Docker container builds                         |
| **Deployment**            | Coolify & Docker      | Immutable CI container digests (`sha256:...`), zero-registry rollbacks    |
| **Cryptographic Plane**   | Ed25519 & SHA-256     | RFC 8785 canonical JSON envelopes, monotonic epoch ratchets, LKG ring     |
| **Shared Object Store**   | TrueNAS RustFS S3     | Decoupled shared media, ZFS snapshots, `<tenant>-media` tenant buckets    |

---

## 🗄️ Universal Media Storage Architecture (TrueNAS RustFS S3)

Media assets (imagery, document uploads, branding assets) are completely decoupled from ephemeral application container disks and persisted to the dedicated TrueNAS SCALE RustFS object storage cluster:

- **Storage Endpoint**: S3-compatible API at `http://192.168.200.200:9000` (Web Console at `http://192.168.200.200:9001`).
- **Persistent ZFS Storage**: Directly backed by `/mnt/data/secure/apps/rustfs`.
- **Tenant Bucket Convention**: Each client deployment binds to an isolated bucket named `<project-slug>-media` (e.g. `stack-template-media`, `client-alpha-media`).
- **Path-Style Access Enforcement**: Non-AWS IP/port-based S3 endpoints mandate `forcePathStyle: true` in the S3 provider options to eliminate sub-domain bucket resolution issues.
- **Backup & Retention Policy**: Decoupled from container redeployments and CI pipelines. Storage is protected by automated TrueNAS ZFS snapshot replication schedules and offline backup policies. Local container file uploads (`public/uploads`) are strictly deprecated.

---

## 🛡️ Quality Verification Gates

The monorepo enforces automated quality gates across every commit and pull request.

### 1. Static Architecture & Security Gates (`S1–S16`)

Run all static architectural and compliance linters:

```bash
pnpm check:gates-static
```

Sub-commands:

- `pnpm check:migrations`: Verifies migration naming, immutability, and approval markers (Gate S8).
- `pnpm check:single-instance`: Asserts single-instance core, `peerDependencies`, and ban on overrides (Gate S12).
- `pnpm check:hygiene`: Scans production images for zero test routes, trust-root leaks, or secret `.env` files (Gate S14).
- `pnpm check:registry`: Validates `minimumReleaseAgeExclude` and offline install resilience (Gate S15).
- `pnpm check:money`: Enforces integer `BigInt` arithmetic across domain financial modules (Gate S16).

### 2. Domain & Integration Test Gates (`P6–P16`)

Run the full automated test suite:

```bash
pnpm test
```

- **Gate P6 & Consent Suite**: Server-issued HMAC-signed consent cookie, DB withdrawal caching $\le 30$s, and CAPI fail-closed egress.
- **Gate P7 & Invariants I1–I8**: EU VAT Directive Art. 79 largest-remainder math verified across $\ge 5,000$ property-based fuzz runs and 40 golden invoices.
- **Gate P8 & OSRM Chaos**: OSRM routing faults (500 errors, timeouts, implausible pedestrian speeds, circuit breaker trips) fail closed to calibrated reference speeds.
- **Gate P9 & P14 Adversarial Suite**: Ed25519 envelope signature validation, monotonic epoch floor enforcement, and atomic LKG ring recovery.
- **Gate P11 & P13 Checkout Surface**: Server-authoritative price resolution, payload/scope HMAC idempotency, and anti-forgery guards.

### 3. Playwright Deterministic Privacy & Hydration Gates (`P1–P5`)

Run the Playwright test suite with mutation-spy pre-injection and zero retries:

```bash
pnpm --filter @repo/tests-playwright exec playwright test --project=privacy-gates
```

---

## ⚡ Essential Commands

Run commands from the monorepo root:

```bash
pnpm install          # Install dependencies with frozen catalog
pnpm dev              # Start all applications concurrently
pnpm dev:ui           # Start Next.js App Router only (port 3000)
pnpm dev:strapi       # Start Strapi CMS only (port 1337)
pnpm build            # Build all packages and applications via Turborepo
pnpm lint             # Run ESLint across all workspaces
pnpm typecheck        # Strict TypeScript verification across all packages
pnpm test             # Run Vitest unit & domain test suites
pnpm commit           # Interactive Conventional Commit flow
```

---

## 📖 Architecture & Standards Documentation

Full architectural specifications, ADRs, and runbooks live in [`plan/`](./plan):

- [`plan/00-README.md`](./plan/00-README.md) — Universal Documentation Suite Overview
- [`plan/01-architecture.md`](./plan/01-architecture.md) — Monorepo Architecture & Isolation Guardrails
- [`plan/06-database-schema.md`](./plan/06-database-schema.md) — Modular Database Migrations & Ledger
- [`plan/07-domain-layer.md`](./plan/07-domain-layer.md) — Hexagonal Ports & Pure Domain Models
- [`plan/15-privacy-and-consent.md`](./plan/15-privacy-and-consent.md) — ePrivacy Directive & Dual-Layer Consent
- [`plan/16-key-ceremony-runbook.md`](./plan/16-key-ceremony-runbook.md) — Control Plane Ed25519 Key Ceremony
- [`plan/17-tax-advisor-signoff.md`](./plan/17-tax-advisor-signoff.md) — EU VAT Directive Compliance Sign-Off
- [`plan/18-adr-legal-and-eprivacy-verification.md`](./plan/18-adr-legal-and-eprivacy-verification.md) — Statutory Legal Verification
- [`plan/rfc-core-standardization-and-modular-harvesting.md`](./plan/rfc-core-standardization-and-modular-harvesting.md) — Master RFC Specification v2.1
