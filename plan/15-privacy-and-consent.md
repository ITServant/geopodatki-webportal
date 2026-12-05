# 15 — Privacy, Consent & Telemetry (L9 Invariant)

> **STATUS: ACTIVE L9 INVARIANT**  
> User tracking (analytics, pixels, conversions) is a legal liability and security vector. European Data Protection Authorities universally prohibit silent loading of tracking elements.

## 1. The L9 Strict Opt-In Invariant (Default Deny)

No marketing, profiling, or third-party tracking script (Meta Pixel, Google Ads, TikTok) shall execute in the browser or dispatch server-side events until the user has provided explicit, cryptographically traceable, and prior consent.

- Continued browsing (scrolling) is **not** consent.
- Dismissing a banner is **not** consent.
- Essential cookies (session, CSRF, locale) are permitted under strictly necessary exemptions.

## 2. Dual-Track Analytics Architecture

| Track                     | Tool              | Delivery Mode                                           | Legal Basis                          |
| :------------------------ | :---------------- | :------------------------------------------------------ | :----------------------------------- |
| **Operational Analytics** | Umami             | Cookieless / Storage-Free (`localStorage.length === 0`) | ePrivacy exempt audience measurement |
| **Marketing Telemetry**   | Meta CAPI / Pixel | Strict Prior Opt-In (`marketing: true`)                 | GDPR Art. 6(1)(a) explicit consent   |

## 3. Dual-Layer Verification Gates

1. **Browser Layer (Gate P1, P2, P5)**:
   - Playwright mutation spy installed before page scripts (`addInitScript`).
   - Asserts zero writes to `document.cookie`, `localStorage`, `sessionStorage`, `indexedDB` before consent.
   - Network routing blocks any third-party egress to ad networks.
2. **Server Layer (Gate P6)**:
   - Server Actions and background workers dispatch events through `TelemetrySink`.
   - Gate P6 tests assert that CAPI egress short-circuits to 0 events when consent is absent, unsigned, withdrawn, or has `marketing: false`.
