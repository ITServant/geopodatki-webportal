# 03 — Design System & Visual Architecture

> **`geopodatki.si` Contract:** See [`docs/DESIGN_SYSTEM.md`](../docs/DESIGN_SYSTEM.md) for the authoritative `geopodatki.si` light-first token contract (`apps/ui/src/styles/tokens.css`), `Manrope` + `IBM Plex Mono`, **Asymmetric Geo-Data Datum Ring** brand mark (`§2`), commercial & operator surfaces (`§7`), and CI gates `1–13`.

## 1. Three-Layer Token Pipeline (TailwindCSS v4)

The platform design system (`packages/design-system`) establishes an unopinionated, variable-driven foundation with three distinct token layers:

```text
Layer 1: Primitive Tokens (oklch palette, raw scales, font stacks)
   │
   ▼
Layer 2: Semantic Tokens (bg-surface, text-primary, border-muted, focus-ring)
   │
   ▼
Layer 3: Component Tokens (btn-primary-bg, drawer-panel-surface, badge-glow)
```

- **Layer 1 (Primitives)**: Pure values without semantic intent (`--color-amber-500: oklch(0.75 0.18 55)`).
- **Layer 2 (Semantic)**: Maps primitives to semantic roles for light/dark themes (`--color-background: var(--color-neutral-50)` vs `--color-neutral-950`).
- **Layer 3 (Component)**: Localized CSS variables exposed on component wrappers for micro-theming.

## 2. OKLCH Gamut & Color Space Standards

- All color tokens are authored in the **OKLCH** color space to ensure uniform perceived lightness across hues.
- Fallback CSS custom properties ensure graceful degradation on legacy rendering engines while preserving wide-gamut P3 vibrancy on modern displays.

## 3. WCAG Accessibility & Contrast Gates

- **Contrast Ratios**: All text against background combinations must achieve a minimum contrast ratio of **4.5:1** (WCAG AA) for standard text and **3.0:1** for large text and non-text UI components (form borders, active toggles).
- **Reduced Motion**: All animations and transitions respect `@media (prefers-reduced-motion: reduce)`.
- **Focus Rings**: Interactive elements feature high-visibility focus indicators with consistent offset (`outline: 2px solid var(--color-ring)`).
- **Enforcement**: Gate P12 automated Playwright + `axe-core` accessibility audits across light and dark modes.
