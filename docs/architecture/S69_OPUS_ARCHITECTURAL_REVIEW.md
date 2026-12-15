# S69 — Opus Adversarial Architectural & Security Review

**Document ID:** `S69-OPUS-REVIEW`
**Reviews:** [`S69_BILLING_ACCOUNTS_OPN_ARCHITECTURE_REVIEW.md`](./S69_BILLING_ACCOUNTS_OPN_ARCHITECTURE_REVIEW.md)
**Date:** 2026-12-15
**Method:** I challenged every assumption in the S69 document and checked it against the current codebase, read-only. I read `apps/ui`, `apps/worker`, `apps/control-plane`, `packages/mod-ops`, `packages/mod-cadastre` and `packages/mod-accounting-minimax`. I skipped `.next/`, `dist/`, `node_modules/` and `*.map`. I did **not** query any database, so data-level hypotheses (§4) come with diagnostic SQL rather than conclusions.
**Severity scale:** **P0** = exploitable or legally non-compliant now, fix before more revenue · **P1** = will break in production / audit · **P2** = hardening.

> [!IMPORTANT]
> S69 was written as a _blind_ review ("No Codebase Access Required"), and it shows. It describes a **target** architecture (`markOrderPaidAndFulfill`, `ORDER_TOKEN_SECRET`, `RF` references, async Minimax, Turnstile) as if parts of it already exist. **None of these exist in code today.** The current code has **three to four independent "mark paid" implementations** with different side effects. Two of them are **payment-bypass vulnerabilities**. Treat S69 §4 (S1–S7) as a wish list, not a description of mitigations already in place.

---

## 0. Top findings (ranked)

| #   | Sev    | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidence                                                                                                                                                                                                                                                                                                   |
| --- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | **P0** | **Payment bypass by Stripe `session_id` substitution.** The return-path reconciler trusts `?session_id=` from the URL. It marks _any_ `pending` order paid if that Stripe session is paid, and never checks `session.metadata.order_id` or the amount. Pay 9,90 € once, then reuse the session to unlock a 39,90 € order or a 139 € `pack_10` (credits are granted too).                                                                               | [reconcile-stripe-order.ts L124-L191](../../apps/ui/src/lib/reconcile-stripe-order.ts#L124-L191), callers [analiza page L156-L161](<../../apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/page.tsx#L156-L161>), [racun page L49-L54](<../../apps/ui/src/app/[locale]/(marcom)/racun/page.tsx#L49-L54>) |
| F2  | **P0** | **Order ID alone unlocks downloads.** `tokenValid = !input.orderToken \|\| …`, so dropping the `token` param skips HMAC verification entirely. The order UUID becomes the bearer credential, and it leaks via Stripe metadata, ops-alert emails, the SEPA reference prefix, logs, and `Referer` headers.                                                                                                                                               | [analiza-export-gate.ts L360-L366](../../apps/ui/src/lib/analiza-export-gate.ts#L360-L366)                                                                                                                                                                                                                 |
| F3  | **P0** | **The charged amount is never stored on the order.** Stripe charges `amountEur` (after promo or 7-day delta), but the Minimax `Račun` (webhook), the Revolut matcher and the emails all use `pricing.price_version.amount`. Result: **fiscalized invoices for the wrong amount**, and discounted SEPA orders that can never auto-match.                                                                                                                | [checkout/route.ts L503-L537, L866](../../apps/ui/src/app/api/checkout/route.ts#L503-L537), [webhook L216-L266](../../apps/ui/src/app/api/checkout/webhook/route.ts#L216-L266), [revolut-sepa-reconciler.ts L69-L125](../../apps/worker/src/revolut-sepa-reconciler.ts#L69-L125)                           |
| F4  | **P0** | **Invoice numbering is neither atomic nor gap-free.** `SELECT … FOR UPDATE` runs on an autocommit pool, so the lock is released immediately. Invoice numbers are allocated _before_ the Minimax call and never persisted. There is an ad-hoc fallback number `WEB1-2026-ABC123`. `INSERT … ON CONFLICT (invoice_number) DO NOTHING` silently drops the local record of a Minimax invoice that _was_ fiscalized. The sequence PK ignores `fiscal_year`. | [schema.ts L78-L105](../../packages/mod-accounting-minimax/src/db/schema.ts#L78-L105), [minimax-outbox-worker.ts L145-L201](../../apps/worker/src/minimax-outbox-worker.ts#L145-L201)                                                                                                                      |
| F5  | **P0** | **Webhook dedupe runs before processing.** The event row is inserted first. If processing throws (DB blip, Minimax timeout), Stripe's retry is answered `deduplicated: true` and **fulfilment is lost for good**. Minimax and FURS are also called **synchronously inside the webhook**, which contradicts S69's "Golden Rule".                                                                                                                        | [webhook L162-L173, L232-L317](../../apps/ui/src/app/api/checkout/webhook/route.ts#L162-L317)                                                                                                                                                                                                              |
| F6  | **P0** | **The 10-year invoice archive doesn't exist.** `pdf_object_key` is computed (`invoices/YYYY/N.pdf`), but the `pdfBase64` returned by Minimax is **never uploaded**. When Minimax is in sandbox/noop mode, outbox rows are marked `synced` with **no invoice issued at all**.                                                                                                                                                                           | [webhook L284-L291](../../apps/ui/src/app/api/checkout/webhook/route.ts#L284-L291), [minimax-outbox-worker.ts L85-L86, L177-L227](../../apps/worker/src/minimax-outbox-worker.ts#L85-L227)                                                                                                                 |
| F7  | **P0** | **Admin "mark paid" (PATCH) has no state or method guard.** It marks _any_ order paid: card orders, `refunded` orders, test orders. It takes no expected amount or bank reference, and it resets credit packs.                                                                                                                                                                                                                                         | [control-plane orders/route.ts L172-L227](../../apps/control-plane/src/app/api/ops/orders/route.ts#L172-L227)                                                                                                                                                                                              |
| F8  | **P1** | **Refund handling targets the wrong order.** Charge objects carry no `metadata.order_id`, because `payment_intent_data[metadata]` is never set. The fallback refunds "latest order of this Stripe customer", and guest buyers have no customer. Partial refunds are treated as full. An out-of-order `checkout.session.completed` can flip `refunded` back to `paid`. There is no `charge.dispute.*` handling.                                         | [webhook L514-L607](../../apps/ui/src/app/api/checkout/webhook/route.ts#L514-L607), [checkout L859-L884](../../apps/ui/src/app/api/checkout/route.ts#L859-L884)                                                                                                                                            |
| F9  | **P1** | **Deep-OPN eligibility uses three different predicates** (map name heuristic, page with four ANDed conditions, checkout SQL COUNT). Checkout **fails open** to the _client-supplied_ `municipality` when the GEO pool is unavailable.                                                                                                                                                                                                                  | §4                                                                                                                                                                                                                                                                                                         |
| F10 | **P1** | **SEPA reference is `SI00 <8 hex>`, not ISO 11649 `RF`,** and it sits in the EPC QR _structured creditor reference_ field, which must be RF. Production silently falls back to a placeholder IBAN `LT00 3250 0000 0000 0000` when the env var is missing.                                                                                                                                                                                              | [checkout L743-L764](../../apps/ui/src/app/api/checkout/route.ts#L743-L764)                                                                                                                                                                                                                                |
| F11 | **P1** | **`ORDER_TOKEN_SECRET` does not exist.** Order tokens, PDF tokens and promo cookies all share `PROMO_SIGNING_SECRET \|\| BETTER_AUTH_SECRET`. Parcel binding is optional, and the token is handed to Stripe inside `success_url`.                                                                                                                                                                                                                      | [order-access-token.ts](../../apps/ui/src/lib/order-access-token.ts), [pdf-token.ts](../../apps/ui/src/lib/pdf-token.ts), [checkout L819-L855](../../apps/ui/src/app/api/checkout/route.ts#L819-L855)                                                                                                      |
| F12 | **P1** | **No Turnstile anywhere.** The checkout rate limiter is in-memory and per-replica, and it trusts `cf-connecting-ip` without checking that the request actually came through Cloudflare. Promo codes are **consumed when the order is created**, before payment. Companies can be **created or attached by tax number without authentication**, and a client-supplied `companyId` is accepted with no ownership check.                                  | [checkout L43, L135, L515-L591](../../apps/ui/src/app/api/checkout/route.ts#L135-L591), [rate-limit.ts L8-L26](../../apps/ui/src/lib/rate-limit.ts#L8-L26)                                                                                                                                                 |

---

## 1. Blind spots & architectural flaws in the S69 plan

### 1.1 The state machine S69 describes vs. what exists

S69 §3.2 and S2 assume one transactional `markOrderPaidAndFulfill`. Today there are **four writers** of `payment_state='paid'`, each doing a different subset of the side effects:

| Trigger                              | File                         | Guard                                 | Invoice                        | Credits / Sub                                                        | Email                                      | `paid_at`      | Amount check                            |
| ------------------------------------ | ---------------------------- | ------------------------------------- | ------------------------------ | -------------------------------------------------------------------- | ------------------------------------------ | -------------- | --------------------------------------- |
| Stripe return (`/analiza`, `/racun`) | `reconcile-stripe-order.ts`  | `WHERE payment_state='pending'`       | ❌ none                        | ✅ pack reset (even when the UPDATE affected 0 rows), sub activation | ✅ receipt **plus an unwanted magic link** | ✅             | ❌ **(F1)**                             |
| Stripe webhook                       | `checkout/webhook/route.ts`  | ❌ **none** (`WHERE order_id=$1`)     | ✅ synchronous Minimax         | ❌ no credit grant                                                   | ✅ receipt + ops alert                     | ✅             | ❌                                      |
| Revolut poller                       | `revolut-sepa-reconciler.ts` | `WHERE awaiting_bank_transfer`        | ✅ via `ops.accounting_outbox` | ❌                                                                   | ✅                                         | ❌ **not set** | ✅ exact (against the wrong amount, F3) |
| Admin POST                           | control-plane `orders` POST  | `payment_method='bank_transfer'` only | via command bus (unverified)   | ❌                                                                   | ?                                          | ✅             | ❌                                      |
| Admin PATCH                          | control-plane `orders` PATCH | ❌ **none**                           | via command bus                | ✅ pack + sub                                                        | ?                                          | ✅             | ❌                                      |

Consequences:

- **Card orders paid only via the return path never get a `Račun`.** This happens whenever the webhook was lost (F5). The return path issues no invoice and enqueues no outbox row. That is a ZDavPR violation.
- **Credit packs bought by card are only activated if the user lands on the return URL.** The webhook doesn't touch `credit_pack_balance`.
- **Revolut-paid orders have `paid_at IS NULL`.** Anything that filters on `paid_at`, such as revenue YTD (the ZDDV-1 §94 threshold) or the 12-month expiry, will be wrong.

### 1.2 Race conditions & distributed failure modes S69 doesn't cover

1. **Webhook ↔ return-path race on credit packs.** The return path reads `pending`, the webhook sets `paid`, the user consumes a credit, and then the return path runs `credits_remaining = credits_total` unconditionally. Credits come back. The fix is to make every side effect conditional on `RETURNING` from the _same_ state-transition statement.
2. **Duplicate Minimax invoices.**
   - The webhook does `SELECT … issued_invoice WHERE order_id` and then calls Minimax with no lock. Two concurrent deliveries (e.g. `checkout.session.completed` plus a manual replay with a different event id, or two app replicas) both see "none".
   - The outbox worker has no `FOR UPDATE SKIP LOCKED` and no `status='processing'` claim, so two worker replicas or overlapping ticks both process the same row.
   - If Minimax succeeds but the subsequent `INSERT`/`UPDATE` fails, the row stays `pending` with `invoice_number NULL`. The retry **allocates a new number and fiscalizes again**: a second legal invoice for one payment.
3. **Retry storm / poison message.** The outbox picks `pending,failed` rows ordered by `created_at` with `LIMIT 25` and no backoff column (`next_attempt_at`). Eight failing rows retry every tick, and 25 poison rows starve every newer invoice. FURS's 2-working-day clock keeps running.
4. **Partial-failure matrix that S69 asks about but doesn't solve:**

   | Committed                | Failed                        | Current behaviour                                                                                                              | Required behaviour                                                                                                                                        |
   | ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `paid`                   | Minimax call                  | webhook → `fiscal_retry_queue`; return path → **nothing**                                                                      | outbox row written **in the same tx** as `paid`                                                                                                           |
   | `paid` + Minimax `Račun` | local `issued_invoice` insert | duplicate on retry (above)                                                                                                     | persist `invoice_number` + `minimax_request_id` **before** the call; on retry, look the invoice up in Minimax by external reference instead of re-issuing |
   | `paid` + `Račun`         | S3 upload                     | never attempted (F6)                                                                                                           | separate job `invoice.archive_pdf` (idempotent by `invoice_id`), re-fetching the PDF from Minimax if needed                                               |
   | `paid` + `Račun` + PDF   | email enqueue                 | return path: `email_sent_at` is claimed in a separate statement **before** enqueue, so a failure means the email is never sent | enqueue in the same tx as the claim, or derive "sent" from `core.job_queue` state                                                                         |

5. **Stripe event ordering.** Stripe doesn't guarantee delivery order. `charge.refunded` can arrive before `checkout.session.completed`, and the unguarded webhook UPDATE then **resurrects** a refunded order. `customer.subscription.updated` with an older `current_period_end` can overwrite a newer one. Guard with monotonic transitions plus `event.created` comparison.
6. **`invoice.paid` (B2B renewals)** only flips flags. It doesn't extend quota, doesn't issue a Minimax `Račun`, and doesn't check the amount. `mapStripeSubStatus` maps unknown statuses (`paused`, future additions) to **`active`**, which is fail-open.
7. **The "unpaid SEPA purge" vs. late payments.** S69 S4 purges expired `Predračun` after 30 days. People pay late, and Revolut will show a transfer referencing an order that no longer looks `awaiting_bank_transfer`. Today the poller ignores it silently: **money received, nothing delivered, no alert**. The same goes for duplicate payments (the second transfer is ignored) and partial or overpayments (logged only).
8. **Reference collisions.** The 8-hex prefix gives 32 bits, and the `Map` silently overwrites on collision. Collisions are rare, but the bigger problem is that the prefix is **not a checksummed reference**, so a customer typo can match a different order of the same price.
9. **Test/live bleed.** The webhook sets `is_test_mode` only when it's true (`CASE WHEN $4 THEN true ELSE is_test_mode`). The reconcile path ignores `livemode` entirely.

### 1.3 Critique of the Hybrid Invoicing decision

The decision is **right**: keeping proformas out of Minimax and keeping Minimax off the synchronous path. But S69 underestimates three costs:

- **Two numbering authorities.** The code allocates `WEB1`/`SEPA` numbers locally _and_ Minimax assigns its own `invoiceNumber`, and the code stores Minimax's. Pick **one**. Recommendation: let **Minimax** own legal numbering. Locally store only `minimax_document_id` and an idempotency key (`external_ref = order_id`). Delete `allocateNextInvoiceNumber` from the legal path. If FURS ZOI is computed locally, the numbering must match the registered premise/device (`poslovni prostor` / `elektronska naprava`) series. That is another reason to let Minimax do it.
- **Local `Predračun` is still a document a customer may pay against.** It must carry the same seller identification, the non-VAT clause and a clear _"to ni račun"_ label. Its numbering should be visibly distinct (`PR-…`) so accountants never confuse it with a `Račun`.
- **Reconciliation burden.** With no Minimax proforma, the accountant has no in-ERP view of receivables. Provide a monthly CSV/XLSX export (open proformas, paid-unmatched bank lines, refunds), or the accountant will rebuild it by hand.

### 1.4 Other S69 assumptions that don't hold

- _"Stripe customer invoice emails disabled to prevent duplicates."_ That covers Stripe _receipts_ too. Make sure Stripe receipts are off **and** your own receipt is guaranteed (it isn't, per §1.2-4).
- _"Revolut key strictly READ-only."_ The reconciler uses a static `REVOLUT_API_TOKEN` bearer. Revolut Business API access tokens are short-lived (~40 min) and refreshed via a JWT client assertion, so verify that rotation exists. Either way it is a bank credential sitting in the worker env. Scope it to read, restrict the source IP if Revolut supports it, and keep it out of `apps/ui`.
- _"Never auto-create a session on Stripe return."_ That holds today. But the return path **does** call `signInMagicLink` to the buyer email (L248-L264). This is the root of the "poslovni račun" bug, and it's also an email-bombing primitive whenever `email_sent_at` resets.

---

## 2. Security & abuse audit (code-verified)

### 2.1 Payment integrity (P0)

**F1 — session substitution.** Attack:

1. Buy `dxf_only` (9,90 €) and note session `cs_live_A` from the success URL.
2. Start a `pack_10` / `bundle_deep_opn` checkout (order `B`) and abandon it on Stripe.
3. Open `/racun?order=B&session_id=cs_live_A`.
4. `reconcileOrderOnReturn` fetches `cs_live_A`, sees `payment_status=paid`, marks `B` paid, grants credits, and sends the receipt.

**Fix:** never accept `session_id` from the client for authorization. Fetch with `row.stripe_session_id` only, and require `session.metadata.order_id === orderId`, `session.amount_total === order.amount_charged_cents`, `session.currency === 'eur'`, and `session.livemode === expectedMode`. Better still: the return path should only **read** state and may enqueue a `stripe.reconcile_order` job keyed by order id. Only one function (§5.1) transitions state.

**F2 — token optional.** Make `orderToken` **mandatory** whenever `orderId` is used, and reject any `orderId` with no token. Also bind the token to the order's _stored_ `parcel_eid` (or the bundle's eid set), not to whatever `candidateEids` the URL implies. The `parcel_eid IS NULL AND sku NOT IN (single-parcel skus)` branch lets **any multi-parcel or B2B order id unlock arbitrary parcels**. Remove it, and use quota/subscription checks for B2B.

### 2.2 Passwordless B2C account creation / linking (ATO, enumeration, tenant leaks)

| Risk                                                     | Current state                                                                                                                                              | Required control                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ATO via "bind order to existing user by email" (planned) | Not implemented. Orders bind only to `sessionUserId` at checkout.                                                                                          | Bind `order.user_id` **only** after an inbox-proof event (magic-link click) by a user whose verified email equals `buyer_email_normalized`. Never auto-bind to an _existing_ B2B user from a guest checkout. Show the order as "claimable" until it's verified.                                    |
| Account pollution / email bombing                        | Any visitor can trigger SEPA instructions (and the return-path magic link) to any email.                                                                   | Turnstile + per-email/day cap (e.g. 3) + suppression list (already present: `email_suppressions`). Never send a login link as a side effect of payment.                                                                                                                                            |
| Email enumeration                                        | Checkout responses don't reveal account existence. ✅                                                                                                      | Keep magic-link request responses constant-time and constant-text.                                                                                                                                                                                                                                 |
| B2B tenant boundary                                      | Unauthenticated checkout **reuses an existing `ops.company` by tax number** and **accepts a client `companyId` UUID** with no ownership check (L541-L591). | `companyId` is accepted only if `ops.user_company(user_id=session, company_id)` exists. Guests may submit a billing snapshot only, never link to a company row. Company rows created by guests stay `pending` and are never used for quota or invoice identity until claimed by a verified member. |
| Delta-upgrade abuse                                      | The 7-day bundle delta matches on `buyerEmail` alone (L486-L490).                                                                                          | Match on `user_id` or a valid order token for `upgradeFromOrderId`, never on an email the attacker typed.                                                                                                                                                                                          |
| Top-up gating                                            | "Any paid parent SKU order in the last 366 days", not an _active_ subscription.                                                                            | Check `ops.subscription.status IN ('active','trialing')` and the period end.                                                                                                                                                                                                                       |
| First-user auto-admin (control plane)                    | If `user` has exactly one row and no admins, that user is promoted (operator-auth L256-L275).                                                              | Remove it. Bootstrap admins via a one-off CLI/SQL migration. A TOFU admin that depends on Zero Trust is a latent backdoor if the origin is ever reachable directly.                                                                                                                                |

### 2.3 Signed order tokens

- **Secret separation:** introduce `ORDER_TOKEN_SECRET` (≥32 bytes, required in prod), with key-id rotation (`v1.<kid>.<payload>.<sig>`). Today one compromised secret forges promo cookies, PDF tokens **and** order tokens.
- **Domain separation:** prefix the HMAC input with a purpose string (`"order-access:v1|"`), so a PDF token can never verify as an order token even if the formats collide later.
- **TTL:** currently 7 days, while S69 says 14–30. Recommendation: the **URL token lives ≤ 72 h** and is single-purpose. Long-term access goes through the account (`/racun`) after inbox proof. Emailed links should carry a short-lived token that, when opened, **exchanges** itself for an `HttpOnly; Secure; SameSite=Lax; Path=/analiza` order-access cookie and redirects to the clean URL (no `token` in the address bar, history, or `Referer`).
- **Leakage paths verified in code:**
  - `success_url` with the token is **stored by Stripe** (dashboard, events, logs). Put only `order` + `session_id` in `success_url` and mint the token server-side after verifying the session.
  - `Referrer-Policy` is `strict-origin-when-cross-origin` (next.config L77). That protects cross-origin requests, but same-origin navigations and subresource loads still send the full URL to _your own_ logs (Caddy/Coolify) and to Sentry breadcrumbs. Set `no-referrer` on `/analiza/**`, `/racun/**`, `/ponudba/**` and export routes.
  - `Cache-Control: private, no-store` is only configured for `/portal/**`. Add it for `/analiza/**`, `/racun/**`, the export routes (`dokument.pdf`, `skica.dxf`, `skica.gpkg`) and `/ponudba/[token]`.
  - Scrub `token`, `session_id`, `order` from Sentry `beforeSend` / `beforeBreadcrumb`, and from the proxy access-log format.
- **Revocation:** add `order_ext.access_revoked_at` (refund/dispute). The gate must check `payment_state='paid' AND access_revoked_at IS NULL AND (download_expires_at IS NULL OR > now())`.

### 2.4 RustFS / S3 streaming

- `s3-storage.ts` uses one `exports` bucket. Invoices and reports need **separate buckets/prefixes with separate credentials**. The UI process should have **read-only** access to `invoices/` (the worker writes). Enable object lock / versioning on `invoices/` for the 10-year retention (WORM), plus an off-box encrypted replica (S6).
- Streaming routes: `Content-Disposition: attachment; filename*=UTF-8''…`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Security-Policy: sandbox` for PDFs. Never redirect to presigned URLs. If presigning is ever used, set TTL ≤ 60 s and `response-content-disposition`.
- Object keys must not be derivable from public data. Use `invoices/<year>/<uuid>.pdf`, not `<invoiceNumber>.pdf`, so a misconfigured bucket ACL doesn't become an enumeration oracle.

### 2.5 Checkout abuse (SEPA DoS)

- **No Turnstile is implemented.** Add server-side Turnstile verification (`siteverify`, check `action`, `hostname`, single use) on `POST /api/checkout` when `paymentMethod='bank_transfer'` or when no session exists, and on magic-link requests.
- The rate limiter is an **in-process `Map`**. With N replicas the effective limit is N×20/min, and it resets on deploy. Move it to Postgres (`ops.rate_limit_bucket` with `INSERT … ON CONFLICT … RETURNING`) or Redis if one exists. Key on IP **and** normalized email **and** the `/64` IPv6 prefix.
- `getTrustedClientIp` trusts `cf-connecting-ip` unconditionally. If the origin is reachable without Cloudflare (Coolify sslip.io domain, direct IP:port), the header is spoofable. Either lock the origin to Cloudflare IP ranges or Cloudflare Tunnel only, or trust the header only when the remote address is in Cloudflare's ranges.
- **Promo codes are consumed when the order is created** (`consume: true` before Stripe or payment). Abandoned checkouts burn limited codes, and an attacker can exhaust a campaign. Reserve on create (`promo_reservation` with a 30-min TTL) and consume on `paid`.

### 2.6 Control-plane privilege boundaries

- ✅ The CF Access JWT is verified (iss/aud/exp/signature), the operator bearer is disabled in prod, and CSRF has a same-origin check.
- ❌ The **cookie-session path doesn't require a CF Access JWT** in production. If the origin is ever exposed, Zero Trust is bypassed and only Better Auth stands. In production, require **both** a valid `cf-access-jwt-assertion` **and** an admin session, and bind them (`cf.email === session.email`).
- ❌ `mark_bank_paid` takes only `orderId`. Require `{orderId, expectedAmountCents, bankReference, revolutTxId?, reason}` and verify `expectedAmountCents === order.amount_charged_cents` and `payment_state IN ('awaiting_bank_transfer','expired_unpaid')`. Write to an **append-only** `ops.payment_audit` table (revoke `UPDATE/DELETE` from the app role). Require a second operator for amounts > 200 € or for state `refunded` (four-eyes).
- ❌ Add a **production boot check** (S69 S5 proposes it, but it doesn't exist) for `ORDER_TOKEN_SECRET`, `STRIPE_WEBHOOK_SECRET`, `SEPA_RECIPIENT_IBAN` (must pass mod-97 and must not be `LT00…`), `CF_ACCESS_AUD`, and `MINIMAX_*` when `PAYMENT_MODE=live`.

---

## 3. Slovenian tax, fiscalization & accounting edge cases

> [!NOTE]
> These are engineering readings of the law. Confirm items marked ⚖️ with the certified accountant (`računovodja`) before go-live.

### 3.1 ZDavPR — what must be fiscalized

- **Card payments (Stripe) are cash transactions** (`gotovinsko poslovanje`) under ZDavPR, since payment cards count as "gotovina" for this purpose. So every card `Račun` needs a real-time ZOI/EOR from a FURS-registered business premise and electronic device. ⚖️ FURS has treated online-shop card payments as subject to verification. Confirm that the Stripe flow is registered as a premise in Minimax (the repo has `furs-registry-sync.ts`).
- **SEPA bank transfers (`TRR`) are not cash** and need no fiscal verification. Issue a normal `Račun` (`Nakazilo`) **without** ZOI/EOR. ⚠️ The outbox currently calls `addIssuedInvoiceAndFiscalize` for **both** methods. Confirm that Minimax skips FURS for `bank_transfer`, or you are fiscalizing non-cash invoices with the wrong payment-method code.
- **Timing:** the invoice must be issued when the supply occurs, which is the moment of payment and immediate digital delivery. The 2-working-day window only covers **subsequent submission after a FURS outage** of an invoice already issued with ZOI. It does **not** cover delaying issuance until Minimax is reachable. Implications:
  - The async model is acceptable only if the lag is minutes. Alert at **T+15 min** unsynced, page at **T+4 h**, and treat **T+1 working day** as a SEV-1 incident (not ">2 h", as S69 says).
  - During a long Minimax outage you still owe customers an invoice. Have a documented fallback: a numbered paper/backup book (`vezana knjiga računov`), or Minimax's offline issuance.
- **Invoice content (card):** ZOI, EOR, QR/barcode, premise/device IDs, operator tax number, time of issue. The current renderer line is `"geopodatki.si digitalna storitev"`, which is too generic. Use the SKU name and parcel identifiers (`k.o. 1720, parc. 19/4 – Poročilo PDF + DXF`), because the invoice must describe the supply.
- **Non-VAT clause:** every `Račun` _and_ `Predračun` must state _"DDV ni obračunan na podlagi prvega odstavka 94. člena ZDDV-1."_ Verify `NonVatInvoiceRenderer` emits it.
- **Threshold:** the small-business threshold (EUR 60,000 in a 12-month period since 2025 ⚖️) is measured over **any 12 consecutive months**, not the calendar year (migration `0007_revenue_ytd_calendar_year.sql` suggests calendar year). Revenue must count **charged** amounts (F3) and `paid_at` for every path (the Revolut path doesn't set it).

### 3.2 Cross-border blind spot (not in S69)

- **B2C buyers in other EU states** (e.g. Croatian or Austrian property buyers): electronically supplied services are taxed in the customer's state above the **EUR 10,000 EU-wide** cross-border threshold. Above it, the non-VAT status doesn't protect you, and OSS registration is required. ⚖️ Track `buyer_country` (billing address / card country / IP evidence, two non-contradictory pieces) from Sprint B on.
- **B2B buyers with an EU VAT ID:** a reverse-charge supply requires ECO-VIVO to hold a Slovenian VAT identification number for that purpose, and to file a recapitulative statement. ⚖️ Until that's clarified, **restrict company checkout to `SI` tax numbers** (the code already normalizes to `SI`, so enforce it explicitly).

### 3.3 ZIERDED 2028 / e-SLOG 2.0

- B2B invoices are currently rendered with `customerName: "Končni kupec"` (worker) or the buyer **email** (webhook), with **no tax number or address**. That is invalid for B2B today and can't be turned into an e-SLOG 2.0 document for 2028. Sprint B must pass the `billing_snapshot_json` (legal name, tax number, address) and **validate it at checkout** (mod-11 check on the SI tax number, optional VIES/AJPES lookup).
- ZIERDED's obligation runs through e-invoice exchange providers. Minimax can act as the sending channel, but the **receiver** must be addressable, so store `einvoice_recipient_id` / `iban` / `GLN` optionally per company.
- Keep the **snapshot frozen per invoice**. A company editing its address later must not change past invoices.

### 3.4 Revolut `LT06` IBAN, RF reference, EPC QR vs. UPN QR

- SEPA treats `LT` and `SI` IBANs identically for SCT. The issue is purely the **QR payload and reference standard**.
- **Use ISO 11649 RF references**, generated from a dedicated monotonically increasing `ops.payment_reference` sequence (e.g. `RF18 0000 1234 5`, mod-97 check digits). Don't use UUID prefixes. The checksum catches typos, and the poller should accept the reference with or without spaces and in the remittance text.
- **EPC QR (BCD v002):** line 10 = structured RF reference, line 11 = unstructured text. The code currently puts `SI00 XXXXXXXX` in the structured field, which is **invalid**, and strict banking apps will reject the QR. Line 9 (purpose) may be empty or `GDDS`.
- **UPN QR:** a Slovenian-domestic format whose payload includes the recipient IBAN and a reference that may be `RF…`. S69's claim that UPN QR can't encode an `LT` IBAN rests on one Minimax rendering choice, not on the spec. ⚖️ Empirically test **both** formats on NLB Klik, OTP banka, NKBM/OTP, Intesa Sanpaolo, Delavska hranilnica, Revolut, N26 and Wise. Render **EPC QR as primary** and UPN QR as secondary only if the tests pass.
- `SEPA_RECIPIENT_IBAN` must be validated at boot (mod-97, equals `LT063250…`), and the **recipient name must be the legal entity `ECO-VIVO d.o.o.`**, not `geopodatki.si` (current default). Name mismatch triggers Verification-of-Payee warnings under the EU Instant Payments Regulation (VoP has applied since Oct 2025). Expect buyers to abandon at a "name doesn't match" warning.

### 3.5 Refunds, credit notes (`Dobropis`), chargebacks

- A `Dobropis` must reference the original invoice number and date. For card-originated invoices it is **also fiscalized**, with negative amounts referencing the original ZOI. Partial refunds need a partial `Dobropis`. Use the Stripe `charge.refunded` `amount_refunded` delta, keyed by `refund.id`, not by order.
- **Disputes:** `charge.dispute.created` → revoke access immediately and freeze. Don't issue a `Dobropis` until the dispute is **lost** (`charge.dispute.closed` with `status=lost`), because a won dispute means the revenue stands.
- SEPA refunds are manual: an admin action that records the outgoing Revolut tx id and then issues the `Dobropis`.
- Never revoke access for a `Dobropis` that corrects only billing data (e.g. B2C→B2B re-issue). Model `credit_note_reason ∈ {refund, dispute_lost, rebill, error}`.

### 3.6 Retention: 12-month reports vs. 10-year invoices

- Invoices: **10 years after the end of the year** they relate to (ZDDV-1) ⚖️. They have to stay readable for the whole period, so archive the **Minimax PDF and the e-SLOG XML**. Current state: neither is archived (F6).
- The 12-month report archive is fine **only for orders placed after the terms change**. Orders placed under _"brez časovne omejitve"_ must be **grandfathered** (`download_policy = 'unlimited_legacy'`), because the terms can't change retroactively under consumer law.
- Store `zvpot1_waiver_accepted_at` + `terms_version` + IP/user-agent hash on the order. The waiver of the 14-day withdrawal right for digital content needs proof of express consent **and** acknowledgement, and it has to be confirmed on a durable medium (the receipt email).
- GDPR: frozen reports may contain personal data (owner, address). 12 months + deletion is defensible. Document it in the RoPA and run a deletion job (and log that it ran).

---

## 4. Deep OPN (39,90 €) & Ljubljana EUP parity (code-verified)

### 4.1 The three predicates in production today

| Surface                        | Predicate                                                                                                                                                                                                                                                    | Source                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Map badge `✓ OPN / EUP podprt` | `isMestnaObcinaOpnSupported(municipality)`: **name only**                                                                                                                                                                                                    | [MapPortalClient.tsx L3001-L3003](<../../apps/ui/src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx#L3001-L3003>), [format-si.ts L27-L36](../../apps/ui/src/lib/format-si.ts#L27-L36) |
| `/analiza` card enabled        | `resolver.hasDeepOpnCoverage && opnArticles.length>0 && analysis.zoning.opnRules.some(verbatim) && isCityMunicipalityName(summary.municipality)`                                                                                                             | [page.tsx L228-L232](<../../apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/page.tsx#L228-L232>)                                                                                                   |
| Resolver `hasDeepOpnCoverage`  | parcel∩zone (or DWithin 1 m), **first row by intersection area**, then `some(verbatim)` among **≤30** articles fetched for that zone's EUP + municipality-wide; **any exception → false**                                                                    | [deep-opn-resolver.ts L185-L195, L366-L375, L408-L421](../../packages/mod-cadastre/src/opn/deep-opn-resolver.ts#L185-L421)                                                                             |
| `/api/checkout`                | `COUNT(*) > 0` over parcel∩zone(1 m) ⨝ articles where `confidence='verbatim'` **and `valid_to` current**, `(eup_code IS NULL OR = z.eup_code)`, `z.is_city_municipality`; **if the GEO pool is null → `isCityMunicipalityName(<client body municipality>)`** | [checkout L288-L369](../../apps/ui/src/app/api/checkout/route.ts#L288-L369)                                                                                                                            |

**Contradictions this produces:**

1. **Map ≠ page** for every city-municipality parcel without verified articles. This is the reported bug.
2. **Checkout ≠ page, both ways:**
   - Checkout accepts as soon as _any_ municipality-wide verbatim article exists (`eup_code IS NULL`). In Ljubljana that means essentially **any parcel intersecting any EUP zone within 1 m**, including a park sliver adjacent to a residential EUP.
   - The page additionally requires `analysis.zoning.opnRules` (the evaluator pipeline) to contain a verbatim rule. So the page can disable a card that checkout would accept.
   - Conversely, the resolver's `LIMIT 30` without a `confidence` filter can truncate the verbatim rows, so the page says "no" while checkout says "yes".
   - The resolver applies no `valid_to` filter, so the page can show expired articles as "verified".
3. **Fail-open:** if `getGeoPool()` is null (env missing, pool exhausted at construction), checkout grants `bundle_deep_opn` purely from the client-supplied `municipality` string.
4. **Fail-silent:** the resolver's `catch {}` turns statement timeouts into "not covered". `ORDER BY ST_Area(ST_Intersection(z.geom, p.geom))` over Ljubljana's 2,013 complex EUP polygons is expensive. A geo-pool `statement_timeout` would produce **exactly** the intermittent "residential parcel shows no EUP" symptom.
5. **Multi-parcel semantics:** checkout counts across all eids (one covered parcel ⇒ accept). The page's partial disclosure depends on `coveredParcelNumbers`, but the resolver takes zone rows with `LIMIT 10` across _all_ parcels, so with >10 zone hits some covered parcels are mis-reported as uncovered.

### 4.2 Why `1720 / 19-4` diverges vs. `1740 / 1396` (hypotheses ranked by code evidence)

`1740 / 1396` (Tivoli park): the map shows the badge (name heuristic), and the page and checkout correctly reject because there's no verbatim coverage. **Pure map heuristic bug.**

`1720 / 19-4` (residential): the page rejects. S69 notes "nearest zone `TR-133` 19 m from the centroid". Candidates:

| #   | Hypothesis                                                                                                                                                                                                          | Why plausible                                                                                                              | Confirm with                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| H1  | **The resolver threw** (statement timeout / mixed-SRID error) and `catch` returned false                                                                                                                            | expensive `ST_Intersection` ordering; silent catch                                                                         | enable logging in the catch; run the query with `EXPLAIN ANALYZE` on the geo DB |
| H2  | **The parcel geometry is missing or stale.** 19/4 was re-parceled or merged (19/3+19/4 per S69) and `cadastre.parcels.geom` is NULL, or a newer KN snapshot has a new EID while `summary.eid` points at the old one | the page has a redirect for `newKoId/newParcelNumber`, so parcel lineage exists; `[summary.eid]` is passed to the resolver | Q1 below                                                                        |
| H3  | **The EUP layer has a gap** (roads or water not covered, or a partial MNVP import), so the parcel sits in a gap and the "19 m to centroid" is the nearest zone _edge_ across a road                                 | "nearest zone 19 m" wording implies a centroid-distance diagnostic, i.e. no intersection                                   | Q2/Q3                                                                           |
| H4  | **Zones intersect, but the top zone's EUP has no verbatim article within `LIMIT 30`**                                                                                                                               | articles query has no `confidence='verbatim'` filter before `LIMIT`                                                        | Q4                                                                              |
| H5  | **SRID / axis mismatch** for a subset (e.g. zones from a different import batch in 3912 D48/GK vs 3794 D96/TM; a ~400 m offset would explain a "near miss")                                                         | the resolver's `CASE WHEN $1<1000` shows SRID ambiguity is already handled ad hoc                                          | Q5                                                                              |

Diagnostic SQL (run read-only on `geopodatki_geo`):

```sql
-- Q1 parcel row(s), geometry validity, SRID
SELECT eid, ko_id, parcel_number, ST_SRID(geom), ST_IsValid(geom), ST_Area(geom), geom IS NULL AS no_geom
FROM cadastre.parcels WHERE ko_id = 1720 AND parcel_number IN ('19/3','19/4');

-- Q2 intersecting / nearby zones with true boundary distance
SELECT z.eup_code, z.municipality_code, ST_SRID(z.geom),
       ST_Intersects(z.geom, p.geom) AS hit,
       ST_Distance(z.geom, p.geom) AS edge_dist_m,
       ST_Area(ST_Intersection(z.geom, p.geom)) / NULLIF(ST_Area(p.geom),0) AS share
FROM cadastre.parcels p
JOIN cadastre.opn_eup_zones z ON ST_DWithin(z.geom, p.geom, 50)
WHERE p.ko_id = 1720 AND p.parcel_number = '19/4'
ORDER BY edge_dist_m;

-- Q3 coverage gap: is the parcel inside the union of Ljubljana EUPs?
SELECT ST_Area(ST_Difference(p.geom, ST_Union(z.geom))) AS uncovered_m2
FROM cadastre.parcels p, cadastre.opn_eup_zones z
WHERE p.ko_id = 1720 AND p.parcel_number = '19/4'
  AND z.municipality_code IN ('061','61') AND ST_DWithin(z.geom, p.geom, 100)
GROUP BY p.geom;

-- Q4 verbatim articles for the candidate EUP
SELECT confidence, count(*) FROM cadastre.opn_decree_articles
WHERE ltrim(municipality_code,'0') = '61' AND (eup_code IS NULL OR eup_code = '<EUP from Q2>')
  AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
GROUP BY confidence;

-- Q5 SRID census
SELECT ST_SRID(geom), count(*) FROM cadastre.opn_eup_zones GROUP BY 1;
SELECT ST_SRID(geom), count(*) FROM cadastre.parcels  WHERE ko_id IN (1720,1740) GROUP BY 1;
```

### 4.3 The invariant (recommended design)

> **Invariant:** _A parcel's Deep-OPN status is a single persisted fact `opn.parcel_eligibility(parcel_eid, dataset_version)`, computed by one function. The map, `/analiza` and `/api/checkout` all read that fact and **never** derive eligibility themselves. Unknown is not "no": errors yield `unknown`, which hides the badge, disables the card with a "temporarily unavailable" note, and makes checkout return 503._

1. **Table (geo DB):**
   ```sql
   CREATE TABLE opn.parcel_eligibility (
     parcel_eid        text NOT NULL,
     dataset_version   text NOT NULL,          -- hash(KN snapshot id, EUP import id, articles import id)
     status            text NOT NULL CHECK (status IN ('eligible','ineligible')),
     reason_codes      text[] NOT NULL DEFAULT '{}', -- NO_EUP_INTERSECTION, NO_VERBATIM_ARTICLES, NON_CITY_MUNI,
                                                     -- HERITAGE_EVRD, PUBLIC_GREEN_10520, GEOM_MISSING
     primary_eup_code  text,
     eup_codes         text[] NOT NULL DEFAULT '{}',
     coverage_share    numeric(5,4),            -- area(parcel ∩ verified EUPs)/area(parcel)
     verbatim_articles int NOT NULL DEFAULT 0,
     computed_at       timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (parcel_eid, dataset_version)
   );
   ```
   Populate it in the ingest worker after every KN, EUP or articles import (batch, set-based SQL). The **current** `dataset_version` lives in a one-row `opn.dataset_pointer`.
2. **Geometric rule:** eligible iff `coverage_share ≥ 0.10` **or** intersection area ≥ 20 m² with a city-municipality EUP that has ≥1 _current_ verbatim article (EUP-specific _or_ municipality-wide **and** a non-`10520`/non-protected land-use class). Drop `ST_DWithin(…, 1.0)`: it admits neighbour slivers and hides real gaps.
3. **One API:** `getDeepOpnEligibility(eids: string[]): { status: 'eligible'|'partial'|'ineligible'|'unknown', perParcel[], datasetVersion }` in `mod-cadastre`. `partial` = some eligible and some not.
4. **Map:** the parcel lookup payload includes `deepOpnStatus`. The badge renders **only** for `eligible|partial`. Delete `isMestnaObcinaOpnSupported` from the purchase path (keep it for copy such as "OPN available in this city").
5. **Checkout:** call the same function and reject `ineligible` (400) and `unknown` (503, never fail-open). Persist `deep_opn_dataset_version` and `deep_opn_covered_eids[]` on the order, so the delivered report and any dispute can be checked against what was promised.
6. **Partial-coverage policy:** allow 39,90 € only if the covered share of the **bundle area** ≥ 50% _or_ the buyer ticks a disclosure listing uncovered parcels with reason codes. Store `deep_opn_disclosure_ack_at`. Otherwise the 20 € premium for "2 of 4 parcels" invites chargebacks ("not as described"). A fairer option: price Deep-OPN per covered parcel, or auto-downgrade to 19,90 € + 10 € per covered parcel.
7. **Contract test:** for a fixture set (`1740/1396`, `1720/19-4`, `1720/19-5`, `1720/19-6`, a known-good Ljubljana residential parcel, a Maribor parcel, a non-city parcel), assert `map.status === page.status === checkout.status`.

---

## 5. Concrete revisions to Sprint A & Sprint B (merge-ready for Hydrogen)

### 5.1 Single state-transition function (both sprints)

```ts
// packages/mod-ops/src/commands/mark-order-paid.ts
type PaymentEvidence =
  | { kind: 'stripe_session'; sessionId: string; paymentIntentId: string; amountCents: number; livemode: boolean; eventCreated?: number }
  | { kind: 'revolut_tx'; txId: string; amountCents: number; reference: string; bookedAt: string }
  | { kind: 'manual'; operator: string; expectedAmountCents: number; bankReference: string; reason: string }

markOrderPaid(tx, orderId, evidence): Promise<{ transitioned: boolean; order: OrderRow }>
```

Inside **one DB transaction**:

1. `SELECT … FROM ops.order_ext WHERE order_id=$1 FOR UPDATE`.
2. Assert `payment_state IN ('pending','awaiting_bank_transfer','expired_unpaid')` (**never** from `refunded|disputed|cancelled`), `evidence.amountCents === amount_charged_cents`, and mode equals `is_test_mode`. Stripe evidence must also satisfy `session.metadata.order_id === orderId`.
3. `UPDATE … SET payment_state='paid', paid_at=now(), paid_via=$kind, payment_evidence=$json`.
4. `INSERT INTO ops.payment_event (order_id, kind, external_id UNIQUE, amount_cents, raw)`. The unique `external_id` (session / payment_intent / revolut tx) prevents **one payment from settling two orders**.
5. Enqueue jobs with dedupe keys **in the same tx**: `entitlement.grant:<orderId>`, `accounting.issue_invoice:<orderId>`, `email.order_paid:<orderId>`.
6. Commit. If `transitioned=false`, it's a no-op that returns the current state, so all four triggers are idempotent.

All four triggers (return page, webhook, Revolut poller, control plane) call only this. The return page becomes **read-only**, plus an optional `stripe.reconcile` enqueue.

### 5.2 Schema amendments (`packages/mod-ops/drizzle/0012_s69_*.sql`)

```sql
ALTER TABLE ops.order_ext
  ADD COLUMN amount_charged_cents     integer,          -- NOT NULL after backfill
  ADD COLUMN currency                 char(3) NOT NULL DEFAULT 'EUR',
  ADD COLUMN buyer_email_normalized   text,
  ADD COLUMN buyer_country            char(2),
  ADD COLUMN payment_reference_rf     text UNIQUE,      -- ISO 11649
  ADD COLUMN paid_via                 text,
  ADD COLUMN payment_evidence         jsonb,
  ADD COLUMN access_revoked_at        timestamptz,
  ADD COLUMN download_expires_at      timestamptz,      -- NULL = legacy unlimited
  ADD COLUMN terms_version            text,
  ADD COLUMN zvpot1_waiver_at         timestamptz,
  ADD COLUMN deep_opn_dataset_version text,
  ADD COLUMN deep_opn_covered_eids    text[],
  ADD COLUMN deep_opn_disclosure_ack_at timestamptz,
  ADD COLUMN claimed_user_id          text,             -- set only after inbox proof
  ADD CONSTRAINT payment_state_chk CHECK (payment_state IN
    ('pending','awaiting_bank_transfer','expired_unpaid','paid','refunded','partially_refunded','disputed','cancelled'));

CREATE SEQUENCE ops.payment_reference_seq;
CREATE TABLE ops.payment_event (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL, kind text NOT NULL,
  external_id text NOT NULL UNIQUE, amount_cents integer NOT NULL, raw jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE ops.unmatched_bank_tx (revolut_tx_id text PRIMARY KEY, amount_cents int, reference text,
  raw jsonb, status text DEFAULT 'open', resolved_order_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE ops.payment_audit (id bigserial PRIMARY KEY, actor text NOT NULL, action text NOT NULL,
  order_id uuid, payload jsonb NOT NULL, created_at timestamptz DEFAULT now());
REVOKE UPDATE, DELETE ON ops.payment_audit FROM app_role;

-- Stripe webhook: processing state instead of dedupe-and-forget
ALTER TABLE ops.stripe_webhook_event
  ADD COLUMN status text NOT NULL DEFAULT 'received',  -- received|processed|failed
  ADD COLUMN processed_at timestamptz, ADD COLUMN last_error text, ADD COLUMN stripe_created_at timestamptz;

-- accounting
ALTER TABLE accounting.issued_invoice
  ADD COLUMN document_kind text NOT NULL DEFAULT 'invoice',  -- invoice|credit_note
  ADD COLUMN minimax_external_ref text UNIQUE,               -- = order_id or refund_id
  ADD COLUMN pdf_sha256 text, ADD COLUMN pdf_archived_at timestamptz,
  ADD COLUMN eslog_object_key text, ADD COLUMN buyer_snapshot jsonb NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX ON accounting.issued_invoice (order_id) WHERE document_kind='invoice' AND is_test_mode=false;
ALTER TABLE ops.accounting_outbox
  ADD COLUMN locked_until timestamptz, ADD COLUMN next_attempt_at timestamptz DEFAULT now(),
  ADD COLUMN minimax_request_started_at timestamptz;
```

- Backfill `amount_charged_cents` from Stripe `amount_total` (card) or `price_version` (others, flagged for manual review where `promo_code IS NOT NULL OR parent_order_id IS NOT NULL`).
- `invoice_sequence`: if local numbering is kept at all, make the PK `(series_key, fiscal_year)`, and **always** call it inside the same transaction that persists the number to the outbox row **before** the Minimax call. Remove the fallback number.

### 5.3 Worker job contracts

| Job                            | Dedupe key            | Claim                                                                                               | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounting.issue_invoice`     | `inv:<orderId>`       | `UPDATE … SET locked_until=now()+'5 min' WHERE id=(SELECT id … FOR UPDATE SKIP LOCKED) RETURNING *` | Read amount from `amount_charged_cents` and buyer from `billing_snapshot_json`. Set `minimax_request_started_at` before calling. If it's already set, **query Minimax by `external_ref` first** and only create if absent. Card → fiscalize; SEPA → no FURS. Backoff `2^n min` capped at 1 h. Alerts at 15 min / 4 h / 1 working day. Dead-letter after 24 h with a SEV-1 page. **Sandbox mode must never mark `synced`**: use status `skipped_sandbox`. |
| `accounting.archive_pdf`       | `pdf:<invoiceId>`     | SKIP LOCKED                                                                                         | Fetch the PDF (and e-SLOG for B2B) from Minimax, `PutObject` to `invoices/<yyyy>/<uuid>.pdf` with object lock, store `pdf_sha256`, and verify with a HEAD + hash.                                                                                                                                                                                                                                                                                        |
| `accounting.issue_credit_note` | `cn:<refundId>`       | SKIP LOCKED                                                                                         | Partial amounts referencing the original invoice. Card → fiscalized.                                                                                                                                                                                                                                                                                                                                                                                     |
| `entitlement.grant`            | `ent:<orderId>`       | —                                                                                                   | Credits `+= pack.credits` exactly once (`INSERT … ON CONFLICT (order_id) DO NOTHING`, never `= credits_total`). Sub period extension keyed by `stripe_invoice_id`.                                                                                                                                                                                                                                                                                       |
| `email.order_paid`             | `mail:paid:<orderId>` | —                                                                                                   | B2C receipt with the **claim/access link** (short-lived token → cookie exchange). Never a login magic link. CC `invoiceEmail` for B2B.                                                                                                                                                                                                                                                                                                                   |
| `revolut.poll`                 | —                     | advisory lock `pg_try_advisory_lock(hash('revolut'))`                                               | Cursor on `created_at` (persisted). Match by RF (checksum-validated). Exact amount → `markOrderPaid`. Mismatch, duplicate or unknown → `ops.unmatched_bank_tx` + ops alert. Never drop a transfer silently.                                                                                                                                                                                                                                              |
| `sepa.expire`                  | `exp:<orderId>`       | —                                                                                                   | After due + 15 days: `awaiting_bank_transfer → expired_unpaid`, delete the proforma PDF only. **Keep the order row and RF reference forever**, so late payments still match.                                                                                                                                                                                                                                                                             |
| `stripe.reconcile`             | `rec:<orderId>`       | —                                                                                                   | Fetch the session by the **stored** id and call `markOrderPaid` with full evidence checks. A sweeper re-enqueues `pending` card orders older than 10 min.                                                                                                                                                                                                                                                                                                |

### 5.4 Stripe webhook rewrite

1. Verify the signature (existing code is fine), then `INSERT … ON CONFLICT (event_id) DO UPDATE SET event_id=EXCLUDED.event_id RETURNING status`. If `processed` → 200, otherwise process.
2. Do only DB work plus `markOrderPaid` / enqueue. **No Minimax, no geo queries** in the request path. Answer within 2 s.
3. On success → `status='processed'`. On error → `status='failed'` and **return 500**, so Stripe retries.
4. Handle `checkout.session.completed` **and** `checkout.session.async_payment_succeeded/failed`, `charge.refunded` (by `payment_intent` → order via `ops.payment_event.external_id`), `charge.dispute.created/closed`, `invoice.paid` (period extension + B2B invoice job), `invoice.payment_failed`, `customer.subscription.*` (map unknown statuses to `incomplete`, never `active`; ignore events older than `stripe_created_at` already applied).
5. At session creation, set `payment_intent_data[metadata][order_id]` and `client_reference_id=orderId`, and take the `Idempotency-Key: checkout:<orderId>` header.

### 5.5 Security headers & guards (Sprint A)

```js
// next.config.mjs headers()
{ source: '/:locale(sl|en|de)?/(analiza|racun|ponudba|narocilo)/:path*',
  headers: [
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'Cache-Control',   value: 'private, no-store, max-age=0' },
    { key: 'X-Robots-Tag',    value: 'noindex, nofollow' } ] }
```

- Export routes: `Content-Disposition: attachment`, `nosniff`, `CSP: sandbox`, `no-store`.
- `analiza-export-gate.ts`: a token is **required** with `orderId`; remove the `parcel_eid IS NULL` branch; check `access_revoked_at IS NULL` and `download_expires_at`.
- `reconcile-stripe-order.ts`: ignore client `session_id`; never call `signInMagicLink`; move all writes into `markOrderPaid`.
- `order-access-token.ts`: `ORDER_TOKEN_SECRET` + kid + purpose prefix; parcel binding **required** for single-parcel SKUs; 72 h TTL; cookie exchange route `/api/order-access/claim`.
- `checkout/route.ts`: Turnstile (no session or SEPA); DB-backed rate limit (IP + email); promo **reserve** not consume; `companyId` ownership check; tax number limited to SI with mod-11 validation; `SEPA_RECIPIENT_*` required and validated in prod; `recipientName='ECO-VIVO d.o.o.'`; RF reference; Deep-OPN through `getDeepOpnEligibility` (fail-closed); persist `amount_charged_cents`.
- `auth.ts` magic-link subject: "Prijava v vaš račun geopodatki.si" (drop "poslovni"). Add a per-email rate limit.
- Control plane: require CF JWT **and** admin session in prod; remove first-user auto-admin; PATCH/POST `mark_bank_paid` call `markOrderPaid({kind:'manual', expectedAmountCents, bankReference, reason})`; add an append-only audit and four-eyes for > 200 € or non-SEPA.
- Boot check (`instrumentation.ts` in UI, worker, control plane): fail fast in `PAYMENT_MODE=live` when the required secrets or IBAN are missing.
- Logging: redact `token|session_id|authorization|cookie` in pino serializers and Sentry `beforeSend`.

### 5.6 Sprint A: re-scoped order of work

1. **Hotfix (day 0):** F1 + F2 (token mandatory, ignore client `session_id`). Two small diffs that close the bypasses.
2. Persist `amount_charged_cents`; fix invoice/Revolut amounts (F3).
3. Webhook processing state + async invoice (F5), and the outbox claim plus number persistence (F4).
4. PDF archive job (F6); sandbox ≠ synced.
5. Control-plane mark-paid guards (F7).
6. Deep-OPN single function + map badge from the persisted status (§4.3). Run Q1–Q5 to close the 19/4 case.
7. Return-path magic-link removal + B2C receipt template.
8. PDF v4 glitches: render areas with `toLocaleString('sl-SI')` + `m²` (U+00B2) and **never** pass LLM/Markdown-math strings into the PDF. Add a sanitizer that rejects `$…$` and `\\` sequences. The footer "Stran od N" bug is the classic two-pass page-count problem: render the footer in a post-pass once the total page count is known, not during layout.

### 5.7 Sprint B: amendments

- Account claiming via inbox proof (`claimed_user_id`), never auto-binding to existing users; `/racun` lists orders where `user_id = me OR claimed_user_id = me`.
- B2B: company membership (`ops.user_company`) gates `companyId`; invoices carry `buyer_snapshot`; e-SLOG 2.0 archived; `invoiceEmail` CC only for documents.
- B2B SEPA subscriptions: renewal proforma at T-10 days, grace period, `quota_paused_at`. No Minimax entry until paid (consistent with S69). Unmatched-transfer queue in the control plane.
- Refunds and disputes as in §3.5; Revolut refunds as a manual control-plane action with audit.
- Retention: object lock on `invoices/`, off-box backup with a **restore drill** each quarter; `download_policy` with legacy grandfathering.
- Cross-border: capture `buyer_country`, block non-SI company tax IDs until the VAT position is resolved ⚖️, and monitor the EUR 10k EU-B2C threshold.

### 5.8 Test cases (must exist before merge)

**Unit / integration (Vitest, real Postgres via docker):**

1. `markOrderPaid` called concurrently from 4 triggers (Promise.all × 4) → exactly 1 transition, 1 `payment_event`, 1 invoice job, 1 email job.
2. A Stripe session for order A presented for order B → rejected (`metadata.order_id` mismatch). Amount mismatch → rejected. Livemode mismatch → rejected.
3. The same `payment_intent` / Revolut tx used for two orders → second rejected (unique `external_id`).
4. `refunded` order + late `checkout.session.completed` → stays `refunded`.
5. Webhook handler throws mid-way → returns 500; replaying the same event id processes it successfully.
6. Outbox: Minimax succeeds, then the DB insert fails → the retry does **not** call create again (lookup by `external_ref`). Two workers → one Minimax call (SKIP LOCKED).
7. Invoice uses `amount_charged_cents` for promo 50% and delta upgrade (5,00 €).
8. Revolut: exact match → paid; underpayment / overpayment / duplicate / unknown RF / expired order → `unmatched_bank_tx` + alert; RF checksum typo → no match.
9. Gate: `orderId` without token → locked. Token for parcel X on parcel Y → locked. Refunded → locked. Expired `download_expires_at` → locked. Legacy order → unlocked.
10. Token: PDF token presented as order token → invalid (purpose separation). Rotated kid still verifies until retired.
11. Credit pack granted exactly once across return + webhook + admin.
12. Control-plane `mark_bank_paid`: wrong amount → 409; card order → 409; refunded → 409; audit row written; no CF JWT in prod → 403.
13. Checkout: GEO pool null + `bundle_deep_opn` → 503 (not 200). Client `companyId` not owned → 403. Promo reserved, not consumed, on abandoned checkout.
14. EPC QR payload: line 10 = valid RF, recipient = `ECO-VIVO d.o.o.`, IBAN passes mod-97; a placeholder IBAN in prod fails boot.

**Playwright (qa/tests/playwright):** 15. Deep-OPN parity fixture suite (§4.3-7): map badge ⇔ `/analiza` card ⇔ checkout response for 7 parcels. 16. B2C card flow: success URL contains no long-lived token after redirect (cookie exchange); `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on `/analiza?order=…`. 17. SEPA flow: zero download buttons and 403 on direct export URLs until admin confirms; unlock email arrives after confirm. 18. PDF snapshot: no `$`, `\\`, `^{` in extracted text; every page footer matches `/Stran \d+ od \d+/`.

---

## Appendix A: S69 mitigation scorecard (claimed vs. implemented)

| S69 | Claim                                                           | Implemented?           | Gap                                                                                                                            |
| --- | --------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| S1  | No session on return; bind only after paid                      | Partially (no session) | Magic link fired on return; no claiming model; company linking unauthenticated                                                 |
| S2  | `FOR UPDATE` single function + job dedupe                       | ❌                     | 4 writers, no row lock, webhook unguarded, non-transactional invoice numbering                                                 |
| S3  | `ORDER_TOKEN_SECRET`, 14–30 d, no-referrer, no-store, scrubbing | ❌                     | Shared secret, 7 d, token optional (F2), `strict-origin-when-cross-origin`, no-store only on `/portal`, token handed to Stripe |
| S4  | Turnstile + sliding window + purge                              | ❌ / partial           | In-memory limiter only; no Turnstile; purge would orphan late payments                                                         |
| S5  | ZT + MFA, confirmation payload, audit, boot check               | Partial                | CF JWT verified but cookie path bypasses it; no payload; first-user auto-admin; no boot check                                  |
| S6  | Private buckets, streaming, off-box invoice backup              | Partial                | Invoices never uploaded (F6); single bucket; no object lock                                                                    |
| S7  | Refund/dispute revoke + `Dobropis` + alerting                   | Partial                | Wrong-order fallback, no partial refunds, no disputes, state resurrection, `>2 h` alert threshold too lax and not implemented  |
