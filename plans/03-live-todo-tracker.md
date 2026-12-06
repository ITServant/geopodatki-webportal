# Live Todo Tracker — Phase 1 Enhancements

> **Superseded for `geopodatki.si`:** Active phased tracker lives in [`docs/IMPLEMENTATION_PLAN.md`](../docs/IMPLEMENTATION_PLAN.md).

> **Purpose:** Track execution status, current phase, and next steps for the Phase 1 enhancement project. This is a living document — update it as work progresses.

---

## 📊 Project Status Overview

| Phase                               | Status      | Started    | Completed  | Owner |
| ----------------------------------- | ----------- | ---------- | ---------- | ----- |
| 🔍 Discovery & Architecture         | ✅ Complete | 2026-07-29 | 2026-07-29 | —     |
| 🌐 i18n Subpath Routing             | ✅ Complete | —          | —          | —     |
| 🪟 Glassmorphism UI                 | ✅ Complete | —          | —          | —     |
| 📦 Strapi Page Builder Blocks       | ✅ Complete | —          | —          | —     |
| 🎬 Framer Motion Micro-Interactions | ✅ Complete | —          | —          | —     |
| 📱 PWA & Offline-First              | ✅ Complete | —          | —          | —     |
| 🪄 WebGL Liquid Glass               | ✅ Complete | 2026-08-05 | 2026-08-05 | —     |
| 🧪 Testing & QA                     | ⏳ Pending  | —          | —          | —     |
| 📚 Documentation                    | ✅ Complete | 2026-07-29 | 2026-07-29 | —     |

---

## ✅ Phase 0: Discovery & Architecture

- [x] Explore existing codebase structure
- [x] Audit current i18n setup (next-intl, locales, navigation)
- [x] Audit current Strapi schemas (page, components, dynamic zones)
- [x] Audit current design system (Tailwind CSS v4, theme.css)
- [x] Create architecture overview document (`plans/01-architecture-overview.md`)
- [x] Create Phase 1 enhancements document (`plans/02-phase-1-enhancements.md`)
- [x] Create pnpm cheatsheet (`cheatsheet.md`)
- [x] Update root README.md
- [x] Create this todo tracker (`plans/03-live-todo-tracker.md`)

---

## 🌐 Phase 1: i18n Subpath Routing

### 1.1 Update `next-intl` Configuration

- [x] Update `apps/ui/src/lib/navigation.ts`:
  - [x] Change locales from `["cs", "en"]` to `["en", "de", "sl"]`
  - [x] Change `localePrefix` from `"as-needed"` to `"always"`
  - [x] Verify `defaultLocale` is `"en"`
- [x] Update `apps/ui/src/lib/i18n.ts`:
  - [x] Ensure dynamic message loading works for all locales
  - [x] Test with non-existent locale fallback

### 1.2 Create Locale Message Files

- [x] Copy `apps/ui/locales/en.json` → `apps/ui/locales/de.json` (translate values)
- [x] Copy `apps/ui/locales/en.json` → `apps/ui/locales/sl.json` (translate values)
- [x] Copy `apps/ui/locales/en.json` → `apps/ui/locales/it.json` (translate values, 2026-09-02)
- [x] Verify all translation keys match exactly across locales
- [x] Remove `cs.json` (or keep for future use)

### 1.3 Update Strapi Localization

- [x] Add `de` (German) locale in Strapi admin panel
- [x] Add `sl` (Slovenian) locale in Strapi admin panel
- [x] Remove `cs` locale (or keep for future use)
- [x] Add `it` (Italian) locale via `config/sync/i18n-locale.it.json` (2026-09-02)
- [x] Set Strapi default locale to `sl` (`plugin_i18n_default_locale` → `"sl"`)
- [x] Verify all content types have `i18n` plugin enabled
- [x] Regenerate types: `pnpm generate:types`

### 1.4 Update SEO & Metadata

- [x] Add `alternates.languages` to all page metadata generation
- [x] Add `hreflang` tags support
- [x] Test locale-aware canonical URLs

### 1.5 Update Routing & Navigation

- [x] Update existing locale switcher component (`LocaleSwitcher.tsx`)
- [x] Verify all internal `Link` components work with new locale prefix
- [x] Test `/en/`, `/de/`, `/sl/` root paths
- [x] Test nested routes: `/en/services/`, `/de/leistungen/`, etc.
- [x] Set up 301 redirects for old `/cs/*` paths if needed

### 1.6 i18n Testing

- [x] Verify all routes accessible with locale prefix
- [x] Verify locale detection works correctly
- [x] Verify redirect to default locale works
- [x] Test with non-existent locale → falls back to default
- [x] Test locale switcher in UI

---

## 🪟 Phase 2: Glassmorphism UI Design System

### 2.1 Add CSS Custom Properties

- [x] Add glassmorphism tokens to `packages/design-system/src/theme.css`:
  - `--glass-light: rgba(255, 255, 255, 0.15)`
  - `--glass-dark: rgba(0, 0, 0, 0.15)`
  - `--glass-border-light: rgba(255, 255, 255, 0.2)`
  - `--glass-border-dark: rgba(0, 0, 0, 0.1)`
  - `--glass-shadow: 0 8px 32px rgba(0, 0, 0, 0.1)`
  - `--glass-blur: 12px`

### 2.2 Create Glass Utility Classes

- [x] Create `packages/design-system/src/glass.css`:
  - [x] `.glass` — base glass effect
  - [x] `.glass-dark` — dark variant
  - [x] `.glass-card` — card with hover effects
  - [x] `.glass-card:hover` — hover state
- [x] Import `glass.css` in the design system's entry point

### 2.3 Add Animation Primitives

- [x] Add keyframe animations to `theme.css`:
  - [x] `@keyframes float` — floating animation
  - [x] `@keyframes shimmer` — shimmer/glow effect
  - [x] `@keyframes fade-in-up` — scroll reveal animation
- [x] Add animation tokens to `@theme static`:
  - [x] `--animate-float`
  - [x] `--animate-shimmer`
  - [x] `--animate-fade-in-up`

### 2.4 Build Glassmorphism Components

- [x] Create `apps/ui/src/components/glass/GlassCard.tsx`:
  - [x] Support `variant` prop (light/dark/auto)
  - [x] Support `blur` prop (sm/md/lg)
  - [x] Support `className` for customization
  - [x] Hover animation (lift + stronger shadow)
- [x] Create `apps/ui/src/components/glass/GlassSection.tsx`:
  - [x] Animated gradient orb backgrounds
  - [x] Container with glass overlay
  - [x] Configurable gradient colors
- [x] Create `GlassCard.Header`, `GlassCard.Content`, `GlassCard.Footer` sub-components

### 2.5 Glassmorphism Testing

- [x] Test glass components in light mode
- [x] Test glass components in dark mode
- [x] Test glass components on different background colors
- [x] Test glass components with various content types
- [x] Test animation performance (no jank)
- [x] Verify `backdrop-filter` works in target browsers (see `browserslist` in package.json)

---

## 📦 Phase 3: Strapi Page Builder Blocks

### 3.1 Create Strapi Schemas

- [x] Create `apps/strapi/src/components/shared/glass-card.json`:
  - [x] `title` (string, required)
  - [x] `description` (text)
  - [x] `icon` (media)
  - [x] `link` (component → utilities.link)
  - [x] `cardStyle` (enumeration: default/accent-top/accent-left/minimal)
- [x] Create `apps/strapi/src/components/sections/glass-card-section.json`:
  - [x] `title` (string, required)
  - [x] `subtitle` (text)
  - [x] `cards` (repeatable component → shared.glass-card)
  - [x] `backgroundVariant` (enumeration: light/dark/gradient-purple/gradient-blue/none)
- [x] Create `apps/strapi/src/components/sections/content-block.json`:
  - [x] `title` (string, required)
  - [x] `content` (CKEditor rich text)
  - [x] `image` (media)
  - [x] `imagePosition` (enumeration: left/right/top/background)
  - [x] `cta` (component → utilities.link)
  - [x] `glassmorphism` (boolean, default: true)
- [x] Register new components in `page` schema's `content` dynamic zone

### 3.2 Regenerate Strapi Types

- [x] Run `pnpm generate:types` to generate TypeScript types for new components
- [x] Verify new types appear in `packages/strapi-types/generated/components.d.ts`

### 3.3 Build React Components

- [x] Create `apps/ui/src/components/page-builder/components/sections/StrapiGlassCardSection.tsx`:
  - [x] Render title and subtitle
  - [x] Render grid of GlassCards
  - [x] Handle backgroundVariant for section styling
  - [x] Handle all card style variants
- [x] Create `apps/ui/src/components/page-builder/components/sections/StrapiContentBlock.tsx`:
  - [x] Render title and CKEditor content
  - [x] Render image with position options
  - [x] Handle CTA button
  - [x] Toggle glassmorphism wrapper
- [x] Register new components in `PageContentComponents` map

### 3.4 Page Builder Testing

- [x] Test full Strapi → UI rendering pipeline
- [x] Test all component variants in page builder
- [x] Test with empty optional fields (graceful degradation)
- [x] Test with localized content in all locales
- [x] Test responsive behavior (mobile, tablet, desktop)

---

## 🎬 Phase 4: Framer Motion Micro-Interactions

- [x] Create shared motion configuration (`apps/ui/src/lib/motion.ts`)
- [x] Implement mobile drawer animation (spring-based slide-in)
- [x] Add GlassSection orb animations
- [x] Add touch feedback & card hover effects
- [x] Verify `reducedMotion` accessibility support

---

## 📱 Phase 5: PWA & Offline-First Layer

- [x] Create PWA manifest (`apps/ui/public/manifest.json`)
- [x] Implement Service Worker with caching strategies (`apps/ui/public/sw.js`)
- [x] Create offline fallback page
- [x] Create `PwaRegister` component
- [x] Integrate PWA in root layout

---

## 🪄 Phase 6: WebGL Liquid Glass Integration

### 6.1 Package Installation & Environment Setup

- [x] Install `@ybouane/liquidglass` package
- [x] Add `NEXT_PUBLIC_ENABLE_LIQUID_GLASS=false` to `.env.local.example`
- [ ] Add `NEXT_PUBLIC_ENABLE_LIQUID_GLASS` to `turbo.json` `globalEnv` if needed
- [ ] Add env var documentation to `apps/docs/` if applicable

### 6.2 Create LiquidGlassSection Wrapper

- [x] Create `apps/ui/src/components/glass/LiquidGlassSection.tsx`:
  - [x] Client component with `"use client"` directive
  - [x] Dynamic import for `@ybouane/liquidglass`
  - [x] `isReady` state for async init window (100–500ms)
  - [x] `instance.destroy()` in useEffect cleanup
  - [x] Root sibling pattern for backgrounds (absolutely positioned sibling)
  - [x] CSS glass fallback during async init
  - [x] Smooth fade-in transition once WebGL canvas is ready
- [x] Create `apps/ui/src/components/page-builder/components/sections/StrapiLiquidGlassHero.tsx`:
  - [x] Maps Strapi `sections.liquid-glass-hero` data to LiquidGlassSection
  - [x] Handles `useLiquidRefraction` boolean toggle
  - [x] Sets `crossorigin="anonymous"` on background image
  - [x] Falls back to standard CSS glass when WebGL is disabled

### 6.3 Create Strapi Schema

- [x] Create `apps/strapi/src/components/sections/liquid-glass-hero.json`:
  - [x] `title` (string, required)
  - [x] `subtitle` (text)
  - [x] `backgroundImage` (media)
  - [x] `cta` (component → utilities.link)
  - [x] `useLiquidRefraction` (boolean, default: true)
- [x] Register `sections.liquid-glass-hero` in `page` schema's `content` dynamic zone
- [ ] Run `pnpm generate:types` to regenerate Strapi types (requires Strapi running)

### 6.4 Register in Page Builder

- [x] Add `"sections.liquid-glass-hero": StrapiLiquidGlassHero` to `PageContentComponents` map
- [ ] Verify component appears in Strapi admin dynamic zone selector (requires Strapi running)

### 6.5 Testing & Verification

- [ ] Test with `NEXT_PUBLIC_ENABLE_LIQUID_GLASS=false` — renders CSS glass only
- [ ] Test with `NEXT_PUBLIC_ENABLE_LIQUID_GLASS=true` — WebGL canvas renders
- [ ] Test `useLiquidRefraction=false` in Strapi — per-section CSS fallback
- [ ] Test `prefers-reduced-motion: reduce` — automatic CSS fallback
- [ ] Test WebGL context creation failure — silent CSS fallback
- [ ] Test with remote Strapi images — verify `crossorigin="anonymous"` is set
- [ ] Test route navigation — verify `instance.destroy()` cleanup (no WebGL leaks)
- [ ] Test in Chrome, Firefox, Safari
- [ ] Test in mobile viewport
- [ ] Test with slow network (loading states)

---

## 🧪 Phase 7: Testing & QA

### 7.1 Unit Tests

- [ ] Write Vitest tests for GlassCard component
- [ ] Write Vitest tests for GlassSection component
- [ ] Write Vitest tests for StrapiGlassCardSection
- [ ] Write Vitest tests for StrapiContentBlock
- [ ] Write Vitest tests for LiquidGlassSection (mock WebGL)

### 7.2 Playwright Tests

- [ ] Write E2E test: verify locale routing works
- [ ] Write E2E test: verify locale switcher navigation
- [ ] Write visual test: verify glassmorphism components render correctly
- [ ] Write visual test: verify LiquidGlassSection renders (with/without WebGL)
- [ ] Write SEO test: verify `hreflang` tags in head
- [ ] Write a11y test: verify new components pass accessibility checks

### 7.3 Manual Testing Checklist

- [ ] Test in Chrome, Firefox, Safari
- [ ] Test in mobile viewport
- [ ] Test in tablet viewport
- [ ] Test with slow network (loading states)
- [ ] Test with JS disabled (if applicable)
- [ ] Test Strapi admin panel — new components appear in dynamic zone
- [ ] Test content creation flow in Strapi

---

## 🚀 Deployment & Release

### 8.1 Pre-Deployment Checks

- [ ] Run `pnpm lint` — no errors
- [ ] Run `pnpm typecheck` — no errors
- [ ] Run `pnpm test` — all tests pass
- [ ] Run `pnpm build` — build succeeds
- [ ] Verify no hardcoded locale references remain
- [ ] Verify all environment variables are documented

### 8.2 Release

- [ ] Commit all changes with conventional commit message
- [ ] Create PR with description of all changes
- [ ] Run CI pipeline
- [ ] Deploy to staging
- [ ] Verify staging deployment
- [ ] Deploy to production

---

## 🔄 Known Issues & Blockers

| #   | Issue                                            | Status      | Notes                                                                                                   |
| --- | ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------- |
| 1   | `localePrefix: "always"` breaks existing URLs    | ✅ Resolved | Final config uses `as-needed` with `sl` as default locale at `/`                                        |
| 2   | `backdrop-filter` browser compatibility          | ✅ Resolved | Verified browserslist targets support `backdrop-filter`                                                 |
| 3   | Strapi schema changes require database migration | ✅ Resolved | `strapi-schema-check` skill used when schema files edited                                               |
| 4   | Translation files need content                   | ✅ Resolved | `de.json`, `sl.json`, and `it.json` have translated content                                             |
| 5   | WebGL context limits (16 per browser)            | ⚠️ Active   | LiquidGlass wrapper enforces max 1–2 roots per page                                                     |
| 6   | LiquidGlass async init (100–500ms)               | ⚠️ Active   | CSS glass fallback rendered during init to avoid FOUC                                                   |
| 7   | Tainted canvas from remote images                | ⚠️ Active   | Must set `crossorigin="anonymous"` on all Strapi images                                                 |
| 8   | Strapi `it` locale + content not created yet     | ✅ Resolved | `/it` redirects to Slovenian via locale fallback chain; Italian root placeholder via `strapi:ensure-it` |

---

## 📍 Follow-ups & Recommended Next Steps (2026-09-02)

### Done (Sep 2026 follow-ups)

- [x] Add Italian locale to UI routing (`/it`), locale switcher, alternates, and proxy matcher
- [x] Create `apps/ui/locales/it.json` (141 keys translated)
- [x] Update Strapi config-sync: `it` locale file + `sl` default locale
- [x] Add Coolify production Compose template (`docker-compose.prod.yml`) + docs
- [x] Update documentation and plans (README, i18n/quick-start/deployment docs)

### Done (locale fallback + Italian placeholder)

- [x] Locale fallback mechanism in UI fetch helpers (Layer 1)
- [x] 307 redirect to fallback locale in `StrapiPageView` (Layer 1)
- [x] Navbar/Footer fallback wrappers (Layer 1)
- [x] `LOCALE_FALLBACKS` env var (default `sl,en`)
- [x] Idempotent `scripts/ensure-locale-placeholder.mjs` for Italian root page (Layer 2)
- [x] Unit tests for fallback chain resolution

### Recommended — cookie consent (GDPR)

The template already uses cookies (Better Auth session, `NEXT_LOCALE` locale persistence).
For EU deployments (Slovenian + Italian audiences), **add a cookie-consent banner**:

- `apps/ui/src/components/elementary/CookieConsent.tsx` — consent banner + category toggles
  (essential vs. optional analytics/tracking), stored in a `cookie-consent` cookie.
- Wire it into `apps/ui/src/app/[locale]/layout.tsx`.
- Only initialize Sentry/analytics/tracking scripts after `functional`/`analytics` consent
  (gates `TrackingScripts` and Sentry client).

### Recommended — Coolify deployment

Prepared assets:

- Root `docker-compose.prod.yml` — builds `ui` + `strapi` from the monorepo Dockerfiles,
  adds a managed `db` (PostgreSQL 16) with named volume, healthchecks, and env passthrough.
- `apps/docs/docs/reference/deployment/coolify.md` — step-by-step Coolify import guide.
- Next steps for Object Storage: point Strapi `upload` provider at an S3-compatible bucket
  (Coolify MinIO / Backblaze) so uploaded media survive container rebuilds.

### Remaining (content + QA)

- [x] Locale fallback mechanism (Layer 1) — 307 redirect to fallback locale when page untranslated
- [x] Navbar/Footer fallback wrappers — shell always renders
- [x] Italian root placeholder script (`ensure-locale-placeholder.mjs`) — creates homepage + single types
- [ ] Translate Strapi content into `it` after enabling the locale in Strapi admin (+ run `strapi:ensure-it`)
- [ ] Test `/it` pages end-to-end once content exists
- [ ] Phase 7 Testing & QA (unit/Playwright/manual) from the checklist above
- [ ] Phase 8 Deployment & Release checks

---

## 📝 Quick Reference: Useful Commands

```bash
# Start development
pnpm dev              # All apps
pnpm dev:ui           # Next.js only
pnpm dev:strapi       # Strapi only

# Type generation
pnpm generate:types   # Regenerate Strapi types

# Testing
pnpm test             # All tests
pnpm test:ui          # UI tests only
pnpm tests:playwright:e2e:test  # Playwright E2E

# Build
pnpm build            # Full build
pnpm build:ui         # UI only
pnpm build:strapi     # Strapi only

# Code quality
pnpm lint             # Lint all
pnpm typecheck        # Typecheck all
pnpm format           # Format code

# Strapi
pnpm dev:strapi       # Start Strapi
pnpm seed:import      # Import seed data
```

---

_Last updated: 2026-08-05_
_Next review: After any Phase 1 sub-phase is completed_
