# `geopodatki.si` — Design System & Brand Contract

> **Single Source of Truth:** All color, surface, border, typography, glassmorphism, and spacing tokens live exclusively in `apps/ui/src/styles/tokens.css`. Zero `--gp-*` declarations or inline hex/palette colors are permitted outside `tokens.css`.

---

## 1. Color Tokens (`apps/ui/src/styles/tokens.css`)

### 1.1 Light-First Default (`:root`)

- **Paper / Canvas:** `--gp-bg: #FAFAF9`
- **Elevated Surface:** `--gp-surface: #FFFFFF`
- **Muted Surface:** `--gp-surface-muted: #F1F5F9`
- **Primary Ink:** `--gp-ink: #0F172A`
- **Muted Ink:** `--gp-ink-muted: #475569`
- **Hairline Border:** `--gp-line: #E2E8F0`
- **Interactive Control Border:** `--gp-line-control: #64748B`
- **Primary Accent (Selected Parcel & Primary CTA):** `--gp-accent: #C8431A`
- **Strong Accent / Hover:** `--gp-accent-strong: #A83612`
- **Accent Foreground Contrast:** `--gp-accent-contrast: #FFFFFF`

### 1.2 Dark Mode (`[data-theme="dark"]`)

- **Canvas:** `--gp-bg: #0B111A`
- **Elevated Surface:** `--gp-surface: #131C2B`
- **Muted Surface:** `--gp-surface-muted: #1E293B`
- **Primary Ink:** `--gp-ink: #F8FAFC`
- **Muted Ink:** `--gp-ink-muted: #94A3B8`
- **Hairline Border:** `--gp-line: #1E293B`
- **Interactive Control Border:** `--gp-line-control: #64748B`
- **Primary Accent:** `--gp-accent: #F97316`
- **Strong Accent / Hover:** `--gp-accent-strong: #EA580C`
- **Accent Foreground Contrast:** `--gp-accent-contrast: #0B111A`

### 1.3 Map Palette & Semantic Status Rules

- **Neutral Base Geometry:** Parcels and buildings render in neutral grey tones so spatial context never competes with selection.
- **NRP Zoning Tints:** Desaturated fills at `≤ 18%` opacity.
- **Restrictions / Regimes:** Hatch-only patterns (never heavy opaque fills).
- **Accent Exclusivity:** `--gp-accent` is reserved exclusively for the currently selected parcel and primary CTA.
- **Multi-Channel Status Badges:** Status colors (`#0F766E` ok/regulated, `#B45309` warning/unregulated, `#B91C1C` critical/blocker) are restricted to multi-channel badges that always pair **icon + text label** (never color-only).

---

## 2. Brand Mark (`ge◎podatki`)

- **Component:** `apps/ui/src/components/brand/Logo.tsx` (inline vector SVG, strictly `ge◎podatki` with no `.si` suffix).
- **Asymmetric Geo-Data Datum Ring:**
  - Bold circular datum ring matching `Manrope 800` stem weight (`1.03×` x-height overshoot), zero protruding ticks, zero inner concentric ring.
  - Constructed from two clean arcs separated by crisp radial gaps at 12 o'clock (North) and 3 o'clock (East):
    - **270° primary arc** (3 o'clock clockwise to 12 o'clock) in `currentColor`.
    - **90° North-East data/bearing quadrant arc** (12 o'clock to 3 o'clock) in `var(--gp-accent)`.
  - Single solid **center datum dot** in `var(--gp-accent)` with generous clear space inside the ring.
  - At `16px` favicon scale, uses crisp `2.2` rendered stroke width on the 270°/90° arcs + solid center dot (3 primitives total).
- **Optical Kerning:** `e → ◎` `-0.015em`, `◎ → p` `-0.045em`.
- **Favicon & PWA Icons (`apps/ui/public/` & `apps/ui/src/app/`):**
  - `icon.svg`, `favicon.ico`, `apple-icon.png` (`180×180`), `icon-192.png` (`192×192`), `icon-512.png` (`512×512`), `maskable-512.png` (`512×512` with `20%` safe padding).

---

## 3. Typography & Tabular Numerics

- **Sans:** `Manrope` (variable, `next/font/google`, `--font-sans`).
- **Mono:** `IBM Plex Mono` (`400`, `500`, `next/font/google`, `--font-mono`).
- **Tabular Numerals:** `.gp-num { font-variant-numeric: tabular-nums; }` applied to all areas, parcel numbers, coordinates (`EPSG:3794`), percentages, distances, and currency amounts.

---

## 4. Glassmorphism & Layout Surfaces

- **Map Motion Hard Rule:** Never apply `backdrop-filter` while `[data-map-moving="true"]`.
- **Floating Scroll-Condensing Header Pill (`.gp-nav`):** Uses `animation-timeline: scroll()`, `82%` surface opacity + `backdrop-filter: blur(14px) saturate(180%)`.
- **Map Search Overlay (`.gp-map-overlay`):** `94%` surface opacity for crisp legibility over orthophotos.
- **Mobile Bottom Sheet (`.gp-sheet`):** Opaque solid surface (`--gp-surface`), `100dvh` ceiling, and `env(safe-area-inset-bottom)` padding.

---

## 5. Copy, Localization & Formatting Rules

- **Slovenian-Only Public Launch:** `SUPPORTED_LOCALES = ["sl"]`. Requests to `/en` or `/de` return `404`; emit zero `hreflang` links for unbuilt locales.
- **Tone & Grammar:** Formal _vikanje_, strict Slovenian sentence case on headings, buttons, and badges, and zero `&` in user-facing Slovenian copy (always `in`).
- **Naming Guard:** Never render `"elaborat"` or `"izvod"` in UI, URLs, or copy. Free = `"povzetek"`, paid = `"analiza"` / `"poročilo o nepremičnini"`.
- **Centralized Formatters (`apps/ui/src/lib/format-si.ts`):**
  - Dates: `dd. mm. yyyy` (`formatDateSI`)
  - Time: 24-hour `HH:mm` (`formatTime24`)
  - Units & Currency: `m²` (`formatAreaM2`), `km` / `m` (`formatDistanceKm`), `°C` (`formatTempC`), `EUR` (`formatEur`) with Slovenian decimal comma (`,`).

---

## 6. Automated CI Gates

1. **Token Contrast Matrix Test:** Verifies WCAG 2.1 AA contrast (`≥ 4.5:1` normal text, `≥ 3:1` UI controls) for `:root` and `[data-theme="dark"]` pairs in `tokens.css`.
2. **Token & Inline-Color Lint Guard:** Fails if `--gp-*` custom properties or inline hex/Tailwind palette colors appear outside `tokens.css` (and allowed SVG/theme meta).
3. **Naming Guard Test:** Scans `apps/ui/src/app` routes, `sitemap.ts`, and `(marcom)` UI copy for banned terms (`elaborat`, `izvod`).
4. **Bundle & Runtime Budgets:** `size-limit` budgets (`≤ 120 KB` landing, `≤ 220 KB` map), CLS `< 0.1`, zero theme-flash on initial paint, and Playwright `axe-core` WCAG 2.1 AA across Light/Dark × `375×812` / `1440×900`.
