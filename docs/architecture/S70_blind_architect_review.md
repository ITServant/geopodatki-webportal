# S70 Sprint C: Blind Principal Architect Review

**Input:** `S70_SPRINT_C_LIVING_PLAN.md` (§1–7 plan, §8 as-built ground truth). I had no access to the codebase.
**Reviewer stance:** Adversarial. I rank findings by real risk and ROI.
**Date:** 2026-12-20

> [!IMPORTANT]
> **Calibration warning on the dossier itself.** §8 states that the live DB could not be reached. That means every schema, grant and RLS claim comes from the migrations, and production may have drifted. Several "root causes" in §8.3 are hypotheses, not confirmed facts (details in §0 below). Phase 0 of the execution plan exists to confirm or rule them out before anyone writes a fix.

---

## 0. Problems with the dossier's own root-cause claims (read first)

| Claim in §8.3                                                               | Problem                                                                                                                                                                                                                                                                                                                                                         | How to falsify it cheaply                                                                                                                                                                                                                                                                                                                                       |
| :-------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OPN Cause A:** a 5,000-feature cap explains 0/15 hits                     | **The numbers don't fit together.** §4 says the ingested MOL zones cover 271.80 of ~275 km² (98.8%). If 55% of the _features_ were dropped, the dropped ones are mostly small urban polygons, roughly the "~3.2 km² of gaps". For 15 of 15 cached parcels to land in 1.2% of the area, the parcels must be heavily urban-biased, or something else is going on. | The cause is already in the database: `SELECT parcel_eid, reason_codes FROM opn.parcel_eligibility` for the 15 EIDs. `NO_EUP_INTERSECTION` means ingest truncation. `GEOM_MISSING` means the race. `NO_VERBATIM_ARTICLES` means an article-join or `eup_code` mismatch. `INSUFFICIENT_EUP_COVERAGE` means a geometry offset. **Run this before anything else.** |
| **OPN Cause B:** fire-and-forget persist race                               | Plausible, but it only affects _first-touch_ parcels. The anomaly was measured on _cached_ parcels, so this cannot be the main cause.                                                                                                                                                                                                                           | Look for `GEOM_MISSING` in `reason_codes` (above).                                                                                                                                                                                                                                                                                                              |
| **OPN Cause C:** a synthetic-EID fallback caused the duplicate `1733/500/1` | Inferred, not observed.                                                                                                                                                                                                                                                                                                                                         | `SELECT eid FROM cadastre.parcels WHERE ko_id=1733 AND parcel_number='500/1'`. A row with the `10010000…00001` shape confirms it. Two real EIDs instead mean GURS renumbering (a different fix).                                                                                                                                                                |
| **`/racun` Cause 1:** a missing grant on `ops.company_member`               | Hypothesized.                                                                                                                                                                                                                                                                                                                                                   | Production logs, or temporarily log the swallowed error.                                                                                                                                                                                                                                                                                                        |
| **`/racun` Cause 4:** Strapi → Better Auth ID shift                         | Hypothesized.                                                                                                                                                                                                                                                                                                                                                   | `SELECT count(*) FROM ops.order_ext WHERE user_id ~ '^\d+$'`.                                                                                                                                                                                                                                                                                                   |
| "0 `ops.*` tables have RLS"                                                 | From migrations only.                                                                                                                                                                                                                                                                                                                                           | `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relnamespace='ops'::regnamespace`.                                                                                                                                                                                                                                                     |

---

## 1. Launch blockers (P0) and high-risk gaps (P1)

### 1.1 Legal and tax: the dossier has these in the wrong order

**P0-L1: Live card payments without fiscalized invoices are a ZDavPR violation, not a post-launch item.**
§6 and §7 put accountant sign-off and `MINIMAX_ENABLED=true` as "deferred last". Under ZDavPR, card payments (online included, and Apple Pay / Google Pay too) count as cash transactions. They must be fiscalized at the time of sale, from a registered business premises (_poslovni prostor_), under an _Interni akt_. You may only fiscalize late during a genuine technical outage, and only within the statutory grace period. A permanent sandbox does not qualify. `awaiting_eor` piling up for weeks is evidence of a violation, not a queue.
**Call:** Either (A) Minimax is live and fiscalizing before Stripe switches to live mode, or (B) soft-launch with **SEPA only** (bank transfers are not cash under ZDavPR) and keep card checkout off until (A) is true. Confirm in writing with the accountant, but plan for this to be correct.

**P0-L2: The ZVPot-1 Art. 135 consent is not persisted, so every digital sale is refundable for 14 days.**
Without provable _express prior consent_ plus an _acknowledgement of losing the withdrawal right_, and a **confirmation on a durable medium**, a consumer can download the PDF and still withdraw. Today only a boolean sits in `acquisition` JSONB, and `terms_version` and `zvpot1_waiver_at` are never written. The `/racun` plan checkout has no checkbox at all. That one is B2B, so it matters less, but it is still inconsistent.
**Fix:**

- Persist `consent_at`, `terms_version`, the waiver text hash, and `consent_ip_hmac`. Use a **keyed HMAC with a stable secret**, not a salted rotating hash, or it has no value as evidence.
- Make the order-confirmation email restate the waiver. This is the durable-medium requirement, and it is the part teams forget.

**P0-L3: The proposed "0% DDV row" on non-VAT documents is wrong. Drop it.**
A non-VAT taxable person (ZDDV-1 Art. 94(1)) does not charge VAT. A `DDV 0%` line implies a taxable supply at a zero rate, which is a different legal status and will confuse bookkeepers. Keep only the statutory clause: _"DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1."_ §2 marks this `[MISSING]`. It should be marked **won't-do**.

**P1-L4: Selling to EU (non-SI) businesses triggers VAT identification even below the threshold.**
Supplying B2B services to an EU taxable person (reverse charge) requires a Slovenian VAT ID, regardless of the 60,000 € threshold. Keep non-SI B2B **hard-blocked** in v1, as UF already says, and add a server-side check, not just a UI check.

**P1-L5: Card `Dobropis` must be fiscalized.** It is a negative cash document that references the original ZOI/EOR. Treat S69-Opus as correct and stop marking this "pending". Ask the accountant to confirm the mechanics, not the principle.

**P1-L6: The ZDDV-1 threshold label bug.** The view is already a rolling 12 months. The Control Plane filters on a constant `calendar_year` column and labels the figure "Letni prihodki (2026)". The number is probably right and the label is wrong. Fix the label and add an alert at 80% of 60,000 €.

### 1.2 Auth, account takeover and tenant isolation

**P0-S1: The proposed `/racun` fix opens an IDOR if it's implemented as written.**
§7.2 says "match orders on `LOWER(TRIM(email))`". The existing `emailVerified` gate is the **correct security control**. If it's removed, anyone can sign up with a password as `victim@x.si` without verifying, see the victim's guest orders, and download their reports.
**Correct fix:**

1. Isolate each query's errors. Never return `orders: []` on an exception; return a visible error state.
2. On a **verified** login (Magic Link, or password plus verified email), run a one-off _claim_: `UPDATE ops.order_ext SET claimed_user_id = $uid WHERE buyer_email_normalized = $email AND claimed_user_id IS NULL`. After that, query only by `user_id OR claimed_user_id`.
3. Require email verification for password sign-ups before any claim happens.
4. Confirm that Better Auth Magic Link actually sets `email_verified = true`. If magic-link users are showing up as unverified, that is the real bug.
5. Normalize with `lower(trim())` only. **Don't** strip Gmail dots or `+tags` for identity, because that merges distinct people.

**P0-S2: Control plane lockout and attack surface.**

- Production needs `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` **and** `NODE_ENV=production`. In the non-production branch, a valid CF JWT _alone_ authorizes access, and the bearer operator token works. A staging deployment with `NODE_ENV=development` and real data is a back door.
- `/login` exposes **email + password sign-in** for the control plane. Disable it in production, so admin access requires a Passkey. A CF Access email allowlist plus a password is weaker than the plan assumes.
- Use **separate secrets**: `ADMIN_BETTER_AUTH_SECRET` for the control plane and a mandatory `ORDER_TOKEN_SECRET` with no fallback to `BETTER_AUTH_SECRET`. The dossier says "check fallback", which means a fallback probably exists.
- **Break-glass procedure:** add a host-only CLI (run over SSH) that issues a single-use passkey-enrollment link for an allowlisted email. Without it, any WebAuthn or JWKS failure locks you out of your own back office.
- `LoginClient` must show `"Authentication cancelled"` and the post-redirect 401/403 reason. Pass the denial reason to `/login?reason=…` instead of bouncing silently.

**P0-S3: Magic Link abuse and corporate link prefetch.**

- **No rate limit on `/api/auth/*`.** Attackers can email-bomb third parties from your domain, which burns Resend quota and can get you onto DMARC/blacklists, which in turn kills deliverability for paying customers. **Fix with zero code:** a Cloudflare WAF rate-limiting rule on `POST /api/auth/sign-in/magic-link`, plus a per-email DB throttle (3 per 15 min) and Turnstile on the form. The in-memory limiter can't be shared across replicas, so treat it as defense in depth only.
- **Not in the dossier: Microsoft 365 Safe Links and similar scanners pre-click magic links** and consume the single-use token. Your B2B target users (architects and agencies on M365) will see "link expired". Either make the link open a landing page with a **"Prijava" button that POSTs**, or offer a **6-digit code**. This matters a lot for B2B conversion.

**P1-S4: RLS. Don't make a full rollout a launch blocker.**
RLS on all `ops.*` tables with pooled connections, a table-owner role (which bypasses RLS unless `FORCE` is set) and no `SET LOCAL` discipline is a known way to cause outages and silent empty results, which is exactly the `/racun` bug class you're already fighting.
**Call:** For Sprint C:

- Route all tenant reads through one authorization resolver (`resolveEntitlementContext`).
- Write a **cross-tenant integration test suite** (user A, company A vs. user B, company B, every `/api/account/*` route, expecting 403/404).
- Run the app under a **non-owner DB role**.

Enable `FORCE ROW LEVEL SECURITY` in Sprint D, starting with `company_member`, `parcel_unlock`, `partner_brand` and `api_key`, once the transaction-scoped `SET LOCAL app.user_id` plumbing exists.

**P1-S5: Signed download URLs.** UUID plus an HMAC token blocks enumeration, which is good. The remaining risks:

- A token in the query string leaks through logs, forwarded emails and `Referer`. Enforce `Referrer-Policy: no-referrer` and `Cache-Control: private, no-store`, and cap guest token TTL at ≤72 h (per UF). `/racun` is the long-term access path.
- **Honor the `gp_order_access` cookie** on `dokument.pdf`, `skica.dxf` and `skica.gpkg`. Right now a buyer who returns from Stripe gets a page that works and downloads that don't, which drives support tickets.
- Revoked or refunded access must win over a valid token. Verify that the gate checks `access_revoked_at` on the token path too.

**P1-S6: GURS abuse.** The force-dynamic SSR `/analiza/[ko]/[st]` page has no rate limit, so it can be scraped through your server. That is GURS rate-limiting or blacklisting your IP, which takes the whole product down. Add a Cloudflare rate rule per IP on `/analiza/*`, plus a cache in `cadastre.parcels` before going to WFS.

**P1-S7: Password change.** Use `revokeOtherSessions: true` and return `hasPassword` from the authenticated workspace only. These are cheap and correct as specified.

### 1.3 State-machine and data-integrity flaws

**P0-D1: Minimax duplicate fiscal invoices on timeout.**
§8.4 describes `pending → failed → … → dead_letter` with retries but **no lookup-before-create**. UF specified `external_request_started_at` plus `lookupByExternalRef`, and the dossier doesn't confirm that it exists in the worker. A timeout after Minimax has committed, followed by a retry, produces two fiscalized invoices, which then need a fiscalized `Dobropis` to undo.
**Gate before `MINIMAX_ENABLED=true`:**

- Send a deterministic external reference with every invoice.
- On retry, look up by that reference first.
- `dead_letter` and `awaiting_eor` older than 2 working days must page someone (email/Slack), not just appear in a panel.

**P1-D2: Stripe settlement idempotency key.** `external_id = stripe:<pi_or_session>` is ambiguous. If `checkout.session.completed` writes `cs_…` and `async_payment_succeeded` writes `pi_…`, the UNIQUE constraint won't catch the duplicate. Use the **PaymentIntent ID** as the canonical key, and make `markOrderPaid` a no-op when `payment_state='paid'`. Also handle out-of-order delivery: a refund or dispute that arrives before the payment has settled must be parked and replayed, not dropped.

**P1-D3: SEPA reconciliation edge cases you must decide explicitly:**

- **Payment after expiry:** money that arrives for an `expired_unpaid` order must transition to `paid` and fulfil. Never auto-reject a payment.
- **Wrong amount:** an underpayment goes to `unmatched_bank_tx` (`flagged`) with no fulfilment. An overpayment fulfils and the difference is refunded manually.
- **Reference mangled by the payer:** fall back to matching on amount plus payer name plus an open-proforma window, and require an operator to confirm. Never auto-match on fuzzy rules.

**P1-D4: The upgrade-delta authorization bug is a small fraud hole.** It matches the previous order on `buyerEmail`, so anyone who knows another buyer's email and parcel can get the bundle at the delta price. Restrict it to `user_id`, `claimed_user_id` or a signed order token.

**P1-D5: `payment_method` immutability.** Add a DB trigger that rejects changes once `payment_state <> 'pending'` or an outbox row exists. It takes ten minutes and turns an app-level convention into an invariant.

**P1-D6: Report generation after payment.** Full async pipelines are over-engineered for launch volume. **The cheap fix:** `markOrderPaid` enqueues a _pre-warm_ job (the worker already has the `export-pdf` handler, it just has no producer) that renders and caches the PDF. The synchronous GET stays as the fallback. If rendering fails, the UI shows "Poročilo se pripravlja…" and the job retries with backoff, and an operator can trigger a "Regenerate" action.

**P1-D7: Duplicate parcels. Don't add `UNIQUE (ko_id, parcel_number)` blindly.** GURS renumbers on splits and merges, so a parcel number can move to a new EID. A strict unique constraint will reject legitimate fresh rows once stale cache rows exist.
**Fix:**

1. **Never synthesize EIDs.** Reject WFS features that have no `EID`.
2. Upsert by EID inside a transaction that also deletes any stale row with the same `(ko_id, parcel_number)` and a different EID (log it to `parcel_change_log`).
3. Then add a **partial** unique index once the data is clean.

---

## 2. OPN / EUP eligibility and monetization verdict

### 2.1 Fixing the ingest (the right fix, assuming Phase 0 confirms truncation)

1. Use `resultType=hits` to get `numberMatched`. Page with a **stable `sortBy`**, because GeoServer `startIndex` paging without a sort order can repeat or skip features. Loop until exhausted. **Assert `ingested == numberMatched`, or fail the whole ingest.**
2. Ingest into staging, validate (count, area per municipality vs. the official municipality polygon, invalid geometries = 0), then **swap atomically** and bump `dataset_version`. The `opn.parcel_eligibility` key already includes `dataset_version`, so the `DELETE FROM opn.parcel_eligibility` becomes unnecessary.
3. If the upsert merges geometries (for example by unioning on conflict), boundaries that **shrink** in a new OPN amendment will never shrink in your data. Staging plus a swap removes that whole bug class.
4. **Never negative-cache transient states.** Don't persist `GEOM_MISSING` or `ELIGIBILITY_UNAVAILABLE`. Compute eligibility from the in-memory parcel ring passed in as WKT, rather than depending on the fire-and-forget table write.
5. Align the resolver with the eligibility service. `deep-opn-resolver.ts` still uses `ST_DWithin(…, 1.0)`, so the paywall and the report content can disagree about which EUP applies. **Both must use one function.**

### 2.2 Critique of the `coverage_share` + `basis` model

- **Keep the customer-facing `basis` enum small:** `direct | superseding_act | no_eup | ambiguous`. `sliver_bridge` is an internal heuristic. It must not be a sellable basis, because you can't defend it to a customer.
- **Domain reality:** OPN layers are often digitized on an older cadastre or orthophoto, so offsets of 1–5 m against today's parcels are normal. `ST_MaximumInscribedCircle` is expensive on complex polygons and doesn't really address this. Use a **negative buffer** instead: intersect `ST_Buffer(parcel, -1.0)` with the EUP. That ignores edge slivers, needs one parameter, and is easy to explain.
- **Several EUPs at ≥10% each is not "ambiguous".** It's a feature: the report covers each EUP. Reserve `ambiguous` for "primary coverage below threshold after the negative buffer". That fails closed to Outcome D.
- **Mis-sale risk (P0 for Outcome A):** inside OPPN/DPN areas the OPPN overrides the OPN EUP rules. While `cadastre.parcel_spatial_acts` has 0 rows, selling Deep-OPN with OPN articles for a parcel inside an OPPN area delivers **wrong legal information**. Until OPPN boundaries are ingested, either block Deep-OPN where OPN data flags an OPPN, or show a mandatory pre-checkout disclaimer plus a refund policy. Outcome B is not a launch feature. Getting A right without lying is.

### 2.3 Outcome C: definite call

**Ship no Outcome C SKU in Sprint C, neither a 14,90 € standalone nor a +10 € add-on.**

- A 14,90 € standalone collides with Basic. Buyers can't tell which one to pick, and it breaks the RFC-011 ADR-07 four-SKU lock (Stripe, Minimax, `price_version`).
- A +10 € add-on (29,90 € total) adds stacking, a new SKU, new invoice lines and new upgrade paths, for a segment (heritage-only parcels) of unknown size.
- **Do this instead:** auto-generate a "Pravni kontekst" section (applicable regimes, required consents, contacts) **inside Full (19,90 €)** for every parcel where a regime applies. On heritage-only parcels, Deep-OPN is disabled and the reason is shown: _"Za to parcelo OPN ne določa EUP-podrobnosti; Polno poročilo vključuje pravni kontekst."_ Track `deep_opn_ineligible{reason}` in Umami. Revisit a +10 € add-on in Sprint D only if that reason accounts for more than ~15% of ineligible views.

### 2.4 Multi-parcel coverage matrix pricing: definite call

- A project is ≤5 parcels, which counts as 1 bundle unit. Deep-OPN is a **flat 39,90 €**, never priced per parcel.
- Show a per-parcel coverage matrix (covered EUP, basis, share) **before** checkout.
- **Sellable if** at least 50% of the project's total area is covered `direct`. Uncovered parcels get Full-level content plus "Pravni kontekst", and the buyer ticks an explicit box that names the uncovered parcels. Record the tick in `deep_opn_covered_eids` and the consent record.
- **Blocked if** covered area is below 50%. Offer Full instead.
- This replaces UF's "≥1 parcel" rule, which invites disputes (one covered parcel, four uncovered) and avoids blocking the common case (a building parcel plus a road strip or public green).

---

## 3. Product, UX and monetization: keep, cut, missing

### Keep (highest ROI for lean SI validation)

1. **The `/racun` restoration** (the fixed version from §1.2) plus open proformas, which can be **rendered on demand** from the DB snapshot (see Cut).
2. **A public sample PDF** on `/analiza` and `/cenik`. This is the strongest conversion lever for an unknown brand.
3. **A data freshness stamp** with sources. It's cheap, and in a legal-information product, trust is what you sell.
4. **Instant post-payment download** (pre-warm plus polling) with an email backup.
5. **Umami funnel events**, so the LT06 and SI56 question is decided by data.
6. **The Revolut `LT06` explainer line**, `RF` digit grouping, removing the stray "Predračun za naročilo" line, and the bundled Unicode font.
7. **A single SEPA reminder email.** The job queue already exists, so it's very cheap.
8. **A bundle nudge** on the 19,90 € checkout (one line).
9. **The role rename** to `owner|manager|member`. Do it **now**, while `company_member` has about 0 rows, together with a single-owner invariant (see D1).
10. **Mod11 on `Davčna št.`** It takes minutes and prevents invoices that can't be corrected.

### Cut or defer to Sprint D

| Item                                                   | Why                                                                                                                                                                                                                                             |
| :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 30-day org dissolution workflow                        | Over-engineered for an org count near zero. Replace with an invariant (see D1) and "transfer ownership first, otherwise the org is archived and the subscription cancelled at period end". GDPR Art. 12(3) gives you a month to act.            |
| Orphaned-org guard (3 failed renewals)                 | Can't happen if the single-owner invariant is enforced in the DB.                                                                                                                                                                               |
| "Prenesi moje podatke (JSON)" button                   | Handle Art. 15/20 requests manually through an operator script within 30 days. Build the button when the volume justifies it.                                                                                                                   |
| Storing proformas in RustFS + signed links             | A proforma is non-fiscal and can be regenerated deterministically from `order_ext` plus its billing snapshot. Render it on demand behind the session or token gate. Store invoices only, with Minimax as the system of record and a local copy. |
| General 14,90 → 19,90 → 39,90 upgrade-credit chain     | Keep the existing 7-day `pdf/dxf → bundle` delta (with the authorization fixed). The full chain adds invoicing paths for unknown demand.                                                                                                        |
| `/deli/<token>` share links, white-label beyond a logo | B2B perks for after traction.                                                                                                                                                                                                                   |
| Full RLS rollout                                       | Sprint D (see P1-S4). Ship the cross-tenant test suite now.                                                                                                                                                                                     |
| `e-SLOG 2.0`                                           | Required by 2028. Add only a nullable `e_naslov` column now.                                                                                                                                                                                    |
| "Naročilo po meri" funnel                              | Replace with the existing contact form plus a prefilled category and parcel context. Build the funnel only after five or more requests.                                                                                                         |
| "Osveži podatke" 4,90 €                                | Post-launch.                                                                                                                                                                                                                                    |
| Customer Passkeys on `/racun`                          | Keep what already exists, but don't invest more. Magic Link or a code is the right primary method for this market.                                                                                                                              |

### Missing (high leverage)

1. **Magic Link prefetch resistance or a 6-digit code** (P0-S3). This blocks B2B logins today.
2. **Deliverability:** SPF/DKIM/DMARC alignment (`p=quarantine` once clean), a mail-tester score of 9 or higher, and a single From address. Magic links landing in spam kill conversion quietly.
3. **A "data error" guarantee:** _"Če poročilo vsebuje napako v uradnih podatkih, vrnemo denar."_ It's a voluntary trust signal that doesn't conflict with the Art. 135 waiver and costs little at launch volume.
4. **Redirects** `/pogoji-poslovanja → /pravno/pogoji` and `/zasebnost → /pravno/zasebnost`, so existing links and copy don't 404.
5. **A status/incident banner** when GURS or MNVP WFS is down. GURS outages will happen, and silent failures read as "broken site".
6. **Company auto-fill** from VIES for VAT-registered SI companies (free). Mod11 covers the rest.

---

## 4. Calls on every open decision in §8.5

| #               | Decision                                                                                                                                                                                                                                                                                                                                                                                                | Rationale                                                                                                                                                                                                    |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1**          | **`owner \| manager \| member`.** Migrate `admin → manager`. Add `CREATE UNIQUE INDEX … ON ops.company_member(company_id) WHERE role='owner' AND status='active'`, plus a transactional `transfer_ownership` that demotes and promotes in one transaction. Tenant role changes go to **`ops.company_audit_log`** (made append-only with the existing `forbid_mutation` trigger), **not** `ops.command`. | `ops.command` is the operator command/approval bus. Mixing tenant self-service into it muddles both audit trails. The partial unique index makes "orphaned org" and "two owners" impossible by construction. |
| **D2**          | **No Outcome C SKU.** "Pravni kontekst" goes into Full. Lock `bundle_deep_opn = 39,90 €` and correct RFC-011's `39,00 €`.                                                                                                                                                                                                                                                                               | Avoids the SKU collision and keeps the four-SKU lock. Demand gets measured before anything is built.                                                                                                         |
| **D3**          | **Coverage matrix + at least 50% direct-covered area + an explicit tick naming the uncovered parcels.** Below 50% is blocked and Full is offered. Price stays flat at 39,90 €.                                                                                                                                                                                                                          | It holds up in a dispute and doesn't block the common building-plus-road-strip case.                                                                                                                         |
| **D4**          | **Ownership via `user_id`, `claimed_user_id` or a signed token only.** Delta upgrades only for direct paid orders within **14 days**. Pack unlocks upgrade by debiting **1 extra credit** (UF §3.3), with no cash delta. Every cash delta is a **new `Račun`** with the line _"Nadgradnja poročila – doplačilo (parcela X)"_.                                                                           | Never touch a fiscalized document. Packs stay inside the credit system, so there's no mixed cash-and-credit invoicing.                                                                                       |
| **D5**          | **Dual gate: CF Access (perimeter, email allowlist, ≤12 h session) AND a Passkey-only Better Auth session, with matching emails.** Password login disabled in production, plus the break-glass enrollment CLI. No separate "step-up".                                                                                                                                                                   | Every session is already Passkey-backed and short-lived, so step-up adds complexity without meaningful extra assurance. A CF JWT alone authenticates a mailbox, not a device.                                |
| **D6**          | **Allow the Revolut explainer** (it supersedes UF D15), phrased as plain metadata. **Exactly one reminder, at `due_date − 3 days`**, suppressed if the order is paid or has a pending `unmatched_bank_tx`. Late payments are always accepted.                                                                                                                                                           | Being upfront beats a surprise "LT" IBAN that looks like a scam. IBAN discrimination is illegal under SEPA Regulation Art. 9, so payers' banks must accept it. One reminder doesn't nag.                     |
| **D7**          | **B2C stays email-only.** Store `buyer_country_card` (Stripe BIN country) and `buyer_country_ip` as the two pieces of evidence. For SEPA, use the payer's IBAN country plus IP. Card wins on conflict and the order is flagged.                                                                                                                                                                         | This satisfies the EU two-piece rule without collecting addresses, and it only matters above 10,000 € of EU cross-border B2C.                                                                                |
| **D8**          | **`podpora@geopodatki.si` everywhere customer-facing**, including the document issuer block and email Reply-To. `info@` becomes a forwarding alias. One DMARC-aligned From domain.                                                                                                                                                                                                                      | Replies to documents are support requests, and one address avoids split inboxes.                                                                                                                             |
| **D9**          | **Load first-party Umami (`/u/*`) by default, without the consent gate.** Honor DNT/GPC, document it in `/pravno/zasebnost` with a short legitimate-interest assessment, and keep the cookie banner only for anything that sets cookies.                                                                                                                                                                | Umami is cookieless with no terminal storage. Consent-gating it removes the funnel data that decides the SI56 question. A small regulatory risk is accepted and documented.                                  |
| **D10**         | **Card payments go live only after Minimax fiscalization is live** (accountant sign-off, _Interni akt_, premises registration, FURS certificate, and an end-to-end live test invoice and `Dobropis`). Until then, launch **SEPA-only**. `MINIMAX_ENABLED=true` is a **launch prerequisite** for card, not a post-launch toggle.                                                                         | See P0-L1. This is the only item in the dossier with direct regulatory penalty exposure.                                                                                                                     |
| **D11** _(new)_ | **Proformas are rendered on demand. Invoices are stored for 10 years** (Minimax plus a local copy with `pdf_sha256`).                                                                                                                                                                                                                                                                                   | Removes a storage and signing subsystem for a non-fiscal document.                                                                                                                                           |
| **D12** _(new)_ | **RLS is Sprint D.** Sprint C ships the single authorization resolver, a non-owner DB role and the cross-tenant test suite.                                                                                                                                                                                                                                                                             | Avoids a new outage class while delivering the isolation guarantee in testable form.                                                                                                                         |

---

## 5. Sprint C execution plan and acceptance gates

```mermaid
flowchart LR
  P0["Phase 0: Diagnose (0.5–1 day)"] --> P1["Phase 1: Migrations"]
  P1 --> P2["Phase 2: P0 fixes"]
  P2 --> P3["Phase 3: Core Sprint C"]
  P3 --> P4["Phase 4: Conversion polish"]
  P4 --> P5["Phase 5: Pre-launch gates"]
```

### Phase 0: Diagnose (no feature code)

- Read `reason_codes` for the 15 MOL parcels. Get `numberMatched` vs. ingested feature counts per municipality. Find the EID shape behind the `1733/500/1` duplicate.
- Live schema dump (`pg_dump --schema-only`) diffed against the migrations, plus RLS, grants, and the app's DB role and whether it owns the tables.
- Production env check: `NODE_ENV`, `CF_ACCESS_*`, secret separation, whether the operator `"user".role='admin'` row exists, and the `"passkey"` rows for the `admin.geopodatki.si` RP ID.
- `email_verified` for magic-link users. The swallowed `/racun` error, by logging it temporarily.
- Accountant meeting booked, with a written question list (D10, `Dobropis`, B2C wording, premises).

**Gate:** a one-page note that confirms or refutes each §0 hypothesis. Phase 2 OPN work does not start until the dominant `reason_code` is known.

### Phase 1: Migrations (one idempotent app migration + one geo migration)

- `ops.company_member`: `admin → manager`, the new CHECK, and the partial unique index for the owner.
- `ops.company_audit_log`: append-only trigger.
- `ops.order_ext`: `consent_at`, `consent_ip_hmac`, `consent_text_sha256`, `buyer_country_card`, `buyer_country_ip`, `e_naslov` (nullable). A `payment_method` immutability trigger.
- `ops.accounting_outbox`: `external_ref`, `external_request_started_at`, if they're missing.
- Geo: `opn.dataset_pointer`, a staging table for EUP zones, a `cadastre.parcels` cleanup of synthetic EIDs and stale duplicates, then a partial unique index on `(ko_id, parcel_number)`.

**Gates:**

- The migration runs **twice** cleanly on a **production snapshot**.
- `pnpm typecheck && pnpm test` pass.
- The trigger tests pass: an UPDATE to `payment_method` on a paid order fails, and a second active owner fails.

### Phase 2: P0 fixes

| Fix                                                                                                | Pass/fail check                                                                                                                                                                                                                        |
| :------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPN ingest: hits, stable paging, count assertion, staging swap, version bump                       | MOL ingested count == `numberMatched` (11,281). Ingest aborts on a mismatch (test with a mocked short page).                                                                                                                           |
| Eligibility: no negative caching, in-memory geometry, one shared function for resolver and paywall | Of the 15 MOL parcels, the share flipping to eligible matches the manual ST_Intersects check. A first-touch parcel never caches `GEOM_MISSING`. The resolver and eligibility return the same `primary_eup_code` for the golden-60 set. |
| OPPN guard (block or disclaimer)                                                                   | A parcel inside a known OPPN can't buy Deep-OPN without the disclaimer tick.                                                                                                                                                           |
| `/racun`: per-query error isolation, verified-only claim, `user_id OR claimed_user_id`             | An unverified password signup with a victim's email sees **0** orders (security test). After verification it sees the orders. A forced `company_member` query failure shows an error banner, not an empty list.                        |
| Control plane: env vars set, password login disabled in prod, error surfacing, break-glass CLI     | Production `/login` with a cancelled WebAuthn prompt shows a visible error. A missing CF header shows the reason on `/login`. The break-glass CLI enrolls a new passkey end-to-end on staging.                                         |
| PDF font bundled in `mod-ops`, fail loudly if missing                                              | A worker-image smoke test renders a proforma and asserts the extracted text contains `PREDRAČUN`, `Številka` and `€`. The build fails if the font is missing.                                                                          |
| ZVPot-1 consent persisted + restated in the confirmation email                                     | Every live B2C order has `consent_at`, `terms_version` and `consent_ip_hmac` set (DB assertion in the test). The confirmation email contains the waiver sentence.                                                                      |
| Magic Link: CF WAF rule, per-email throttle, Turnstile, POST-confirm landing page                  | The 4th request within 15 min for one email returns 429. A `GET` on the link URL (simulated scanner) does **not** consume the token.                                                                                                   |
| Upgrade-delta authorization; export routes accept the `gp_order_access` cookie                     | Delta pricing with only a matching email returns full price. A cookie-only buyer can download the PDF, DXF and GPKG.                                                                                                                   |
| Stripe canonical PaymentIntent key; `markOrderPaid` no-op when already paid                        | Replaying `completed` + `async_succeeded` + a duplicate event produces exactly 1 `payment_event`, 1 outbox row and 1 email.                                                                                                            |
| Minimax lookup-before-create; paging on `dead_letter` / `awaiting_eor`                             | A timeout-then-retry against a mocked Minimax yields exactly 1 invoice. A `dead_letter` row triggers an alert within 5 min.                                                                                                            |

### Phase 3: Core Sprint C

- `/racun`:
  - Open proformas (on-demand PDF, grouped `RF`, due date).
  - Pack meter and usage log (`credit_pack_ledger` + `parcel_unlock`).
  - Password UX: eye toggle with `aria-pressed`, `hasPassword`, `revokeOtherSessions`.
  - Duplicate Passkey button removed. Login copy updated.
- Team: roles with ownership transfer. Sole-owner deletion means transfer or archive-and-cancel at period end.
- Coverage matrix plus the `basis` enum (`direct|superseding_act|no_eup|ambiguous`) with the negative-buffer rule and the 50% rule (D3).
- Mod11. Pre-warm report job plus "Poročilo se pripravlja" state.
- Control Plane: `company_member`, `email_delivery_log`, `DOP`, `#SHORTID`, the rolling-12-month label, and an 80% threshold alert.

**Gates:**

- The cross-tenant suite is green: every `/api/account/*` route returns 403/404 for a foreign `company_id` or `order_id`.
- Coverage-matrix unit tests: 1 covered of 5 parcels at 30% area is blocked; 3 of 5 at 70% is allowed with the tick.
- A Playwright e2e passes: lookup → SEPA checkout → proforma PDF from `/racun` → simulated bank match → report download.

### Phase 4: Conversion polish

- Sample PDF, freshness stamp, LT06 line, `podpora@` everywhere, the 0% DDV row removed, the statutory clause present.
- Bundle nudge, one SEPA reminder, Umami funnel events (D9), legal page redirects plus a Sprint C copy update, the GURS outage banner, and the data-error guarantee copy.

**Gates:**

- The Umami dashboard shows all 6 funnel events from a staging run.
- Lighthouse mobile ≥90 on `/analiza`. No horizontal overflow at 360 px on the map, the checkout and `/racun`.
- `/pogoji-poslovanja` returns 308.
- Mail-tester ≥9/10 for both the magic-link and the order-paid emails.

### Phase 5: Pre-launch gates (hard stop)

1. **Written accountant sign-off** covering D10, `Dobropis` fiscalization, the B2C _Končni kupec_ wording and the non-VAT clause. _Interni akt_ and premises registered. FURS certificate installed.
2. **A live fiscal round-trip in production:** one real card purchase → a `WEB1` `Račun` with ZOI/EOR → a refund → a fiscalized `DOP` referencing the original. If this fails, card stays off and you launch SEPA-only.
3. **The EPC QR scan test** on the major SI banking apps plus Revolut and N26. Record which ones fail, and show the IBAN/RF copy buttons prominently if needed.
4. **Restore drill:** restore the app DB and geo DB from backup into staging and run the e2e suite.
5. **Five-person uncoached usability test.** Pass: at least 4 of 5 complete lookup → pay → download → find it in `/racun` without help.
6. **Security checks:** the cross-tenant suite, the magic-link abuse test, the control-plane lockout and break-glass drill, and a scan for secrets in the repo and build artifacts. All green.

> [!CAUTION]
> If Phase 5 items 1–2 aren't done by launch day, **launch SEPA-only.** Don't take live card payments "temporarily" in sandbox fiscal mode.
