# ADR-0012: Minimax API & FURS Fiscalization (ZDavPR) Dual-Path Invoicing Architecture

## Status

Proposed (Target: Sprint `S47`; `MINIMAX_ENABLED=false` until Owner Pre-Activation Gate is signed off; `0002_s43_fiscal_artifacts_and_test_isolation.sql` schema lands in `S43`).

## Context

`geopodatki.si` (operated by **`ECO-VIVO d.o.o.`**, `Krakovska ulica 35, 1000 Ljubljana`, Matična številka `3955109000`, Davčna številka `41827295`) operates under the Slovenian `non_vat` regime (_"Cena je končna. Nismo zavezanci za DDV."_, 94. člen ZDDV-1; see [ADR-0007](./0007-non-vat-regime.md)).

Under the Slovenian **Fiscal Verification of Invoices Act (ZDavPR)**:

1. **Card & Online Wallet Payments (Stripe: Card, Apple Pay, Google Pay, Link)** are treated as cash/cash-equivalent payments and **must be fiscalized in real time with FURS** (`ZOI`, `EOR`, and QR code on the issued invoice).
2. **Bank Transfers (`SEPA nakazilo na račun podjetja` / UPN)** are settled directly to the business bank account and are **exempt from FURS fiscalization**, requiring a separate non-fiscalized invoice numbering series. Payment slips use standard European **EPC QR (`BCD` SCT)** format (subject to accountant confirmation).

Foundational stubs already exist in:

- `packages/mod-accounting-minimax/src/client/minimax-client.ts` (`MINIMAX_TIER_A_CALL_LIMIT_24H = 900`, `assertZdavprEorGate`, `acquireMinimaxTokenSingleFlight`, `buildMinimaxOrderCallPlan`)
- `packages/mod-accounting-minimax/src/db/schema.ts` & `packages/mod-accounting-minimax/drizzle/0001_accounting.sql` (`accounting.invoice_sequence`, `allocateNextInvoiceNumber`)
- `packages/mod-accounting-minimax/src/invoice/non-vat-renderer.ts` (`NonVatInvoiceRenderer`, `NON_VAT_INVOICE_CLAUSE`)
- `apps/worker/src/minimax-outbox-worker.ts` (`processMinimaxAccountingOutbox`)
- `apps/worker/src/revolut-sepa-reconciler.ts` (bank transfer reconciliation)
- `apps/ui/src/app/api/checkout/webhook/route.ts` (Stripe webhook entrypoint)

This ADR defines the complete **Owner Pre-Activation Gate** and the **5-step automated Minimax API + FURS fiscalization pipeline** to move from `MINIMAX_ENABLED=false` sandbox mode to compliant live invoicing.

---

## Decision

### Section A — Owner & Administrative Checklist (Pre-Activation Gate)

Live invoicing (`MINIMAX_ENABLED=true`) MUST remain disabled until all four administrative gates are completed and verified:

1. **Dedicated FURS Fiscal Certificate (`.p12`):**
   - Submit _Zahtevek za pridobitev namenskega digitalnega potrdila za davčno potrjevanje računov_ via **eDavki** under ZDavPR.
   - Download the issued `.p12` certificate from the **MJU portal** using the reference number and password.
   - Store the `.p12` file and its passphrase in **Vaultwarden** (never commit to git or store unencrypted in repo files).

2. **Statutory Internal Act (_Interni akt_):**
   - Complete the official eDavki _Interni akt_ template defining:
     - **Business premise ID (_Oznaka poslovnega prostora_):** e.g. `SPLET` (confirm immovable premise vs. Type C movable premise with the accountant).
     - **Electronic device ID (_Oznaka elektronske naprave_):** `WEB1`.
     - **Sequential numbering rules:** Separate, gap-free sequential numbering for fiscalized invoices (`WEB1`) vs. non-fiscalized bank-transfer invoices.

3. **Minimax UI Setup:**
   - **Šifranti → Elektronske naprave:** Create device matching the _Interni akt_ (`SPLET` / `WEB1`), upload the `.p12` certificate + password, and click **_Davčno potrdi spremembe_** to register the business premise with FURS.
   - **Šifranti → Delavci:** Verify the issuing operator (`MINIMAX_CASHIER_EMPLOYEE_ID`) has a valid personal Slovenian tax number (_osebna davčna številka_).
   - **Šifranti → Številčenja:** Configure four separate numbering series:
     - **Fiscalized series (`WEB1`):** Used exclusively for Stripe Card / Apple Pay / Google Pay / Link orders (ZDavPR real-time fiscalization).
     - **Non-fiscalized series:** Used exclusively for confirmed SEPA / UPN bank transfers (exempt from FURS fiscalization).
     - **Fiscalized credit-note series (`MINIMAX_NUMBERING_ID_CREDIT_FISCAL`):** Used for refunds on fiscalized Stripe orders (linking to original `ZOI`/`EOR`; confirm `copytocreditnote` vs. `issueCancellation` with accountant before `S47`).
     - **Non-fiscalized credit-note series (`MINIMAX_NUMBERING_ID_CREDIT_SEPA`):** Used for refunds/cancellations on SEPA bank-transfer invoices.
   - **Šifranti → Plačilni načini & Artikli:** Map payment methods (fiscalized card/online vs. non-fiscalized bank transfer) and service SKUs under `non_vat` (`94. člen ZDDV-1`, per accountant confirmation).

4. **Minimax API Provisioning:**
   - Obtain `MINIMAX_CLIENT_ID`, `MINIMAX_CLIENT_SECRET`, `MINIMAX_USERNAME`, `MINIMAX_PASSWORD`, and `MINIMAX_ORG_ID`.
   - Query Minimax read endpoints once during provisioning to record the exact numeric IDs for:
     - `DocumentNumbering` → `MINIMAX_NUMBERING_ID_FISCAL`, `MINIMAX_NUMBERING_ID_SEPA`, `MINIMAX_NUMBERING_ID_CREDIT_FISCAL`, & `MINIMAX_NUMBERING_ID_CREDIT_SEPA`
     - `PaymentMethod` → `MINIMAX_PAYMENT_METHOD_ID_STRIPE` & `MINIMAX_PAYMENT_METHOD_ID_SEPA`
     - `Employee` → `MINIMAX_CASHIER_EMPLOYEE_ID`
     - `Item` → SKU mappings for `geopodatki.si` products
     - `Customer` → `MINIMAX_B2C_DEFAULT_CUSTOMER_ID` (shared generic B2C end-customer record)

---

### Section B — Dual-Path Automated Invoicing Architecture

#### 1. Dual-Path Rail Table

| Payment Rail                                                       | Trigger Event                                                                                  | Minimax Numbering Series                                       | FURS Fiscalization (ZDavPR)                        | Mandatory Invoice Artifacts                                                 |
| :----------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------- | :-------------------------------------------------------------------------- |
| **Stripe (Card, Apple Pay, Google Pay, Link)**                     | `checkout.session.completed` webhook (`apps/ui/src/app/api/checkout/webhook/route.ts`)         | **Fiscalized series (`WEB1`)** (`MINIMAX_NUMBERING_ID_FISCAL`) | **Yes — real-time** (treated as cash under ZDavPR) | `ZOI`, `EOR`, QR code, official Minimax PDF, `non_vat` clause               |
| **SEPA / UPN Bank Transfer** (`"SEPA nakazilo na račun podjetja"`) | Confirmed bank reconciliation (`apps/worker/src/revolut-sepa-reconciler.ts`) or manual confirm | **Standard non-fiscal series** (`MINIMAX_NUMBERING_ID_SEPA`)   | **No** (exempt from FURS fiscalization)            | Official Minimax PDF, `non_vat` clause (no `ZOI`/`EOR`), EPC QR (`BCD` SCT) |

> **Public Copy Rule:** Public UI pages (`/cenik`, checkout selector, `/pravno/*`) must never mention `"Revolut Business SEPA"` — always display **`"SEPA nakazilo na račun podjetja"`** (avoiding `"TRR"` where paired with `LT06...` IBAN).
>
> **Fail-Closed Live Fiscalization Guard:** `PAYMENT_MODE=live` checkout is **strictly forbidden** unless `MINIMAX_ENABLED=true` **and** all required `MINIMAX_NUMBERING_ID_*`, `MINIMAX_PAYMENT_METHOD_ID_*`, and `MINIMAX_CASHIER_EMPLOYEE_ID` env vars are non-empty (or before `S47` Minimax verification is signed off). Checkout must return HTTP `503` and disable live checkout buttons if live mode is configured without fiscalization active so a live card payment can never occur without ZOI/EOR fiscalization under ZDavPR. Likewise, `is_test_mode = true` sandbox orders must skip all Minimax API calls, `accounting.invoice_sequence` increments, and SEPA live reconciler posting.

#### 2. 5-Step Execution Pipeline (`packages/mod-accounting-minimax` + `apps/worker` + `apps/ui`)

1. **OAuth2 Token Manager (`packages/mod-accounting-minimax/src/client/minimax-auth.ts` + `minimax-client.ts`):**
   - Single-flight token acquisition and refresh (using Redis/in-memory cache with early refresh before expiry, coordinated with PostgreSQL advisory lock `MINIMAX_ADVISORY_LOCK_KEY`).
   - Enforces Minimax API rate limits: **`1,000` calls / 24 hours** (with **`900`-call circuit breaker** `MINIMAX_TIER_A_CALL_LIMIT_24H`) and **`20,000` calls / month** per organization.
   - **Fiscal Overflow Rule:** The `900`/24h Tier-B `IssuedInvoicePosting` aggregate fallback applies **only** to non-fiscal SEPA/accounting postings. Fiscalized Stripe invoices hitting the `900`/24h circuit breaker must queue in `accounting.fiscal_retry_queue` for individual `ZOI`/`EOR` issuance within the 48-hour ZDavPR window (never aggregated).

2. **Customer Resolution:**
   - **B2C orders:** Reuse `MINIMAX_B2C_DEFAULT_CUSTOMER_ID` (zero extra `POST Customer` API calls).
   - **B2B orders** (company name / tax ID provided): Search Minimax `Customer` by Slovenian tax number (`SI...` / 8-digit ID) and `POST Customer` **only** if missing.

3. **Draft & Official Issuance (`IssuedInvoice`):**
   - **Step 1 (`AddIssuedInvoice`):** `POST` draft invoice with `Customer`, `DocumentNumbering` (`MINIMAX_NUMBERING_ID_FISCAL` vs. `MINIMAX_NUMBERING_ID_SEPA`), `DateIssued`, `DateDue`, `DateTransaction`, `Employee` (`MINIMAX_CASHIER_EMPLOYEE_ID`), `IssuedInvoiceRows`, and `IssuedInvoicePaymentMethods` (`MINIMAX_PAYMENT_METHOD_ID_STRIPE` vs. `MINIMAX_PAYMENT_METHOD_ID_SEPA`), plus `non_vat` clause (`94. člen ZDDV-1`).
   - **Step 2 (`CustomActionIssuedInvoice`):** Invoke `actionName=issueAndGeneratepdf`. Minimax assigns the gap-free sequential invoice number, signs and submits to FURS in real time (for fiscalized series), embeds `ZOI`, `EOR`, and QR code, and returns the official PDF binary.

4. **10-Year Archiving & Resend Delivery:**
   - Persist official invoice number, `invoice_series`, `ZOI`, `EOR`, `minimax_invoice_id`, `credit_note_of`, `is_test_mode`, and the **unaltered** Minimax PDF binary (`pdf_object_key`) in **RustFS** + PostgreSQL (`accounting.issued_invoice` via `0002_s43_fiscal_artifacts_and_test_isolation.sql` / `ops.order_ext`) for **10-year statutory retention**.
   - Attach the official Minimax PDF to the Resend confirmation email sent from **`racuni@geopodatki.si`** with **`Reply-To: podpora@geopodatki.si`**.

5. **Idempotency, 48-Hour FURS Outage Monitoring & Refunds:**
   - **Idempotency Guard:** Enforce a unique constraint / idempotency key on `stripe_payment_intent_id` / `order_id` (`ops.accounting_outbox.idempotency_key`) so Stripe webhook retries or worker restarts never issue duplicate invoices.
   - **48-Hour FURS Outage Monitoring:** Inspect `EOR` immediately after `issueAndGeneratepdf` on Stripe orders. If `EOR` is empty (FURS endpoint outage), persist the `ZOI`-only state, raise a **high-priority alert banner in `admin.geopodatki.si`** (`apps/control-plane`) and send an admin email so statutory confirmation completes within the **2-working-day (48h) ZDavPR window**.
   - **Refunds / Credit Notes (`charge.refunded`):** On Stripe `charge.refunded` webhook, invoke `CustomActionIssuedInvoice` with `actionName=copytocreditnote` (or `issueCancellation` / `copyToReverse` per accountant confirmation before `S47`) using `MINIMAX_NUMBERING_ID_CREDIT_FISCAL` (linking original `ZOI`/`EOR`) or `MINIMAX_NUMBERING_ID_CREDIT_SEPA`, issue the credit note PDF, archive in RustFS + PostgreSQL (`credit_note_of`), and email to the buyer from `racuni@geopodatki.si`.

#### 3. Required Environment Variables

```env
MINIMAX_API_BASE_URL=https://moj.minimax.si/SI/API
MINIMAX_CLIENT_ID=
MINIMAX_CLIENT_SECRET=
MINIMAX_USERNAME=
MINIMAX_PASSWORD=
MINIMAX_ORG_ID=
MINIMAX_NUMBERING_ID_FISCAL=
MINIMAX_NUMBERING_ID_SEPA=
MINIMAX_NUMBERING_ID_CREDIT_FISCAL=
MINIMAX_NUMBERING_ID_CREDIT_SEPA=
MINIMAX_PAYMENT_METHOD_ID_STRIPE=
MINIMAX_PAYMENT_METHOD_ID_SEPA=
MINIMAX_CASHIER_EMPLOYEE_ID=
MINIMAX_B2C_DEFAULT_CUSTOMER_ID=
MINIMAX_ENABLED=false
```

---

## Consequences

- **Compliance:** Full ZDavPR real-time fiscalization for Stripe card/wallet payments while keeping SEPA/UPN bank transfers on a clean non-fiscalized series.
- **API Budget:** Reusing `MINIMAX_B2C_DEFAULT_CUSTOMER_ID` and `issueAndGeneratepdf` keeps normal B2C orders to **2 API calls/order**, safely within the `900`/24h circuit-breaker threshold and `20,000`/month org cap.
- **Auditability:** Unaltered official Minimax PDFs are archived for 10 years in RustFS + PostgreSQL and delivered via Resend (`racuni@geopodatki.si`).

## Reversal Cost

Low: `MINIMAX_ENABLED=false` cleanly keeps the existing outbox in `sandbox_noop` mode for `PAYMENT_MODE=test` while blocking `PAYMENT_MODE=live` checkout (HTTP `503`) until administrative gates and Minimax fiscalization are verified.
