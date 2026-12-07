# 04 — Shell Architecture & Navigation Primitives

> **`geopodatki.si` Routes:** Public `(marcom)` shell (`apps/ui`) serves `/`, `/pravno`, `/povzetek/[ko]/[st]`, `/cenik/zasebniki`, `/cenik/podjetja`, `/ponudba/[token]` (`noindex`), `/vodnik/*`, with zero `/admin` routes. Operator workflows live on `apps/control-plane` (`admin.geopodatki.si`, Cloudflare Access).

## 1. Parameterized Dual-Layout Topology

The application shell provides two primary rendering modes configured per route:

1. **Public Browse Shell (`(browse)`)**:
   - Header with localized navigation hierarchy, language picker, and global brand logo.
   - Dynamic zone page rendering with server-side rendered CMS blocks.
   - Global footer with legal documents, locale switches, and contact information.
2. **Transactional Portal Shell (`(portal)` / Drawer / Sheet)**:
   - Distraction-free header omitting marketing navigation links.
   - Sticky conversion progress bar and step indicator.
   - High-contrast action bar with keyboard focus trap (`Esc` to dismiss, `Tab` cycling).
   - Preserves state across client navigation with `localStorage` or URL query params.

## 2. Accessible Navigation Primitives

- **Dual-DOM Avoidance**: Mobile sheets and desktop navbars share a single source of truth (`navbar` CMS schema) to eliminate hydration mismatches.
- **Skip Links**: Accessible skip-to-content links (`href="#main-content"`) placed at the root of `layout.tsx`.
- **Keyboard Trapping**: Modals, drawers, and mobile menus utilize Radix UI accessible dialog primitives with automatic scroll-locking and focus restoration.
- **Active Route Highlighting**: Server-side pathname inspection with exact vs prefix matching rules and accessible `aria-current="page"` attributes.
