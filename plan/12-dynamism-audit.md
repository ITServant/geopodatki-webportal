# 12 — Dynamism Audit: L0–L8 Editable vs L9 Invariants

> **`geopodatki.si` Override (`ADR-0001`, `ADR-0003`, `ADR-0004`):** `L0–L2` editorial/legal/navigation content is authored as **MDX-as-code** (`apps/ui/content/**/*.mdx`), not Strapi. `L3` product catalog & pricing lives in immutable `pricing.price_version` (`tax_regime ∈ {'non_vat', 'vat'}`) managed via `packages/mod-ops` on `admin.geopodatki.si`.

The platform classifies every piece of application data and logic into a 10-level dynamism hierarchy to determine whether it can be edited without redeployment:

## L0–L8: Dynamic Surfaces (Editable Without Code Deploy)

| Level  | Classification           | Delivery Mechanism                       | Change Latency                       |
| :----- | :----------------------- | :--------------------------------------- | :----------------------------------- |
| **L0** | Pure Editorial Content   | Strapi CMS Draft & Publish               | Immediate (< 1s via on-demand ISR)   |
| **L1** | Page Layout & Components | Strapi Dynamic Zones                     | Immediate (< 1s)                     |
| **L2** | Navigation & Footer      | Strapi Single Types                      | Immediate (< 1s)                     |
| **L3** | Product Catalog & Menu   | Strapi / Database Price Lists            | Cache TTL (≤ 60s)                    |
| **L4** | Visual Tokens & Themes   | Control Plane `publicConfig`             | Monotonic epoch update (≤ 60s)       |
| **L5** | Delivery Zones & Fees    | Control Plane `publicConfig`             | Clamped by module guardrails (≤ 60s) |
| **L6** | Behavioral Toggles       | Control Plane `runtime` flags            | Hot reload without container restart |
| **L7** | Operational Pauses       | Control Plane `runtime` (`holidayPause`) | Hot reload without container restart |
| **L8** | Structural Feature Flags | Control Plane `install` flags            | Triggers Coolify container redeploy  |

## L9: Non-Negotiable Invariants (Hard-Coded & Versioned)

> **L9 Rule**: Under no circumstances may L9 invariants be overridden by CMS content or Control Plane envelopes. Changing an L9 rule requires code changes, architectural review, legal sign-off, and automated gate verification in CI.

1. **L9 Privacy Invariant**: Zero third-party cookies, tracking scripts, or terminal storage prior to explicit, prior opt-in consent (ePrivacy Art. 5(3), Gate P1/P2/P6).
2. **L9 Mathematical Invariant**: Integer money arithmetic, largest-remainder pro-rata allocation, EU VAT Directive Art. 79 compliance (Gate P7, Lint S16).
3. **L9 Security Invariant**: Server-authoritative checkout re-pricing, cryptographic envelope verification, and secret slot isolation (Gate P13/P14).
4. **L9 Migration Invariant**: Forward-only database expand/contract migrations, single advisory-locked runner, immutable migration ledger (Gate S8/S11).
