# geopodatki.si — 4-Sprint Launch Remediation Runbook

> **Doc-only execution plan (2026-12-23).** Designed for `/clear` before every sprint: read this **Header + ONE Sprint Section** only.

## Sprint Index & Deploy Map

| Sprint | Scope                                                                            | Neon Items                               | Deploy Checkpoint                               | Est. Files | Key Risks                                                                              |
| ------ | -------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------- | ---------- | -------------------------------------------------------------------------------------- |
| **A**  | P0 Core: Entitlements, Return Cookies, Checkout Pool, Minimax Test Drafts        | `1.1`, `1.2`, `1.4`, `2.1`, `3.1`, `3.2` | **CP1** (after A+B)                             | ~12        | Pool checkout leak, migration ordering on `coolify-db`, Minimax test-vs-live guard     |
| **B**  | Branded Email Shell, Zero Raw Token URLs, Magic Links & Attachments              | `4.1`, `4.2`                             | **CP1** (`geopodatki-ui` + `geopodatki-worker`) | ~5         | Separate `/analiza` vs `/racun` tokens; Gmail inline CID phantom attachments           |
| **C**  | UX Polish: Auth-Flash Fix, Checkout State, Copy Hygiene, Fuzzy Search, OPN Badge | `1.3`, `2.2`, `2.3`, `6.1`, `6.2`        | **CP2** (after C+D)                             | ~14        | Static routes turning dynamic if SSR session hits `layout.tsx`; `SET LOCAL` outside tx |
| **D**  | Logo Standardization (`ge◎podatki`) & 1:1 Data / Package Parity                  | `5.1`, `5.2`                             | **CP2** (`geopodatki-ui` + `geopodatki-worker`) | ~9         | PDF v4 two-zone overflow (`pdf-v4-3pass-2.6.0`); preemption/OPN parity                 |

## Global Invariants & Guardrails (Pin for Every Sprint)

1. **Locked UI/Design:** Never alter `--gp-*` CSS tokens, visual design, terracotta checkboxes, or PDF v4 two-zone layout (`pdf-v4-3pass-2.6.0`).
2. **Zero Emojis:** No emojis in UI, emails, PDFs, or CAD outputs.
3. **Production Safety:** Never touch `MINIMAX_PROD_*` or org `118512`. Test drafts target org `246370` ONLY (`MINIMAX_ENV="test"`, `MINIMAX_DRAFT_ONLY="true"`, live fiscalization/FURS strictly blocked whenever `is_test_mode === true`).
4. **Build & Commit Gate Parity:** Every sprint MUST pass `tsc`/build (watch strict `string | null` errors like `order.sku ?? ""` that pass tests but fail Coolify Docker builds), ESLint **0 errors** on touched files (no `unicorn/*` regressions), and relevant Vitest tests.
5. **No Silent Failures:** No swallowed DB errors, no fake `'synced'` status on `sandbox_noop`, no unlogged retry failures.
6. **Valid `commitlint` Scopes** (`commitlint.config.js`, `@commitlint/config-pnpm-scopes` + extras) `[VERIFIED]`: pnpm package basenames (e.g. `ui`, `worker`, `db`, `mod-ops`, `control-plane`) + `fixtures`, `mod-cadastre`, `mod-accounting-minimax`, `master`, `impl`, `design`, `adr`, `ci`, `plan`.

## Locked Product Decisions

1. **Canonical Logo:** Standardize on existing **`ge◎podatki`** (`apps/ui/public/images/geopodatki-logo.png`, served at `https://geopodatki.si/images/geopodatki-logo.png`, SHA-256 `89d3bd4c...`, 872×168) `[VERIFIED]`. Keep `geopodatki.si` in plain-text footers/URLs.
2. **Preemption Rights (`<PreemptionRightsCard>`):** Gate behind `{unlocked}` on `/sl/analiza/[ko]/[st]` (1:1 parity with Free Summary PDF).
3. **Minimax Test Org (`246370`):** Create real customer/item records via `resolveCustomer` / `resolveItem` (deduplicated by `Code`) — do NOT stub with a single dummy code.
4. **Aggregator Disclaimer (replaces ALL `vrnemo denar` / money-back copy):**
   > _"Poročilo združuje trenutno razpoložljive podatke iz uradnih evidenc; za manjkajoče ali neposodobljene podatke v javnih registrih ne odgovarjamo. Če pri izdelavi poročila pride do tehnične napake, ga brezplačno ponovno izdelamo."_

---

## Sprint A — P0 Core: Auth, Entitlements, Checkout Pool & Minimax Test Drafts

**Goal:** Fix clean-browser magic-link unlocks (`1.1`), Stripe return cookie clobbering (`1.2`), unpaid SEPA gating verification (`1.4`), intermittent `503 DB_UNAVAILABLE` (`2.1`), and Minimax Test Org `246370` draft invoices + audit trail (`3.1`, `3.2`).

- **IN SCOPE:** `analiza-export-gate.ts`, 4 `/analiza` callers, `checkout/return/route.ts`, `auth-handoff.ts`, `packages/db/src/client.ts`, `checkout/b2b/route.ts`, `checkout/route.ts`, `packages/mod-accounting-minimax/*`, `apps/worker/src/minimax-outbox-worker.ts`, `packages/mod-ops/drizzle/0017_minimax_draft_audit.sql`, `packages/mod-ops/src/db/schema.ts`, `.env.example`.
- **DO NOT TOUCH:** Email HTML/templates (Sprint B), `RacunClient.tsx` / `MarcomHeader.tsx` / `AnalizaUnlockClient.tsx` / copy (Sprint C), PDF/CAD generators (Sprint D), `MINIMAX_PROD_*`, org `118512`.

### Exact Verified Target Table

| File                                                                        | Line(s)               | Change                                                                                                                                                                                                                                                                                                                                                                                      | Status        |
| --------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/ui/src/lib/analiza-export-gate.ts`                                    | `296-486` (`421-445`) | Add `resolveParcelEntitlement` checking `o.user_id = $1 OR o.claimed_user_id = $1 OR ($verifiedEmail IS NOT NULL AND o.buyer_email_normalized = lower(trim($verifiedEmail)))`, idempotent auto-claim into `claimed_user_id`, and `AND o.access_revoked_at IS NULL` on `b2cRes` + `subRes`.                                                                                                  | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/page.tsx`              | `186-226`, `279-299`  | Pass full `session` (`userId`, `email`, `emailVerified`) into resolver.                                                                                                                                                                                                                                                                                                                     | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts` | `149-174`, `200-211`  | Pass full `session` (`userId`, `email`, `emailVerified`).                                                                                                                                                                                                                                                                                                                                   | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/skica.dxf/route.ts`    | `44-69`               | Pass full `session` (`userId`, `email`, `emailVerified`).                                                                                                                                                                                                                                                                                                                                   | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/skica.gpkg/route.ts`   | `41-66`               | Pass full `session` (`userId`, `email`, `emailVerified`).                                                                                                                                                                                                                                                                                                                                   | `[VERIFIED]`  |
| `apps/ui/src/app/api/checkout/return/route.ts`                              | `104-118`, `180-209`  | Stop mixing `response.headers.append("set-cookie", ...)` with `response.cookies.set(...)` (latter wipes Better Auth cookies). Set `ORDER_ACCESS_COOKIE` first or append all as raw `Set-Cookie` headers. Strip Stripe cross-site `referer`/`origin`/`sec-fetch-site` in `mintBetterAuthSessionCookies`.                                                                                     | `[VERIFIED]`  |
| `apps/ui/src/lib/auth-handoff.ts`                                           | `37-52`               | Assert `sessionCookies.length > 0` and log structured failure diagnostics if minting returns empty or `?error=`.                                                                                                                                                                                                                                                                            | `[VERIFIED]`  |
| `packages/db/src/client.ts`                                                 | `23-27`               | Increase `connectionTimeoutMillis: 1500` → `5000`, `query_timeout: 3000` → `10000`, add `pool.on("error", ...)`.                                                                                                                                                                                                                                                                            | `[VERIFIED]`  |
| `apps/ui/src/app/api/checkout/b2b/route.ts`                                 | `192-210`, `350-368`  | Replace raw `db.$client.query("BEGIN"/"COMMIT")` (runs on `pg.Pool`!) with checked-out `PoolClient` via `pool.connect()` (or `runInPaymentTransaction`) + `finally { client.release() }`.                                                                                                                                                                                                   | `[VERIFIED]`  |
| `apps/ui/src/app/api/checkout/route.ts`                                     | `868-882`             | Log structured error fields (`code`, `constraint`, `detail`, `parcelEid`, `sku`) instead of swallowing everything into blind `DB_UNAVAILABLE`.                                                                                                                                                                                                                                              | `[VERIFIED]`  |
| `packages/mod-accounting-minimax/src/client/minimax-auth.ts`                | `47-98` (`63`)        | Add `orgId: env.MINIMAX_ORG_ID?.trim() \|\| env.MINIMAX_ORGANISATION_ID?.trim() \|\| ""` fallback; read `MINIMAX_DRAFT_ONLY` and `MINIMAX_ENV`.                                                                                                                                                                                                                                             | `[CORRECTED]` |
| `packages/mod-accounting-minimax/src/client/minimax-client.ts`              | `361-411`, `471-579`  | Add `addDraftIssuedInvoice(input)` calling ONLY `POST /api/orgs/{orgId}/issuedinvoices` (no FURS cert, no `issueAndGeneratepdf`, no `assertZdavprEorGate`). Stop swallowing non-404 errors in `resolveCustomer`/`resolveItem`. Hard-block `issueAndGeneratepdf` when `isTestMode === true`.                                                                                                 | `[VERIFIED]`  |
| `packages/mod-accounting-minimax/src/erp/erp-adapter.ts`                    | `158-306`             | Support `draftOnly` mode (`MINIMAX_DRAFT_ONLY=true` or `isTestMode && MINIMAX_ENABLED && orgId`), returning `{ mode: "draft", minimaxInvoiceId, minimaxOrgId }`. Keep `resolveCustomer`/`resolveItem` active (Decision 3).                                                                                                                                                                  | `[VERIFIED]`  |
| `apps/worker/src/minimax-outbox-worker.ts`                                  | `95-143`, `220-313`   | Lift `is_test_mode` block ONLY when `MINIMAX_ENABLED=true && MINIMAX_DRAFT_ONLY=true && orgId` is set (test drafts only). Never mark `sandbox_noop` as `'synced'` or send `invoice_minimax_issued`. Write `minimax_external_id`, `minimax_org_id`, `document_stage`, `status = 'draft_created'`, `last_http_status`, `last_attempt_at`, backoff `next_attempt_at`, and log attempts `1..8`. | `[VERIFIED]`  |
| `packages/mod-ops/drizzle/0017_minimax_draft_audit.sql`                     | new                   | Idempotent additive migration (latest existing is `0016_sprint_c_integrity.sql`; note duplicate `0007_*` files exist).                                                                                                                                                                                                                                                                      | `[CORRECTED]` |
| `packages/mod-ops/src/db/schema.ts`                                         | `367-413`             | Sync missing `external_ref` / `external_request_started_at` (from `0016`) + add `minimax_org_id`, `document_stage`, `last_http_status`, `last_attempt_at`, `'draft_created'` status union.                                                                                                                                                                                                  | `[VERIFIED]`  |
| `.env.example`                                                              | `1-18`                | Document all `MINIMAX_*` vars (`MINIMAX_ENABLED`, `MINIMAX_ENV`, `MINIMAX_DRAFT_ONLY`, `MINIMAX_ORG_ID`, `MINIMAX_API_BASE_URL`, `MINIMAX_TOKEN_URL`, `MINIMAX_CLIENT_ID`, `MINIMAX_CLIENT_SECRET`, `MINIMAX_USERNAME`, `MINIMAX_PASSWORD`, numbering/premise/register IDs).                                                                                                                | `[VERIFIED]`  |

### Surgical Spec

1. **Entitlements:** In `analiza-export-gate.ts`, enforce `o.payment_state = 'paid' AND o.access_revoked_at IS NULL` on every `ops.order_ext` query (guaranteeing unpaid SEPA `awaiting_bank_transfer` never unlocks `/analiza`). Auto-claim guest orders when `session.emailVerified && session.email`. Wire full session object into all 4 `/analiza` callers.
2. **Checkout Return Cookies:** Serialize `ORDER_ACCESS_COOKIE` as a raw `Set-Cookie` string (or call `response.cookies.set(...)` first), then append all Better Auth cookies via `response.headers.append("set-cookie", cookie)`. Use a clean `Headers` object (`host`, `x-forwarded-proto`, `x-forwarded-host`, `user-agent`) in `mintBetterAuthSessionCookies()`.
3. **DB Pool & B2B Tx:** Bump `packages/db/src/client.ts` timeouts to `5000`/`10000` + `pool.on("error")`. In `checkout/b2b/route.ts`, acquire a dedicated `PoolClient` (or `runInPaymentTransaction`) so `BEGIN`/`COMMIT`/`ROLLBACK` stay on one connection. Log PG error code/constraint in `checkout/route.ts`.
4. **Minimax Test Drafts:** Add `addDraftIssuedInvoice` (`POST /issuedinvoices` only). Keep `issueAndGeneratepdf` strictly blocked for `is_test_mode === true`. Never treat HTTP `401`/`403`/`5xx` on `resolveCustomer`/`resolveItem` GET as "not found". Never mark `sandbox_noop` as `'synced'` or enqueue `invoice_minimax_issued`.
5. **Idempotent Migration `packages/mod-ops/drizzle/0017_minimax_draft_audit.sql`:**
   ```sql
   BEGIN;
   ALTER TABLE ops.accounting_outbox
     ADD COLUMN IF NOT EXISTS external_ref text,
     ADD COLUMN IF NOT EXISTS external_request_started_at timestamptz,
     ADD COLUMN IF NOT EXISTS minimax_org_id text,
     ADD COLUMN IF NOT EXISTS document_stage text,
     ADD COLUMN IF NOT EXISTS last_http_status integer,
     ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
   DO $$
   DECLARE c name;
   BEGIN
     FOR c IN
       SELECT conname FROM pg_constraint
       WHERE conrelid = 'ops.accounting_outbox'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%status%'
     LOOP
       EXECUTE format('ALTER TABLE ops.accounting_outbox DROP CONSTRAINT IF EXISTS %I', c);
     END LOOP;
   END $$;
   ALTER TABLE ops.accounting_outbox
     ADD CONSTRAINT accounting_outbox_status_check
     CHECK (status IN ('pending', 'processing', 'draft_created', 'synced', 'awaiting_eor', 'failed', 'dead_letter'));
   COMMIT;
   ```
   _(Pre-existing `0004` CHECK on `status` was unnamed, so dropping by `pg_constraint` lookup guarantees idempotency regardless of constraint name.)_

### Automated Verification Commands

```bash
pnpm --filter @repo/ui typecheck && pnpm --filter @itservant/mod-ops typecheck && pnpm --filter @itservant/mod-accounting-minimax typecheck
pnpm --filter @repo/ui test && pnpm --filter @itservant/mod-accounting-minimax test
pnpm --filter @repo/ui exec eslint <touched-files> && pnpm --filter @itservant/mod-accounting-minimax exec eslint <touched-files>
pnpm check:migrations
```

### Fresh Zero-Cookie Acceptance Checklist

- [ ] Paid buyer clicks magic link in fresh incognito → header = `Moj račun` AND `/sl/analiza/1720/19-4` unlocked (no 3 buy cards).
- [ ] Stripe test card return in fresh incognito → DevTools shows **both** Better Auth session cookie and `gp_order_access`; header = `Moj račun`; report unlocked.
- [ ] Unpaid SEPA in fresh incognito → `/sl/analiza/<ko>/<st>` locked, `/dokument.pdf` returns `403`, `/sl/racun` shows order + proforma PDF.
- [ ] 10 concurrent checkouts on `1735/117-1?sku=bundle_deep_opn` → 0 `503 DB_UNAVAILABLE`, 0 `IDLE IN TRANSACTION` in `pg_stat_activity`.
- [ ] Paid test order processed by worker → Minimax Org `246370` has new `Osnutek`; `ops.accounting_outbox` has `status='draft_created'`, `minimax_org_id='246370'`, `document_stage='draft'`, non-null `minimax_external_id`.

### Commit Message & Rollback

- **Commit:** `fix(ui): unify entitlements, return cookies, tx pool, and minimax test drafts` (split if preferred: `fix(mod-accounting-minimax): ...`, `fix(db): ...`, `fix(mod-ops): ...`)
- **Rollback:** Revert commit; `0017` is additive (only widens `status` CHECK and adds nullable columns) — safe to leave in DB while reverting app/worker code.

### Post-`/clear` Kick-Off Prompt

> Read ONLY the Header (lines 1-35) and `## Sprint A` of `docs/plans/2026-12-23-launch-remediation-sprints.md`. Execute Sprint A surgically respecting all Global Invariants and Locked Product Decisions. Run the Automated Verification Commands (typecheck, vitest, eslint 0 errors, `check:migrations`). Fix any strict TS or unicorn/eslint issues. Stop before committing or pushing and report a concise diff summary + verification output.

---

## Sprint B — Branded Email Shell, Magic Links & Attachments (Zero Raw Token URLs)

**Goal:** Consolidate all transactional + auth emails into one branded shell (`ge◎podatki` HTTPS logo, zero raw token URLs), attach invoice PDF to all paid orders (incl. B2C card), add separate `Odpri Moj račun` magic-link button, and add account-only magic link + accurate attachment copy to unpaid SEPA emails.

- **IN SCOPE:** `packages/mod-ops/src/email/templates.ts`, `packages/mod-ops/src/email/sepa-artifacts.ts`, `apps/ui/src/lib/auth-email.ts`, `apps/ui/src/lib/auth.ts`, `apps/worker/src/index.ts`.
- **DO NOT TOUCH:** Checkout/entitlement logic (Sprint A), UI pages/copy/search (Sprint C), PDF/CAD generators (Sprint D).

### Exact Verified Target Table

| File                                           | Line(s)                                 | Change                                                                                                                                                                                                                                                                                                                                                                                             | Status       |
| ---------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `packages/mod-ops/src/email/templates.ts`      | `382-427`                               | Upgrade `wrapHtmlEmail`: explicit sans-serif stack, public HTTPS `https://geopodatki.si/images/geopodatki-logo.png` (`width="160"`, `alt="geopodatki.si"`, NO inline CID logo), `max-width:600px`, border `#E5DEDA`, primary `#C8431A` (`border-radius:8px`), outline secondary (`1px solid #C8431A`), muted `#5A6570`, footer `geopodatki.si · ECO-VIVO d.o.o. · podpora@geopodatki.si`.          | `[VERIFIED]` |
| `packages/mod-ops/src/email/templates.ts`      | `452, 472, 495, 581-583, 679-683, 1066` | Remove ALL 6 raw URL/token leaks from visible HTML text (see 24-template matrix below). Add separate styled `Odpri Moj račun` button on paid B2C/B2B emails; dynamic attachment copy on SEPA email.                                                                                                                                                                                                | `[VERIFIED]` |
| `apps/ui/src/lib/auth-email.ts`                | `1-51`                                  | Delete duplicate HTML shell (`560px`, `#A83612` pill, `#E2E8F0` border); delegate to `renderEmailTemplate({ template: "auth_user_magic_link", magicLinkUrl })`.                                                                                                                                                                                                                                    | `[VERIFIED]` |
| `apps/ui/src/lib/auth.ts`                      | `504-530`                               | Keep Resend delivery calling `buildBrandedMagicLinkEmail` (now backed by `templates.ts`).                                                                                                                                                                                                                                                                                                          | `[VERIFIED]` |
| `apps/worker/src/index.ts`                     | `635-725`                               | Remove `bank_transfer \|\| isB2bOrder` gate on invoice PDF so **all** paid orders (incl. B2C card) attach `R-YYYY-NNNNNN.pdf` (non-fiscalized label in `PAYMENT_MODE=test`). Mint **two** 24h magic links: `analizaMagicUrl` → `/sl/analiza/<ko>/<st>` and `accountMagicUrl` → `/sl/racun`. Mint account-only 24h magic link → `/sl/racun` for `order_sepa_instructions` (zero `/analiza` unlock). | `[VERIFIED]` |
| `packages/mod-ops/src/email/sepa-artifacts.ts` | `89-171`                                | Return explicit `{ hasProformaPdf, hasInlineQr }` flags on `templatePayload` instead of swallowing failures silently; log warnings on QR/PDF failure.                                                                                                                                                                                                                                              | `[VERIFIED]` |

### All 24 Email Templates — Raw URL/Token HTML Leak Audit `[VERIFIED]`

| #    | Template Key (`templates.ts`)                                                                                                                                                                                                                                                                                                                                                                               | Raw URL/Token in HTML?                                                  | Fix                                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1    | `auth_user_magic_link` (`:452`)                                                                                                                                                                                                                                                                                                                                                                             | **YES** (`Povezava: ${magicLinkUrl}`)                                   | Remove line; keep styled button only                                                                          |
| 2    | `auth_admin_magic_link` (`:472`)                                                                                                                                                                                                                                                                                                                                                                            | **YES** (`Povezava: ${magicLinkUrl}`)                                   | Remove line; keep styled button only                                                                          |
| 3    | `auth_admin_invite` (`:495`)                                                                                                                                                                                                                                                                                                                                                                                | **YES** (`...kopirajte v brskalnik: ${inviteUrl}`)                      | Remove line; keep styled button only                                                                          |
| 4    | `order_confirmed` (`:581-583`)                                                                                                                                                                                                                                                                                                                                                                              | **YES** (`Moj račun: <a>${accountUrl}</a>`, `accountUrl=magicLoginUrl`) | Replace with separate `Odpri Moj račun` button                                                                |
| 5    | `order_confirmed_b2c` (`:581-583`)                                                                                                                                                                                                                                                                                                                                                                          | **YES** (same branch)                                                   | Replace with separate `Odpri Moj račun` button                                                                |
| 6    | `order_confirmed_b2b` (`:679-683`)                                                                                                                                                                                                                                                                                                                                                                          | **YES** (`Moj račun: <a>${accountUrl}</a>`, `accountUrl=magicLoginUrl`) | Replace with separate `Odpri Moj račun` button                                                                |
| 7    | `team_invite` (`:1066`)                                                                                                                                                                                                                                                                                                                                                                                     | **YES** (`Povezava: ${inviteUrl}`)                                      | Remove line; keep styled button only                                                                          |
| 8–24 | `order_sepa_instructions`, `order_sepa_reminder_day3`, `order_sepa_paid`, `order_expired`, `credit_note`, `invoice_minimax_issued`, `order_refunded`, `subscription_activated`, `subscription_dunning`, `subscription_canceled`, `contact_received`, `contact_user_receipt`, `contact_admin_alert`, `feedback_suggestion_receipt`, `partner_application_receipt`, `account_deleted_gdpr`, `admin_ops_alert` | **NO** (buttons/text only; verify `0` raw tokens in HTML)               | Inherit upgraded `wrapHtmlEmail` shell; fix SEPA dynamic attachment copy + `Odpri Moj račun in predračun` CTA |

### Surgical Spec

1. **Logo URL check:** `apps/ui/public/images/geopodatki-logo.png` is served directly by Next.js at `https://geopodatki.si/images/geopodatki-logo.png` `[VERIFIED]`. Use `<img src="https://geopodatki.si/images/geopodatki-logo.png" alt="geopodatki.si" width="160" style="display:block;border:0;height:auto;">` — NO inline CID attachment so Gmail never shows phantom attachments on SEPA emails.
2. **Paid B2C / B2B Parcel Emails:** Primary button `Odprite analizo in prenesite PDF` (magic link → `/sl/analiza/<ko>/<st>`), secondary `Prenesite DXF` / `Prenesite GPKG` when entitled, separate styled button `Odpri Moj račun` (separate 24h magic link → `/sl/racun`). Always attach `R-YYYY-NNNNNN.pdf`.
3. **Unpaid SEPA Email:** Single CTA `Odpri Moj račun in predračun` (account-only 24h magic link → `/sl/racun`). Copy dynamically states: `hasProformaPdf && hasInlineQr` → `"Predračun je v priponki; plačilno QR kodo najdete zgoraj."` | `hasProformaPdf && !hasInlineQr` → `"Predračun najdete v priponki tega sporočila."` | `!hasProformaPdf` → omit attachment claim.
4. **Zero emojis** verified across all templates and `auth-email.ts`.

### Automated Verification Commands

```bash
pnpm --filter @itservant/mod-ops typecheck && pnpm --filter @repo/ui typecheck && pnpm --filter @repo/worker typecheck
pnpm --filter @itservant/mod-ops test && pnpm --filter @repo/ui test
pnpm --filter @itservant/mod-ops exec eslint src/email/templates.ts src/email/sepa-artifacts.ts
pnpm --filter @repo/ui exec eslint src/lib/auth-email.ts src/lib/auth.ts
```

### Fresh Zero-Cookie Acceptance Checklist

- [ ] Rendered HTML of paid B2C card, paid B2B, unpaid SEPA, and login magic-link emails: canonical `ge◎podatki` logo (`width="160"`), 0 raw `http` token URLs in visible text, 0 emojis.
- [ ] Paid B2C card email has `R-YYYY-NNNNNN.pdf` attached (non-fiscalized label in `test` mode).
- [ ] Fresh incognito click on `Odprite analizo in prenesite PDF` → logged in + unlocked `/sl/analiza/<ko>/<st>`.
- [ ] Fresh incognito click on `Odpri Moj račun` → logged in on `/sl/racun`.
- [ ] Fresh incognito click on `Odpri Moj račun in predračun` (unpaid SEPA) → logged in on `/sl/racun`, proforma downloadable, `/sl/analiza/<ko>/<st>` remains locked; attachment copy matches actual attached file(s).

### Commit Message & Rollback

- **Commit:** `feat(mod-ops): unify branded email shell, attachments, and magic-link CTAs`
- **Rollback:** Revert commit; zero DB schema changes.

### Post-`/clear` Kick-Off Prompt

> Read ONLY the Header (lines 1-35) and `## Sprint B` of `docs/plans/2026-12-23-launch-remediation-sprints.md`. Execute Sprint B surgically respecting all Global Invariants and Locked Product Decisions. Run the Automated Verification Commands (typecheck, vitest, eslint 0 errors). Stop before committing or pushing and report a concise diff summary + verification output.

---

### Deploy Checkpoint 1 (After Sprint A + B)

1. **DB Migration FIRST (on `coolify-db`):** Apply `packages/mod-ops/drizzle/0017_minimax_draft_audit.sql` (idempotent) and verify `ops.accounting_outbox` columns + `accounting_outbox_status_check` includes `'draft_created'`.
2. **Coolify Env Vars Check:** Confirm `MINIMAX_DRAFT_ONLY=true`, `MINIMAX_ENABLED=true`, `MINIMAX_ENV=test`, `MINIMAX_ORG_ID=246370`, `UMAMI_WEBSITE_ID` (buildtime+runtime), `UMAMI_INTERNAL_URL` (runtime). Never touch `MINIMAX_PROD_*` or `118512`.
3. **Push & Redeploy:** Deploy `geopodatki-ui` + `geopodatki-worker`.
4. **Fresh Zero-Cookie Smoke Tests:**
   - [ ] B2C test card return → header=`Moj račun`, report unlocked, both cookies present.
   - [ ] Paid email → both buttons work in fresh incognito, invoice PDF attached, 0 raw token URLs.
   - [ ] Unpaid SEPA email → account-only magic link opens `/sl/racun` + proforma PDF; `/sl/analiza` returns `403`.
   - [ ] Worker run on paid test order → `Osnutek` created in Minimax Org `246370`, `ops.accounting_outbox.status='draft_created'`.
   - [ ] 10 concurrent checkouts on `1735/117-1?sku=bundle_deep_opn` → 0 `503 DB_UNAVAILABLE`.

---

## Sprint C — UX Polish, Auth-Flash Fix, Checkout State, Fuzzy Search & OPN Badge

**Goal:** Eliminate `/sl/racun` & header auth flash (`1.3`), fix `dxf_only` banner vs active checkout mismatch (`2.2`), replace all `javno beto`/`beta`/`vrnemo denar` copy (`2.3`), add Tier-2 `pg_trgm` fuzzy search (`6.1`), and fix cold-parcel green OPN badge race (`6.2`).

- **IN SCOPE:** `racun/page.tsx`, `RacunClient.tsx`, `MarcomHeader.tsx`, `AnalizaUnlockClient.tsx`, `ResetBetaButton.tsx`, `pravno/page.tsx`, `content/pravno/pogoji.mdx`, `public/search-index.json`, `api/checkout/promo/{route,reset/route}.ts`, `lib/geo-summary.ts`, `api/parcels/lookup/route.ts`, `analiza/[ko]/[st]/page.tsx`, `MapPortalClient.tsx`.
- **DO NOT TOUCH:** `(marcom)/layout.tsx` (does **not** exist `[CORRECTED]`), `[locale]/layout.tsx` (must stay static-safe for `/`, `/cenik`, `/vodnik`!), PDF/CAD generators (Sprint D), backend promo cookie key `gp_beta_entitlement`.

### Exact Verified Target Table

| File                                                                                      | Line(s)                                                       | Change                                                                                                                                                                                                                                                     | Status        |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/ui/src/app/[locale]/(marcom)/racun/page.tsx`                                        | `35-94`                                                       | Call `getSessionSSR()` (route is already `force-dynamic`); pass `initialSignedIn` & `initialUserEmail` to `<RacunClient />`.                                                                                                                               | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx`                     | `175-176`, `954`, `957`                                       | Initialize `useState(initialSignedIn)` / `useState(initialUserEmail)` and pass `initialSignedIn={signedIn}` to `<MarcomHeader />`.                                                                                                                         | `[VERIFIED]`  |
| `apps/ui/src/components/elementary/MarcomHeader.tsx`                                      | `24-53`                                                       | Accept optional `initialSignedIn?: boolean` prop (default `false`); seed state from it. Keep dynamic callers passing it without touching `[locale]/layout.tsx`. (`(marcom)/layout.tsx` does not exist.)                                                    | `[CORRECTED]` |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/_components/AnalizaUnlockClient.tsx` | `76-97`, `216`, `427-492`, `639`                              | Add `useEffect` syncing `selectedSku` with `initialSku`. Move/relabel `dxf_only` banner so it never impersonates the active checkout header above the 39,90 € form. Replace `javno beto`/`testni dostop`/`vrnemo denar` with Locked Decision 4 disclaimer. | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/_components/ResetBetaButton.tsx`     | `31`                                                          | Replace `"Ponastavi testni dostop"` → `"Ponastavi promocijski dostop"`.                                                                                                                                                                                    | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/pravno/page.tsx`                                       | `31`                                                          | Remove `"beta"` from legal summary copy.                                                                                                                                                                                                                   | `[VERIFIED]`  |
| `apps/ui/content/pravno/pogoji.mdx`                                                       | `25`                                                          | Replace `vrnemo denar` bullet with Locked Decision 4 aggregator disclaimer.                                                                                                                                                                                | `[VERIFIED]`  |
| `apps/ui/public/search-index.json`                                                        | `28, 37`                                                      | Regenerate via `node apps/ui/scripts/build-search-index.mjs` (also runs in `@repo/ui` `prebuild`).                                                                                                                                                         | `[VERIFIED]`  |
| `apps/ui/src/app/api/checkout/promo/route.ts`                                             | `189`                                                         | Replace `"testni dostop"` message with `"promocijski dostop"`.                                                                                                                                                                                             | `[VERIFIED]`  |
| `apps/ui/src/app/api/checkout/promo/reset/route.ts`                                       | `8`                                                           | Replace `"Testni dostop ponastavljen."` → `"Promocijski dostop ponastavljen."`.                                                                                                                                                                            | `[VERIFIED]`  |
| `apps/ui/src/lib/geo-summary.ts`                                                          | `600-665`                                                     | Add Tier-2 `pg_trgm` `<%` fallback when Tier-1 `ILIKE` returns 0 rows (`(streetNorm \|\| normalized).length >= 4`), reusing existing `address_search_trgm_idx` GIN index.                                                                                  | `[VERIFIED]`  |
| `apps/ui/src/app/api/parcels/lookup/route.ts`                                             | `34-35`, `125, 148, 201`                                      | Pass `parcelGeomWkt: { [eid]: ringD96ToMultiPolygonWkt(result.parcelRingD96) }` into `getDeepOpnEligibility(...)`. Skip `max-age=3600` when `deepOpnStatus === "unknown"` or transient `GEOM_MISSING`.                                                     | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/page.tsx`                            | `271`, `424`                                                  | Pass `parcelGeomWkt` to `getDeepOpnEligibility(...)` when available; pass `initialSignedIn={Boolean(sessionUserId)}` to `<MarcomHeader />`.                                                                                                                | `[VERIFIED]`  |
| `apps/ui/src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx`             | `852`, `1323, 1428, 1530, 1603, 1713, 2376, 2407, 4023, 4080` | Reset `matchedDeepOpnStatus("unknown")` on every `setMatchedParcel(null)` and update/reset on `selectSampleParcel` / vector-tile click.                                                                                                                    | `[VERIFIED]`  |

### Surgical Spec

1. **Static vs Dynamic Guard:** `apps/ui/src/app/[locale]/(marcom)/layout.tsx` does NOT exist; `MarcomHeader` is imported directly per page (`racun`, `analiza`, `zemljevid`, `pravno`, `vodnik`, etc.). Passing optional `initialSignedIn` ONLY in dynamic routes (`racun/page.tsx`, `analiza/[ko]/[st]/page.tsx`) keeps static routes (`/`, `/cenik`, `/vodnik`) statically generated with zero `DYNAMIC_SERVER_USAGE`.
2. **Safe `SET LOCAL` Pattern in `geo-summary.ts`:** Outside a transaction, PostgreSQL silently ignores `SET LOCAL`. Acquire a dedicated `PoolClient` from the geo pool (`const client = await pool.connect()`), wrap in `try { await client.query("BEGIN"); await client.query("SET LOCAL pg_trgm.word_similarity_threshold = 0.4"); const res = await client.query(... WHERE $1 <% a.search_normalized ...); await client.query("COMMIT"); } catch (err) { await client.query("ROLLBACK").catch(() => {}); throw err; } finally { client.release(); }`. Tier-1 `ILIKE` stays untouched (0 ms added for exact hits like `krakovska`).
3. **Search Index Regeneration:** After editing `apps/ui/content/pravno/pogoji.mdx`, run `node apps/ui/scripts/build-search-index.mjs` (`apps/ui/package.json:6`, `prebuild`) `[VERIFIED]`.

### Automated Verification Commands

```bash
node apps/ui/scripts/build-search-index.mjs
pnpm --filter @repo/ui typecheck && pnpm --filter @repo/ui test && pnpm --filter @repo/ui build
pnpm --filter @repo/ui exec eslint <touched-files>
```

### Fresh Zero-Cookie Acceptance Checklist

- [ ] Slow-3G reload on `/sl/racun` while logged in → 0 flash of login wall or `Prijava`.
- [ ] `GET /sl/cenik` and `GET /sl/vodnik` build cleanly as static/ISR (no `DYNAMIC_SERVER_USAGE`).
- [ ] Open `/sl/analiza/1735/117-1?sku=bundle_deep_opn` → checkout header & price both show `Celoten paket z globinskim OPN` / `39,90 €`.
- [ ] Grep `apps/ui/src apps/ui/content apps/ui/public/search-index.json` for `javno beto`, `vrnemo denar` → 0 user-facing matches.
- [ ] Search `krakovks` → returns Domžale, Ljubljana, and Voglje (`Krakovska ulica`); `krakovska` unchanged.
- [ ] Fresh incognito on `/sl/zemljevid` with cold OPN-covered parcel → green `✓ OPN / EUP podprt` badge appears immediately next to `Meja je urejena`.

### Commit Message & Rollback

- **Commit:** `fix(ui): eliminate auth flash, align checkout SKU, fuzzy search, and OPN badge`
- **Rollback:** Revert commit; zero DB schema changes.

### Post-`/clear` Kick-Off Prompt

> Read ONLY the Header (lines 1-35) and `## Sprint C` of `docs/plans/2026-12-23-launch-remediation-sprints.md`. Execute Sprint C surgically respecting all Global Invariants and Locked Product Decisions. Run `build-search-index.mjs`, typecheck, test, build, and eslint (0 errors). Stop before committing or pushing and report a concise diff summary + verification output.

---

## Sprint D — Document Logo Standardization & 1:1 Data / Package Parity

**Goal:** Standardize all PDFs on canonical **`ge◎podatki`** (`geopodatki-logo.png`), migrate `/api/sample-pdf` to `pdf-v4-3pass-2.6.0`, gate `<PreemptionRightsCard>` behind `{unlocked}`, and close 1:1 data parity gaps across Web UI, Paid PDF, DXF, and GPKG.

- **IN SCOPE:** `pdf-brand-logo.ts`, `unicode-summary-pdf.ts`, `api/sample-pdf/route.ts`, `analiza/[ko]/[st]/page.tsx`, `canonical-subject.ts`, `dokument.pdf/route.ts`, `pdf-v4/templates.ts`, `skica.dxf/route.ts`, `analiza-cad-export.ts`.
- **DO NOT TOUCH:** PDF v4 two-zone layout geometry/margins (`pdf-v4-3pass-2.6.0`), `--gp-*` tokens, terracotta checkboxes, `apps/ui/public/images/geopodatki-logo.png` (keep existing `ge◎podatki` asset per Decision 1).

### Exact Verified Target Table

| File                                                                        | Line(s)                  | Change                                                                                                                                                                                      | Status       |
| --------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `apps/ui/src/lib/pdf-brand-logo.ts`                                         | `29-122`                 | Align vector fallback with canonical inline `ge◎podatki` (remove 4 extra cardinal ticks, stop placing mark left of word, deprecate standalone `markOnly` `◎`).                              | `[VERIFIED]` |
| `apps/ui/src/lib/unicode-summary-pdf.ts`                                    | `390-393`                | Embed `geopodatki-logo.png` (`ge◎podatki`) instead of `drawGeopodatkiVectorLogo`.                                                                                                           | `[VERIFIED]` |
| `apps/ui/src/app/api/sample-pdf/route.ts`                                   | `12`                     | Migrate from legacy `buildUnicodeAnalizaPdf` (`unicode-analiza-pdf.ts`) to `pdf-v4-3pass-2.6.0` (preserving two-zone layout).                                                               | `[VERIFIED]` |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/page.tsx`              | `1726-1748`              | Pass real `regimes` + `classifyPropertyArchetype` into `evaluatePreemptionRights`; move `<PreemptionRightsCard>` inside `{unlocked}` (Decision 2).                                          | `[VERIFIED]` |
| `apps/ui/src/lib/canonical-subject.ts`                                      | `1241-1356`, `1522-1538` | Include `natura2000`, `zgsForestZone`, `roadCorridor`, `mkgpAgriClass` in `summary.regimes`; preserve GJI `operator` + all 7 pillars.                                                       | `[VERIFIED]` |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts` | `413-436`                | Pass `spatialExtras.opnParameters` (`fzMax`, `fiMax`, `heightMax`, `setbackMinM`) and detailed `drsvHazards` into Paid PDF builder.                                                         | `[VERIFIED]` |
| `apps/ui/src/lib/pdf-v4/templates.ts`                                       | `510-524`, `1049-1143`   | Render GJI `operator` + all 7 pillars (`"ni zaznano v bližini"` when absent), `opnParameters`, and detailed `drsvHazards` inside existing two-zone layout (zero page-overflow regressions). | `[VERIFIED]` |
| `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/skica.dxf/route.ts`    | `75`                     | Pass `zkgjiFeatures` from `fetchAtlasLayerSnapshots` into `buildAnalizaFromSummary(summary, ...)`.                                                                                          | `[VERIFIED]` |
| `apps/ui/src/lib/analiza-cad-export.ts`                                     | `203-242`, `624-663`     | Translate all 7 GJI labels in DXF to Slovenian (`UTILITY_LABEL_SL`). In GPKG: remove fabricated `50` m distance (use `NULL`); stop writing `parcelRings[0]` as `zces2_corridors` geometry.  | `[VERIFIED]` |

### Automated Verification Commands

```bash
pnpm --filter @repo/ui typecheck && pnpm --filter @repo/ui test && pnpm --filter @repo/ui build
pnpm --filter @repo/ui exec eslint <touched-files>
```

### Fresh Zero-Cookie Acceptance Checklist

- [ ] Visual inspect Free Summary PDF, Paid Report PDF (`pdf-v4-3pass-2.6.0`), `/api/sample-pdf`, Proforma PDF, Invoice PDF → identical `ge◎podatki` logo, 0 standalone `◎`, 0 4-tick variants, 0 emojis, no two-zone overflow.
- [ ] Unauthenticated `/sl/analiza/[ko]/[st]` hides `<PreemptionRightsCard>` (matches Free Summary PDF).
- [ ] Side-by-side `bundle_deep_opn` parity (`1720/19-4`, `1735/117-1`): Web UI == Paid PDF for preemption, `fzMax`/`fiMax`/`heightMax`/`setbackMinM`, VVO/DRSV/Natura/forest regimes, and 7-pillar GJI + operators.
- [ ] DXF labels 100% Slovenian; GPKG contains 0 fabricated `50` m values and 0 parcel-polygon-as-corridor rows.

### Commit Message & Rollback

- **Commit:** `feat(ui): standardize geopodatki logo and close PDF/DXF/GPKG parity gaps`
- **Rollback:** Revert commit; zero DB schema changes.

### Post-`/clear` Kick-Off Prompt

> Read ONLY the Header (lines 1-35) and `## Sprint D` of `docs/plans/2026-12-23-launch-remediation-sprints.md`. Execute Sprint D surgically respecting all Global Invariants (`pdf-v4-3pass-2.6.0` two-zone layout!) and Locked Product Decisions. Run the Automated Verification Commands (typecheck, test, build, eslint 0 errors). Stop before committing or pushing and report a concise diff summary + verification output.

---

### Deploy Checkpoint 2 (After Sprint C + D)

1. Push & redeploy `geopodatki-ui` + `geopodatki-worker`.
2. Run fresh zero-cookie smoke tests from **Sprint C** & **Sprint D** checklists (Slow-3G `/sl/racun`, `1735/117-1?sku=bundle_deep_opn`, `krakovks`, cold OPN badge, PDF logos + 1:1 parity across Free PDF, Paid PDF, `/api/sample-pdf`, Proforma PDF, Invoice PDF, DXF, GPKG).

### Post-Launch Ops Reminders

1. **Anže (`anzi.sluga@gmail.com`) Passkey enrollment on `admin.geopodatki.si`:** Cloudflare Access login first → fresh 15-min token → register Passkey.
2. **When FURS certificate arrives:** Add numbering series in org `246370` → run 1 fiscalized test round-trip → fetch `DisplayType="IR"` template ID for prod org `118512` → pin `MINIMAX_REPORT_TEMPLATE_ID_IR` in `.env`/Vaultwarden/Coolify → switch `MINIMAX_ENV="prod"`, `MINIMAX_DRAFT_ONLY="false"`, `MINIMAX_ORG_ID="118512"`.
3. **Post-Jan-1 cleanup:** Verify `apps/ui/src/components/elementary/NewYear2027Notice.tsx:7` (`CUTOFF_MS = Date.parse("2027-01-01T00:00:00+01:00")`) auto-disables cleanly `[VERIFIED]`.
