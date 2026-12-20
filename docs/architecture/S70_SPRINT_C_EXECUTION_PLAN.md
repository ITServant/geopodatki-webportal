# Geopodatki.si — Sprint C Locked Execution Plan

**Status:** LOCKED & CONFLICT-FREE — Single source of truth for Sprint C coding sessions.
**Date:** 2026-12-20
**Supersedes:** Conflicts across `S69_*`, `unified-flows-and-erp-blueprint.md`, `RFC-011`, and `S70_SPRINT_C_LIVING_PLAN.md`.
**Sources:** `S70_blind_architect_review.md` (authority on D1–D12, cuts, P0/P1 order) + `S70_PHASE0_FINDINGS.md` (live production DB ground truth) + `S70_SPRINT_C_LIVING_PLAN.md` (§8 code paths).

> **Execution Rule:** Execute **one phase per session**, in strict order (`Phase 1 → Phase 5`). Do not start the next phase until every gate in the current phase passes.

---

## 0. Locked Decisions (D1–D12) & Empirical Ground Truth

### Locked Decisions (Zero Ambiguity)

| #       | Decision                    | Implementation Rule                                                                                                                                                                                                                                                                                                                                                                                            |
| :------ | :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1**  | Tenant role enum            | Canonical `owner \| manager \| member` (UI label for `manager`: _Skrbnik_). Migrate `admin → manager`. Add partial unique index for one active `owner` per `company_id`. Log role changes in append-only **`ops.company_audit_log`** (NOT `ops.command`).                                                                                                                                                      |
| **D2**  | No Outcome C SKU            | Ship **no** `14,90 €` standalone or `+10,00 €` add-on. Render _"Pravni kontekst"_ automatically inside **Full (`19,90 €`)** when regimes apply. Lock `bundle_deep_opn = 39,90 €` (correct RFC-011's `39,00 €`). Track `deep_opn_ineligible{reason}` in Umami.                                                                                                                                                  |
| **D3**  | Multi-parcel Deep-OPN       | Flat `39,90 €` (project ≤5 parcels = 1 unit). Pre-checkout **coverage matrix**. Sellable **only if ≥50% of project area** is `direct`-covered + explicit buyer tick naming uncovered parcels (saved to `deep_opn_covered_eids` & consent). `<50%` blocked → offer Full.                                                                                                                                        |
| **D4**  | Upgrade-credit              | Ownership check via `user_id`, `claimed_user_id`, or signed order token **only** (never `buyerEmail`). Keep 7-day `pdf_report`/`dxf_only → bundle_pdf_dxf` delta (extendable to 14d). Cash delta issues a **new separate `Račun`** (_"Nadgradnja poročila – doplačilo"_). Pack unlocks upgrade via **+1 credit debit** (no cash delta).                                                                        |
| **D5**  | Control plane auth          | Dual gate: **CF Access** (`CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD`, ≤12h session) **AND** Passkey-only Better Auth `gp-admin` session with matching email and `role = 'admin'`. Disable email+password login on `/login` in production. No separate step-up.                                                                                                                                                  |
| **D6**  | Revolut `LT06` & reminder   | Show plain-metadata explainer directly under IBAN on proforma + SEPA screen: `Prejemnik: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana · Banka: Revolut Bank UAB (LT IBAN) · SEPA nakazilo v EUR brez dodatnih stroškov.` Send **1 reminder** at `due_date − 3 days` (suppressed if paid or pending `unmatched_bank_tx`). Always accept late payments. Defer `SI56`/UPN QR (`SI12`) until post-traction. |
| **D7**  | B2C email-only checkout     | Keep B2C checkout email-only (`Končni kupec`). Persist `buyer_country_card` (Stripe BIN) + `buyer_country_ip` (for SEPA: IBAN country + IP). Flag conflicts; card wins. Block non-SI B2B **server-side** in v1.                                                                                                                                                                                                |
| **D8**  | Single support/issuer email | Use **`podpora@geopodatki.si`** everywhere customer-facing (proforma `Izdajatelj`, `enqueue.ts` default, `PartnerjiClient`, `/racun`, footer, Reply-To). Make `info@geopodatki.si` a forwarding alias only.                                                                                                                                                                                                    |
| **D9**  | First-party Umami           | Load `/u/*` by default (cookieless, no consent gate). Honor DNT/GPC and document legitimate-interest assessment in `/pravno/zasebnost`.                                                                                                                                                                                                                                                                        |
| **D10** | Card launch & Minimax/FURS  | **Hard legal gate:** Live Stripe card / Apple Pay / Google Pay requires live Minimax + FURS fiscalization (`MINIMAX_ENABLED=true`, _Interni akt_, premises registered, FURS cert, live `WEB1` + `DOP` round-trip). **If not ready on launch day, launch SEPA-only with card checkout off.**                                                                                                                    |
| **D11** | Proforma storage            | Render SEPA proformas **on demand** from `ops.order_ext` + billing snapshot (behind session/token gate). Do **not** store proformas in RustFS. Store fiscalized **invoices** for 10 years (Minimax + local copy with `pdf_sha256`).                                                                                                                                                                            |
| **D12** | PostgreSQL RLS              | **Deferred to Sprint D.** Sprint C enforces isolation via `resolveEntitlementContext()`, non-owner DB role (`geopodatki_app`), and a green cross-tenant integration test suite covering every `/api/account/*` route.                                                                                                                                                                                          |

### Verified Phase 0 Live DB Ground Truth (`S70_PHASE0_FINDINGS.md`)

- **Geo DB (`geopodatki-geo-db`):**
  - `opn.parcel_eligibility` (8 cached rows, all `ineligible`):
    - **6 rows:** `{NON_CITY_MUNI,NO_EUP_INTERSECTION,NO_VERBATIM_ARTICLES,INSUFFICIENT_EUP_COVERAGE}`
    - **2 rows:** `{GEOM_MISSING}` (confirms unawaited `persistParcelToPostgis()` race caching 24h negative entries)
  - `cadastre.parcels` (`ko_id = 1733`, `parcel_number = '500/1'`): **2 rows** — real GURS EID `100100000363715340` + **synthetic duplicate `1733-500/1`** (confirms synthetic-EID bug, not GURS renumbering).
- **App DB (`geopodatki_app` on shared `oxznwj4rri9ehqmcl0bdmmml`):**
  - Role `geopodatki_app`: `rolsuper = f`, `rolbypassrls = f` (already non-superuser, cannot bypass RLS).
  - Default `PUBLIC` connect/create privileges exist on `geopodatki_app` (must harden in Phase 1).
  - Strapi numeric `user_id` leftovers in `ops.order_ext`: **`0` rows**.
  - `ops.*` RLS status: all **32 tables** have `relrowsecurity = f`, `relforcerowsecurity = f`.
  - **Better Auth tables live in `public.*` (camelCase: `"emailVerified"`, `"userId"`, `"createdAt"`):** `public."user"`, `public."session"`, `public."passkey"` — **NOT** `core."user"`.
  - `public."user"` `"emailVerified"` distribution: `t = 2`, `f = 1`.
  - Admin accounts (`public."user"` where `role = 'admin'`):
    - `op-andrej-sluga` (`mojsluga@gmail.com`): `emailVerified = t`, **2 Passkeys** (`geopodatki-admin`, created 2026-12-07) in `public."passkey"`.
    - `51e86509-87d0-467f-8dd2-c072f4d194ba` (`anzi.sluga@gmail.com`): `emailVerified = f`, **0 Passkeys** — needs email verification + Passkey enrollment.

### Explicitly Cut / Deferred to Sprint D

- 30-day sole-owner org dissolution workflow (replaced by DB single-owner invariant + transfer-or-archive-and-cancel-at-period-end).
- Orphaned-org 3× failed-renewal guard (prevented by single-owner invariant).
- `"Prenesi moje podatke (JSON)"` button (manual operator export within 30 days).
- RustFS proforma storage + signed proforma URLs (D11).
- General `14,90 € → 19,90 € → 39,90 €` upgrade-credit chain (keep 7d/14d `pdf/dxf → bundle` delta only).
- `/deli/<token>` share links, full white-label beyond logo, `e-SLOG 2.0` implementation (nullable `e_naslov` column only), `"Naročilo po meri"` dedicated funnel (use prefilled contact form), `"Osveži podatke"` `4,90 €`, customer Passkey enhancements, full `ops.*` `FORCE ROW LEVEL SECURITY` (D12).
- **`0% DDV` row on non-VAT documents — WON'T DO.** Keep only the statutory clause: _"DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1."_

---

## Phase 1 — Migrations & DB Hardening

**Checklist:**

- [ ] **App DB `PUBLIC` privilege hardening (1-liner):**
  ```sql
  REVOKE ALL ON DATABASE geopodatki_app FROM PUBLIC; GRANT CONNECT, TEMPORARY ON DATABASE geopodatki_app TO geopodatki_app;
  ```
- [ ] **New idempotent `packages/mod-ops` migration (`0016_sprint_c_integrity.sql`):**
  - [ ] `ops.company_member`: migrate existing `role = 'admin'` → `'manager'`, replace CHECK constraint with `CHECK (role IN ('owner', 'manager', 'member'))`.
  - [ ] `ops.company_member`: add partial unique index enforcing single active owner:
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_company_member_single_active_owner ON ops.company_member (company_id) WHERE role = 'owner' AND status = 'active';`
  - [ ] `ops.company_audit_log`: attach append-only trigger using existing `ops.forbid_mutation()`.
  - [ ] `ops.order_ext`: add columns (if missing): `consent_at timestamptz`, `consent_ip_hmac text`, `consent_text_sha256 text`, `buyer_country_card text`, `buyer_country_ip text`, `e_naslov text`.
  - [ ] `ops.order_ext`: add immutability trigger blocking changes to `payment_method` once `payment_state <> 'pending'` or an `ops.accounting_outbox` row exists for `order_id`.
  - [ ] `ops.accounting_outbox`: add `external_ref text` and `external_request_started_at timestamptz` (if missing) for lookup-before-create idempotency.
- [ ] **New idempotent `packages/mod-cadastre` migration (`0013_sprint_c_opn_staging.sql`):**
  - [ ] Create `opn.dataset_pointer` (active `dataset_version` pointer) and `cadastre.opn_eup_zones_stg` (staging table for atomic swap).
  - [ ] Delete synthetic duplicate `cadastre.parcels` rows matching `eid ~ '^\d+-'` (e.g., `1733-500/1`) and any `10010000%00001` synthetic fallback rows, logging removed rows if desired.
  - [ ] Add partial unique index on `cadastre.parcels (ko_id, parcel_number)` **only after** verifying zero remaining duplicates (clean any stale duplicate by keeping newest real GURS EID).
- [ ] **Admin operator onboarding prep (DB check):**
  - [ ] Verify `op-andrej-sluga` (`mojsluga@gmail.com`) keeps `emailVerified = t` and 2 Passkeys in `public."passkey"`.
  - [ ] Set up verification / Passkey enrollment plan for `anzi.sluga@gmail.com` (`public."user"` currently `emailVerified = f`, 0 Passkeys) — enroll via break-glass CLI in Phase 2.

**Phase 1 Pass/Fail Gates:**

- [ ] Both migrations execute **twice cleanly** (idempotent) on a staging/snapshot copy of production DB.
- [ ] `SELECT count(*) FROM cadastre.parcels WHERE eid ~ '^\d+-'` returns **`0`**, and `ko_id = 1733, parcel_number = '500/1'` returns exactly **`1`** row (`100100000363715340`).
- [ ] Trigger tests pass: `UPDATE ops.order_ext SET payment_method = ...` fails on a paid order; inserting a 2nd active `owner` for the same `company_id` fails; `UPDATE`/`DELETE` on `ops.company_audit_log` fails.
- [ ] `pnpm typecheck && pnpm test` pass.

---

## Phase 2 — P0 Fixes (Security, OPN, Auth, Billing, PDF)

**Checklist:**

- [ ] **OPN/EUP ingest (`scripts/ingest-opn-12-eup.mjs`):**
  - [ ] Fetch `resultType=hits` first to read `numberMatched`.
  - [ ] Remove `maxPages = 10` cap; page with stable `sortBy` until exhausted.
  - [ ] **Assert `ingested == numberMatched` or abort** without swapping.
  - [ ] Write into `cadastre.opn_eup_zones_stg` (no `ST_Union` merge on conflict — allows shrinking boundaries), validate count & `ST_IsValid`, then atomically swap into `cadastre.opn_eup_zones` and bump `opn.dataset_pointer.dataset_version`.
- [ ] **OPN eligibility & `NON_CITY_MUNI` fix (`packages/mod-cadastre/src/opn/`, `apps/ui/src/lib/gurs-wfs.ts`):**
  - [ ] **Diagnose & fix `NON_CITY_MUNI`:** inspect why all 6 cached MOL rows in `opn.parcel_eligibility` received `NON_CITY_MUNI` (likely `LEFT JOIN cadastre.opn_eup_zones` returned `NULL`, coalescing `is_city_muni = false` — confirm after re-ingest and ensure municipality check reflects parcel's municipality when no zone intersects).
  - [ ] **Never persist transient states:** do not write `GEOM_MISSING` or `ELIGIBILITY_UNAVAILABLE` into `opn.parcel_eligibility`.
  - [ ] Pass in-memory parcel geometry (WKT) into eligibility evaluation so it never races against `persistParcelToPostgis()`.
  - [ ] **Never synthesize EIDs** in `gurs-wfs.ts:673` — reject WFS features missing `p.EID`; upsert by EID inside a transaction that removes stale `(ko_id, parcel_number)` rows with a different EID (log to `cadastre_meta.parcel_change_log`).
  - [ ] Unify `deep-opn-eligibility.ts` and `deep-opn-resolver.ts` on **one shared query/function** (remove `ST_DWithin(..., 1.0)` from resolver).
  - [ ] Add OPPN guard: until `cadastre.parcel_spatial_acts` is ingested, block Deep-OPN or require explicit pre-checkout disclaimer tick whenever OPN metadata flags an OPPN.
- [ ] **`/racun` order visibility & IDOR fix (`apps/ui/src/app/api/account/workspace/route.ts`):**
  - [ ] Isolate each query inside `Promise.all` with per-query error handling (return visible error banner, never silently return `orders: []`).
  - [ ] Verify Better Auth Magic Link sets `public."user"."emailVerified" = true`.
  - [ ] On **verified** login only (Magic Link or verified password), run one-off claim: `UPDATE ops.order_ext SET claimed_user_id = $uid WHERE buyer_email_normalized = lower(trim($email)) AND claimed_user_id IS NULL`.
  - [ ] Query orders **only** by `o.user_id = $uid OR o.claimed_user_id = $uid` (do NOT match unverified emails). Normalize with `lower(trim())` only (no Gmail dot/`+tag` stripping).
  - [ ] Require email verification for password sign-ups before claiming any orders.
- [ ] **Control Plane auth & Cloudflare Access (`apps/control-plane/`):**
  - [ ] Set `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `NODE_ENV=production` in Coolify production env and redeploy.
  - [ ] Separate secrets: `ADMIN_BETTER_AUTH_SECRET` (control plane) and mandatory `ORDER_TOKEN_SECRET` (no fallback to `BETTER_AUTH_SECRET`).
  - [ ] Disable email+password login on `/login` in production (Passkey-only + CF Access per D5).
  - [ ] Surface masked `@better-auth/passkey` errors (`"Authentication cancelled"`) and pass `?reason=...` on 401/403 redirect from `/` instead of silently bouncing.
  - [ ] Add host-only break-glass CLI (SSH-run) generating a single-use Passkey enrollment link for an allowlisted `role = 'admin'` email, then verify email + enroll Passkey for `anzi.sluga@gmail.com`.
- [ ] **SEPA proforma PDF Unicode font (`packages/mod-ops/src/email/proforma-pdf.ts`, `apps/worker/Dockerfile`):**
  - [ ] Bundle `Inter` or `DejaVuSans` `.ttf` (Latin Extended: `č, š, ž, ć, đ, €`) inside `packages/mod-ops` (or install `fonts-dejavu-core` + copy font into worker image).
  - [ ] Fail loudly if font bytes are missing — remove silent fallback to `StandardFonts.Helvetica` + `pdfAscii()`.
- [ ] **ZVPot-1 Art. 135 consent (`apps/ui/src/app/api/checkout/`, `packages/mod-ops/src/commands/create-checkout-order.ts`):**
  - [ ] Make checkbox mandatory server-side for B2C checkout; persist `consent_at`, `terms_version`, `consent_text_sha256`, and stable-keyed `consent_ip_hmac` on `ops.order_ext`.
  - [ ] Restate the withdrawal-right waiver sentence inside the order confirmation email (durable medium).
  - [ ] Capture `buyer_country_card` + `buyer_country_ip` (D7) and block non-SI B2B server-side.
- [ ] **Magic Link abuse & Safe Links prefetch protection:**
  - [ ] Add Cloudflare WAF rate-limit rule on `POST /api/auth/sign-in/magic-link` + DB-backed per-email throttle (3 / 15 min) + Turnstile on the form.
  - [ ] Make Magic Link open a landing page with a **"Prijava" POST button** (or offer 6-digit OTP) so M365 Safe Links `GET` prefetch does not consume the token.
  - [ ] Add Cloudflare rate-limit rule on `/analiza/*` to protect GURS WFS quota.
- [ ] **Download cookies & upgrade-delta auth:**
  - [ ] Honor HttpOnly `gp_order_access` cookie on `dokument.pdf`, `skica.dxf`, and `skica.gpkg` (in addition to `?token=`). Enforce `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, guest token TTL ≤72h, and `access_revoked_at` check on token path.
  - [ ] Restrict upgrade-delta check (`apps/ui/src/app/api/checkout/route.ts:496-530`) to `user_id`, `claimed_user_id`, or signed order token (never `buyerEmail`).
- [ ] **Stripe & Minimax idempotency:**
  - [ ] Use canonical **PaymentIntent ID** for `ops.payment_event.external_id`; make `markOrderPaid()` a no-op when `payment_state = 'paid'`. Park out-of-order refund/dispute events until settlement.
  - [ ] `apps/worker/src/minimax-outbox-worker.ts`: write `external_request_started_at` + deterministic `external_ref`; call `lookupByExternalRef()` before `issueInvoice()` on retries. Send email/Slack alert for `dead_letter` or `awaiting_eor` > 2 working days.

**Phase 2 Pass/Fail Gates:**

- [ ] MOL EUP ingest loads `ingested == numberMatched` (`11,281` features); mocked short page aborts without swap.
- [ ] Re-evaluating the 8 cached MOL `opn.parcel_eligibility` rows: zero `GEOM_MISSING` cached rows; `NON_CITY_MUNI` root cause resolved; resolver and eligibility agree on `primary_eup_code` for golden-60.
- [ ] Unverified password signup with a victim's email sees **`0` orders**; after verification, sees claimed orders; forced `ops.company_member` error shows an error banner (not `orders: []`).
- [ ] Worker-image smoke test renders a proforma PDF and extracted text contains `PREDRAČUN`, `Številka`, `€`.
- [ ] Every B2C checkout row has `consent_at`, `terms_version`, `consent_ip_hmac`; confirmation email contains waiver wording.
- [ ] 4th Magic Link request in 15 min returns `429`; `GET` on link URL does not consume the token.
- [ ] Cookie-only buyer downloads PDF, DXF, and GPKG; delta upgrade with only matching email charges full price.
- [ ] Replaying Stripe `completed` + `async_payment_succeeded` + duplicate yields `1` `payment_event`, `1` outbox row, `1` email.
- [ ] Timeout-then-retry against mocked Minimax yields exactly **`1`** invoice; `dead_letter` row fires alert within 5 min.
- [ ] Production `/login` shows visible error on cancelled WebAuthn and on missing CF header; break-glass CLI enrolls a Passkey for `anzi.sluga@gmail.com` on staging/prod.

---

## Phase 3 — Core Sprint C Features

**Checklist:**

- [ ] **`/racun` UI & workspace:**
  - [ ] Open SEPA proformas section: `Čaka na plačilo`, amount, grouped `RF` (`formatRfReferenceDisplay()`), due date, on-demand `Prenesi predračun (PDF)` (D11). Keep `"Čaka na potrditev SEPA plačila"` banner on active plan card.
  - [ ] Prepaid pack meter (`ops.credit_pack_balance` for `pack_5`/`pack_10`) + compact usage log (`ops.credit_pack_ledger` + `ops.parcel_unlock`).
  - [ ] `Varnost računa`: password show/hide toggle (`aria-pressed` + label), hide _"Trenutno geslo"_ when `hasPassword === false` (`autoComplete="new-password"`), pass `revokeOtherSessions: true` on `setPassword`/`changePassword`.
  - [ ] Remove duplicate `Dodaj ključ Passkey` button from top header bar (`RacunClient.tsx:1126-1136`).
  - [ ] Update unauthenticated login copy (`Hitra prijava (e-pošta)`, `brez gesla — varna povezava na vaš e-naslov`, `Prijava s pristopnim ključem (Passkey)`).
- [ ] **Team roles & ownership transfer (`ops.company_member`):**
  - [ ] Update UI/API enums to `owner | manager | member` (label `manager` as _Skrbnik_). Add `PATCH` role-change route logging to `ops.company_audit_log`.
  - [ ] Add transactional `transfer_ownership` (demote old owner + promote new owner in 1 tx).
  - [ ] Sole-owner account deletion flow: prompt to transfer ownership first, otherwise archive org & cancel subscription at period end.
- [ ] **OPN coverage matrix & `basis` enum (D2, D3):**
  - [ ] Compute `coverage_share` using `ST_Buffer(parcel, -1.0)` negative buffer; emit `basis ∈ {direct, superseding_act, no_eup, ambiguous}`.
  - [ ] Show pre-checkout per-parcel coverage matrix; allow flat `39,90 €` Deep-OPN iff ≥50% project area is `direct` + explicit tick naming uncovered parcels; block `<50%` and offer Full (`19,90 €`).
  - [ ] Auto-render _"Pravni kontekst"_ inside Full (`19,90 €`) when regimes apply (D2 — no Outcome C SKU).
- [ ] **Mod11 & report pre-warm:**
  - [ ] Add Slovenian 8-digit Mod11 checksum validation to `normalizeSiTaxNumber()` (`packages/mod-ops/src/commands/command-bus.ts:45-63`) + optional VIES auto-fill for VAT-registered SI companies.
  - [ ] Enqueue existing `export-pdf` pre-warm job from `markOrderPaid()` (keep sync GET as fallback); add `"Poročilo se pripravlja..."` UI state + Control Plane `"Regenerate"` action.
- [ ] **Control Plane UI alignment (`apps/control-plane/`):**
  - [ ] Migrate queries from legacy `ops.user_company` to `ops.company_member`.
  - [ ] Surface `email_delivery_log`, `DOP` credit notes, `erpRef`/`erpMode`, and `#SHORTID` prefix.
  - [ ] Fix rolling 12-month ZDDV-1 label (drop `calendar_year` filter) and add 80% (`48.000 €`) threshold alert.

**Phase 3 Pass/Fail Gates:**

- [ ] Cross-tenant integration test suite green: every `/api/account/*` route returns `403`/`404` for a foreign `company_id` or `order_id`.
- [ ] Coverage-matrix unit tests: 1/5 parcels at 30% area → blocked; 3/5 at 70% area → allowed only with explicit uncovered-parcel tick.
- [ ] Mod11 rejects invalid 8-digit tax IDs (e.g. `12345678`) and accepts valid SI IDs (`41827295`).
- [ ] Playwright e2e passes: lookup → SEPA checkout → on-demand proforma PDF from `/racun` → simulated bank match → report download.

---

## Phase 4 — Conversion Polish, Copy & Telemetry

**Checklist:**

- [ ] **Proforma & document polish:**
  - [ ] Remove stray `Predračun za naročilo` line (`proforma-pdf.ts:256`), group `RF` digits (`RF85 2026 0000 03`), add Revolut `LT06` explainer line (D6), keep `SKUPAJ ZA PLAČILO` single-line.
  - [ ] Ensure **no `0% DDV` row**; keep only _"DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1."_
  - [ ] Switch all customer-facing emails (`proforma-pdf.ts`, `enqueue.ts`, `PartnerjiClient.tsx`) to `podpora@geopodatki.si` (D8); configure `info@` as forwarding alias.
- [ ] **Trust & conversion perks:**
  - [ ] 1-click public sample report PDF on `/analiza` and `/cenik`.
  - [ ] Data freshness stamp (`Podatki osveženi: DD. MM. LLLL | Viri: GURS (KN/REN/ETN), MNVP (PIS/OPN), ARSO, ZVKD`) on `/analiza` + PDF page 1.
  - [ ] Quiet 1-line bundle nudge (`pack_5`/`pack_10`) on `19,90 €` checkout.
  - [ ] Instant post-payment download polling + email backup.
  - [ ] Voluntary data-error guarantee copy (_"Če poročilo vsebuje napako v uradnih podatkih, vrnemo denar."_).
  - [ ] GURS/MNVP WFS outage status banner when upstream fails.
  - [ ] Schedule 1 automated SEPA proforma reminder at `due_date − 3 days` (D6).
- [ ] **Legal routes & telemetry:**
  - [ ] Add `308` redirects: `/pogoji-poslovanja → /pravno/pogoji`, `/zasebnost → /pravno/zasebnost`. Update MDX copy (non-VAT, Revolut `LT06`, sole-owner transfer/archive, cookieless Umami legitimate-interest assessment).
  - [ ] Load first-party Umami (`/u/*`) without consent gate (honor DNT/GPC, D9) and fire 6 funnel events: `parcel_searched`, `analiza_viewed`, `opn_eligible` / `deep_opn_ineligible{reason}`, `checkout_started`, `payment_method_selected`, `payment_completed`.
  - [ ] Natural Slovenian copy pass (_načini plačila_, `FURS` vs `FURS / EU VIES`) + mobile 360px overflow check.

**Phase 4 Pass/Fail Gates:**

- [ ] Umami dashboard records all 6 funnel events from a staging run.
- [ ] Lighthouse mobile ≥90 on `/analiza`; zero horizontal overflow at `360px` on map, checkout, and `/racun`.
- [ ] `/pogoji-poslovanja` and `/zasebnost` return `HTTP 308`.
- [ ] `mail-tester.com` score ≥9/10 for both Magic Link and order-paid emails (SPF/DKIM/DMARC aligned).

---

## Phase 5 — Pre-Launch Hard Gates (Go / No-Go)

- [ ] **1. Written accountant sign-off (D10):** `Dobropis` fiscalization mechanics, B2C `Končni kupec` simplified-invoice wording, non-VAT clause, _Interni akt_, registered business premises (_poslovni prostor_), FURS digital certificate.
- [ ] **2. Live fiscal round-trip (card prerequisite):** 1 real card purchase → `WEB1` `Račun` with ZOI/EOR → refund → fiscalized `DOP` referencing original ZOI/EOR.
  - **HARD STOP:** If items 1–2 are not complete on launch day, **launch SEPA-only with live card checkout disabled.**
- [ ] **3. EPC069-12 QR scan test:** Test generated proforma QR on major Slovenian banking apps + Revolut + N26; document results and ensure IBAN/`RF` copy buttons are prominent.
- [ ] **4. Backup & restore drill:** Restore `geopodatki_app` and `geopodatki-geo-db` backups into staging and run Playwright e2e suite.
- [ ] **5. 5-person uncoached usability test:** Pass = ≥4/5 complete lookup → pay → download → find order in `/racun` without help.
- [ ] **6. Security checklist:** Cross-tenant suite green, Magic Link rate-limit + Safe Links test green, Control Plane lockout + break-glass CLI drill green, zero secrets in repo/build artifacts.
