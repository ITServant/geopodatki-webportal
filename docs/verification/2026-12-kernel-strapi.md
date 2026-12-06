# Pre-Flight Verification: Kernel, Strapi & Control Plane (`2026-12`)

> **Purpose:** Record raw pre-flight command outputs (Part 0 `V1` & `V2`) and the automated decision-rule outcome prior to dropping Strapi and extending `apps/control-plane`.

---

## V1 — Kernel & Workspace Strapi Coupling

```bash
$ grep -rniE '"@strapi|strapi-' packages/*/package.json apps/*/package.json | grep -v "apps/strapi"
packages/strapi-types/package.json:2:  "name": "@repo/strapi-types",
packages/strapi-types/package.json:25:    "@notum-cz/strapi-plugin-smart-populate": "1.0.1",
packages/strapi-types/package.json:26:    "@strapi/strapi": "5.48.0"
apps/ui/package.json:100:    "@repo/strapi-types": "workspace:*",

$ grep -rniE 'strapi' packages/mod-{admin-ui,forms,crm,consent,commerce,geo,core}*/src --include=*.ts -l
packages/mod-commerce/src/ports/index.ts

$ grep -rn "apps/strapi" apps/ui/Dockerfile package.json turbo.json
apps/ui/Dockerfile:42:  cp -f apps/strapi/types/generated/*.d.ts "packages/strapi-types/generated/"

$ grep -rn "@repo/strapi-types\|strapi-api" apps/ui/src --include='*.ts' --include='*.tsx' -l | wc -l
61
```

- **Finding (`packages/mod-commerce/src/ports/index.ts:10`):** JSDoc comment only (`/** Resolves authoritative price, tax category and availability from the catalogue (Strapi/DB). F13. */`). Zero runtime imports or writes to Strapi from any kernel package.
- **Finding (`apps/ui/Dockerfile:42` & `apps/ui/src`):** `apps/ui/Dockerfile` copies `apps/strapi/types/generated/*.d.ts`, and 61 template files in `apps/ui/src` reference `@repo/strapi-types` or `strapi-api`.
- **Decision (`ADR-0001`):**
  - **Stage A (docs branch):** Drop Strapi from architecture, plans, and ADRs (`docs/MASTER_PLAN.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/adr/0001-drop-strapi.md`). Keep `apps/strapi` and `packages/strapi-types` on disk until Stage B so live Coolify `geopodatki-ui` builds stay green.
  - **Stage B (follow-up code PR):** Decouple the 61 `apps/ui/src` imports and `apps/ui/Dockerfile:39-42`, then delete `apps/strapi` and `packages/strapi-types`.

---

## V2 — `apps/control-plane` Inspection

```bash
$ ls -R apps/control-plane/src | head -60
apps/control-plane/src:
app
components
lib
__tests__

apps/control-plane/src/app:
api
layout.tsx
page.tsx

apps/control-plane/src/app/api:
v1

apps/control-plane/src/app/api/v1:
cron
ingest
trial-manifest

apps/control-plane/src/app/api/v1/cron:
check-stale-heartbeats

apps/control-plane/src/app/api/v1/cron/check-stale-heartbeats:
route.ts

apps/control-plane/src/app/api/v1/ingest:
heartbeat

apps/control-plane/src/app/api/v1/ingest/heartbeat:
route.ts

apps/control-plane/src/app/api/v1/trial-manifest:
route.ts

apps/control-plane/src/components:
CommandCenterClient.tsx

apps/control-plane/src/lib:
advisory-radar.ts
auth.ts
db-control-plane.ts
manifest-trial.ts
operator-auth.ts
umami-client.ts

apps/control-plane/src/__tests__:
control-plane.test.ts

$ find apps/control-plane/src -type f \( -name '*.ts' -o -name '*.tsx' \) | xargs wc -l | tail -20
  246 apps/control-plane/src/__tests__/control-plane.test.ts
   50 apps/control-plane/src/app/api/v1/cron/check-stale-heartbeats/route.ts
  185 apps/control-plane/src/app/api/v1/ingest/heartbeat/route.ts
   50 apps/control-plane/src/app/api/v1/trial-manifest/route.ts
   18 apps/control-plane/src/app/layout.tsx
  139 apps/control-plane/src/app/page.tsx
  259 apps/control-plane/src/components/CommandCenterClient.tsx
  232 apps/control-plane/src/lib/advisory-radar.ts
   44 apps/control-plane/src/lib/auth.ts
   16 apps/control-plane/src/lib/db-control-plane.ts
   81 apps/control-plane/src/lib/manifest-trial.ts
  243 apps/control-plane/src/lib/operator-auth.ts
   83 apps/control-plane/src/lib/umami-client.ts
 1646 total

$ grep -rn "kernel.manifest" apps/control-plane -l
(no output)

$ cat apps/control-plane/package.json | jq '{name,scripts,dependencies}'
{
  "name": "@repo/control-plane",
  "scripts": {
    "build": "next build",
    "dev": "next dev --port 3003",
    "lint": "eslint -c ./eslint.config.mjs './**/*.{js,ts,jsx,tsx,cjs,mjs}'",
    "lint:fix": "eslint --fix -c ./eslint.config.mjs './**/*.{js,ts,jsx,tsx,cjs,mjs}'",
    "start": "next start --port 3003",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@itservant/core": "workspace:*",
    "@itservant/mod-telemetry": "workspace:*",
    "@repo/db": "workspace:*",
    "@repo/design-system": "workspace:*",
    "drizzle-orm": "^0.45.4",
    "next": "catalog:",
    "react": "catalog:",
    "react-dom": "catalog:"
  }
}
```

- **Decision:** `apps/control-plane` is **1,646 LOC** across 13 files (not a `< 200 LOC` stub) with zero `kernel.manifest.json` references. Extend `apps/control-plane` directly using `@itservant/mod-admin-ui` primitives; keep Refine documented only as a headless fallback.
