# Architecture and Growth Playbook (Stages 1-4)

Self-contained technical and commercial reference for the modular multi-brand platform (`ros-platform` and extracted `@itservant/*` kernel/module packages).

---

## 1. Commercial and Advisory Philosophy ("We Grow Together" for SMBs and NGOs)

### Target Segments

- **Slovenian and EU SMBs:** Service, rental, hospitality, and commerce businesses needing reliable web presence, GDPR compliance, booking/commerce workflows, and EU B2B/Vasco accounting readiness.
- **NGOs (nevladne organizacije / drustva / zavodi):** Organizations needing donor/volunteer/member intake, transparent consent trails, and low-overhead operational tooling.

### Core Thesis

1. **Zero-friction Foundation onboarding:** Deploy new clients on a self-sustaining Foundation tier (`mod-consent`, `mod-forms`, self-hosted Umami analytics at `https://analytics.sluga.me`, and `mod-telemetry`).
2. **Silent first-party projection without UI clutter:** Operational modules emit versioned domain events into `core.domain_events` inside the same database transaction as the state change. `mod-crm` projects first-party contacts, accounts, and timelines silently in the background (`allowDerivedWrites: true`) while keeping gated admin UI slots completely hidden (`allowUi: false`, `<CrmContextDrawer />` renders `null`).
3. **Data-backed advisory growth calls:** `https://webapps.sluga.me` (`apps/control-plane`) joins zero-PII PostgreSQL telemetry heartbeats with Umami REST stats (`https://analytics.sluga.me`) in the **Advisory Radar** engine. When a client hits a concrete operational bottleneck (e.g., 75+ unique form contacts in 60 days without CRM UI, or 40+ settled orders without Vasco export), the operator receives a structured alert and can generate a 30-day trial manifest in one click.
4. **Offline-signed module activation:** Activating a new module requires no code redeploy if already mounted; an offline Ed25519 manifest (`scripts/sign-manifest.mjs`) flips `allowUi` and `allowEgress` to `true`, and `replayOutboxToCrm()` backfills up to 395 days of historical events into `mod_crm.activities`.

### Domain Topology (Cloudflare Universal SSL Compatible)

- `https://webapps.sluga.me` (`CONTROL_PLANE_URL`): Private Control Plane, Tenant Registry, Heartbeat Ingest, and Advisory Radar (`apps/control-plane`).
- `https://analytics.sluga.me` (`UMAMI_BASE_URL`): Self-hosted Umami analytics instance.
- Single-level subdomains on `sluga.me` are used for Cloudflare Free Universal SSL compatibility.
- **Forbidden domain rule:** Never reference deprecated internal `.si` agency domains anywhere in code, tests, comments, documentation, or environment templates; use `sluga.me` single-level subdomains (`webapps.sluga.me`, `analytics.sluga.me`).

---

## 2. The 6-Rung Architectural Ladder and Non-Negotiable Invariants

### Layer 0: Atomic State Write + Transactional Outbox

- State-changing writes and `recordOutboxEvent(tx, event)` inserts into `core.domain_events` execute inside a single `dbOrTx` database transaction scoped with transaction-local `SELECT set_config('app.brand_id', $1, true)` (`SET LOCAL app.brand_id`).
- **Zero network I/O inside database transactions.**
- `brand_id` is `TEXT NOT NULL` across all tenant-scoped tables (never `UUID`).

### Layer 1: Post-Commit Outbox Dispatcher

- `OutboxDispatcher` (`packages/core/src/outbox/dispatcher.ts`) drains `core.domain_events WHERE dispatched_at IS NULL AND dead_lettered_at IS NULL AND attempts < 5` in batches using `FOR UPDATE SKIP LOCKED` inside per-brand transactions (`apps/worker/src/outbox-worker.ts`, `OUTBOX_POLL_INTERVAL_MS` default `5000`). Events reaching `attempts + 1 >= 5` are dead-lettered (`dead_lettered_at = NOW()`).
- **Kill switch:** `IT_SERVANT_DISABLE_SUBSCRIBERS="crm"` skips named subscribers cleanly without blocking other subscribers or failing the outbox loop.
- **Fault isolation:** Subscriber exceptions increment `attempts`, record `last_error`, and leave `dispatched_at IS NULL` without rolling back caller writes.
- **Reconciliation & Backfill:** `reconcileMissingOutboxEvents()` (`packages/core/src/outbox/reconciler.ts`) idempotently backfills `mod_forms.form_submissions` and `mod_commerce.orders` lacking a matching `core.domain_events` row. `backfillFromExisting()` (`packages/mod-crm/src/projector/backfill-from-existing.ts`) provides the `ExistingRecordSource` adapter for historical record ingestion.
- **395-Day GDPR DPA/ROPA Retention:** Dispatched `core.domain_events` rows are retained for 395 days under the GDPR Data Processing Agreement / Record of Processing Activities (ROPA) window, then pruned per-brand under `FORCE ROW LEVEL SECURITY` via `forEachBrandWithRls` + `pruneDispatchedOutboxEvents(txSql, brandId, 395)` (`dispatched_at IS NULL` rows are never deleted).

### Layer 2: `mod-crm` Idempotent First-Party Projection

- `mod-crm` (`packages/mod-crm`) is a read/projection model, never a source of truth for revenue.
- **First-party DPA scope only:** No external scraping, no third-party enrichment, and zero cross-brand identity matching. Every table enforces `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with `brand_isolation_policy` (`brand_id = NULLIF(current_setting('app.brand_id', true), '')`).
- **Concurrency & idempotency:**
  - `idx_crm_contact_identities_unique` on `(brand_id, kind, value_normalized)` with `ON CONFLICT DO NOTHING` and loser-contact cleanup prevents duplicate contacts under parallel delivery.
  - `idx_crm_activities_idempotency` on `(brand_id, source_module, external_ref_id)` enforces 1 immutable activity row per `(brand_id, source_module, external_ref_id)`, whereas `mod_crm.accounts` and `mod_crm.contacts` hold mutable current entity state updated via idempotent upserts.
  - `idx_crm_accounts_brand_vat_unique` on `(brand_id, lower(vat_id)) WHERE vat_id IS NOT NULL` deduplicates B2B accounts per brand.
- **Retention & rebuild:**
  - `pruneGatedActivities(sql, brandId, { allowUi: false, retainDays: 90 })` deletes `mod_crm.activities` older than 90 days only when CRM UI is gated, preserving `mod_crm.contacts` and `mod_crm.contact_identities` indefinitely.
  - `replayOutboxToCrm(sql, brandId)` replays `core.domain_events` in `occurred_at ASC` order to rebuild CRM timelines upon activation.

### Layer 3: Capability Resolution (`resolveCapabilities()`)

- **Manifests provision; heartbeat sync activates additive entitlements within 24h while downgrades require offline-signed `--allow-downgrade` manifests.**
- Single resolver in `packages/core/src/contracts/entitlements.ts` computes `not_mounted` | `mounted_gated` | `mounted_active`:
  - `allowDerivedWrites`: always `true` when mounted (`mounted === true`), even when `allowUi === false`.
  - `allowUi` and `allowEgress`: `mounted && entitled` (or fail-open in `legacy_unmanaged` mode, when `signatureValid === false`, or for unrecognized `module_id` values).
  - `valid_until`: Ed25519 cryptographic validity (`>= 180` days, `+/- 6h` clock skew tolerance); never hard-locks live apps.
  - `review_due_at`: commercial review reminder clock driving `showAdminAdvisoryBanner` in admin UI only; suppressed when `entitlement_mode === 'legacy_unmanaged'` or `< 30` days since `unprovisioned_since`.
  - `<CrmContextDrawer />` (`packages/mod-admin-ui/src/CrmContextDrawer.tsx`) returns `null` immediately when `!capability.allowUi`.

### Layer 4: Zero-PII Telemetry Heartbeat

- `TelemetryCollector` (`packages/mod-telemetry/src/collector.ts`) collects `ModuleTelemetryProvider` metrics inside a brand-scoped transaction, strips non-numeric or invalid metric keys via `normalizeModuleTelemetry()`, and applies `sanitizeMetricValue(value, kind, 5)` so `applyKAnonymityFloor(count, 5)` (`< 5` suppressed to `0`) floors only `'distinct_humans'` metrics while passing `'operational_count'`, `'cents'`, `'seconds'`, and `'ratio'` through un-floored.
- Serialized `BrandTelemetryHeartbeat` (`schema_version: 1`) is strictly validated by `BrandTelemetryHeartbeatEgressSchema` (`.strict()` top-level object, finite numeric metrics only, `health: { status, pending_outbox_count, oldest_pending_age_seconds, dead_lettered_count }`) before transmission, while `POST /api/v1/ingest/heartbeat` parses leniently via `parseHeartbeatIngestPayload()` (`.passthrough()`, stripping unknown keys with a warning).
- `HeartbeatTransmitter` (`packages/mod-telemetry/src/transmitter.ts`) posts to `https://webapps.sluga.me/api/v1/ingest/heartbeat` with `Authorization: Bearer <IT_SERVANT_TELEMETRY_TOKEN>`, timeout + retry, non-throwing error handling, Ed25519 verification (`verifyManifestSignature()` with trial key scoping `trial: true`, `source: "trial"`, `<= 30d`), and monotonic module check (`telemetry.manifest_downgrade_blocked`) before applying any returned `SignedEntitlementManifest` to `core.brand_entitlements` and `core.brand_entitlement_history`.

### Layer 5: Offline Ed25519 Manifest CLI and Advisory Radar

- **Offline signing:** `scripts/sign-manifest.mjs` signs canonical manifest payloads (`canonicalManifestPayload()`, `source: "offline-cli"`) with an Ed25519 private key (requiring `--allow-downgrade --downgrade-reason <non-payment|migration|error-correction>` for module removals), verifies the signature round-trip with the derived public key, and writes `manifests/<brandId>/<timestamp>.json`. `manifests/.gitignore` blocks `*.pem`, `*.key`, `*.p8`, and `*private*`.
- **Advisory Radar (`apps/control-plane/src/lib/advisory-radar.ts`):** Evaluates 10 rules across heartbeat ingest and cron checks:
  1. `CRM_SPREADSHEET_BOTTLENECK`: `crm` not in `effective_ui_modules` and `forms_unique_contacts_60d >= 75`.
  2. `VASCO_BOOKKEEPER_BOTTLENECK`: `accounting-vasco` not in `effective_ui_modules` and `commerce_orders_settled_count >= 40`.
  3. `GEO_EXPANSION_SIGNAL`: `geo_routes_calculated >= 25` and `geo_out_of_zone_requests / geo_routes_calculated > 0.20`.
  4. `UNPROVISIONED_BRAND_30D`: `entitlement_mode === "legacy_unmanaged"` for `> 30` days.
  5. `COMMERCIAL_REVIEW_DUE`: `review_overdue === true`.
  6. `DECLARED_VS_EFFECTIVE_DRIFT`: `unrecognized_modules.length > 0`, `!signature_valid`, or `stagedManifestDigest !== heartbeat.manifest_digest`.
  7. `OUTBOX_BACKLOG_STALLED`: `health.pending_outbox_count > 0` and `health.oldest_pending_age_seconds > 21600` (6 hours).
  8. `OUTBOX_DEAD_LETTERS_PRESENT`: `health.dead_lettered_count > 0`.
  9. `HEARTBEAT_STALE`: active tenant with no heartbeat in `> 48` hours (evaluated independently via `evaluateStaleHeartbeats()` at `POST /api/v1/cron/check-stale-heartbeats`).
  10. `TELEMETRY_TOKEN_ROTATION_INCOMPLETE`: tenant authenticated using `previous_telemetry_token_hash` during the 14-day rotation grace window.

---

## 3. Complete Monorepo Package, Schema, and File Map

### Packages and Apps

| Package / App                     | Schema                                     | Key Files                                                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@itservant/core`                 | —                                          | `packages/core/src/contracts/{entitlements,events,telemetry}.ts`, `packages/core/src/outbox/{dispatcher,reconciler}.ts`                                                                                                                         |
| `@repo/db`                        | `core`, `ops`, `commerce`, `control_plane` | `packages/db/src/schema/{core,ops,commerce,control-plane}.ts`, `packages/db/src/{kernel,runner,dual-plane,memberships}.ts`, `packages/db/drizzle/0000..0008` (`0000..0003` in template)                                                         |
| `@itservant/mod-consent`          | `mod_consent`                              | `packages/mod-consent/src/migrations/202611051201_consent_audit.ts`                                                                                                                                                                             |
| `@itservant/mod-forms`            | `mod_forms`                                | `packages/mod-forms/src/migrations/202611051204_form_records.ts`, `packages/mod-forms/src/telemetry-and-outbox.ts`                                                                                                                              |
| `@itservant/mod-geo`              | `mod_geo`                                  | `packages/mod-geo/src/migrations/202611051203_geo_zones.ts`, `packages/mod-geo/src/telemetry-and-outbox.ts`                                                                                                                                     |
| `@itservant/mod-rental`           | —                                          | `packages/mod-rental/src/server/index.ts` (`emitRentalBookingConfirmedOutbox`)                                                                                                                                                                  |
| `@itservant/mod-reservations`     | —                                          | `packages/mod-reservations/src/telemetry-and-outbox.ts`                                                                                                                                                                                         |
| `@itservant/mod-commerce`         | `mod_commerce`                             | `packages/mod-commerce/src/migrations/202611051202_orders_idempotency.ts`, `packages/mod-commerce/src/telemetry-and-outbox.ts`                                                                                                                  |
| `@itservant/mod-accounting-vasco` | —                                          | `packages/mod-accounting-vasco/src/telemetry-and-outbox.ts`                                                                                                                                                                                     |
| `@itservant/mod-crm`              | `mod_crm`                                  | `packages/mod-crm/src/migrations/202611191201_crm_projection.ts`, `packages/mod-crm/src/projector/{crm-projector,retention-and-replay}.ts`, `packages/mod-crm/src/telemetry.ts`                                                                 |
| `@itservant/mod-telemetry`        | `mod_telemetry`                            | `packages/mod-telemetry/src/migrations/202611191301_telemetry_state.ts`, `packages/mod-telemetry/src/{collector,transmitter}.ts`                                                                                                                |
| `@itservant/mod-admin-ui`         | —                                          | `packages/mod-admin-ui/src/CrmContextDrawer.tsx`                                                                                                                                                                                                |
| `@repo/worker`                    | —                                          | `apps/worker/src/{index,outbox-worker}.ts`                                                                                                                                                                                                      |
| `@repo/control-plane`             | `control_plane`                            | `apps/control-plane/src/app/api/v1/{ingest/heartbeat,trial-manifest}/route.ts`, `apps/control-plane/src/lib/{auth,umami-client,advisory-radar,manifest-trial,db-control-plane}.ts`, `apps/control-plane/src/components/CommandCenterClient.tsx` |

### Migrations

- **Drizzle SQL (`packages/db/drizzle/`):**
  - `0000_init_dual_plane.sql`
  - `0001_brand_and_release_hardening.sql`
  - `0002_brand_rls_and_auth.sql`
  - `0003_rental_quotes_and_intake_expiry.sql`
  - `0004_realization_vrsta_dela.sql`
  - `0005_core_kernel_entitlements_and_outbox.sql`
  - `0006_control_plane_schema.sql`
  - `0007_outbox_dead_letter_and_brand_norm.sql`
  - `0008_brand_id_checks_and_outbox_ref_index.sql`
- **Module Migrations (`scripts/coolify-pre-deploy-migrate.mjs`):**
  1. `mod-consent/202611051201_consent_audit`
  2. `mod-commerce/202611051202_orders_idempotency`
  3. `mod-geo/202611051203_geo_zones`
  4. `mod-forms/202611051204_form_records`
  5. `mod-crm/202611191201_crm_projection`
  6. `mod-telemetry/202611191301_telemetry_state`

### Key Environment Variables and CLI Scripts

- `DATABASE_URL_APP` / `DATABASE_URL`: Operational and control-plane PostgreSQL connection string (never `DATABASE_URL_STRAPI`).
- `CONTROL_PLANE_URL` / `IT_SERVANT_CONTROL_PLANE_URL`: Defaults to `https://webapps.sluga.me` (ingest path `/api/v1/ingest/heartbeat`).
- `UMAMI_BASE_URL` / `UMAMI_API_TOKEN`: Defaults to `https://analytics.sluga.me`.
- `IT_SERVANT_TELEMETRY_TOKEN`: Per-brand bearer secret hashed with SHA-256 into `control_plane.tenants.telemetry_token_hash`.
- `IT_SERVANT_DISABLE_SUBSCRIBERS`: Comma-separated subscriber kill switch (e.g., `crm`).
- `OUTBOX_POLL_INTERVAL_MS` (default `5000`) and `TELEMETRY_INTERVAL_MS` (default `86400000`).
- `CONTROL_PLANE_TRIAL_ED25519_PRIVATE_KEY`: Optional server-side trial signing key; offline CLI `scripts/sign-manifest.mjs` is the primary signing path.

---

## 4. Template Extraction and Canary Rollout Checklists

### Extract to Shared Template Repository (`nextjs-stack-template` / `@itservant/*` retained npm scope)

- `packages/core/` (kernel config, contracts, outbox dispatcher/reconciler, worker runner)
- `packages/mod-consent/`, `packages/mod-forms/`, `packages/mod-geo/`, `packages/mod-commerce/`, `packages/mod-crm/`, `packages/mod-telemetry/`, `packages/mod-admin-ui/`
- `packages/db/src/{kernel,runner,dual-plane,memberships}.ts` and `packages/db/drizzle/0000..0003` (`0000_core_kernel_entitlements_and_outbox.sql`, `0001_control_plane_schema.sql`, `0002_outbox_dead_letter_and_brand_norm.sql`, `0003_brand_id_checks_and_outbox_ref_index.sql`; client repo uses `0000`–`0008`)
- `scripts/sign-manifest.mjs`, `scripts/coolify-pre-deploy-migrate.mjs`, `scripts/sync-kernel.mjs`, `kernel.manifest.json`, `scripts/check-debrand.mjs`, `scripts/check-module-dag.mjs`
- `apps/control-plane/` (standalone hub deployment for `https://webapps.sluga.me`)

### Leave in Client Repository (`ros-platform`)

- `apps/web/`, `apps/rental/`, `apps/portal/`, `apps/cms/` (ReadyOnSet / U-Crane Rentals copy, Strapi content types, seed scripts, and Playwright E2E specs)
- `packages/brands/`, `packages/shared-data/`, `packages/mod-rental/`, `packages/mod-reservations/`, `packages/mod-accounting-vasco/` (client/sector-specific domain rules and branding)
- `packages/db/drizzle/0003_rental_quotes_and_intake_expiry.sql`, `0004_realization_vrsta_dela.sql`, and `packages/db/src/staging-seed.ts`

### Control Plane & Kernel Environment Variables

- `DATABASE_URL_CONTROL_PLANE`: Dedicated connection string for `apps/control-plane` (falls back to `DATABASE_URL` / `DATABASE_URL_APP`).
- `ENABLE_CONTROL_PLANE_MIGRATIONS`: Must be `"true"` for `scripts/coolify-pre-deploy-migrate.mjs` to apply `control_plane` schema migrations.
- `CONTROL_PLANE_OPERATOR_TOKEN`: Non-production-only operator bearer token (`>= 32` chars; disallowed when `NODE_ENV === "production"`).
- `CF_ACCESS_TEAM_DOMAIN` & `CF_ACCESS_AUD`: Required Cloudflare Access JWKS audience/issuer verification for production operators.
- `CRON_SECRET`: Bearer secret for `POST /api/v1/cron/check-stale-heartbeats` (`HEARTBEAT_STALE` 48h absence check).
- `TOKEN_ROTATION_GRACE_MS`: Optional telemetry token rotation grace override (default `14 * 24 * 60 * 60 * 1000`, 14 days).

### Canary Rollout Sequence (Radar-First Onboarding + Kernel-on-Purchase)

1. **`zadnjeslovo.si` (Radar-Only Onboarding — Zero Kernel/Outbox):** Register `Umami website_id` in `control_plane.tenants` at `https://webapps.sluga.me` and join `https://analytics.sluga.me` stats with zero kernel/outbox deployment.
2. **`gostilnamacek.si` (Full-Stack Canary 1 — Non-peak Tuesday morning):** Deploy Foundation (`mod-consent`, `mod-forms`, `mod-reservations`, `mod-telemetry`, `mod-crm` gated), verify `reservations.confirmed` outbox projection, p99 write latency, `k = 5` distinct-human anonymity flooring, and heartbeat ingestion at `https://webapps.sluga.me`.
3. **`readyonset.si` + `ucranerentals.com` (Production Dual-Brand):** Run `0005`–`0008` + `mod-crm` + `mod-telemetry` migrations under `legacy_unmanaged`, confirm zero `showAdminAdvisoryBanner` noise, verify 24h worker telemetry + outbox drain, then transition brands to signed managed manifests via `scripts/sign-manifest.mjs`.
