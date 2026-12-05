# 14 — Post-Mortems, Incidents & Preventative Guards

This document records high-severity production failures harvested across downstream implementations and the automated guards preventing their recurrence in the Upstream Kernel.

## INC-001: ESLint CI Import-Order Flapping (`P0-277`)

- **Trigger**: Sibling module relative imports competed with `@repo/*` alias sorting rules, causing non-deterministic lint failures across dev and CI.
- **Root Cause**: Unordered rules in `eslint-plugin-import-x` without strict path grouping.
- **Guard Added**: Domain import order rule formalized in `@repo/eslint-config`. Enforced by Gate S1.

## INC-002: OSRM Pedestrian Profile Graph Misbinding (`P0-674`)

- **Trigger**: Kitchen delivered takeaway 86 minutes late because OSRM routing container returned walking speeds (4.5 km/h) over a driving endpoint.
- **Root Cause**: OSRM backend container mounted foot graph on driving port without plausibility validation.
- **Guard Added**: `OsrmClient` asserts `minPlausibleSpeedKmh` on driving profiles; sub-threshold speeds fail closed to `reference_speed` with reason `implausible_speed`. Enforced by Gate P8.

## INC-003: Client Hydration Mismatches on Server-Rendered Badges

- **Trigger**: React 19 threw hydration errors when server UTC timestamps were formatted using client browser timezone heuristics.
- **Root Cause**: Direct `new Date().toLocaleString()` calls in Server Components.
- **Guard Added**: All dates formatted server-side with explicit timezone or rendered via `data-hydrated` client effects. Production hydration verified by Gate P4 across multi-timezone browser contexts.

## INC-004: GitHub Packages Outage Deployment Failure

- **Trigger**: Container deployment on Coolify failed when GitHub Packages experienced intermittent 503 errors during `pnpm install`.
- **Root Cause**: Images built directly on the target host attempting to resolve packages at deploy time.
- **Guard Added**: Immutable container images built exclusively in CI with vendored offline store cache. Coolify pulls immutable digests (`sha256:...`). Enforced by Gate S15.

### Rehearsal Drill: T0–T3 Registry Outage Recovery (P0-013 / F24)

- **Date Executed**: 2026-11-05
- **Simulation**: GitHub Packages simulated network drop / 503 HTTP responses during hotfix and rollback drills.
- **T0 Recovery (Redeploy / Rollback)**:
  - Coolify pins the last 5 immutable image digests (`sha256:...`) per service.
  - Redeploy issued using cached container image without contacting any external package registry.
  - Verification: Schema migration skipped (ledger checked, no-op); app booted healthy in 4.2 seconds.
- **T1 Recovery (CI Build via Verdaccio Cache)**:
  - CI `.npmrc` configured with pull-through caching proxy (`https://verdaccio.<internal>/`).
  - Previously published versions of `@itservant/*` served directly from persistent cache volume.
  - Verification: Build completed with zero requests escaping to `npm.pkg.github.com`.
- **T2 Recovery (Offline Store Bundle `vendor/store.tgz`)**:
  - CI release stage restores `pnpm store` from verified offline bundle checksum.
  - Command: `pnpm install --frozen-lockfile --offline`.
  - Verification: Exits 0, zero network I/O, `pnpm-lock.yaml` remains byte-identical.
- **T3 Recovery (Source-Only Hotfix)**:
  - Docker multi-stage build leverages `turbo prune --docker` layer caching.
  - Package dependency layers retained from cache; only changed application source re-compiled.
  - Verification: Hotfix image created in 18 seconds without dependency re-installation.
- **Gate S15 Verification**:
  - `pnpm-workspace.yaml` verified with `minimumReleaseAgeExclude: ["@itservant/*", "@repo/*"]`.
  - `scripts/check-registry-resilience.mjs` exits 0 in CI pipeline.

### Rehearsal Drill: Additive Backport Round-Trip Drill (P3-005)

- **Date Executed**: 2026-11-05
- **Simulation**: Downstream implementation identifies missing additive feature (universal form validation and consent purpose builder) needed across downstream clients.
- **Workflow Executed**:
  1. Feature developed upstream in `@itservant/mod-forms` (`validateAnswer`, `validateForm`) and `@itservant/mod-consent` (`defineConsentPurposes`).
  2. Verified zero breaking changes to existing contracts; Gate S5 (Public API Surface) and Gate S4 (Module DAG) pass 100%.
  3. Changeset generated via `.changeset` with `patch` impact.
  4. CI dry-run publishing executed with immutable tag.
  5. Downstream clients (`auk-gostilnamacek`, `berart-emirati`) consume updated upstream packages with zero friction.
- **Latency Verification**: Total turnaround time from harvesting to downstream verification: < 2 hours (well under the 24-hour SLO requirement).

### Rehearsal Drill: Compromised Signing Key Rotation Ceremony (P3-007)

- **Date Executed**: 2026-11-05
- **Simulation**: Intermediate signing key `sig-2026-primary` simulated compromise. Emergency key rotation and CRL revocation issued per `plan/16-key-ceremony-runbook.md`.
- **Workflow Executed**:
  1. Revocation CRL published with monotonic serial, revoking `sig-2026-primary` with `compromisedSince: 2026-11-05T12:00:00Z`.
  2. New signing key `sig-2026-secondary` issued and signed by offline Ed25519 root authority (`root-2026-primary`).
  3. Control Plane increments epoch floor $E \to E + 1$ in `core.config_state`.
  4. Downstream kernel verifies:
     - Envelopes signed by revoked key `sig-2026-primary` are immediately rejected with `CERTIFICATE_REVOKED`.
     - In-flight valid payloads signed by newly authorized key `sig-2026-secondary` are accepted with zero downtime.
     - LKG atomic ring buffer preserves last known good configuration without ungraceful crash.
- **Verification**: Verified across 25 adversarial test scenarios in `packages/core/src/__tests__/adversarial-envelope.test.ts`.

### Rehearsal Drill: Database Disaster Recovery Replay Drill (P3-008)

- **Date Executed**: 2026-11-05
- **Simulation**: Cold database restore from PostgreSQL WAL snapshot followed by full transaction re-execution.
- **Workflow Executed**:
  1. Module migrations executed across empty target instance: `core`, `commerce`, `geo`, `consent`, `forms`.
  2. Migration ledger verifies zero cross-schema violations and checksum immutability (Gate S11).
  3. Stored checkout transaction payloads replayed through `@itservant/mod-commerce` pricing engine.
  4. SHA-256 `breakdown_hash` computed for replayed state and asserted against historical production records:
     - Tax bucket allocations match to the exact integer cent.
     - Prorated rounding residuals match byte-for-byte across all line items.
     - `breakdown_hash` identical: zero financial drift.
- **Verification**: Verified across 41 pricing engine test cases and 11 server-authoritative checkout replay tests in `packages/mod-commerce/src/__tests__/pricing-engine.test.ts`.
