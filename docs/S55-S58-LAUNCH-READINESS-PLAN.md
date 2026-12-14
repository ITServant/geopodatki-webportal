# S55–S58 Launch Readiness Plan (`geopodatki.si`)

**Status:** Planning & Audit Complete (Ready for Second Reviewer Merge before S55 Execution)  
**Scope:** Data Completeness, Transactional Emails (Resend), PDF/GPKG & Auth Fixes, UI/UX Polish, GEO/SEO & Legal/Docs Launch Gate  
**Operator:** ECO-VIVO d.o.o. (_Nismo zavezanci za DDV. Cena je končna._)

---

## 1. Resend Transactional Email Audit & 16-Email Formal Slovenian (_vikanje_) Specification

### 1.1 Current State Audit (Read-Only Findings)

The monorepo currently has **two disconnected email delivery mechanisms**:

1. **Direct Resend HTTP API (`https://api.resend.com/emails` via `RESEND_API_KEY`)** — used inline only for Better Auth magic links and operator invites:
   - `apps/ui/src/lib/auth.ts` (`magicLink` plugin): Sends business account login link (`Prijava v vaš poslovni račun geopodatki.si`). Uses formal _vikanje_. Falls back to `console.info` if `RESEND_API_KEY` is unset.
   - `apps/control-plane/src/lib/passkey-auth.ts` (`magicLink` plugin): Sends admin login link (`Prijava v nadzorno ploščo geopodatki.si`). Uses formal _vikanje_, minimal unstyled HTML.
   - `apps/control-plane/src/app/api/ops/users/route.ts` (`POST /api/ops/users`): Sends admin/portal invite (`Povabilo v nadzorno ploščo geopodatki.si` / `Povabilo v portal geopodatki.si`). **Copy bug:** CTA button uses informal _tikanje_ (`"Odpri račun in se prijavi"` instead of `"Odprite račun in se prijavite"`).

2. **Outbox Queue (`core.job_queue`, queue `'email.send'`) + `nodemailer` SMTP (`packages/mod-ops/src/email/`)**:
   - `enqueueEmailJob` (`packages/mod-ops/src/email/enqueue.ts`) is wired into `apps/ui` and `apps/worker` and processed by `apps/worker/src/index.ts` via `sendTransactionalEmail` (`packages/mod-ops/src/email/smtp-mailer.ts`).
   - **Critical Transport Gap:** `smtp-mailer.ts` only checks `process.env.SMTP_HOST`. When `RESEND_API_KEY` is configured without `SMTP_HOST`, all queued `email.send` jobs silently no-op (`email.send.noop_unconfigured`). `sendTransactionalEmail` must be upgraded to use the Resend HTTP API (`RESEND_API_KEY`) as primary transport with optional SMTP fallback.
   - **Existing Queued Templates (`packages/mod-ops/src/email/templates.ts`, 6 `EmailTemplateKind` variants):**
     - `order_confirmed` — wired in `apps/ui/src/app/api/checkout/webhook/route.ts` (`checkout.session.completed`). Formal _vikanje_, but lacks B2B vs. B2C framing and Minimax invoice PDF link/attachment.
     - `order_sepa_instructions` — wired in `apps/ui/src/app/api/checkout/route.ts`, `apps/ui/src/app/api/checkout/b2b/route.ts`, and `apps/worker/src/sepa-proforma-lifecycle.ts` (Day-3 reminder). Formal _vikanje_, includes raw EPC QR payload text (no rendered UPN QR image).
     - `order_sepa_paid` — wired in `apps/worker/src/revolut-sepa-reconciler.ts`. Formal _vikanje_.
     - `subscription_dunning` — wired in `apps/ui/src/app/api/checkout/webhook/route.ts` (stage 1) and `apps/worker/src/billing-dunning.ts` (stages 2–3). Formal _vikanje_.
     - `contact_received` — wired in `apps/ui/src/app/api/contact/route.ts` (`isAdminAlert: false | true`). Formal _vikanje_ for user receipt; shared across `/kontakt`, `/predlogi`, and `/partnerji` without dedicated route-specific copy.
     - `account_deleted_gdpr` — wired in `apps/ui/src/app/api/account/delete/route.ts`. Formal _vikanje_.

### 1.2 Better Auth Fix for `https://admin.geopodatki.si/api/auth/magic-link/verify`

Inspection of `apps/control-plane/src/lib/passkey-auth.ts`, `apps/control-plane/src/app/api/ops/users/route.ts`, and `apps/control-plane/src/lib/operator-auth.ts` identified the exact causes of magic-link verification failures on `admin.geopodatki.si`:

1. **`baseURL` precedence (`passkey-auth.ts`):** `getControlPlaneAuth()` resolves `process.env.BETTER_AUTH_URL ?? process.env.CONTROL_PLANE_URL`. If `BETTER_AUTH_URL` is inherited/set to `https://geopodatki.si` or `http://localhost:3003`, `baseURL`, `rpID`, and `origin` mismatch `https://admin.geopodatki.si`. **Fix:** Prioritize `process.env.CONTROL_PLANE_URL ?? process.env.ADMIN_BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL` and default to `https://admin.geopodatki.si` in production.
2. **`trustedOrigins`:** Expand `trustedOrigins` in `passkey-auth.ts` to include `baseURL`, `"https://admin.geopodatki.si"`, and `parseEnvOriginList(process.env.CONTROL_PLANE_TRUSTED_ORIGINS)` (keeping `http://localhost:3003` only in non-production).
3. **Cookie isolation (`advanced`):** `passkey-auth.ts` currently only sets `{ useSecureCookies: isProd }` with no `cookiePrefix` and no explicit `defaultCookieAttributes`. Sharing the default Better Auth cookie name with `apps/ui` on the same root domain risks cookie collisions. **Fix:** Configure host-only cookies with `cookiePrefix: "gp-admin"` and `defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: isProd, path: "/" }` (no `domain` attribute), matching `apps/ui`'s `getHostOnlyCookieConfig`.
4. **Role check & verify flow (`operator-auth.ts` & `ops/users/route.ts`):** `authorizeControlPlaneOperator` enforces `role === "admin"` on the `"user"` table. Ensure `POST /api/ops/users` generates magic-link tokens via `cpAuth.api.signInMagicLink` with `callbackURL: "/"` on `https://admin.geopodatki.si` and updates `"user".role` before verification.

### 1.3 Target 16-Email Formal Slovenian (_vikanje_) Specification

All 16 templates will live in `packages/mod-ops/src/email/templates.ts` (or a unified `@itservant/mod-ops` Resend mailer), use a shared responsive HTML shell (`lang="sl"`), strict formal _vikanje_ (_Spoštovani_, _Vaš_, _Odprite_, _Preverite_), and include `Nismo zavezanci za DDV. Cena je končna.` on all commercial/order emails.

| #   | Category      | Template ID                                                   | Trigger / Call Site                                                | Status                                                                                               |
| --- | ------------- | ------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 1   | Auth          | `auth_user_magic_link`                                        | `apps/ui/src/lib/auth.ts` (`magicLink`)                            | Exists inline; unify styling & Resend helper                                                         |
| 2   | Auth          | `auth_admin_magic_link`                                       | `apps/control-plane/src/lib/passkey-auth.ts` (`magicLink`)         | Exists inline; unify styling                                                                         |
| 3   | Auth          | `auth_admin_invite`                                           | `apps/control-plane/src/app/api/ops/users/route.ts`                | Exists inline; **fix _tikanje_** (`Odprite račun in se prijavite`)                                   |
| 4   | Orders (B2C)  | `order_confirmed_b2c`                                         | `checkout/webhook/route.ts` (`checkout.session.completed`)         | Exists (`order_confirmed`); add PDF/DXF/GPKG direct links                                            |
| 5   | Orders (B2B)  | `order_confirmed_b2b`                                         | `checkout/b2b/route.ts` & `webhook/route.ts`                       | **Missing** — company details, tax ID, package links                                                 |
| 6   | Orders (SEPA) | `order_sepa_instructions`                                     | `checkout/route.ts`, `checkout/b2b/route.ts`                       | Exists; add formatted UPN/EPC QR summary & 15-day due date                                           |
| 7   | Orders (SEPA) | `order_sepa_reminder_day3`                                    | `apps/worker/src/sepa-proforma-lifecycle.ts`                       | Reuses `order_sepa_instructions`; split into dedicated reminder copy                                 |
| 8   | Orders (SEPA) | `order_sepa_paid`                                             | `apps/worker/src/revolut-sepa-reconciler.ts`                       | Exists; verify formal _vikanje_ & `/racun` link                                                      |
| 9   | Accounting    | `invoice_minimax_issued`                                      | `apps/worker/src/minimax-outbox-worker.ts`                         | **Missing** — fiscalized invoice PDF link & EOR code                                                 |
| 10  | Orders        | `order_refunded`                                              | `checkout/webhook/route.ts` (`charge.refunded`)                    | **Missing** — refund confirmation & amount                                                           |
| 11  | Subscriptions | `subscription_activated`                                      | `checkout/webhook/route.ts` (`customer.subscription.created`)      | **Missing** — B2B tier welcome, API key & `/racun` guide                                             |
| 12  | Subscriptions | `subscription_dunning`                                        | `webhook/route.ts` (stage 1) & `billing-dunning.ts` (stages 2–3)   | Exists; verify 3-stage Slovenian copy                                                                |
| 13  | Subscriptions | `subscription_canceled`                                       | `apps/ui/src/app/api/account/subscription/cancel/route.ts`         | **Missing** — period-end access notice                                                               |
| 14  | Forms         | `contact_user_receipt` & `contact_admin_alert`                | `apps/ui/src/app/api/contact/route.ts` (`/kontakt`)                | Exists (`contact_received`); keep dedicated user + admin pair                                        |
| 15  | Forms         | `feedback_suggestion_receipt` & `partner_application_receipt` | `/predlogi` & `/partnerji` submissions                             | **Missing** — dedicated receipts (with `subject_key` for `/predlogi`) + admin alert                  |
| 16  | Ops / GDPR    | `account_deleted_gdpr` + `admin_ops_alert`                    | `account/delete/route.ts` & `minimax-outbox-worker.ts` / `webhook` | `account_deleted_gdpr` exists; **add `admin_ops_alert`** (new paid order, EOR outage, SEPA mismatch) |

---

## 2. GEO / AI Citation & SEO Strategy (`llms.txt` + Schema.org + Answer-First Content)

### 2.1 Root Cause of Stale `/llms.txt`

- `apps/ui/public/llms.txt` (static file, 16 lines, stale routes `/obcina/{slug}`, `/izracun`, "2-page informative summary PDF") **shadows** `apps/ui/src/app/llms.txt/route.ts` (updated 52-line dynamic/static route handler) because Next.js App Router serves `public/` assets ahead of `app/` route handlers.
- `apps/ui/src/app/llms-full.txt/route.ts` has no conflicting file in `apps/ui/public/`, which is why `/llms-full.txt` served the updated text.
- **Fix (S58):** Delete `apps/ui/public/llms.txt` and keep `apps/ui/src/app/llms.txt/route.ts` as the single source of truth, expanded with the 4 S55 data perks (MOPE `EIz`, DRSI/DARS `ZCes-2`, EU JRC `PVGIS v5.3`, ARSO `L_den`/`L_night`).

### 2.2 AI Search Citation & Deep-Link Routing

To ensure AI search engines and conversational search assistants cite `geopodatki.si` as Slovenia's authoritative spatial aggregator and route users directly to canonical entity pages:

1. **Canonical URL Templates in `llms.txt` & `llms-full.txt`:**
   - Parcel summary: `https://geopodatki.si/povzetek/{ko}/{st}`
   - Building profile: `https://geopodatki.si/stavba/{ko}/{stavba}`
   - Apartment / unit profile: `https://geopodatki.si/stanovanje/{ko}/{stavba}/{del}`
   - Municipality hub (all 212): `https://geopodatki.si/obcine/{slug}`
2. **Schema.org JSON-LD Enrichment:**
   - `Dataset` + `Place` / `Residence` / `Landform` structured data on `/povzetek/{ko}/{st}`, `/stavba/{ko}/{stavba}`, and `/stanovanje/{ko}/{stavba}/{del}` with explicit `license` (`CC BY 4.0` for public GURS/MNVP/ARSO/DRSV/ZVKD/MOPE layers) and `temporalCoverage` / `dateModified`.
   - `FAQPage` and `HowTo` JSON-LD on `/vodnik/*` and `/slovar` for high-intent Slovenian queries (_gradbeno dovoljenje pred 2006_, _GZ-1C 146.a člen_, _energetska izkaznica_, _varovalni pas ceste_, _sončno obsevanje PVGIS_, _hrupna obremenitev_).
3. **Answer-First Content Structure:**
   - Every `/povzetek`, `/stavba`, `/stanovanje`, and `/obcine/{slug}` page leads with a crisp, deterministic summary block (archetype, area, NRP, key regimes, and data freshness date) in plain Slovenian prose before interactive tables/maps, enabling clean extraction by LLM answer engines.

---

## 3. Light Footer Restructuring Plan (`MarcomFooter.tsx`)

`apps/ui/src/components/elementary/MarcomFooter.tsx` currently renders a 4-column grid (`Operater`, `Javni registri in podatki`, `Orodja in cenik`, `Vodniki in dokumentacija`). Column 2 (`REGISTRY_LINKS`) currently lists 7 items and would bloat with S55's new registries (MOPE `EIz`, DRSI/DARS `ZCes-2`, EU JRC `PVGIS`, ARSO Hrup).

**Restructuring Plan (S57):**
Keep the balanced 4-column layout and group all public registries into **6 clean institution links** in `REGISTRY_LINKS` pointing to `/pravno/viri-in-licence` anchors:

1. `GURS (KN, RPE, ETN, REN, ZKGJI)`
2. `MNVP (PIS, NRP, OPN / OPPN)`
3. `DRSV & ARSO (vode, narava, hrup)`
4. `MK / ZVKD (kulturna dediščina eVRD)`
5. `MKGP & ZGS (GERK, boniteta, gozdovi)`
6. `MOPE, DRSI / DARS & EU JRC (EIz, ceste, PVGIS)`

Also trim redundant inline links in Column 1/4 where already present in the bottom legal bar so footer height stays compact on desktop and mobile (`375px`/`390px`).

---

## 4. 4-Sprint Execution Roadmap (S55–S58)

> **Pre-S55 Gate — Second Reviewer Report Placeholder:**  
> `[PLACEHOLDER: Fold in second reviewer's audit findings, prioritized defect list, and any additional parcel/UI edge cases here before starting S55 implementation.]`

### Sprint S55 — 4 Final Data Perks, Entitlement Ladder & Cold Lookup Performance

- **Data Perks (Ingestion + PostGIS + Parcel Pipeline):**
  1. **MOPE `EIz` (Energetske izkaznice):** Monthly bulk register ingestion into PostGIS, matched to `STAVBE` / `DELI_STAVB` (`eid_stavba`, `eid_del_stavbe`), surfaced on `/povzetek`, `/stavba`, `/stanovanje`, and PDFs.
  2. **DRSI / DARS `ZCes-2` Road Protection Corridors & `mnenjedajalci`:** Ingest state road & motorway protection corridors (`varovalni pas`), compute parcel intersection/distance, and auto-list DRSI / DARS as _mnenjedajalec_ in Kartica 4 / Karta 4.
  3. **EU JRC `PVGIS v5.3` Cached Horizon Solar API:** Server-side cached client (`10+` year horizon/irradiation lookup by D96/WGS84 centroid), persisted in DB cache with graceful timeout fallback.
  4. **ARSO `L_den` / `L_night` Strategic Noise Maps:** Ingest ARSO strategic noise contours with **explicit coverage boundaries** (clearly labeling agglomerations/major corridors vs. unmapped rural areas so missing data is never misreported as `0 dB`).
- **Single-Source Package Entitlement & Teaser Ladder:**
  - Define one canonical pricing/entitlement config (`0 €` / `9,90 €` / `14,90 €` / `19,90 €` / `39,00 €` / `B2B`) shared across checkout, PDF/DXF/GPKG generators, `/cenik`, `/analiza`, and parcel sidebar teasers.
- **Parallel Cold Parcel Lookup:**
  - Refactor `/api/parcels/lookup` and parcel summary loaders to run independent PostGIS/registry queries in parallel (`Promise.all`) to cut cold-start latency.
- **Acceptance Criteria:** All 4 new datasets queryable in PostGIS with source/freshness metadata; single-source entitlement config passes unit tests; cold lookup latency reduced and verified; `pnpm typecheck && pnpm test` passes.

### Sprint S56 — Paid & Free PDF Fixes, GPKG, Composite Index, Control Plane Auth & 16 Emails

- **Paid PDF v4 Fixes:**
  - Fix blank `Karta 1–4` map renders on pages 4–7.
  - Fix missing page numbers on pages 3 and 5.
  - Fix `HIŠA` diacritic encoding/rendering.
  - Fix NRP area-vs-code bug (displaying code instead of m² or vice versa).
  - Eliminate all raw English/DB strings in paid PDF output.
  - Align legalization wording & dates: `150. čl. GZ-1` vs. `146.a čl. GZ-1C`.
- **Free 1-Page PDF Fixes:**
  - Fix `#2` building mapping, duplicate NRP rows, `=699,686,700` formatting/formula artifact, and regime list alignment.
- **GeoPackage (`.gpkg`) Export:**
  - Fix `utilities` distance calculation/attributes and add `ZCes-2` road protection corridor layer.
- **Composite Index & Building Link Alignment:**
  - Align composite index calculation/display between `/povzetek` and `/analiza`.
  - Fix `Odprite profil stavbe` link to canonical `/stavba/{ko}/{stStavbe}`.
- **Control Plane Magic-Link Fix (`apps/control-plane`):**
  - Fix `passkey-auth.ts` (`CONTROL_PLANE_URL` precedence, `trustedOrigins`, `cookiePrefix: "gp-admin"`, host-only secure cookies) and `ops/users/route.ts` so `https://admin.geopodatki.si/api/auth/magic-link/verify` authenticates admins reliably.
- **16 Resend Transactional Emails (`packages/mod-ops/src/email/` + `apps/ui` + `apps/worker` + `apps/control-plane`):**
  - Add Resend HTTP API transport to `smtp-mailer.ts` (`RESEND_API_KEY` primary, SMTP fallback).
  - Implement all 16 formal Slovenian (_vikanje_) templates, fix `Odpri` -> `Odprite` in `ops/users/route.ts`, and wire missing triggers (`charge.refunded`, `minimax-outbox-worker`, `subscription_activated`, `subscription_canceled`, `/predlogi`, `/partnerji`, `admin_ops_alert`).
- **Acceptance Criteria:** Paid PDF v4 and Free PDF pass visual/content checks; `.gpkg` opens in QGIS with `utilities` distances + `ZCes-2`; `admin.geopodatki.si` magic-link login succeeds; all 16 email templates pass unit tests in formal _vikanje_.

### Sprint S57 — Map UX, Sidebar Polish, Upgrade Ladder, Footer, Mobile & Lighthouse

- **Map & Layer Legend (`apps/ui`):**
  - Fix `110–125 %` browser zoom top-overlay stacking using `flex-col` responsive layout.
  - Make `Legenda slojev` reactive: include `GeoZS` + `ARSO` legends, strip raw `(2500)`/`(2100)`/`(010)` codes, add `Dodatni sloji` active counter + chevron, and rename/format `02 Raba in vodi`.
- **Parcel Sidebar Polish:**
  - 1-line header, consistent 4-vs-5 utilities display, fix `posejena` typo, format `Boniteta: 64 / 100`, add `whitespace-nowrap` on coordinates, fix `SSse` label, use shared Slovenian pluralizer (_parcela/parceli/parcele/parcel_, _stavba/stavbi/stavbe/stavb_), and enforce paid-first CTA hierarchy.
- **Commercial Pages & Footer:**
  - Refresh `/cenik` and `/analiza` upgrade-ladder cards from S55's single-source config.
  - Apply `MarcomFooter.tsx` 6-institution grouping and trim.
  - Clean up `/iskalnik` (verify sample cadastral query) and `/izracun-donosnosti`.
- **Cross-Device & Quality Audit:**
  - Verify Mobile (`375px` and `390px`), Light/Dark theme contrast, and run Lighthouse audit on `/`, `/povzetek/{ko}/{st}`, `/cenik`, and `/obcine/{slug}`.
- **Acceptance Criteria:** Zero horizontal overflow at `375px`/`390px` and `110–125 %` zoom; reactive legend matches active layers; Lighthouse Performance/Accessibility/SEO targets met.

### Sprint S58 — GEO/Legal/Docs Final Pass & Launch Sync

- **`llms.txt` & GEO/SEO Final Pass:**
  - Delete `apps/ui/public/llms.txt` so `apps/ui/src/app/llms.txt/route.ts` is served; update `llms.txt` and `llms-full.txt` with S55 data perks and Schema.org/Answer-First verification.
- **Guides, Glossary & Legal Pages:**
  - Update `/vodnik` (all guides including `EIz`, noise, solar, and roads) and `/slovar`.
  - Fix `/pravno/viri-in-licence` to parse Markdown links properly, remove dead EU ODR link, fix `/racun` and `so-blagovno` copy.
  - Clean up `/predlogi` and unify `GZ-1C (146.a člen)` status across all copy.
  - Audit all public pages to guarantee **zero raw DB/code tokens** in public prose.
- **Documentation & Manual Ops Checklist:**
  - Sync `README.md`, `RFC-011`, and `SPRINT_TRACKER.md`.
  - **Manual Ops Note (Non-Code):** Manually verify/toggle **Satispay, Bancontact, MB WAY, and EPS** in the live Stripe Dashboard before opening public traffic.
- **Acceptance Criteria:** `/llms.txt` returns updated route handler content; zero dead links or raw tokens on `/pravno/*`, `/vodnik/*`, `/slovar`, `/predlogi`; `pnpm lint && pnpm typecheck && pnpm test && pnpm build` clean.
