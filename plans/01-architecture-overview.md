# Architecture Overview

> **Superseded for `geopodatki.si`:** This template-era blueprint is superseded by [`docs/MASTER_PLAN.md`](../docs/MASTER_PLAN.md) and [`docs/adr/0001-drop-strapi.md`](../docs/adr/0001-drop-strapi.md) (Strapi v5 & Docusaurus dropped; replaced by `packages/mod-ops`, `apps/control-plane`, and MDX-as-code).

> **Purpose:** Provide a high-level blueprint of the `nextjs-stack-template` monorepo, data flow, port strategy, and architectural decisions for scaling across multi-client deployments.

---

## 1. Monorepo Structure

```
nextjs-stack-template/
├── apps/
│   ├── ui/              # Next.js 16 App Router (React 19, Tailwind CSS v4, shadcn/ui)
│   ├── strapi/          # Strapi v5 Headless CMS (Dockerized PostgreSQL)
│   └── docs/            # Docusaurus documentation site (port 3300)
├── packages/
│   ├── design-system/   # Shared Tailwind CSS tokens, CKEditor/TipTap editor styles
│   ├── strapi-types/    # Auto-generated TypeScript types from Strapi schemas
│   ├── shared-data/     # Shared constants, types, and URL normalization utilities
│   ├── logging/         # Structured pino logging + OpenTelemetry trace context
│   ├── eslint-config/   # Shared ESLint configuration
│   ├── typescript-config/ # Shared TypeScript configuration
│   └── semantic-release-config/ # Shared semantic-release configuration
├── qa/
│   └── tests/playwright/ # E2E, accessibility, SEO, visual, and Lighthouse tests
├── scripts/             # Utility scripts (worktree management, cleanup, etc.)
├── plans/               # Living planning documents (this directory)
├── turbo.json           # Turborepo pipeline configuration
├── pnpm-workspace.yaml  # pnpm workspace definitions
└── package.json         # Root package.json with workspace scripts
```

### Key Design Decisions

| Decision                | Choice                               | Rationale                                                                                            |
| ----------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Package Manager         | pnpm 11.8                            | Strict dependency isolation, workspace protocol, content-addressable store                           |
| Build System            | Turborepo 2.9                        | Remote caching, dependency graph awareness, parallel execution                                       |
| CSS Framework           | Tailwind CSS v4                      | Utility-first, OKLCH color space, native CSS `@theme` and `@layer` directives                        |
| CMS                     | Strapi v5                            | Headless, self-hosted, typed services/controllers, i18n, dynamic zones                               |
| Frontend                | Next.js 16 App Router                | React 19, Server Components, streaming, RSC, Turbopack                                               |
| Internationalization    | next-intl 4.13                       | Subpath routing, message extraction, TypeScript-safe locales                                         |
| Styling Primitives      | shadcn/ui                            | Radix-based accessible components, fully customizable via Tailwind                                   |
| Editor                  | TipTap + CKEditor 5                  | Rich text with two complementary editor engines                                                      |
| Animations              | Framer Motion 12                     | Spring-based, gesture-driven micro-interactions for mobile-first UX                                  |
| PWA / Offline           | Custom Service Worker                | Workbox caching strategies, offline fallback page, manifest                                          |
| **WebGL Shader Engine** | **ybouane/liquidglass** _(optional)_ | **Real-time liquid glass refraction for high-impact marketing surfaces; gated behind feature flags** |

---

## 2. Data Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser                                  │
│  /en/about  /de/ueber-uns  /sl/o-nas                            │
│  PWA: Service Worker caches static assets, pages, API responses │
└─────────────┬───────────────────────────────────────────────────┘
              │
              ▼
┌─────────────────────────────────────┐
│  Next.js 16 App Router               │
│                                     │
│  ┌───────────────────────────────┐  │
│  │  Server Components (RSC)      │  │ ← Direct Strapi API calls
│  │  └─ StrapiPageView            │  │
│  └───────────────────────────────┘  │
│                                     │
│  ┌───────────────────────────────┐  │
│  │  Client Components            │  │ ← Browser-safe proxy for public API
│  │  ├─ ContactForm, Carousel     │  │
│  │  ├─ GlassCard (Framer Motion) │  │ ← Tap/hover micro-interactions
│  │  ├─ LiquidGlassSection        │  │ ← WebGL liquid glass (optional, dynamic import)
│  │  └─ MobileNavigation (Motion) │  │ ← Gesture-driven drawer
│  └───────────────────────────────┘  │
│                                     │
│  ┌───────────────────────────────┐  │
│  │  API Routes (Server)          │  │ ← Revalidation, preview, auth
│  │  ├─ /api/strapi-revalidate    │  │
│  │  ├─ /api/preview              │  │
│  │  └─ /api/health               │  │
│  └───────────────────────────────┘  │
└─────────────┬───────────────────────┘
              │
              ├──────────────────────────────────┐
              │ Strapi REST API                   │ Next.js API Routes
              │ (server-side)                     │ (server-side)
              ▼                                  ▼
┌──────────────────────────────┐    ┌──────────────────────────┐
│  Strapi v5 CMS               │    │  Better Auth             │
│                              │    │                          │
│  ┌────────────────────────┐  │    │  ┌────────────────────┐  │
│  │  Page (collection)     │  │    │  │  Session Mgmt     │  │
│  │  ├─ Dynamic Zone       │  │    │  │  OAuth / JWT      │  │
│  │  │  ├─ Hero            │  │    │  └────────────────────┘  │
│  │  │  ├─ FeaturesList    │  │    └──────────────────────────┘
│  │  │  ├─ GlassCardSection│  │
│  │  │  ├─ ContentBlock    │  │
│  │  │  ├─ LiquidGlassHero │  │ ← Optional WebGL hero section
│  │  │  ├─ ContactForm     │  │
│  │  │  └─ ...             │  │
│  │  └────────────────────────┘  │
│  │                              │
│  │  Navbar (single type)        │
│  │  Footer (single type)        │
│  │  Hierarchy (collection)      │
│  │  Redirect (collection)       │
│  └──────────────────────────────┘
              │
              ▼
┌──────────────────────────────┐
│  PostgreSQL (Docker)          │
│  Port: 5432 (default)         │
└──────────────────────────────┘
```

### Server-Side Rendering Flow

1. **Request arrives** at e.g. `/en/about`
2. **next-intl middleware** detects locale from URL path
3. **Layout** renders with locale-aware navigation, footer, and theme
4. **Page component** (Server Component) fetches Strapi data:
   - `GET /api/pages?filters[slug]=about&locale=en&populate[content][on]=...`
   - Uses `@repo/strapi-types` for typed responses
5. **Dynamic Zone rendering** maps each Strapi component UID to a React component
6. **Streaming** allows progressive rendering of heavy sections

### PWA / Offline Flow

1. **On first visit**, `PwaRegister` component registers the Service Worker (`/sw.js`)
2. **Service Worker installs** and pre-caches critical assets (root, favicon, manifest)
3. **On subsequent navigations**, the SW intercepts requests:
   - **Cache-first** for JS, CSS, images, fonts (immutable assets)
   - **Network-first** for HTML pages and API responses (fresh content preferred)
   - **Stale-while-revalidate** for everything else
4. **When offline**, the SW serves cached pages or the `/offline` fallback page
5. **On activation**, old cache versions are cleaned up automatically

---

## 3. Port Configuration Strategy

### Development Ports

| Service         | Port | Purpose                              |
| --------------- | ---- | ------------------------------------ |
| Next.js UI      | 3000 | Main application (dev server)        |
| Strapi CMS      | 1337 | Headless CMS API + Admin panel       |
| Docusaurus Docs | 3300 | Living documentation site            |
| PostgreSQL      | 5432 | Database (Dockerized)                |
| imgproxy        | 8080 | Image optimization server (optional) |

### Multi-Client Scale Port Rules (+1000 spacing)

When running multiple instances for different clients on the same machine:

| Service         | Client 1 | Client 2 | Client 3 |
| --------------- | -------- | -------- | -------- |
| Next.js UI      | 3000     | 4000     | 5000     |
| Strapi CMS      | 1337     | 2337     | 3337     |
| Docusaurus Docs | 3300     | 4300     | 5300     |
| PostgreSQL      | 5432     | 6432     | 7432     |
| imgproxy        | 8080     | 9080     | 10080    |

**Pattern:** `basePort + (clientIndex * 1000)` for UI/app ports, `basePort + (clientIndex * 1000)` for infrastructure ports.

> **⚠️ Expert Recommendation:** Use Docker Compose with per-client `.env` files to avoid port conflicts entirely. Define `PORT_OFFSET=0` in each client's `.env` and compute ports dynamically. This is more maintainable than hardcoding port offsets.

---

## 4. Environment Variables Strategy

### Global Env (Turborepo Global Dependency)

The `turbo.json` `globalEnv` array defines variables that affect all tasks. These are mirrored in `.env` files:

```env
# Core
APP_PUBLIC_URL=http://localhost:3000
STRAPI_URL=http://localhost:1337
STRAPI_REST_READONLY_API_KEY=your_key

# Localization
NEXT_PUBLIC_DEFAULT_LOCALE=sl
NEXT_PUBLIC_LOCALES=de,en,it,sl

# Database (Strapi)
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=strapi
DATABASE_USERNAME=strapi
DATABASE_PASSWORD=strapi

# Auth
BETTER_AUTH_SECRET=your_secret
STRAPI_PREVIEW_SECRET=preview_secret

# Optional
SENTRY_DSN=
IMGPROXY_URL=

# WebGL Liquid Glass (optional)
NEXT_PUBLIC_ENABLE_LIQUID_GLASS=false
```

> **⚠️ Expert Recommendation:** Use `@t3-oss/env-nextjs` (already included) for runtime validation of env vars. This prevents silent failures when required variables are missing and provides TypeScript autocompletion for `env.*`.

---

## 5. Dependency Graph (Turborepo)

```
@repo/typescript-config (base config)
├── @repo/eslint-config
├── @repo/strapi-types
│   └── @repo/ui
├── @repo/shared-data
│   └── @repo/ui
│       └── @repo/design-system (build)
├── @repo/logging
│   └── @repo/strapi
└── @repo/design-system
    └── @repo/ui
```

The `turbo.json` `dev` task depends on:

- `@repo/shared-data#build`
- `@repo/design-system#build`
- `@repo/logging#build`

This ensures dependent packages are built before the dev server starts.

---

## 6. Architectural Recommendations

### ✅ Do: Use Server Components for Strapi data fetching

The existing pattern of fetching Strapi content in Server Components is correct. It avoids client-side waterfalls, enables streaming, and keeps sensitive API keys server-side.

### ✅ Do: Keep the component registry explicit

The `PageContentComponents` map in `page-builder/index.tsx` provides a type-safe, explicit registry. This is better than auto-discovery because it's auditable and tree-shakeable.

### ✅ Do: Use Framer Motion for mobile micro-interactions

The `motion.ts` shared config provides reusable animation variants (`fadeSlideUp`, `tapScale`, `drawerPanel`, `orbFloat`) that are consistent across all components. Spring-based animations feel natural on touch devices.

### ✅ Do: Implement PWA with custom Service Worker

The Service Worker in `public/sw.js` uses Workbox-style caching strategies (cache-first, network-first, stale-while-revalidate) without external dependencies. The offline fallback page matches the glassmorphism design system.

### ✅ Do: Use dynamic client import for WebGL libraries

`ybouane/liquidglass` must be imported via `next/dynamic` with `ssr: false` because it depends on browser-only WebGL APIs. The wrapper component (`LiquidGlassSection`) renders standard CSS glass styling during async initialization (100–500ms) to avoid FOUC, then fades in the WebGL canvas once `init()` resolves.

### ✅ Do: Gate WebGL effects behind a multi-level toggle matrix

The liquid glass effect must be 100% opt-in with graceful fallback at every level:

| Level         | Toggle Mechanism                            | Behavior when Disabled                                         |
| ------------- | ------------------------------------------- | -------------------------------------------------------------- |
| Global Build  | `NEXT_PUBLIC_ENABLE_LIQUID_GLASS` (env var) | Bypasses WebGL imports entirely; renders static CSS glass      |
| CMS Field     | `useLiquidRefraction` (Strapi boolean)      | Disables WebGL canvas for that section; uses CSS `.glass-card` |
| Accessibility | `prefers-reduced-motion` (OS media query)   | Automatically forces standard CSS fallback                     |
| Hardware      | WebGL context creation failure              | Silent failover to standard CSS `.glass-card` classes          |

### ⚠️ Consider: Lazy loading for page builder components

For pages with many dynamic zone components, the initial bundle includes all registered components. Consider:

```tsx
const StrapiHero = dynamic(() => import("./sections/StrapiHero"), {
  loading: () => <Skeleton className="h-[600px]" />,
})
```

### ⚠️ Consider: Route Segment Config for ISR

For high-traffic multilingual sites, consider adding ISR with `revalidate`:

```tsx
export const revalidate = 3600 // revalidate every hour
```

### ❌ Avoid: Direct client-side Strapi API calls

Use the proxy pattern already established in `apps/ui/src/proxy.ts` for browser-safe Strapi access.

### ❌ Avoid: Creating motion components during render

When using Framer Motion with polymorphic `as` props, create the motion component outside the render function to avoid React state resets.

### ❌ Avoid: Multiple LiquidGlass roots per page

Never initialize more than 1–2 `LiquidGlass` roots per page view to stay well below browser WebGL context limits (typically 16 max per browser instance). The effect is strictly reserved for high-impact marketing surfaces (hero sections, featured CTA banners).

### ❌ Avoid: `:first-child` CSS selectors on glass elements

The `ybouane/liquidglass` library prepends a `<canvas>` element as the very first child of every glass node. Never rely on CSS `:first-child` rules for styling glass elements.

---

## 7. Tech Stack Versions

| Package                 | Version    | Notes                                         |
| ----------------------- | ---------- | --------------------------------------------- |
| Node.js                 | ^24.0.0    | Required by Next.js 16                        |
| pnpm                    | 11.8.0     | Lockfile version 9                            |
| Next.js                 | 16.2.11    | App Router, Turbopack                         |
| React                   | 19.2.7     | Server Components, Actions                    |
| Tailwind CSS            | 4.3.1      | `@theme` directive, OKLCH                     |
| Strapi                  | 5.x        | Dockerized, PostgreSQL                        |
| TypeScript              | 6.0.3      | Strict mode                                   |
| Turborepo               | 2.9.18     | Pipeline orchestration                        |
| next-intl               | 4.13.0     | Subpath routing                               |
| Framer Motion           | 12.42.2    | Spring-based animations, gesture-driven       |
| Vitest                  | 4.1.9      | Unit testing                                  |
| Playwright              | latest     | E2E, visual, a11y testing                     |
| **ybouane/liquidglass** | **latest** | **Optional WebGL liquid glass shader engine** |

---

_This document is a living artifact. Update it as architectural decisions evolve._
