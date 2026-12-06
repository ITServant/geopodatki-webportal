# Phase 1 Enhancements: Multilingual i18n + Glassmorphism UI + Strapi Page Builder Blocks + PWA + Framer Motion + WebGL Liquid Glass

> **Superseded for `geopodatki.si`:** Superseded by [`docs/IMPLEMENTATION_PLAN.md`](../docs/IMPLEMENTATION_PLAN.md) (`SUPPORTED_LOCALES = ["sl"]`, light-first `#FAFAF9` design system in `docs/DESIGN_SYSTEM.md`, MDX-as-code replacing Strapi).

> **Purpose:** Define the complete architecture for Phase 1 — migrating to subpath-based i18n (`/en`, `/de`, `/sl`), implementing a glassmorphism design system, extending the Strapi page builder with new dynamic zone components, adding Framer Motion micro-interactions, building an offline-first PWA layer, and integrating optional WebGL liquid glass refraction.

---

## Table of Contents

1. [Multilingual Subpath Routing (i18n)](#1-multilingual-subpath-routing-i18n)
2. [Glassmorphism UI Design System](#2-glassmorphism-ui-design-system)
3. [Strapi Page Builder Blocks](#3-strapi-page-builder-blocks)
4. [Framer Motion Micro-Interactions](#4-framer-motion-micro-interactions)
5. [Service Workers & Offline-First PWA](#5-service-workers--offline-first-pwa)
6. [WebGL Liquid Glass Integration](#6-webgl-liquid-glass-integration)
7. [Implementation Order & Dependencies](#7-implementation-order--dependencies)
8. [Expert Recommendations & Potential Bottlenecks](#8-expert-recommendations--potential-bottlenecks)

---

## 1. Multilingual Subpath Routing (i18n)

### 1.1 Current State

The existing codebase already has `next-intl` 4.13 installed with:

- **Locales:** `cs`, `en` (configured in `apps/ui/src/lib/navigation.ts`)
- **Locale Prefix:** `"as-needed"` — default locale (`en`) has no prefix, non-default (`cs`) has `/cs` prefix
- **Messages:** JSON files in `apps/ui/locales/` (currently `en.json` and `cs.json`)
- **i18n Config:** `apps/ui/src/lib/i18n.ts` using `getRequestConfig`
- **Middleware:** Handled via `next-intl` plugin in `next.config.mjs`

### 1.2 Target State (✅ COMPLETED)

| Property       | Current                         | Target                                                     |
| -------------- | ------------------------------- | ---------------------------------------------------------- |
| Locales        | `cs`, `en`                      | `de`, `en`, `it`, `sl`                                     |
| Locale Prefix  | `as-needed`                     | `as-needed`                                                |
| URL Pattern    | `/about` (en), `/cs/o-nas` (cs) | `/` (sl, default), `/de/ueber-uns`, `/en/about`, `/it/...` |
| Default Locale | `en`                            | `sl`                                                       |
| Strapi Locales | cs, en                          | de, en, it, sl                                             |
| Messages       | en.json, cs.json                | de.json, en.json, it.json, sl.json                         |

### 1.3 Implementation Details

#### navigation.ts (`apps/ui/src/lib/navigation.ts`)

```typescript
export const routing = defineRouting({
  locales: ["en", "de", "sl"],
  defaultLocale: "en",
  localePrefix: "always",
})
```

#### Locale Files Created

- `apps/ui/locales/en.json` — English translations
- `apps/ui/locales/de.json` — German translations
- `apps/ui/locales/sl.json` — Slovenian translations
- `apps/ui/locales/cs.json` — Czech translations (available but not in routing)

### 1.4 Strapi Slug Strategy for Multilingual Sites

**Key Decision:** Each locale has its own URL slug.

| Page     | English        | German           | Slovenian      |
| -------- | -------------- | ---------------- | -------------- |
| About    | `/en/about`    | `/de/ueber-uns`  | `/sl/o-nas`    |
| Services | `/en/services` | `/de/leistungen` | `/sl/storitve` |
| Contact  | `/en/contact`  | `/de/kontakt`    | `/sl/kontakt`  |

The `slug` field on the `page` content type is localized (`"pluginOptions": { "i18n": { "localized": true } }`).

---

## 2. Glassmorphism UI Design System

### 2.1 Design Philosophy

Glassmorphism is a design style characterized by:

- **Translucent backgrounds** with backdrop blur (`backdrop-filter: blur()`)
- **Light border accents** (`border: 1px solid rgba(255,255,255,0.2)`)
- **Subtle shadows** for depth
- **Frosted glass effect** — content behind the element is visible but blurred
- **Dark/light mode compatibility** — the effect works in both modes with different opacity/color values

### 2.2 CSS Implementation

#### glass.css (`packages/design-system/src/glass.css`)

```css
@layer components {
  .glass {
    background: rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.2);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
  }

  .glass-dark {
    background: rgba(0, 0, 0, 0.2);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  }

  .glass-card {
    background: color-mix(in srgb, rgba(255, 255, 255, 0.12) 50%, transparent);
    backdrop-filter: blur(20px);
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: var(--radius-xl);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
    transition: all 0.3s ease;
  }

  .glass-card:hover {
    background: color-mix(in srgb, rgba(255, 255, 255, 0.2) 70%, transparent);
    border-color: rgba(255, 255, 255, 0.3);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.15);
    transform: translateY(-2px);
  }

  .dark .glass-card {
    background: color-mix(in srgb, rgba(0, 0, 0, 0.2) 50%, transparent);
    border-color: rgba(255, 255, 255, 0.08);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  }

  .dark .glass-card:hover {
    background: color-mix(in srgb, rgba(0, 0, 0, 0.3) 70%, transparent);
    border-color: rgba(255, 255, 255, 0.15);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.4);
  }
}
```

### 2.3 Glassmorphism Layout Components (✅ COMPLETED)

#### GlassCard Component (`apps/ui/src/components/glass/GlassCard.tsx`)

- Polymorphic component supporting `div`, `section`, `article` via `as` prop
- Configurable blur level (`sm`, `md`, `lg`)
- Sub-components: `GlassCardHeader`, `GlassCardContent`, `GlassCardFooter`
- Optimized for mobile-first layout

#### GlassSection Component (`apps/ui/src/components/glass/GlassSection.tsx`)

- Full-width section with gradient background
- Animated gradient orbs via Framer Motion (`orbFloat` variant)
- Supports 4 color variants: `purple`, `blue`, `teal`, `none`
- Configurable animation toggle via `animated` prop

### 2.4 Component Hierarchy

```
GlassSection (full-width section with Framer Motion animated background orbs)
├── GlassCard (translucent card with backdrop blur)
│   ├── GlassCard.Header
│   ├── GlassCard.Content
│   └── GlassCard.Footer
└── (content rendered by Strapi page builder)
```

---

## 3. Strapi Page Builder Blocks

### 3.1 New Dynamic Zone Components (✅ COMPLETED)

| Component            | UID                           | Description       | Status   |
| -------------------- | ----------------------------- | ----------------- | -------- |
| **Hero**             | `sections.hero`               | ✅ Already exists | Existing |
| **FeatureGrid**      | `sections.features-list`      | ✅ Already exists | Existing |
| **GlassCardSection** | `sections.glass-card-section` | ✅ Implemented    | Phase 1  |
| **ContentBlock**     | `sections.content-block`      | ✅ Implemented    | Phase 1  |
| **ContactForm**      | `forms.contact-form`          | ✅ Already exists | Existing |

### 3.2 Strapi Schemas Created

- `apps/strapi/src/components/sections/glass-card-section.json` — GlassCardSection with title, subtitle, cards array, background variant
- `apps/strapi/src/components/sections/content-block.json` — ContentBlock with CKEditor rich text, image, CTA, glassmorphism toggle
- `apps/strapi/src/components/shared/glass-card.json` — Shared card component with title, description, icon, link, card style

### 3.3 React Components Created

#### StrapiGlassCardSection (`apps/ui/src/components/page-builder/components/sections/StrapiGlassCardSection.tsx`)

- Maps Strapi `backgroundVariant` enum to GlassSection color variants
- Renders a grid of GlassCard components
- Supports card icon, title, description, and link

#### StrapiContentBlock (`apps/ui/src/components/page-builder/components/sections/StrapiContentBlock.tsx`)

- Flexible content block with image position options (left, right, top, background)
- Optional glassmorphism wrapper via GlassCard
- CKEditor rich text rendering

### 3.4 Component Map Registration

```typescript
// apps/ui/src/components/page-builder/index.tsx
export const PageContentComponents = {
  "sections.content-block": StrapiContentBlock,
  "sections.glass-card-section": StrapiGlassCardSection,
  // ... existing components
}
```

### 3.5 Page Schema Registration

The `glass-card-section` and `content-block` components are registered in the `content` dynamic zone of the `page` schema:

```json
"sections.glass-card-section",
"sections.content-block"
```

---

## 4. Framer Motion Micro-Interactions

### 4.1 Shared Motion Configuration (✅ COMPLETED)

Created `apps/ui/src/lib/motion.ts` with reusable animation variants:

| Variant            | Type       | Purpose                           |
| ------------------ | ---------- | --------------------------------- |
| `fadeSlideUp`      | Spring     | Cards/sections entering viewport  |
| `tapScale`         | Scale      | Tap and hover feedback on cards   |
| `staggerContainer` | Stagger    | Grid/list child reveal animations |
| `drawerOverlay`    | Opacity    | Mobile drawer backdrop            |
| `drawerPanel`      | Slide      | Mobile navigation drawer slide-in |
| `orbFloat`         | Continuous | Glass section background orbs     |

### 4.2 Mobile Drawer Animation (✅ COMPLETED)

**File:** `apps/ui/src/components/page-builder/single-types/navbar/MobileNavigation.tsx`

- **Before:** CSS `translate-x-full` / `translate-x-0` transition (no gesture support)
- **After:** Framer Motion `AnimatePresence` + `motion.nav` with:
  - Spring-based slide-in from right (`drawerPanel`)
  - Overlay backdrop with opacity fade (`drawerOverlay`)
  - Smooth exit animations on close
  - RequestAnimationFrame-friendly performance

### 4.3 Touch Feedback & Card Hover (✅ COMPLETED)

- **GlassCard:** CSS `hover:translate-y-[-2px]` and `hover:shadow-2xl` transitions for card hover states
- **GlassSection:** Framer Motion `orbFloat` for continuous floating orb animations
- **Buttons:** Tailwind `transition-colors` for native-like tap feedback

### 4.4 Performance Considerations

- Animation variants defined outside components (no re-render overhead)
- CSS transforms/opacity only (GPU-composited properties)
- `reducedMotion` variant available for accessibility
- No `motion(Component)` pattern — avoids creating motion components during render

---

## 5. Service Workers & Offline-First PWA

### 5.1 PWA Manifest (✅ COMPLETED)

**File:** `apps/ui/public/manifest.json`

```json
{
  "name": "Andrej S / ITServant — Next.js + Strapi Starter",
  "short_name": "ITServant",
  "display": "standalone",
  "display_override": ["window-controls-overlay", "standalone"],
  "background_color": "#0a0a0f",
  "theme_color": "#7c3aed",
  "scope": "/",
  "icons": [
    { "src": "/favicon.svg", "sizes": "any", "purpose": "any maskable" },
    { "src": "/favicon.ico", "sizes": "48x48" }
  ]
}
```

### 5.2 Service Worker with Caching Strategies (✅ COMPLETED)

**File:** `apps/ui/public/sw.js`

Four named caches (prefixed `itservant-*`):

| Cache Name            | Strategy      | Use Case                        |
| --------------------- | ------------- | ------------------------------- |
| `itservant-static-v1` | Cache-first   | JS, CSS, images, fonts          |
| `itservant-pages-v1`  | Network-first | HTML page navigations           |
| `itservant-api-v1`    | Network-first | Strapi API responses            |
| `itservant-fonts-v1`  | Cache-first   | Google Fonts, self-hosted fonts |

**Strategies Implemented:**

1. **Cache-first** — Serve from cache, fall back to network. Best for immutable assets (JS, CSS, fonts, images).

2. **Network-first** — Try network, fall back to cache. Best for HTML pages and API responses that change frequently.

3. **Stale-while-revalidate** — Serve cached, update in background. Best for assets that change occasionally.

**Lifecycle:**

- **Install:** Pre-caches critical assets (root, locale root, favicon, manifest)
- **Activate:** Cleans up old cache versions (anything starting with `itservant-*` not in expected set)
- **Fetch:** Routes requests to appropriate strategy based on destination and URL

### 5.3 Offline Fallback Page (✅ COMPLETED)

**File:** `apps/ui/src/app/[locale]/offline/page.tsx`

- Glassmorphism-styled offline indicator with signal icon
- "Try again" button that reloads the page
- Noindex metadata to prevent indexing

### 5.4 PWA Registration (✅ COMPLETED)

**File:** `apps/ui/src/components/elementary/PwaRegister.tsx`

- Client component that registers the Service Worker
- Only activates on HTTPS/localhost
- Added to root layout alongside:
  - `<link rel="manifest" href="/manifest.json" />`
  - `<meta name="theme-color" content="#7c3aed" />`
  - Apple PWA meta tags for iOS

### 5.5 Root Layout Integration

```tsx
// apps/ui/src/app/[locale]/layout.tsx
<head>
  <link rel="manifest" href="/manifest.json" />
  <meta name="theme-color" content="#7c3aed" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
</head>
<body>
  <PwaRegister />
  <TrackingScripts />
  ...
</body>
```

---

## 6. WebGL Liquid Glass Integration

### 6.1 Overview

Integrate [ybouane/liquidglass](https://github.com/ybouane/liquidglass) as an **optional** WebGL shader engine that provides real-time liquid glass refraction effects on high-impact marketing surfaces. The integration is gated behind a multi-level toggle matrix to ensure graceful fallback at build-time, edit-time, and runtime.

### 6.2 Design Guidelines & Usage Rules (The "High-Impact" Policy)

To preserve performance, battery life, and Lighthouse scores across client sites, Liquid Glass is strictly reserved for high-impact marketing surfaces.

**✅ Allowed Use Cases:**

- Primary Hero sections
- High-tier landing page highlights
- Key CTA banners
- Featured product showcases

**❌ Forbidden Use Cases:**

- Repeating card lists
- Blog post feeds
- Administrative dashboards
- Long scrolling pages with 5+ glass sections
- Text-heavy content blocks

**Max Context Rule:** Never initialize more than 1–2 `LiquidGlass` roots per page view to stay well below browser WebGL context limits (typically 16 maximum per browser instance).

### 6.3 Feature Flag & Toggle Matrix

The effect must be 100% opt-in and able to gracefully fall back at build-time, edit-time, or runtime.

| Level         | Toggle Mechanism                            | Behavior when Disabled                                                 |
| ------------- | ------------------------------------------- | ---------------------------------------------------------------------- |
| Global Build  | `NEXT_PUBLIC_ENABLE_LIQUID_GLASS` (env var) | Bypasses WebGL imports completely; renders static CSS glass            |
| CMS Field     | `useLiquidRefraction` (Strapi boolean)      | Disables WebGL canvas for that section; uses CSS `.glass-card` styling |
| Accessibility | `prefers-reduced-motion` (OS media query)   | Automatically forces standard CSS fallback for motion sensitivity      |
| Hardware      | WebGL context creation failure              | Silent failover to standard CSS `.glass-card` classes                  |

### 6.4 Technical Gotchas & Structural Compliance Rules

These constraints are dictated by the ybouane/liquidglass rendering pipeline and must be followed during component construction:

**Root Sibling Pattern for Backgrounds:**

- The LiquidGlass root element itself is never captured by the shader context. Any background image, gradient, or border placed directly on the root element will be invisible to the glass refraction.
- **Implementation:** Backgrounds (e.g., animated gradient orbs, background images) must sit in an absolutely positioned sibling element inside the root container.

**Direct Child Enforcement:**

- Glass elements must be direct children of the initialization root. Nested glass elements will be rejected at runtime with a console warning.

**Avoid `:first-child` CSS Selectors:**

- The library prepends a `<canvas>` element as the very first child of every glass node.
- **Implementation:** Never rely on CSS `:first-child` rules for styling glass elements, as the canvas will occupy index 0.

**Isolated Refraction Channels:**

- Multiple LiquidGlass roots cannot share refraction. Glass in Root A cannot sample content from Root B.

**CORS & Remote Image Headers:**

- Tainted canvases disable the glass effect for the entire root.
- **Implementation:** All remote images fetched from Strapi or external CDNs must explicitly set `crossorigin="anonymous"`.

**State Updates & `markChanged()`:**

- Do not rely on `data-dynamic` for nested or standard static elements (it forces continuous full-screen re-rasters).
- **Implementation:** For one-off UI toggles (e.g., expanding a glass card), trigger `instance.markChanged(element)` manually.

### 6.5 Component Wrapper Architecture (LiquidGlassSection.tsx)

Implement the wrapper component inside `apps/ui/src/components/glass/` following this blueprint:

```
LiquidGlassSection (Client Component: "use client")
├── Next.js dynamic import (ssr: false) for @ybouane/liquidglass
├── State: isReady (boolean) to manage 100-500ms async init window
├── Hook: IntersectionObserver (pauses render loop when scrolled off-screen)
├── Hook: ResizeObserver with debouncing (prevents layout thrashing on window resize)
└── Render Tree:
    └── Root Container (ref={rootRef})
        ├── Sibling Background Element (gradients/images live here)
        └── Direct Child Glass Elements (.glass-panel)
```

**Async Initialization & Hydration Handling:**
Because `LiquidGlass.init()` is asynchronous (takes 100–500 ms to pre-fetch fonts and pre-capture DOM contents), the wrapper must render the standard CSS glass styling during initialization. Once `init()` resolves, smoothly fade in the WebGL canvas to eliminate Flash of Unstyled Content (FOUC) or visual pop-in.

### 6.6 Performance & Lifecycle Optimization Rules

**Viewport Pausing:**
Wrap the WebGL loop with an `IntersectionObserver`. When the section is out of the visible viewport, pause the rendering pipeline to conserve GPU/CPU resources.

**Resize Debouncing:**
Window resizing forces LiquidGlass to re-capture the entire DOM tree. Debounce resize listeners by at least 250ms to prevent browser lag during window adjustments.

**Memory Cleanup:**
Always invoke `instance.destroy()` inside the React `useEffect` cleanup function to prevent WebGL context leaks when navigating between routes.

### 6.7 Strapi Schema (LiquidGlassHero)

Create a new Strapi component `sections.liquid-glass-hero` with:

| Field                 | Type                       | Required           | Description                                         |
| --------------------- | -------------------------- | ------------------ | --------------------------------------------------- |
| `title`               | string                     | ✅                 | Hero heading text                                   |
| `subtitle`            | text                       | ❌                 | Supporting text                                     |
| `backgroundImage`     | media                      | ❌                 | Background image (must set crossorigin="anonymous") |
| `cta`                 | component (utilities.link) | ❌                 | Call-to-action button                               |
| `useLiquidRefraction` | boolean                    | ❌ (default: true) | Toggle WebGL liquid glass effect on/off             |

---

## 7. Implementation Order & Dependencies

```
Phase 1 Implementation Order (✅ COMPLETED):

1. ┌─ i18n Subpath Routing ──────────────────────┐
   │  ✅ Update navigation.ts (locales + prefix)  │
   │  ✅ Create de.json, sl.json message files    │
   │  ✅ Update Strapi locales (admin panel)      │
   │  ✅ All routes with /en, /de, /sl prefixes   │
   └──────────────────────────────────────────────┘
                        │
                        ▼
2. ┌─ Glassmorphism Design System ────────────────┐
   │  ✅ Create glass.css utility classes          │
   │  ✅ Build GlassCard, GlassSection components │
   │  ✅ Light/dark mode rendering                 │
   └──────────────────────────────────────────────┘
                        │
                        ▼
3. ┌─ Strapi Page Builder Blocks ─────────────────┐
   │  ✅ Create GlassCardSection schema (Strapi)  │
   │  ✅ Create ContentBlock schema (Strapi)      │
   │  ✅ Create shared glass-card component       │
   │  ✅ Register in page schema dynamic zone     │
   │  ✅ Build React components (Next.js)         │
   │  ✅ Register in component map                │
   └──────────────────────────────────────────────┘
                        │
                        ▼
4. ┌─ Framer Motion Micro-Interactions ───────────┐
   │  ✅ Shared motion.ts configuration           │
   │  ✅ Mobile drawer animation (spring-based)   │
   │  ✅ GlassSection orb animations              │
   └──────────────────────────────────────────────┘
                        │
                        ▼
5. ┌─ PWA & Offline-First Layer ──────────────────┐
   │  ✅ PWA manifest with branding              │
   │  ✅ Service Worker with Workbox strategies  │
   │  ✅ Offline fallback page                   │
   │  ✅ PwaRegister component + layout          │
   └──────────────────────────────────────────────┘
                        │
                        ▼
6. ┌─ WebGL Liquid Glass Integration ─────────────┐
   │  ✅ Install @ybouane/liquidglass package      │
   │  ✅ Create NEXT_PUBLIC_ENABLE_LIQUID_GLASS    │
   │  ✅ Create LiquidGlassSection wrapper         │
   │  ✅ Create Strapi liquid-glass-hero schema    │
   │  ✅ Register in page builder component map    │
   │  ⏳ Test across browsers & mobile devices     │
   └──────────────────────────────────────────────┘
```

---

## 8. Expert Recommendations & Potential Bottlenecks

### 🚨 Bottleneck 1: `next-intl` `localePrefix` Migration

**Resolved.** Changed from `as-needed` to `always`. All routes now include the locale prefix.

### 🚨 Bottleneck 2: Framer Motion with Polymorphic Components

**Resolved.** Avoid creating `motion(Component)` during render as it resets React state. Use CSS transitions for polymorphic components and Framer Motion only on known element types.

### 🚨 Bottleneck 3: Service Worker Cache Versioning

**Resolved.** The SW uses a `CACHE_VERSION` constant and cleans up old caches on activation by filtering caches with the `itservant-*` prefix.

### 🚨 Bottleneck 4: WebGL Context Limits

**⚠️ Active.** Browsers limit WebGL contexts to ~16 per instance. The LiquidGlass wrapper must enforce a max of 1–2 roots per page and clean up via `instance.destroy()` on unmount.

### 🚨 Bottleneck 5: LiquidGlass Async Initialization

**⚠️ Active.** `LiquidGlass.init()` takes 100–500ms. The wrapper must render CSS glass fallback during init and fade in the WebGL canvas once ready to avoid FOUC.

### ✅ Recommendation: Regenerate Strapi types

After creating new Strapi schemas, regenerate types:

```bash
pnpm generate:types
```

### ✅ Recommendation: Localize the offline page

The offline fallback page currently uses hardcoded English text. Consider adding locale-aware translations using `next-intl`.

### ✅ Recommendation: Add PWA install prompt

Consider adding a custom "Add to Home Screen" prompt component that detects the `beforeinstallprompt` event.

### ✅ Recommendation: Set `crossorigin="anonymous"` on all remote images

Tainted canvases disable the liquid glass effect. Ensure all Strapi-served images used inside `LiquidGlassSection` have `crossorigin="anonymous"` set.

---

_This document is a living blueprint. Update it as implementation progresses and new insights emerge._
