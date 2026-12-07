# ADR-0001: Drop Strapi v5 & Replace with `mod-ops` + MDX-as-Code

## Status

Accepted (Stage A docs & architecture applied; Stage B physical deletion of `apps/strapi` gated on `B10`).

## Context

Pre-flight verification (`docs/verification/2026-12-kernel-strapi.md`) confirmed that zero signed kernel packages (`packages/core`, `packages/mod-*`) import or write to Strapi. Running Strapi v5 (`apps/strapi`) alongside `geopodatki_app` adds a separate database lifecycle (`DATABASE_URL_STRAPI`), runtime coupling, and unnecessary operational overhead for editorial pages and curated `opn_rule` records. However, `apps/ui/Dockerfile` still copies `apps/strapi/types/generated/*.d.ts` and 61 template files in `apps/ui/src` import `@repo/strapi-types`.

## Decision

Drop Strapi v5 from the target architecture:

1. Editorial, legal, and guide content moves to MDX-as-code (`apps/ui/content/**/*.mdx`, `ADR-0004`).
2. Curated operational data (`opn_rule`, `ops.company`, `ops.offer`, `pricing.*`) moves to Drizzle schemas in `packages/mod-ops` and `cadastre_meta`, authored through `apps/control-plane` (`admin.geopodatki.si`).
3. Execute removal in two stages: Stage A updates docs/ADRs/plans while keeping `apps/strapi` on disk so `geopodatki-ui` Coolify builds stay green; Stage B (`B10`) decouples the 61 `apps/ui/src` imports and `apps/ui/Dockerfile`, then deletes `apps/strapi` and `packages/strapi-types`.

## Consequences

- Zero `DATABASE_URL_STRAPI` or Strapi runtime required in production.
- `apps/ui` landing and `/pravno` pages already run standalone (`STRAPI_ENABLED=false`).
- Requires completing Stage B cleanup before removing `apps/strapi` from the workspace.

## Reversal cost

High once Stage B completes: re-introducing Strapi requires restoring `apps/strapi`, provisioning `DATABASE_URL_STRAPI`, and migrating MDX/Drizzle records back into Strapi collections.
