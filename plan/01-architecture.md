# 01 — System Architecture & Deployment Topology

> **`geopodatki.si` Alignment (`ADR-0001`, `ADR-0002`, `ADR-0004`):** The Content Plane is implemented via **MDX-as-code** (`apps/ui/content/**/*.mdx` + build-time `search-index.json` / Orama) rather than Strapi v5. Operator mutations execute through `packages/mod-ops` on `apps/control-plane` (`admin.geopodatki.si`), and spatial reference data lives in `geopodatki_geo` (`PostGIS`).

## 1. The Four Planes of Execution

The platform kernel enforces strict separation between four operational planes:

```text
┌──────────────────────────────────────────────────────────────┐
│                      Control Plane                           │
│  Ed25519 Signed Configuration Envelopes, Epoch Ratchets      │
└──────────────┬───────────────────────────────┬───────────────┘
               │                               │
               ▼                               ▼
┌──────────────────────────────┐┌──────────────────────────────┐
│        Content Plane         ││      Transaction Plane       │
│  Strapi v5 (Headless CMS)    ││  Next.js 16 App Router       │
│  PostgreSQL (Meta / I18n)    ││  PostgreSQL (Tenant DB)      │
└──────────────┬───────────────┘└──────────────┬───────────────┘
               │                               │
               ▼                               ▼
┌──────────────────────────────────────────────────────────────┐
│                       Worker Plane                           │
│  PostgreSQL-Backed Background Jobs, Outbox Dispatch (pg-boss) │
└──────────────────────────────────────────────────────────────┘
```

1. **Content Plane**: Strapi v5 Headless CMS. Manages page builder dynamic zones, meta-entities (`page`, `navbar`, `footer`, `legal-document`, `redirect`, `hierarchy`). Strictly decoupled from real-time customer transactions.
2. **Transaction Plane**: Next.js 16 App Router on React 19. Pure domain processing, server-authoritative checkout, real-time pricing and tax allocation.
3. **Control Plane**: Out-of-band configuration service issuing Ed25519-signed `ConfigEnvelope` payloads with monotonic epoch ratchets and Last-Known-Good (LKG) ring storage.
4. **Worker Plane**: PostgreSQL transactional outbox worker (`pg-boss` / `FOR UPDATE SKIP LOCKED`). Handles order expiration, CAPI egress dispatch with just-in-time consent validation, and webhook delivery.

## 2. Docker & Coolify Deployment Topology

- **Database-per-tenant**: Dedicated PostgreSQL instance per tenant to prevent noisy-neighbor effects, transaction pool contention, and PII cross-contamination.
- **Image Immutability**: All application images (`ui`, `worker`, `migrate`) are built in CI using `turbo prune --docker` and referenced by immutable content digest (`sha256:...`). Never build images directly on the Coolify host.
- **Migration Execution**: Database migrations run as a pre-deploy ephemeral job against the new image digest _before_ traffic routes to updated containers.
- **Unified Image**: `ui`, `worker`, and `migrate` share the same base image digest; only the entrypoint command differs, eliminating code/schema version drift.
