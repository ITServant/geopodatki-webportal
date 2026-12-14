# S55–S58 Launch Readiness Plan (`geopodatki.si`)

**Status:** `S55`–`S58b` Complete (Ready for `S58c` Cleanup & Live Flip; Satispay, Bancontact, MB WAY, and EPS require manual Stripe Dashboard toggle before public traffic)  
**Scope:** Data Completeness, Zero-ETL Derived Metrics, Pricing & Entitlements, Transactional Emails (Resend), PDF/GPKG & Auth Hardening, UI/UX Polish, GEO/SEO & Pre-Launch Gate  
**Operator:** ECO-VIVO d.o.o. (_Nismo zavezanci za DDV. Cena je končna._)

---

## 1. Resend Transactional Email Audit & 19-Template Formal Slovenian (_vikanje_) Specification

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
     - `order_confirmed` — wired in `apps/ui/src/app/api/checkout/webhook/route.ts` (`checkout.session.completed`). Formal _vikanje_, but lacks B2B vs. B2C framing and Minimax invoice link.
     - `order_sepa_instructions` — wired in `apps/ui/src/app/api/checkout/route.ts`, `apps/ui/src/app/api/checkout/b2b/route.ts`, and `apps/worker/src/sepa-proforma-lifecycle.ts` (Day-3 reminder). Formal _vikanje_, includes raw EPC QR payload text.
     - `order_sepa_paid` — wired in `apps/worker/src/revolut-sepa-reconciler.ts`. Formal _vikanje_.
     - `subscription_dunning` — wired in `apps/ui/src/app/api/checkout/webhook/route.ts` (stage 1) and `apps/worker/src/billing-dunning.ts` (stages 2–3). Formal _vikanje_.
     - `contact_received` — wired in `apps/ui/src/app/api/contact/route.ts` (`isAdminAlert: false | true`). Formal _vikanje_ for user receipt; shared across `/kontakt`, `/predlogi`, and `/partnerji` without dedicated route-specific copy.
     - `account_deleted_gdpr` — wired in `apps/ui/src/app/api/account/delete/route.ts`. Formal _vikanje_.

### 1.2 Better Auth Fix & Cookie Isolation (`https://admin.geopodatki.si/api/auth/magic-link/verify`)

Inspection of `apps/control-plane/src/lib/passkey-auth.ts`, `apps/control-plane/src/app/api/ops/users/route.ts`, and `apps/control-plane/src/lib/operator-auth.ts` identified the exact causes of magic-link verification failures on `admin.geopodatki.si`:

1. **`baseURL` precedence & boot-time fatal assertion (`passkey-auth.ts`):** `getControlPlaneAuth()` currently resolves `process.env.BETTER_AUTH_URL ?? process.env.CONTROL_PLANE_URL`. If `BETTER_AUTH_URL` is inherited/set to `https://geopodatki.si` or `http://localhost:3003`, `baseURL`, `rpID`, and `origin` mismatch `https://admin.geopodatki.si`. **Fix:** Prioritize `process.env.CONTROL_PLANE_URL ?? process.env.ADMIN_BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL` (default `https://admin.geopodatki.si` in production) and add a **boot-time fatal assertion** in production if `CONTROL_PLANE_URL` does not start with `https://admin.geopodatki.si` or if `http://localhost:3003` is present in `trustedOrigins`.
2. **`trustedOrigins`:** In production, restrict `trustedOrigins` to `[baseURL, "https://admin.geopodatki.si", ...parseEnvOriginList(process.env.CONTROL_PLANE_TRUSTED_ORIGINS)]`; allow `http://localhost:3003` strictly in non-production.
3. **Strict host-only cookie isolation (`advanced`):** `passkey-auth.ts` currently sets only `{ useSecureCookies: isProd }` with no `cookiePrefix` and no explicit `defaultCookieAttributes`. **Fix:** Configure host-only cookies with `cookiePrefix: "gp-admin"` and `defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: isProd, path: "/" }` (no `domain` attribute), matching `apps/ui`'s `getHostOnlyCookieConfig`. Add a **Playwright assertion** verifying neither `apps/ui` nor `apps/control-plane` sets `Domain=.geopodatki.si`.
4. **Role promotion on verification (`ops/users/route.ts` & `operator-auth.ts`):** Store `pending_role` on the invite/verification record and promote `"user".role` upon successful magic-link verification, ensuring `authorizeControlPlaneOperator` (`role === "admin"`) succeeds cleanly on redirect to `/`.

### 1.3 Target 19-Template Formal Slovenian (_vikanje_) Specification

All 19 distinct templates will live in `packages/mod-ops/src/email/templates.ts` (backed by a unified `@itservant/mod-ops` Resend mailer), use a shared responsive HTML shell (`lang="sl"`), strict formal _vikanje_ (_Spoštovani_, _Vaš_, _Odprite_, _Preverite_), and include `Nismo zavezanci za DDV. Cena je končna.` on all commercial/order emails.

| #   | Category             | Template ID                   | Trigger / Call Site                                                   | Status                                                                                  |
| --- | -------------------- | ----------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Auth                 | `auth_user_magic_link`        | `apps/ui/src/lib/auth.ts` (`magicLink`)                               | Exists inline; unify styling & Resend helper                                            |
| 2   | Auth                 | `auth_admin_magic_link`       | `apps/control-plane/src/lib/passkey-auth.ts` (`magicLink`)            | Exists inline; unify styling                                                            |
| 3   | Auth                 | `auth_admin_invite`           | `apps/control-plane/src/app/api/ops/users/route.ts`                   | Exists inline; **fix _tikanje_** (`Odprite račun in se prijavite`)                      |
| 4   | Orders (B2C)         | `order_confirmed_b2c`         | `checkout/webhook/route.ts` (`checkout.session.completed`)            | Exists (`order_confirmed`); add PDF/DXF/GPKG direct links                               |
| 5   | Orders (B2B)         | `order_confirmed_b2b`         | `checkout/b2b/route.ts` & `webhook/route.ts`                          | **Missing** — company details, tax ID, package links                                    |
| 6   | Orders (SEPA)        | `order_sepa_instructions`     | `checkout/route.ts`, `checkout/b2b/route.ts`                          | Exists; formatted UPN/EPC QR summary & 15-day due date (`Europe/Ljubljana`)             |
| 7   | Orders (SEPA)        | `order_sepa_reminder_day3`    | `apps/worker/src/sepa-proforma-lifecycle.ts`                          | Reuses `order_sepa_instructions`; split into dedicated reminder copy                    |
| 8   | Orders (SEPA)        | `order_sepa_paid`             | `apps/worker/src/revolut-sepa-reconciler.ts`                          | Exists; verify formal _vikanje_ & `/racun` link                                         |
| 9   | Accounting           | `invoice_minimax_issued`      | `apps/worker/src/minimax-outbox-worker.ts`                            | **Missing** — signed expiring link (`/racun/{order}?t=...`) & EOR code                  |
| 10  | Orders               | `order_refunded`              | `checkout/webhook/route.ts` (`charge.refunded`)                       | **Missing** — refund confirmation & amount                                              |
| 11  | Subscriptions        | `subscription_activated`      | `checkout/webhook/route.ts` (`customer.subscription.created`)         | **Missing** — B2B tier welcome, monthly credit quota & `/racun` guide                   |
| 12  | Subscriptions        | `subscription_dunning`        | `webhook/route.ts` (stage 1) & `billing-dunning.ts` (stages 2–3)      | Exists; verify 3-stage Slovenian copy (`Europe/Ljubljana`)                              |
| 13  | Subscriptions        | `subscription_canceled`       | `apps/ui/src/app/api/account/subscription/cancel/route.ts`            | **Missing** — period-end access notice                                                  |
| 14  | Forms (`/kontakt`)   | `contact_user_receipt`        | `apps/ui/src/app/api/contact/route.ts` (`isAdminAlert: false`)        | Exists (`contact_received`); dedicated `/kontakt` user receipt                          |
| 15  | Forms (`/kontakt`)   | `contact_admin_alert`         | `apps/ui/src/app/api/contact/route.ts` (`isAdminAlert: true`)         | Exists (`contact_received`); dedicated `/kontakt` admin alert                           |
| 16  | Forms (`/predlogi`)  | `feedback_suggestion_receipt` | `/predlogi` submission handler                                        | **Missing** — dedicated receipt with `subject_key`                                      |
| 17  | Forms (`/partnerji`) | `partner_application_receipt` | `/partnerji` submission handler                                       | **Missing** — dedicated partner onboarding receipt + admin notification                 |
| 18  | GDPR                 | `account_deleted_gdpr`        | `apps/ui/src/app/api/account/delete/route.ts`                         | Exists; verify formal _vikanje_                                                         |
| 19  | Ops Alerts           | `admin_ops_alert`             | `webhook/route.ts`, `minimax-outbox-worker.ts`, artifact SLA watchdog | **Missing** — new paid order, EOR outage, SEPA mismatch, paid-without-artifact > 10 min |

### 1.4 Resend + `core.job_queue` Production Hardening

- **Idempotency & Error Classification:** Pass `Idempotency-Key: {job_id}` header on every Resend API call. Classify HTTP responses:
  - `4xx` (excluding `429`): mark job dead immediately and insert recipient into an email suppression table (`ops.email_suppressions`).
  - `429`: respect `Retry-After` header for next `run_at` schedule.
  - `5xx` / network error: exponential backoff up to `max_attempts`.
- **Bounce/Complaint Webhooks & Rate Limiting:** Wire Resend bounce and spam-complaint webhooks into `ops.email_suppressions` (skipping suppressed addresses before send), and enforce a worker token-bucket rate limiter on the `email.send` queue.
- **Sender Domain & Auth:** Send all transactional mail from `mail.geopodatki.si` subdomain with SPF, DKIM alignment, and `v=DMARC1; p=none` published in DNS.
- **Signed Invoice Links & Timezone Consistency:** Deliver fiscalized Minimax invoices via signed expiring link (`/racun/{order}?t=...`) instead of base64 attachments. Compute all SEPA 15-day due dates and dunning stages in `Europe/Ljubljana` (stored as `timestamptz`).
- **Operational Guardrails:** Track an `orders paid with no artifact > 10 min` counter (target `0`; triggers `admin_ops_alert` + fallback customer email) and expose an admin manual SEPA match view in `apps/control-plane`.

---

## 2. Pricing & Package Architecture (`0 € / 9,90 € / 14,90 € / 19,90 € / 39,00 € / B2B 49–189 €`)

All existing price points remain unchanged; packaging, hierarchy, and server-side enforcement are unified into a single source of truth:

- **Apartment 2-Tier Ladder (`STANOVANJE`):**
  - Keep `14,90 €` (`pdf_report`: unit KPIs, `PROSTORI` room breakdown, renovation timeline, `ZVEtL`, `EIz`, seismic era, ARSO noise, `ETN` comps).
  - Enable `19,90 €` (`pdf_report_investor`: adds gross rental yield `ETN_rent * 12 / ETN_sale`, payback years, `€/m²` percentile in `k.o.`, `IQR/median` dispersion, and 3-comparable table) using the existing `19,90 €` Stripe/Minimax price ID.
- **Consumer vs. CAD Hierarchy:**
  - Lead `/cenik` and `/analiza` consumer rows with `14,90 €` and `19,90 €`.
  - Place `9,90 €` CAD (`DXF + GPKG`) in a _"Za projektante in geodete"_ sub-row (hidden for `STANOVANJE`).
- **B2B Credit Balance:**
  - `Pro 49 €/mes` = `7` monthly credits (`7,00 €`/report, monthly reset, no rollover).
  - `Pro+ 99 €/mes` = `25` monthly credits.
  - `Studio 189 €/mes` = `70` monthly credits.
  - `-20 %` discount on annual plans.
- **Server-Side Enforcement:**
  - Enforce `SKU_ARCHETYPE_MATRIX` and `assertEntitlement(principal, artifact, subject)` on both order creation (`POST /api/checkout*`) and all artifact download endpoints, backed by a **75-case `sku × archetype × artifact` CI matrix test**.
- **Re-Download Policy:**
  - Document explicitly in `/pravno/splosni-pogoji` that re-downloads for the same `subject_key + report_schema_version` are free forever.

---

## 3. GEO / AI Citation & SEO Strategy (`llms.txt` + Schema.org + Answer-First Content)

### 3.1 Root Cause of Stale `/llms.txt` & `public/` Shadow Audit

- `apps/ui/public/llms.txt` (static file, 16 lines, stale routes) **shadows** `apps/ui/src/app/llms.txt/route.ts` (updated 52-line route handler) because Next.js App Router serves `public/` assets ahead of `app/` route handlers.
- `apps/ui/src/app/llms-full.txt/route.ts` has no conflicting file in `apps/ui/public/`, which is why `/llms-full.txt` served the updated text.
- **Fix (S58):** Delete `apps/ui/public/llms.txt` and audit all static files in `apps/ui/public/` (`llms.txt`, `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, `favicon.ico`, `og-image.png`) so zero static files shadow dynamic route handlers. Update `llms.txt` and `llms-full.txt` with S55's 4 new data perks.

### 3.2 AI Search Citation & Deep-Link Routing

To ensure AI search engines and conversational search assistants cite `geopodatki.si` as Slovenia's authoritative spatial aggregator and route users directly to canonical entity pages:

1. **Canonical URL Templates in `llms.txt` & `llms-full.txt`:**
   - Parcel summary: `https://geopodatki.si/povzetek/{ko}/{st}`
   - Building profile: `https://geopodatki.si/stavba/{ko}/{stavba}`
   - Apartment / unit profile: `https://geopodatki.si/stanovanje/{ko}/{stavba}/{del}`
   - Municipality hub (all 212): `https://geopodatki.si/obcine/{slug}`
2. **Schema.org JSON-LD Enrichment:**
   - `Dataset` + `Place` / `Residence` / `Landform` structured data on `/povzetek/{ko}/{st}`, `/stavba/{ko}/{stavba}`, and `/stanovanje/{ko}/{stavba}/{del}` with explicit `license` (`CC BY 4.0` for public GURS/MNVP/ARSO/DRSV/ZVKD/MOPE/DRSI/JRC layers) and `temporalCoverage` / `dateModified`.
   - `FAQPage` and `HowTo` JSON-LD on `/vodnik/*` and `/slovar` for high-intent Slovenian queries (_gradbeno dovoljenje pred 2006_, _GZ-1C 146.a člen_, _energetska izkaznica_, _varovalni pas ceste_, _sončno obsevanje PVGIS_, _hrupna obremenitev_).
3. **Answer-First Content Structure:**
   - Every `/povzetek`, `/stavba`, `/stanovanje`, and `/obcine/{slug}` page leads with a crisp, deterministic summary block (archetype, area, NRP, key regimes, and data freshness date) in plain Slovenian prose before interactive tables/maps, enabling clean extraction by LLM answer engines.

---

## 4. Light Footer Restructuring Plan (`MarcomFooter.tsx`)

`apps/ui/src/components/elementary/MarcomFooter.tsx` currently renders a 4-column grid (`Operater`, `Javni registri in podatki`, `Orodja in cenik`, `Vodniki in dokumentacija`). Column 2 (`REGISTRY_LINKS`) currently lists 7 items and would bloat with S55's new registries.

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

## 5. 4-Sprint Execution Roadmap (S55–S58)

> **Pre-S55 Gate — Second Reviewer Report Placeholder:**  
> `[PLACEHOLDER: Fold in second reviewer's audit findings, prioritized defect list, and any additional parcel/UI edge cases here before starting S55 implementation.]`

### Sprint S55 — Single-Query Lookup, 4 Final Data Perks, Zero-ETL Derived Metrics & Entitlements

- **Single-Roundtrip PostGIS JSONB Bundle (`cadastre.fn_subject_bundle`):**
  - Replace 8-way `Promise.all` lookup with a 2-phase resolution: Phase 1 resolves subject + parent from route type; Phase 2 executes a single PostGIS JSONB query (`cadastre.fn_subject_bundle`) returning parcel, buildings, units, utilities, regimes, comparables, terrain, and dataset freshness—preventing connection pool amplification and partial WFS failures.
  - Add negative caching (`subject_lookup_miss` with `1 h` TTL) and `pg_try_advisory_xact_lock` single-flight deduplication per `subject_key`.
- **4 Final Data Perks:**
  1. **MOPE `EIz` (Energetske izkaznice):** Monthly bulk register ingestion into PostGIS, matched to `STAVBE` / `DELI_STAVB` (`eid_stavba`, `eid_del_stavbe`), surfaced on `/povzetek`, `/stavba`, `/stanovanje`, and PDFs.
  2. **DRSI / DARS `ZCes-2` Road Protection Corridors & `mnenjedajalci`:** Ingest state road & motorway protection corridors (`40/25/15/10 m`), compute parcel intersection/distance, and automatically trigger DRSI / DARS as _mnenjedajalec_ in Kartica 4 / Karta 4.
  3. **EU JRC `PVGIS v5.3` Cached Terrain-Horizon Solar Yield:** Server-side cached client (`10+` year horizon/irradiation lookup by D96/WGS84 centroid), persisted in DB cache with graceful timeout fallback.
  4. **ARSO `L_den` / `L_night` Strategic Noise Maps:** Ingest ARSO strategic noise contours with explicit _"izven kartiranega območja"_ boundary labeling so unmapped rural areas are never misreported as `0 dB`.
- **Zero-ETL High-Value Derived Metrics (Published Formulas):**
  - `PARCELA`: `fz_headroom_m2`, setback-eroded buildable envelope, `street_frontage_m`, corner-parcel flag (`>= 2` road segments), `Amin` shortfall + touching consolidation candidate, steep-area share (`>15°` / `>25°` from DMR), statutory pre-emption count + earliest deadline, and utility accessibility classes (`crosses 0 m` / `adjacent <=5 m` / `near <=50 m` / `far`).
  - `HISA`: Mutually exclusive permit regime (`150. čl. GZ-1` `<31. 12. 1967` / single-family `<1. 1. 2003` vs. `146.a čl. GZ-1C` `<1. 1. 2005`, frozen with written legal sign-off in S55), horizontal extension potential (`m²`), annual heating cost estimate (`EIz × A × energent`), solar self-sufficiency `%` (`PVGIS / EIz demand`), energy class vs. construction-decade benchmark, and WHO `55/45 dB` noise class.
  - `STANOVANJE`: Gross rental yield (`ETN_rent * 12 / ETN_sale`), payback years, `€/m²` percentile in `k.o.`, `IQR/median` dispersion, net/usable ratio & ancillary share (`PROSTORI`), `floor >= 4` without elevator flag, seismic construction era, `ZVEtL` 4-condition risk + `shared_boundary_m`, and reserve-fund pressure band.
  - `KMETIJSKO` / `POSLOVNO`: `ZKZ + ZG` pre-emption stack, `GERK` active-use share, slope `>15°` mechanization limit, `bonitetni index`, `FI` headroom, and `ZCes-2` road class.
  - **Cross-archetype:** `data_completeness_pct`, `disclosure_risk`, and an explicit _"Kaj podatki ne pokrivajo"_ section in every report.
- **Single-Source Entitlements & Matrix Test:**
  - Implement canonical pricing/entitlement config (`0 €` / `9,90 €` / `14,90 €` / `19,90 €` / `39,00 €` / `B2B`), `SKU_ARCHETYPE_MATRIX`, `assertEntitlement(principal, artifact, subject)` on `POST /api/checkout*` and download endpoints, and the 75-case `sku × archetype × artifact` CI matrix test.
- **Acceptance Criteria:** `cadastre.fn_subject_bundle` + negative cache + advisory lock active; all 4 new datasets and derived metrics queryable; 75-case entitlement matrix test green; `pnpm typecheck && pnpm test` passes.

### Sprint S56 — PDF v4 Render Guards, Multi-Parcel Stability, Auth & 19-Email Hardening

- **Paid PDF v4 Fixes & Render Guards:**
  - Fix blank `Karta 1–4` map renders on pages 4–7 with hard render guards: `await Promise.all(mapTiles)` with per-tile timeout + non-zero container assertion before draw + post-render raster pixel variance/unique-color guard (fail & retry rather than shipping a blank page).
  - Cap map rasterization at `200 DPI` and stream output; compute scale bars and north arrows per map extent.
  - Fix missing page numbers on pages 3 and 5, `HIŠA` diacritic rendering, NRP area-vs-code bug, raw English/DB strings, and `150. čl. GZ-1` vs. `146.a čl. GZ-1C` dates.
- **Multi-Parcel Stability:**
  - Enforce `ST_Touches` contiguity (`<= 2 km` union diagonal), key cache on `subject_key + data_fingerprint`, and persist permanent `bundle_id` in `geopodatki_app`.
- **Free 1-Page PDF & `.gpkg` Fixes:**
  - Fix `#2` building mapping, duplicate NRP rows, `=699,686,700` artifact, and regimes in Free 1-page PDF.
  - Fix `.gpkg` `utilities` distance calculation/attributes and add `ZCes-2` road protection corridor layer.
- **Composite Index & Building Link Alignment:**
  - Align composite index calculation/display between `/povzetek` and `/analiza`; fix `Odprite profil stavbe` link to `/stavba/{ko}/{stStavbe}`.
- **Control Plane Better Auth Hardening (`apps/control-plane`):**
  - Fix `passkey-auth.ts` (`CONTROL_PLANE_URL` precedence, boot-time fatal assertion for `https://admin.geopodatki.si` and no `localhost:3003` in prod `trustedOrigins`, `cookiePrefix: "gp-admin"`, host-only secure cookies), `pending_role` promotion on verification in `ops/users/route.ts`, and Playwright assertion verifying neither `apps/ui` nor `apps/control-plane` sets `Domain=.geopodatki.si`.
- **19 Resend Templates & `core.job_queue` Reliability:**
  - Upgrade `smtp-mailer.ts` to Resend primary (`Idempotency-Key: {job_id}`, `4xx` dead + `ops.email_suppressions`, `429` `Retry-After`, `5xx` exponential backoff, bounce/complaint webhook -> suppression, worker token-bucket rate limiter, `mail.geopodatki.si` SPF/DKIM/DMARC).
  - Implement all 19 formal _vikanje_ templates, fix `Odpri` -> `Odprite` in `ops/users/route.ts`, use signed expiring Minimax invoice links (`/racun/{order}?t=...`), compute SEPA/dunning dates in `Europe/Ljubljana`, add `orders paid with no artifact > 10 min` counter + `admin_ops_alert` + fallback email, and add admin manual SEPA match view.
- **Acceptance Criteria:** Paid PDF v4 passes pixel-variance & content checks; multi-parcel `bundle_id` persists; `.gpkg` opens cleanly; Playwright host-only cookie & `admin.geopodatki.si` magic-link tests pass; all 19 email templates & retry/suppression rules pass unit tests.

### Sprint S57 — Map UX, Sidebar Polish, Upgrade Ladder, Footer, Mobile & Lighthouse

- **Map & Layer Legend (`apps/ui`):**
  - Fix `110–125 %` browser zoom top-overlay stacking using `flex-col` responsive layout.
  - Make `Legenda slojev` reactive: include `GeoZS` + `ARSO` legends, strip raw `(2500)`/`(2100)`/`(010)` codes, add `Dodatni sloji` active counter + chevron, and rename/format `02 Raba in vodi`.
- **Parcel Sidebar Polish:**
  - 1-line header, consistent 4-vs-5 utilities display, fix `posejena` typo, format `Boniteta: 64 / 100`, add `whitespace-nowrap` on coordinates, fix `SSse` label, use shared Slovenian pluralizer, and enforce paid-first CTA hierarchy.
- **Commercial Pages & Footer:**
  - Refresh `/cenik` and `/analiza` upgrade-ladder cards (`14,90 €` / `19,90 €` consumer lead, `9,90 €` CAD _"Za projektante in geodete"_ sub-row hidden for `STANOVANJE`, B2B `7 / 25 / 70` credit tiers).
  - Apply `MarcomFooter.tsx` 6-institution grouping and trim.
  - Clean up `/iskalnik` (verify sample cadastral query) and `/izracun-donosnosti`.
- **Cross-Device & Quality Audit:**
  - Verify Mobile (`375px` and `390px`), Light/Dark theme contrast, and run Lighthouse audit on `/`, `/povzetek/{ko}/{st}`, `/cenik`, and `/obcine/{slug}`.
- **Acceptance Criteria:** Zero horizontal overflow at `375px`/`390px` and `110–125 %` zoom; reactive legend matches active layers; Lighthouse Performance/Accessibility/SEO targets met.

### Sprint S58 — `public/` Shadow Audit, Legal/Docs Final Pass & `scripts/launch-gate.ts`

- **`public/` Shadow Audit & `llms.txt`:**
  - Audit all static files in `apps/ui/public/` (`llms.txt`, `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, `favicon.ico`, `og-image.png`) and delete `apps/ui/public/llms.txt` (and any other shadowing static file) so dynamic route handlers are served.
  - Update `llms.txt` and `llms-full.txt` with S55 data perks and verify Schema.org JSON-LD + Answer-First prose.
- **Guides, Glossary & Legal Pages:**
  - Update `/vodnik` (all guides including `EIz`, noise, solar, and roads) and `/slovar`.
  - Fix `/pravno/viri-in-licence` to parse Markdown links properly, remove dead EU ODR link, fix `/racun` and `so-blagovno` copy, and document free-forever re-downloads (`subject_key + report_schema_version`) in `/pravno/splosni-pogoji`.
  - Clean up `/predlogi`, unify `GZ-1C (146.a člen)` status, and guarantee zero raw DB/code tokens in public prose.
- **Mandatory Pre-Flip Gate (`scripts/launch-gate.ts`):**
  - Implement `scripts/launch-gate.ts` as the mandatory gate before flipping `PAYMENT_MODE=live` and `MINIMAX_ENABLED=true`:
    1. Asserts live `sk_live_*`, `whsec_*`, and all live `price_*` rows active.
    2. Asserts `CONTROL_PLANE_URL` starts with `https://admin.geopodatki.si` and no `localhost:3003` in prod `trustedOrigins`.
    3. Asserts zero `apps/ui/public/` static files shadow dynamic route handlers.
    4. Asserts all beta/test promo codes are expired/disabled.
    5. Verifies `mail.geopodatki.si` SPF, DKIM, and DMARC DNS records.
    6. Executes one synthetic test purchase -> PDF render -> email -> download round-trip.
- **Documentation & Manual Ops Sync:**
  - Sync `README.md`, `RFC-011`, and `SPRINT_TRACKER.md`.
  - **Manual Ops Note (Non-Code):** Manually verify/toggle **Satispay, Bancontact, MB WAY, and EPS** in the live Stripe Dashboard before opening public traffic.
- **Acceptance Criteria:** `scripts/launch-gate.ts` passes cleanly; `pnpm lint && pnpm typecheck && pnpm test && pnpm build` green; all docs synced.
