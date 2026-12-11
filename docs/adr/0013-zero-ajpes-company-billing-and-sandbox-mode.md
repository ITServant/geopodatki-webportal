# ADR-0013: Zero-AJPES 3-Tier Company Search, 3-Level Billing & `PAYMENT_MODE=test|live` Sandbox Store Mode

## Status

Proposed (Target: Schema in `S43` via `0005_*.sql`; Storefront UI in `S44`; `admin.geopodatki.si` Manager in `S46`; Nightly FURS Sync & SEPA Dunning in `S47`).

## Context

`geopodatki.si` (operated by **`ECO-VIVO d.o.o.`**, `Krakovska ulica 35, 1000 Ljubljana`, Matična številka `3955109000`, Davčna številka `41827295`, `non_vat` regime per [ADR-0007](./0007-non-vat-regime.md)) serves both private individuals (B2C) and Slovenian/EU businesses (B2B). To support frictionless B2B checkout, statutory ZDDV-1 / ZDavPR invoicing ([ADR-0012](./0012-minimax-api-furs-fiscalization.md)), and safe end-to-end payment testing on production infrastructure without polluting live revenue or fiscal ledgers, three tightly coupled operational capabilities are required:

1. **Zero-AJPES Company Autocomplete & Tax-ID Resolution:** Paid AJPES APIs add unnecessary recurring cost and credential coupling. Slovenia's Financial Administration (FURS) publishes daily open-data registries of legal entities and VAT taxpayers (`fu.gov.si` / `podatki.gov.si`, 100 % free, zero API key), which can be paired with a local verified cache and the EU VIES REST API.
2. **3-Level Billing & Immutable Statutory Invoices:** Users often purchase both personally and on behalf of one or more companies, update their B2B billing entity for future subscription renewals, or need an unpaid SEPA proforma corrected before issuance — while ZDDV-1 and ZDavPR strictly forbid mutating already-issued/fiscalized invoices.
3. **Single-App Stripe Test Mode (`PAYMENT_MODE=test|live`):** Operators need to test full Stripe Checkout, webhooks, entitlements, and SEPA flows in a single deployed application without mixing sandbox orders into live `Prihodki (YTD)` or dispatching live Minimax/FURS fiscalization calls.

---

## Decision

### A. Zero-AJPES 3-Tier Company Search

Expose two public/authenticated lookup endpoints: `GET /api/company/search?q=...` (autocomplete) and `GET /api/company/by-tax-id/[taxId]` (exact resolution). Queries cascade through three tiers:

| Tier       | Latency   | Source                                         | Scope & Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :--------- | :-------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tier 1** | `< 5 ms`  | Local verified `ops.company` cache             | Previously verified B2B customer entities in `geopodatki_app`.                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Tier 2** | `< 15 ms` | Daily FURS Open Data CSV (`ops.furs_registry`) | Stored in `geopodatki_app` (migration `0005_s43_s48_*.sql`), indexed with a `pg_trgm` GIN index on normalized company name and exact indexes on 8-digit `tax_id` / `registration_no`. Synced nightly at `03:15 CET` by `apps/worker` **strictly from the public FURS legal-entity registry CSV** (_Davčni zavezanci — pravne osebe_, containing `davčna številka`, `matična številka`, `naziv`, `naslov`, and `zavezanec za DDV` flag — 100 % free, zero API key). |
| **Tier 3** | `~150 ms` | Live EU VIES REST fallback                     | `ec.europa.eu/taxation_customs/vies/rest-api/ms/SI/vat/{8digits}` (or EU member state prefix) when Tier 1 & Tier 2 miss on an exact tax/VAT ID lookup.                                                                                                                                                                                                                                                                                                             |

#### GDPR `s.p.` Guardrail

- **Legal entities** (`d.o.o.`, `d.d.`, `k.d.`, `zavodi`, `društva`, `občine`) are eligible for partial-name autocomplete as well as tax/registration ID lookup.
- **Sole proprietors (`s.p.`)** are **never ingested** into `ops.furs_registry` (preventing enumeration via `/api/company/by-tax-id/[taxId]`) and are **excluded from public name autocomplete**. They resolve **strictly by exact 8-digit tax number** (`GET /api/company/by-tax-id/[taxId]` via Tier 1 `ops.company` or Tier 3 EU VIES) with `/api/company/*` rate-limited to `30 req/min/IP`.

---

### B. 3-Level Billing & Statutory Invoice Management

Billing identity is modeled cleanly across three distinct levels so historical statutory records remain immutable:

1. **Customer Level (`ops.user_company`):**
   - Authenticated users can store multiple saved billing companies in `/racun` with one marked as default (`CREATE UNIQUE INDEX uq_user_company_default ON ops.user_company (user_id) WHERE is_default = true;`) for B2B purchases, while remaining able to toggle **"Kupujem kot fizična oseba"** (personal purchase) at checkout.
2. **Subscription Level (`ops.subscription.billing_company_id`):**
   - B2B recurring plans (`Pro`, `Pro+`, `Studio`) and `Projektna zaloga` credit packs reference `billing_company_id`.
   - Updating `billing_company_id` on a subscription applies **only to future renewals** and never mutates historical invoices.
3. **Order / Receipt Level (`ops.order_ext.billing_company_id` + immutable `billing_snapshot_json`):**
   - Every order freezes an immutable `billing_snapshot_json` payload (`CHECK (paid_at IS NULL OR billing_snapshot_json IS NOT NULL)`) at payment/issuance time (legal name, address, `tax_id`, `registration_no`, `is_vat_payer`, email) to satisfy ZDDV-1, ZDavPR, and 10-year retention rules. A PostgreSQL `BEFORE UPDATE` trigger on `ops.order_ext` blocks any mutation of `billing_company_id` or `billing_snapshot_json` once `paid_at IS NOT NULL` or `proforma_status = 'paid'`.
   - **Unpaid SEPA Proformas (`"SEPA nakazilo na račun podjetja"` + EPC QR `BCD` SCT slip):** May have their `billing_company_id` and `billing_snapshot_json` edited prior to payment confirmation and invoice issuance.
   - **Issued / Fiscalized Invoices:** Never mutated in place. Corrections are executed strictly via **credit note (`copytocreditnote`) + re-issuance** (see [ADR-0012](./0012-minimax-api-furs-fiscalization.md)).

#### Customer Vault & Lifecycle Loops

- **`/racun` (`Računi in predračuni`):** Self-service download vault serving issued invoices, SEPA proformas, and credit notes archived in RustFS (10-year retention).
- **7-Day Bundle Delta Upgrade:** Customers who purchased `pdf_report` (`14,90 €`) for a parcel can upgrade within 7 days to `bundle_pdf_dxf` (`19,90 €`) by paying the dynamically computed delta (`bundle_pdf_dxf.amount_eur - order.amount_paid_eur`, linked via `parent_order_id`).
- **SEPA Proforma Lifecycle (`apps/worker`):** Automated **Day-3 SEPA payment reminder** email (`racuni@geopodatki.si`, `Reply-To: podpora@geopodatki.si`) and **Day-10 auto-expiry** for unpaid proformas.

---

### C. Single-App Stripe Test Mode (`PAYMENT_MODE=test|live`)

A single deployment supports switching between Stripe Sandbox and Live mode via environment configuration:

- **Mode Resolution & Fail-Closed Precedence:** Explicit `PAYMENT_MODE` (`'test' | 'live'`) is primary; if unset, auto-detect `'test'` when `STRIPE_SECRET_KEY` starts with `sk_test_`. **Fail closed** on startup/checkout if `PAYMENT_MODE === 'live'` while `STRIPE_SECRET_KEY` starts with `sk_test_` (or vice versa).
- **Fail-Closed Live Fiscalization Guard (`ADR-0012`):** `PAYMENT_MODE=live` checkout is **strictly forbidden** unless `MINIMAX_ENABLED=true` **and** all required `MINIMAX_NUMBERING_ID_*`, `MINIMAX_PAYMENT_METHOD_ID_*`, and `MINIMAX_CASHIER_EMPLOYEE_ID` env vars are non-empty (return HTTP `503` and disable live checkout buttons if live mode is configured without fiscalization active).
- **Key Pair Selection:**
  - `PAYMENT_MODE=test` → `STRIPE_SECRET_KEY_TEST` + `STRIPE_WEBHOOK_SECRET_TEST`
  - `PAYMENT_MODE=live` → `STRIPE_SECRET_KEY_LIVE` + `STRIPE_WEBHOOK_SECRET_LIVE`
- **Webhook Livemode Assertion & Data Isolation (`is_test_mode`):**
  - `/api/checkout/webhook` must assert `event.livemode === (paymentMode === 'live')` (HTTP `400` on mismatch).
  - Propagate `is_test_mode boolean NOT NULL DEFAULT false` across `ops.order_ext`, `ops.credit_pack_balance`, `ops.subscription`, `ops.outbox`, `accounting.issued_invoice`, and `accounting.invoice_sequence`.
  - Live `Prihodki (YTD)` KPIs, VAT threshold monitors (`ops.revenue_ytd`), live Minimax/FURS fiscalization (`ADR-0012`), `accounting.invoice_sequence` increments, and SEPA live reconciler posting **strictly exclude/skip** `is_test_mode = true` records.
- **Operator & Customer Visibility:**
  - When `PAYMENT_MODE=test`, a crisp amber **`TESTNI NAČIN (Stripe Sandbox)`** banner is displayed on `/cenik`, checkout, and in the `admin.geopodatki.si` hero header.
- **Mandatory Stripe Setup Check:**
  - Configure a dedicated Webhook Endpoint URL **`https://geopodatki.si/api/checkout/webhook`** with distinct `whsec_` secrets for Test vs. Live (never reuse webhook secrets from other domains such as `zadnjeslovo.si`).
  - Before enabling `PAYMENT_MODE=live`, verify the live Stripe account legal entity matches **`ECO-VIVO d.o.o.`** and payout IBAN matches **`LT06 3250 0862 0796 3485`**.

---

## Consequences

- **Zero External Registry Fees:** Nightly FURS CSV ingestion + VIES fallback eliminates AJPES licensing costs while keeping autocomplete latency `< 15 ms`.
- **Single-Migration Schema Stability:** `ops.furs_registry`, `ops.user_company`, `billing_company_id`, `billing_snapshot_json`, `is_test_mode`, and `ops.order_ext` immutability triggers are consolidated into `packages/mod-ops/drizzle/0005_s43_s48_*.sql` alongside `packages/mod-accounting-minimax/drizzle/0002_s43_fiscal_artifacts_and_test_isolation.sql` in `S43` so later sprints require zero `mod-ops` or `mod-accounting-minimax` DDL changes.
- **Statutory Compliance:** Immutable `billing_snapshot_json` + credit-note re-issuance satisfies ZDDV-1 / ZDavPR auditability, while `is_test_mode` isolation prevents sandbox noise in accounting and `Prihodki (YTD)` metrics.
