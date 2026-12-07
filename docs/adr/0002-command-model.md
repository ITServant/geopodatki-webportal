# ADR-0002: Operator Command Model & Append-Only Audit (`mod-ops`)

## Status

Accepted.

## Context

Operator workflows (`price_version.publish`, `offer.create`, `order.mark_bank_paid`, `order.refund`, `invoice.void_and_credit`, `opn_rule.publish`, `company.verify`, `tax_regime.switch`) mutate financial, regulatory, or statutory state. Ad-hoc REST endpoints or direct SQL edits risk duplicate execution, unreviewed high-value refunds, and missing audit trails, while modifying signed kernel tables violates `kernel.manifest.json`.

## Decision

Route every operator mutation through a single write path in `packages/mod-ops` exposed via `apps/control-plane` (`admin.geopodatki.si`, extending `@itservant/mod-admin-ui` with Refine as headless fallback; Directus, Payload, and ToolJet rejected):

1. Every mutation is a named, Zod-validated, idempotent command recorded in `ops.command` with an append-only `ops.command_event` log (`REVOKE UPDATE, DELETE`).
2. Threshold-governed commands (`refund_approval_threshold_eur`, `tax_regime.switch`, `invoice.void_and_credit`) support two configurable `ops.policy` modes:
   - `require_second_approver = true`: database trigger / `mod-ops` guard strictly enforces `approver_id <> command.actor_id`.
   - `require_second_approver = false` (solo-operator launch default): the same commands still require an explicit second-step confirmation with mandatory non-empty `reason`, writing an `ops.command_approval` row with `self_approved = true` and an append-only `ops.command_event` audit row so the audit trail never breaks and solo ops never deadlock.
3. Ad-hoc diagnostics use a parameterized, `SET TRANSACTION READ ONLY` SQL gateway (`5s` timeout, `1000`-row cap, audited).

## Consequences

- Complete, tamper-evident audit trail for accounting, legal, and operator actions.
- Zero mutations to signed kernel tables (`scripts/ci/assert-no-kernel-ddl.ts`).
- New operator actions require adding a typed command handler in `packages/mod-ops`.

## Reversal cost

Medium: replacing the command bus with direct CRUD endpoints would require deprecating `ops.command` / `ops.command_event` and rewriting `apps/control-plane` handlers while preserving historical audit tables.
