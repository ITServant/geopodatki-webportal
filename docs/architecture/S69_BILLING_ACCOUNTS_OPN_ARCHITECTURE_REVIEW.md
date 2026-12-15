# Geopodatki.si — Architectural & Security Review Specification

**Document ID:** `S69-ARCH-REVIEW`  
**Target Filepath:** `docs/architecture/S69_BILLING_ACCOUNTS_OPN_ARCHITECTURE_REVIEW.md`  
**Date:** December 15, 2026  
**Review Type:** Blind Architectural & Security Review (No Codebase Access Required)  
**Intended Reviewers:** Claude Sonnet / Claude Opus (Independent Second Opinion)

---

## 1. System & Business Context

**Geopodatki.si** is a Slovenian spatial, cadastral, and real-estate intelligence platform operated by **ECO-VIVO d.o.o.** (Ljubljana, Slovenia; non-VAT payer under Article 94(1) of ZDDV-1).

### 1.1 Technical Stack & Infrastructure

- **Monorepo:** pnpm workspaces (`apps/ui` Next.js 16 App Router, `apps/worker` background job processor, `apps/control-plane` internal admin console, `packages/mod-ops`, `packages/mod-cadastre`, `packages/mod-accounting-minimax`).
- **Databases:** Two PostgreSQL instances:
  - `geopodatki_app` (`DATABASE_URL_APP`): Better Auth users/sessions, `ops.order_ext`, `pricing.price_version`, `core.job_queue`, B2B subscriptions/quotas.
  - `geopodatki_geo` (`DATABASE_URL_GEO`): PostGIS spatial data (GURS KN parcels/buildings/addresses, MNVP NRP/OPN EUP zones & decree articles, MK/ZVKD cultural heritage `eVRD`, DRSV flood/VVO, ARSO, ZKGJI utilities).
- **Storage & Deployment:** RustFS (S3-compatible private object storage), Coolify container deployment, Cloudflare DNS/WAF, Cloudflare Zero Trust + Authentik SSO for `apps/control-plane`.
- **External Integrations:**
  - **Stripe:** B2C one-off card payments & B2B card subscriptions.
  - **Revolut Business API:** Company bank account is **Revolut Bank UAB (`LT06 3250 0862 0796 3485`, BIC `REVOLT21`)** — notably a Lithuanian (`LT`) IBAN, not a Slovenian `SI56` IBAN.
  - **Minimax ERP (Seyfor):** Legal accounting, final `Račun` issuance, FURS fiscalization (`ZOI`/`EOR`) for card payments, and `e-SLOG` XML/ZIP generation.
  - **Resend:** Transactional email delivery.

### 1.2 Product & Pricing Ladder

- **B2C One-Offs (EUR, final non-VAT):**
  - `dxf_only`: `9,90 €` (AutoCAD DXF + GPKG)
  - `pdf_report`: `14,90 €` (Property spatial report PDF)
  - `bundle_pdf_dxf`: `19,90 €` (PDF + DXF + GPKG)
  - `bundle_deep_opn`: `39,90 €` (PDF + DXF + GPKG + verified municipal OPN/EUP decree articles for 12 Slovenian city municipalities)
- **B2B Subscriptions & Credit Packs:**
  - Subscriptions: `Pro` (`49 €`), `Pro+` (`99 €`), `Studio` (`199 €`) monthly (or `-20%` annual)
  - Prepaid Packs: `pack_5` (`79 €`), `pack_10` (`139 €`), `Pro 6M SEPA` (`249 €`)

---

## 2. Diagnosed Production Blockers (Sprint A — Immediate)

### 2.1 Deep OPN (`39,90 €`) Eligibility & Map-vs-Checkout Contradiction

- **Observed Bug:** On the map UI, parcels in Ljubljana (`Mestna občina Ljubljana`) display a green clickable badge `✓ OPN / EUP podprt` and copy advertising `globinski OPN / EUP 39,90 €`. Clicking through to `/analiza/[ko]/[st]?sku=bundle_deep_opn` disables the `39,90 €` card (`"Za izbrano parcelo še ni verificiranih EUP določil odloka OPN v naši bazi"`).
- **Root Causes Identified:**
  1. **Map UI heuristic mismatch:** The map left panel sets `isOpnSupported` solely from `isCityMunicipalityName(municipality)`, ignoring actual parcel-level EUP coverage.
  2. **Non-buildable / culturally protected parcels:** Some parcels in Ljubljana legitimately have no buildable EUP decree coverage—for example, `k.o. 1740 / 1396` (Tivoli park, `10520 parki`) or `k.o. 1720 / 19/5` and `19/6` (Ministry of Culture `ZVKD / eVRD` protected gardens that will never be buildable). Disabling `39,90 €` on these parcels is **ethically and commercially correct**, provided the map does not falsely advertise `39,90 €` beforehand.
  3. **Residential parcel geometry/join miss:** Residential parcel `k.o. 1720 / 19/4` (and merged `19/3 + 19/4`) in Ljubljana also missed EUP intersection despite Ljubljana having `2,013` EUP zones and `1.56M` joined article rows (nearest zone `TR-133` was `19.0 m` from the parcel centroid). We must verify whether `cadastre.parcels.geom` is `NULL`, SRID-mismatched, or shifted relative to MNVP EUP polygons.
- **Proposed Policy:**
  - Single source of truth for EUP eligibility shared between map badge, `/analiza`, and `/api/checkout`.
  - **0 covered parcels:** Disable `39,90 €`, auto-select `19,90 €`, and surface MK/ZVKD heritage / DRSV protection reasons clearly.
  - **Partial coverage in multi-parcel bundles (e.g. 2 of 4 parcels have EUP, 2 are protected gardens):** Allow `39,90 €` **only** with explicit pre-payment disclosure listing which parcels have EUP decree rules vs. which are protected/non-EUP.

### 2.2 B2C Account & Email Flow Breakdown

- **Observed Bugs:**
  1. Paying `19,90 €` by Stripe card redirects to `/analiza/...?checkout=success&order=...&token=...` and unlocks downloads immediately without a user account. If the user closes the tab or loses the link, their purchase is effectively lost.
  2. Instead of a B2C order confirmation receipt (`order_confirmed_b2c`), the system triggered Better Auth's `signInMagicLink`, sending _"Prijava v vaš poslovni račun geopodatki.si"_ (confusing private B2C buyers with "business account" wording and delivering no receipt/download link).
  3. SEPA proforma (`Predračun`) orders must remain **strictly locked** (zero download buttons or valid tokens) until bank settlement is confirmed.

### 2.3 Residual PDF v4 Rendering Glitches

- Raw LaTeX/math syntax still appears in rendered PDF area fields (`938,9 $m^{2}$`, `$1888,0~m^{2}$`, `$938,9~m^{2}/938,9~m^{2}$`).
- Footer page numbering drops the page digit on certain pages (`"Stran od 7"` on pages 3 and 5 while pages 1, 2, 4, 6, 7 render correctly).

---

## 3. Proposed Unified Invoicing & Account Architecture (Sprint B)

### 3.1 Architectural Decision: Hybrid Invoicing vs. Full-Minimax

We evaluated pushing the entire `Predračun -> Račun` and subscription lifecycle into Minimax ERP API versus a **Hybrid Model** and chose the **Hybrid Model** for four reasons:

1. **Minimax deletion limits:** Once an issued document gets a sequential number, Minimax only allows cancelling and deleting the _last_ document in the sequence. Unconverted B2C SEPA clicks would permanently clutter the accountant's ledger with dead proformas and orphan `Stranka` (customer) records.
2. **Subscriptions:** Minimax's recurring invoices (_Ponavljajoči izdani računi_) are a manual accounting batch action, not an automated SaaS subscription state machine. `geopodatki.si` + Stripe/Revolut must remain the subscription brain regardless.
3. **Checkout resilience & bot risk:** Keeping Minimax off the synchronous checkout path prevents Minimax maintenance/OAuth hiccups from breaking checkout and protects against bot-driven ERP spam.
4. **`LT06` Revolut IBAN QR code limitation:** ECO-VIVO's Revolut IBAN (`LT06...`) uses ISO 11649 `RF` references (`RF69 ...`), and Minimax's own B2B invoice to `LT06` omitted a UPN QR code (since ZBS UPN QR is designed around `SI56` IBANs).

> **Golden Rule:** Unpaid `Predračun` documents live **strictly** in `geopodatki_app` (`ops.order_ext`) + RustFS/S3. Minimax API is called **only asynchronously after payment is confirmed**, creating a 1:1 legal `Račun` (plus `e-SLOG` XML/ZIP for B2B) for real revenue only.

### 3.2 Unified 4-Flow State Machine (B2C + B2B + Subscriptions)

| Flow                        | Unpaid State (App DB + S3 Only)                                                                                               | Settlement Trigger                                                                              | Post-Payment (`markOrderPaidAndFulfill`)                                                                                                                                                  |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B2C Card**                | `pending`; no Minimax call.                                                                                                   | Stripe webhook / return reconciliation.                                                         | Marks `paid` → links/creates passwordless `user_id` → Minimax issues `Račun` (`Kartica`, FURS `ZOI`/`EOR`) → archives PDF in S3 → unlocks downloads + sends receipt email.                |
| **B2C SEPA**                | `awaiting_bank_transfer`; local branded `Predračun` PDF + `RF` ref + QR saved to S3 & emailed; **downloads strictly locked**. | Revolut `READ`-only API polling (`RF` ref + exact EUR) **or** Admin 1-click _"Potrdi plačilo"_. | Marks `paid` → links/creates passwordless `user_id` → Minimax issues `Račun` (`Nakazilo`) → archives PDF in S3 → unlocks downloads + sends unlock email with `Račun` PDF.                 |
| **B2B Subscription (Card)** | Stripe manages billing cycle (Stripe customer invoice emails disabled to prevent duplicates).                                 | Stripe `invoice.paid` (signup + every renewal).                                                 | Extends quota → Minimax issues `Račun` (`Kartica`, company tax ID, period, FURS `ZOI`/`EOR`) + `e-SLOG` ZIP → archives in S3 → emails & displays in `/racun`.                             |
| **B2B Subscription (SEPA)** | Worker generates renewal order 10 days before period end + emails local `Predračun` PDF + QR; zero Minimax entry.             | Revolut polling **or** Admin _"Potrdi plačilo"_.                                                | Extends quota → Minimax issues `Račun` (`Nakazilo`) + `e-SLOG` ZIP → archives in S3 → emails & displays in `/racun`. If unpaid after grace period, quota pauses with zero Minimax storno. |

### 3.3 Retention & Slovenian Legal Compliance

- **Final Invoices (`Račun` + `e-SLOG` ZIP):** Stored permanently in private RustFS/S3 (10-year statutory accounting archive) and downloadable **forever** in `/racun`.
- **Reports & CAD (`PDF` / `DXF` / `GPKG`):** Frozen snapshot from purchase date stored in S3, downloadable for **12 months** (labeled _"Stanje podatkov na dan nakupa"_ so old cadastre/OPN data is never misrepresented as current). `pogoji.mdx` will be updated from _"brez časovne omejitve"_ to the explicit 12-month report archive rule (compliant with ZVPot-1).
- **FURS Fiscalization (`ZDavPR`):** Card/Stripe payments are cash transactions (_gotovinsko poslovanje_) requiring real-time `ZOI`/`EOR` verification with a strict **2-working-day statutory deadline** on outages.
- **ZIERDED (Jan 1, 2028):** Mandatory structured `e-SLOG 2.0` B2B e-invoicing via registered e-path providers (`ponudniki e-poti`). Keeping Minimax as the legal invoicing engine future-proofs 2028 compliance.
- **Optional B2B `invoiceEmail`:** Company settings on `/racun` allow an optional accounting email CC'd strictly on `Račun`/`Predračun` emails (never on login magic links).

---

## 4. Security Threat Model & Hardening Requirements

| #      | Threat / Vulnerability                                         | Impact                                                                                                                                                                                       | Proposed Mitigation                                                                                                                                                                                                                                                                                                                                                  |
| :----- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S1** | **Account Takeover (ATO) & Pollution via Silent B2C Accounts** | Entering a victim's email on unpaid SEPA floods their `/racun`; auto-logging in on Stripe return would let an attacker hijack a B2B Studio account by paying 9,90 € with the victim's email. | **Never** auto-create a Better Auth session cookie on Stripe return. Only bind/create passwordless `user_id` **after `payment_state = 'paid'`**. Accessing `/racun` always requires inbox proof (magic link / Passkey).                                                                                                                                              |
| **S2** | **Multi-Trigger Race Condition (Duplicate Legal Invoices)**    | Stripe return, Stripe webhook, Revolut polling, and Admin button firing concurrently could issue two sequential FURS-fiscalized invoices for one payment.                                    | Single transactional `markOrderPaidAndFulfill` using `SELECT ... FROM ops.order_ext WHERE id = $1 FOR UPDATE` + `WHERE payment_state <> 'paid'`, plus deterministic `core.job_queue` dedupe keys (`minimax-invoice:<orderId>`, `order-paid:<orderId>`).                                                                                                              |
| **S3** | **Signed URL Token Leakage**                                   | `?order=...&token=...` leaks via `Referer`, browser history, Caddy logs, and Sentry traces; non-expiring tokens grant indefinite unauthorized access.                                        | Dedicated `ORDER_TOKEN_SECRET` (separate from `BETTER_AUTH_SECRET`), HMAC-SHA256 + `timingSafeEqual`, bound to `(orderId, parcelEid, exp)` with **14–30 day TTL**; `Referrer-Policy: no-referrer` and `Cache-Control: private, no-store` on `/analiza`, `/racun`, and export routes; scrub `token` in Sentry & proxy logs.                                           |
| **S4** | **Unauthenticated SEPA Proforma DoS**                          | Bots calling `POST /api/checkout` (`bank_transfer`) burn PDF CPU, fill RustFS, and destroy Resend SPF/DKIM/DMARC reputation.                                                                 | Enforce **Cloudflare Turnstile** + IP/email sliding-window rate limits on checkout and magic-link login; scheduled 30-day worker purge for expired unpaid SEPA `Predračun` PDFs.                                                                                                                                                                                     |
| **S5** | **Control Plane & Banking Credential Compromise**              | Compromised admin endpoint or over-privileged Revolut key could mark unpaid orders `paid` or drain funds.                                                                                    | `apps/control-plane` strictly behind Cloudflare Zero Trust + Authentik MFA (no public DNS). Require explicit confirmation payload (`orderId`, expected EUR, bank ref) + immutable audit log. Revolut API key strictly **`READ`-only**. Production fail-fast boot check if `BETTER_AUTH_SECRET`, `ORDER_TOKEN_SECRET`, or `STRIPE_WEBHOOK_SECRET` is missing/default. |
| **S6** | **Direct S3 URL Bypass & Invoice Data Loss**                   | Direct S3 URLs bypass 12-month expiry/entitlement checks; unbacked VM storage risks losing 10-year statutory invoice archives.                                                               | 100% private RustFS buckets; stream all files via authenticated Next.js routes (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`). Separate daily encrypted off-box backup for `invoices/`.                                                                                                                  |
| **S7** | **Refunds, Chargebacks & FURS Outage Drift**                   | Refunded/disputed orders retain download access; silent Minimax/FURS worker failures miss the 2-working-day fiscalization deadline.                                                          | Handle Stripe `charge.refunded` and `charge.dispute.created` to immediately revoke access and alert admin/issue `Dobropis`. Exponential backoff + urgent alert if `minimax.issue_invoice` fails for >2 hours.                                                                                                                                                        |

---

## 5. Blind Architectural Review Task for Claude (Sonnet / Opus)

> **Copy and paste the prompt below along with this document into Claude Sonnet or Claude Opus:**

```markdown
You are acting as a Principal Security & Systems Architect conducting a **blind architectural review** of the attached specification (`S69_BILLING_ACCOUNTS_OPN_ARCHITECTURE_REVIEW.md`) for **Geopodatki.si** (a Slovenian B2C + B2B SaaS & spatial data platform). You do not have access to the codebase — evaluate the design, state machines, legal/accounting flows, and security posture strictly from this document.

Please provide a direct, critical, no-fluff review answering the following:

1. **Architecture & State Machine Gaps:**
   - Are there any subtle failure modes, edge cases, or split-brain states in the 4-flow Hybrid Invoicing model (B2C Card, B2C SEPA, B2B Card Subscription, B2B SEPA Subscription) or in `markOrderPaidAndFulfill`?
   - Critique the decision to use Hybrid Invoicing (local `Predračun` + QR, Minimax strictly on `paid`) vs. Full-Minimax. Are there hidden operational or accounting costs we underestimated?

2. **Security & Abuse Review (Users + Servers):**
   - Audit Mitigations S1–S7. What attack vectors, privilege escalations, or data leaks are still open?
   - Specifically scrutinize: silent passwordless B2C account creation on `paid`, scoped URL tokens (`?order=...&token=...`), Revolut polling reconciliation (`RF` reference matching + partial/overpayment edge cases), and private RustFS streaming.

3. **Slovenian / EU Compliance & Payment UX:**
   - Review our handling of `LT06` Revolut IBAN + `RF` references + EPC QR vs. Slovenian UPN QR, FURS `ZDavPR` fiscalization (2-working-day rule), ZVPot-1 12-month frozen report retention vs. permanent `Račun` archive, and ZIERDED 2028 readiness.

4. **Deep OPN (`39,90 €`) Multi-Parcel Policy:**
   - Critique the partial-coverage rule (allowing `39,90 €` when e.g. 2 of 4 merged parcels have EUP coverage and 2 are culturally protected gardens, with pre-payment disclosure). Is this commercially fair and legally defensible, or does it create chargeback/support risk?

5. **Concrete Recommendations:**
   - Rank your findings by severity (**P0 Blocker**, **P1 High**, **P2 Nice-to-have**).
   - Provide exact design amendments we should fold into Sprint A and Sprint B before handing the blueprint to our implementation agents.
```
