# `geopodatki.si` — Master Roadmap & Technical Specification (`S43`–`S47`)

> **Status:** Active Architectural & Implementation Blueprint  
> **Scope:** Sprints `S43` through `S47` (Post-Anže Audit Remediation, Single-Pipeline Architecture, Legal/SEO Compliance, `vm209` Search Cutover, and Wave B Spatial Intelligence)  
> **Related ADRs:** [ADR-0008](./adr/0008-single-parcel-report-pipeline.md), [ADR-0009](./adr/0009-artifact-entitlements-and-curiosity-gap-pricing.md), [ADR-0010](./adr/0010-adaptive-legalization-regime-engine.md), [ADR-0011](./adr/0011-derived-spatial-intelligence-waves.md)

---

## 0. Non-Negotiable Brand, Legal & Terminology Guardrails

Every deliverable in `S43`–`S47` must strictly enforce the following invariants across UI, PDF, emails, and legal pages:

| Domain                          | Mandatory Standard                                                                                                                                                                                                                                                                                                                                  |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Legal Entity**                | **`ECO-VIVO d.o.o.`**, `Krakovska ulica 35, 1000 Ljubljana`, Matična številka `3955109000`, Davčna številka `41827295`, Okrožno sodišče v Ljubljani.                                                                                                                                                                                                |
| **VAT Regime**                  | `non_vat` (`ADR-0007`) — _"Cena je končna. Nismo zavezanci za DDV."_ printed **once** at the `/cenik` and checkout footer, never repeated per pricing card.                                                                                                                                                                                         |
| **Phone Numbers**               | **Zero phone numbers anywhere** on the portal, footer, `/kontakt`, or `/pravno/*`.                                                                                                                                                                                                                                                                  |
| **Email Addresses (Resend)**    | `podpora@geopodatki.si` (general support & `Reply-To` on transactional mail), `racuni@geopodatki.si` (invoices & order confirmations), `info@geopodatki.si` (general/partner inquiries). SPF, DKIM, and DMARC verification required before live sending.                                                                                            |
| **SEPA / Bank Branding**        | **Zero public mentions of `"Revolut Business SEPA"`** on `/cenik`, footer, `/pravno/*`, `/kontakt`, or checkout payment selector — always display **`"SEPA nakazilo na poslovni TRR"`**. Actual IBAN (`LT06 3250 0862 0796 3485`, BIC `REVOLT21`) appears **only** in generated proforma invoices, order confirmation emails, and UPN/EPC QR slips. |
| **Slovenian Copy & Formatting** | Never use `"elaborat"` or `"izvod"` in user-facing copy. Always use formal Slovenian _vikanje_, decimal commas (`formatDecimalSI` in `apps/ui/src/lib/format-si.ts`), European dates (`31. 12. 2026` via `formatDateSI`), and metric units (`m`, `km`, `m²`, `ha`).                                                                                 |
| **Kernel Protection**           | Never modify `kernel.manifest.json`, `scripts/coolify-pre-deploy-migrate.mjs`, or core kernel tables without governance approval.                                                                                                                                                                                                                   |

---

## 1. Exact Database Rules, Migrations & SQL Functions

### 1.1 `geopodatki_app` (`DATABASE_URL_APP`) — `packages/mod-ops/drizzle/0005_s43_s47_credit_packs_quotas_and_regime_audit.sql`

Builds on `0004_s30_s34_inbox_brand_saved_accounting.sql` (`ops.*` and `pricing.*`):

1. **`Projektna zaloga` Credit Packs (`ops.credit_pack_balance` & `ops.credit_pack_ledger`):**
   - Non-recurring 12-month credit packs (`pack_5`: `5×` Celoten paket = `79,00 €`; `pack_10`: `10×` Celoten paket = `139,00 €`, single invoice).
   - `ops.credit_pack_balance`:
     - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
     - `user_id text NOT NULL`
     - `company_id uuid REFERENCES ops.company(id)`
     - `sku text NOT NULL CHECK (sku IN ('pack_5', 'pack_10'))`
     - `credits_total integer NOT NULL CHECK (credits_total IN (5, 10))`
     - `credits_remaining integer NOT NULL CHECK (credits_remaining >= 0)`
     - `order_id uuid REFERENCES ops.order_ext(id)`
     - `expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 months')`
     - `created_at timestamptz NOT NULL DEFAULT now()`
   - `ops.credit_pack_ledger`:
     - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
     - `pack_id uuid NOT NULL REFERENCES ops.credit_pack_balance(id)`
     - `parcel_eid text NOT NULL`
     - `delta integer NOT NULL` (`-1` on parcel unlock, `+1` on rollback)
     - `created_at timestamptz NOT NULL DEFAULT now()`
     - `UNIQUE (pack_id, parcel_eid)` (idempotent parcel re-access within 12 months).

2. **Tightened B2B Quotas & DXF Overage (`ops.b2b_usage_monthly` & `ops.b2b_dxf_usage_daily`):**
   - Align `B2B_QUOTA_TIERS` in `packages/mod-ops/src/quotas/b2b-quotas.ts` with `pricing.price_version`:
     - `b2b_pro_monthly` (`49 €`): `5` bundles/mo (`deep_opn = false`), `60` DXF/mo.
     - `b2b_pro_plus_monthly` (`99 €`): `15` bundles/mo (`deep_opn = true`), `200` DXF/mo, custom logo (`ops.partner_brand`).
     - `b2b_studio_monthly` (`199 €`): `40` bundles/mo (`deep_opn = true`), `500` DXF/mo, white-label, `5` seats.
     - `b2b_pro_prepaid_6m` (`249 €` via `"SEPA nakazilo na poslovni TRR"`): `6 ×` monthly Pro entitlement.
   - Add `dxf_overage_count integer NOT NULL DEFAULT 0` and `dxf_overage_unit_eur numeric(6,2) NOT NULL DEFAULT 0.60` to `ops.b2b_usage_monthly` so overage beyond monthly DXF quota is metered cleanly at `0,60 €/DXF`.

3. **Legalization Regime Command Audit (`ops.command`):**
   - Register command types `cadastre.regime.upsert` and `cadastre.regime.set_status` in `COMMAND_SET_V1` (`packages/mod-ops/src/commands/command-set.ts`) so edits made via `admin.geopodatki.si` are recorded in `ops.command` / `ops.command_event` before writing to `geopodatki_geo`.

---

### 1.2 `geopodatki_geo` (`DATABASE_URL_GEO`) — `packages/mod-cadastre/drizzle/0004_s43_s47_report_pipeline_regime_and_derived.sql`

Builds on `0003_drsv_hazards_and_opn_decree.sql`:

1. **Canonical Utility Profile Function (`cadastre.fn_utility_profile(p_eid text)`):**
   - Strictly **boundary-to-geometry** `ST_Distance(p.geom, u.geom)` (never centroid distance, **zero `LIMIT 4`** truncation).
   - Returns one row per utility kind (`road`, `water`, `wastewater`, `electricity`, `gas`, `telecom`) with `nearest_distance_m numeric(10,2)`, `intersects boolean`, `is_underground boolean`, `operator text`, `opuscenost boolean`.

2. **Adaptive Legalization Regime Table (`cadastre_meta.legalization_regime`):**
   - Schema per [ADR-0010](./adr/0010-adaptive-legalization-regime-engine.md):
     - `id text PRIMARY KEY`
     - `act text NOT NULL`
     - `article text NOT NULL`
     - `title_sl text NOT NULL`
     - `effect text NOT NULL`
     - `applies_to text NOT NULL`
     - `cutoff_date date NOT NULL`
     - `filing_deadline_date date`
     - `effective_from date NOT NULL`
     - `repealed_at date`
     - `status text NOT NULL CHECK (status IN ('enacted', 'proposed', 'repealed'))`
     - `conditions_json jsonb NOT NULL DEFAULT '{}'::jsonb`
     - `evidence_priority_json jsonb NOT NULL DEFAULT '[]'::jsonb`
     - `legal_basis_url text`
     - `explanation_template_sl text NOT NULL`
     - `reviewed_by text`
     - `reviewed_at timestamptz`
   - Seeded with `GZ-1` (`150. člen`), `GZ-1B`, and `Predlog GZ-1C` (`146.a člen`, `3. 12. 2026`, `status = 'proposed'`; note that the earlier `146. člen` was annulled by the Constitutional Court), gated on legal sign-off (`reviewed_by IS NOT NULL`).
   - **Tamper-Evident Legislation Snapshot (`rules_sha256` + `last_verified_at`):** Compute a deterministic SHA-256 digest (displayed as an 8-char fingerprint) over active `cadastre_meta.legalization_regime` rows + `last_verified_at`, persisted as `legalRulesHash` / `legalVerifiedAt` in `ParcelReportV1` and rendered in `/analiza`, `dokument.pdf`, and `/vodnik/legalizacija-gz-1c` (_"Pravni okvir preverjen: 10. 12. 2026 · Odtis pravil: `<hash>`"_).

3. **Wave A Derived Spatial Intelligence Cache (`cadastre.parcel_derived_metrics`):**
   - Keyed by `(parcel_eid text PRIMARY KEY, algo_version text NOT NULL)`:
     - `fz_headroom_m2 numeric(12,2)`
     - `max_btp_m2 numeric(12,2)`
     - `buildable_envelope_w_m numeric(8,2)`
     - `buildable_envelope_h_m numeric(8,2)`
     - `buildable_envelope_area_m2 numeric(12,2)`
     - `setback_applied_m numeric(5,2)`
     - `road_frontage_m numeric(10,2)`
     - `is_corner_parcel boolean`
     - `landlocked_risk boolean`
     - `shape_compactness numeric(6,4)`
     - `radon_zone text`
     - `data_completeness_pct smallint CHECK (data_completeness_pct BETWEEN 0 AND 100)`
     - `neighborhood_150m_json jsonb NOT NULL DEFAULT '{}'::jsonb`
     - `multi_parcel_building boolean NOT NULL DEFAULT false`
     - `linked_parcel_eids jsonb NOT NULL DEFAULT '[]'::jsonb`
     - `computed_at timestamptz NOT NULL DEFAULT now()`

4. **Canonical Report Cache (`cadastre.parcel_report_cache`):**
   - Keyed by `(parcel_eid text, algo_version text, snapshot_id text)` storing validated `ParcelReportV1` JSONB for `< 50 ms` warm reads across Web, PDF, and GPKG.

5. **Wave B Open-Data Tables (Sprint `S47`):**
   - `cadastre.etn_market_medians` (ETN 3-year realized medians under `CC BY 4.0`)
   - `cadastre.parcel_accessibility` (Valhalla/OSRM walk/drive times in minutes to `OŠ`, `vrtec`, motorway, `ZD`)
   - `cadastre.parcel_lidar_solar` (LiDAR/DMR `> 15 %` / `> 25 %` slope shares & roof PV `kWp`)
   - `cadastre.parcel_telecom` (AKOS FTTH fiber coverage)

---

## 2. File-by-File Change Map ("What to Change, Where, and How")

| Package / App           | File Path                                                                                                  | Planned Change                                                                                                                                                                                                                                                                                                                                                                          | Sprint              |
| :---------------------- | :--------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| `packages/mod-cadastre` | `src/contracts/parcel-report-v1.ts` _(new)_                                                                | Define Zod `ParcelReportV1Schema` (14+ canonical fields, `ParcelReportV1` type).                                                                                                                                                                                                                                                                                                        | `S43`               |
| `packages/mod-cadastre` | `src/evaluator/build-parcel-report.ts` _(new)_                                                             | Implement `buildParcelReport(eid, opts)` reading `KN_PARCELE_X_RPE_OBCINE`, `cadastre.fn_utility_profile`, `cadastre_meta.legalization_regime`, deduplicated hazard classes, Wave A metrics, and `formatParcelNo` / `formatFZ`.                                                                                                                                                         | `S43`               |
| `packages/mod-cadastre` | `src/evaluator/build-elaborate-v1.ts`                                                                      | Enforce hard `UNCERTAIN` invariant when `evidence.length === 0` (`Arhivski DOF: ni na voljo` can never yield `verjetno izpolnjen`).                                                                                                                                                                                                                                                     | `S43`               |
| `packages/mod-cadastre` | `src/db/schema.ts` + `drizzle/0004_*.sql`                                                                  | Add `legalizationRegime`, `parcelDerivedMetrics`, `parcelReportCache`, `fn_utility_profile`, and Wave B schema definitions.                                                                                                                                                                                                                                                             | `S43` / `S47`       |
| `packages/mod-cadastre` | `src/__tests__/golden-60-parcels.test.ts`                                                                  | Add `web === pdf === gpkg` 14-field parity assertion across all 60 golden parcels.                                                                                                                                                                                                                                                                                                      | `S43`               |
| `packages/mod-ops`      | `src/pricing/catalog.ts` + `src/quotas/b2b-quotas.ts`                                                      | Update B2C/B2B rate cards, `Projektna zaloga` (`pack_5`, `pack_10`), tightened B2B DXF limits (`60/200/500`), `0,60 €/DXF` overage, and remove any public `"Revolut Business SEPA"` wording.                                                                                                                                                                                            | `S43`–`S44`         |
| `packages/mod-ops`      | `drizzle/0005_*.sql`                                                                                       | Add `ops.credit_pack_balance`, `ops.credit_pack_ledger`, DXF overage columns, and `cadastre.regime.*` command types.                                                                                                                                                                                                                                                                    | `S43`               |
| `apps/ui`               | `src/lib/analiza-export-gate.ts` + `src/lib/promo-entitlement.ts`                                          | Implement `assertEntitlement(principal, artifact, parcelEid)` + `SKU_ENTITLEMENTS`, isolate `promo.god_mode` to `GEODET-TEST`, and enforce per-EUP Deep OPN gate (`confidence === 'verbatim' && articles.length > 0`).                                                                                                                                                                  | `S43`               |
| `apps/ui`               | `src/lib/unicode-analiza-pdf.ts` & `src/lib/analiza-cad-export.ts`                                         | Consume `buildParcelReport(eid)` exclusively; enforce `EPSG:3794` on all `.gpkg` layers (`parcels`, `buildings`, `utilities`), unify `formatFZ` & `formatParcelNo`, deduplicate hazard polygons, strip raw codes (`NUV1`).                                                                                                                                                              | `S43`               |
| `apps/ui`               | `src/app/api/checkout/route.ts`                                                                            | Pass `locale: 'sl'` to Stripe Checkout, enforce per-EUP Deep OPN eligibility, support `pack_5`/`pack_10` and `"SEPA nakazilo na poslovni TRR"`.                                                                                                                                                                                                                                         | `S43`–`S44`         |
| `apps/ui`               | `src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx`                                      | Add dynamic collapsible map layer legend (`#1`), rework Left Drawer to "Facts Free / Synthesis Paid" without grey blur (`#4, #29, #31`), fix mobile sheet & contrast.                                                                                                                                                                                                                   | `S44`               |
| `apps/ui`               | `src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx` & `analiza/[ko]/[st]/page.tsx`                     | Consume `buildParcelReport(eid)`, render curiosity-gap value cards without grey blur, enforce `non_vat` footer once, formal _vikanje_, zero `"elaborat"`/`"izvod"`.                                                                                                                                                                                                                     | `S43`–`S44`         |
| `apps/ui`               | `src/components/cenik/CenikTabbedView.tsx`                                                                 | Sort B2C tiers ascending (`0 € → 9,90 € → 14,90 € → 19,90 € → 39,00 €`), add `Projektna zaloga` section, tightened B2B cards, single `non_vat` footer, zero `"Revolut Business SEPA"`.                                                                                                                                                                                                  | `S44`               |
| `apps/ui`               | `src/components/elementary/TermHint.tsx` _(new)_                                                           | Reusable inline `?` / dotted-underline `<TermHint term="..."/>` popover in Left Drawer, `/povzetek`, `/analiza`, and `/iskalnik`.                                                                                                                                                                                                                                                       | `S44`               |
| `apps/ui`               | `apps/ui/content/vodnik/*.mdx` & `vodnik/[slug]/page.tsx`                                                  | Expand all 6 guides to `>= 600` words, reorder logically, fix sidebar alignment/wrapping, add conversion CTAs (`#8–#14`), and render live `legalRulesHash` stamp on `legalizacija-gz-1c`.                                                                                                                                                                                               | `S45`               |
| `apps/ui`               | `src/app/[locale]/(marcom)/slovar/page.tsx` _(new)_ & `sitemap.ts`, `llms.txt/route.ts`                    | Searchable plain-Slovenian `/slovar` glossary (~30 terms: `FZ`, `FI`, `BTP`, `NRP`, `EUP`, `OPN`, `OPPN`, `GURS KN`, `ZKatN`, `ZKGJI`, `DOF025`, `D96/TM`, `VVO I–III`, `DRSV`, `GeoZS`, `eVRD`, `GZ-1`, `GZ-1C`, `UPN QR`).                                                                                                                                                            | `S45`               |
| `apps/ui`               | `apps/ui/content/pravno/*.mdx` & `src/components/elementary/CookieConsent.tsx`                             | Full `ECO-VIVO d.o.o.` disclosures (GDPR Art. 13, IP RS, ZVPot-1 Art. 135, ZIsRPS Art. 32, ZEKom-2 cookie durations + re-open settings modal, clickable CC BY 4.0 links on `/pravno/viri`, zero phone numbers).                                                                                                                                                                         | `S45`               |
| `apps/ui`               | `src/app/[locale]/(marcom)/{iskalnik,izracun,partnerji,api-docs}/**`                                       | Overhaul `/iskalnik`, `/izracun` (parcel hydration, `BTP` vs. `82 %` net sellable, VAT `9,5 %`/`22 %`, design/supervision, clean labels, `formatDecimalSI`), `/partnerji` (`ZKatN`, merged architects/designers, geomechanics/structural engineers, _"priprava podatkov za odmero komunalnega prispevka"_, `Oddajte povpraševanje`, `info@geopodatki.si`), and `/api-docs` (`#21–#28`). | `S45`               |
| `apps/ui`               | `src/app/api/search/suggest/route.ts` & `src/lib/__tests__/search-gate.test.ts` _(new)_                    | Cut over primary geocoder to internal `vm209` (`GEOCODER_INTERNAL_URL`, `192.168.200.209`) with cold fallback to Photon/Nominatim + permanent regression gate.                                                                                                                                                                                                                          | `S46`               |
| `apps/ui`               | `src/app/[locale]/layout.tsx` & `src/proxy.ts`                                                             | Umami `afterInteractive` / `defer`, `Secure` flag on `NEXT_LOCALE`, `rel="noopener noreferrer"` audit (`BeaverCheck` / Lighthouse).                                                                                                                                                                                                                                                     | `S46`               |
| `apps/control-plane`    | `src/app/api/ops/regimes/**` _(new)_ & UI components                                                       | Add `admin.geopodatki.si` Legalization Regime editor + `legal.pisrs_watch` alert banner (`last_verified_at > 30 days` or PISRS diff) + UI polish.                                                                                                                                                                                                                                       | `S46`               |
| `apps/worker`           | `src/index.ts`, `src/gurs-sync-scheduler.ts`, `src/pisrs-watch.ts` _(new)_, `src/wave-b-ingest.ts` _(new)_ | Support `buildParcelReport` cache warming (`S43`), weekly `legal.pisrs_watch` (`pisrs.si/api`) + email/Revolut/Stripe verification (`S46`), and Wave B ingests (`S47`).                                                                                                                                                                                                                 | `S43`, `S46`, `S47` |

---

## 3. Complete Anže Audit Traceability Matrix (`#1`–`#50`)

All 50 findings from Anže's two-part audit are mapped below to their root cause, target sprint, files, and acceptance test.

|   #    | Audit Finding (Summary)                                                            | Root Cause                                                                    |    Sprint     | Target Files                                                            | Acceptance Test                                                                                                                |
| :----: | :--------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :-----------: | :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| **1**  | Map lacks dynamic layer legend                                                     | Static/missing legend for `Kataster`, `Letalski`, `Namenska raba`, `Omejitve` |     `S44`     | `MapPortalClient.tsx`, `map-style.ts`                                   | Playwright: legend toggles & updates per active mode                                                                           |
| **2**  | Checkout payment selector mentions `"Revolut Business SEPA"`                       | Hardcoded provider name in UI instead of `"SEPA nakazilo na poslovni TRR"`    |     `S44`     | `AnalizaUnlockClient.tsx`, `CenikTabbedView.tsx`                        | Grep: `0` public hits for `Revolut` outside invoice/QR                                                                         |
| **3**  | `/cenik` card order not ascending                                                  | `summary_free` / tiers misaligned visually                                    |     `S44`     | `CenikTabbedView.tsx`, `catalog.ts`                                     | Playwright: cards ordered `0 → 9,90 → 14,90 → 19,90 → 39,00 €`                                                                 |
| **4**  | Grey blur boxes on `/povzetek` & Drawer                                            | Blur CSS obscures UX without explaining value                                 |     `S44`     | `MapPortalClient.tsx`, `povzetek/[ko]/[st]/page.tsx`                    | Visual/DOM check: `0` `blur()` paywall overlays; clear value cards                                                             |
| **5**  | Checkout & UI copy mixes `"elaborat"` / `"izvod"`                                  | Legacy terminology in strings                                                 |     `S44`     | `apps/ui/src/**`, `packages/mod-cadastre/src/**`                        | CI grep: `0` user-facing `"elaborat"` or `"izvod"`                                                                             |
| **6**  | B2B DXF quotas too generous (`200/day`)                                            | Legacy quota constants in `b2b-quotas.ts`                                     |     `S44`     | `packages/mod-ops/src/quotas/b2b-quotas.ts`                             | Unit test: `60 / 200 / 500` monthly DXF + `0,60 €` overage                                                                     |
| **7**  | Missing non-recurring `Projektna zaloga` packs                                     | Only subscriptions & single-parcel SKUs existed                               |     `S44`     | `0005_*.sql`, `catalog.ts`, `CenikTabbedView.tsx`                       | Checkout & ledger test for `pack_5` (`79 €`) & `pack_10` (`139 €`)                                                             |
| **8**  | `Vodnik` articles too thin (`< 600` words)                                         | Initial MDX stubs were 150–350 words                                          |     `S45`     | `apps/ui/content/vodnik/*.mdx`                                          | Script check: all 6 guides `>= 600` words                                                                                      |
| **9**  | `Vodnik` index ordering illogical                                                  | Alphabetical/file-order instead of user journey                               |     `S45`     | `apps/ui/src/app/[locale]/(marcom)/vodnik/page.tsx`                     | Playwright: logical 1→6 funnel order                                                                                           |
| **10** | `Vodnik` sticky sidebar misaligned / wraps awkwardly                               | Container/grid padding mismatch                                               |     `S45`     | `apps/ui/src/app/[locale]/(marcom)/vodnik/[slug]/page.tsx`              | Playwright desktop/mobile: clean sidebar alignment                                                                             |
| **11** | `Vodnik` guides lack conversion CTAs                                               | Missing inline `/zemljevid` & `/cenik` CTAs                                   |     `S45`     | `apps/ui/content/vodnik/*.mdx`                                          | DOM check: each guide has structured CTA block                                                                                 |
| **12** | `Vodnik` missing legal/OPN cross-links                                             | Isolated MDX pages                                                            |     `S45`     | `apps/ui/content/vodnik/*.mdx`                                          | Link check: valid internal cross-links (`200 OK`)                                                                              |
| **13** | `Vodnik` typography / spacing cramped                                              | MDX prose classes not tuned                                                   |     `S45`     | `apps/ui/src/lib/render-mdx-blocks.tsx`                                 | Visual review on desktop & 375 px mobile                                                                                       |
| **14** | `Vodnik` metadata / OG descriptions generic                                        | Missing per-guide SEO meta                                                    |     `S45`     | `apps/ui/content/vodnik/*.mdx`, `vodnik/[slug]/page.tsx`                | Metadata check: unique `title` & `description`                                                                                 |
| **15** | `/pravno/impressum` incomplete for `ECO-VIVO d.o.o.`                               | Missing Matična `3955109000`, Davčna `41827295`, court, `non_vat`             |     `S45`     | `apps/ui/content/pravno/impressum.mdx`                                  | Content check: all statutory fields present, 0 phone numbers                                                                   |
| **16** | `/pravno/zasebnost` missing GDPR Art. 13 & IP RS details                           | Generic privacy text                                                          |     `S45`     | `apps/ui/content/pravno/zasebnost.mdx`                                  | Content check: GDPR Art. 13 + Informacijski pooblaščenec RS                                                                    |
| **17** | `/pravno/pogoji` missing ZVPot-1 Art. 135 & ZIsRPS Art. 32                         | Missing digital withdrawal waiver & ADR disclosure                            |     `S45`     | `apps/ui/content/pravno/pogoji.mdx`                                     | Content check: ZVPot-1 Art. 135 + ZIsRPS Art. 32                                                                               |
| **18** | `/pravno/piskotki` missing ZEKom-2 durations & re-open button                      | No cookie table or modal re-trigger                                           |     `S45`     | `piskotki.mdx`, `CookieConsent.tsx`                                     | Playwright: clicking re-open button opens cookie modal                                                                         |
| **19** | `/pravno/viri` CC BY 4.0 links not clickable                                       | Plain text URLs instead of `<a>` links                                        |     `S45`     | `apps/ui/content/pravno/viri.mdx`                                       | DOM check: all CC BY 4.0 attribution links clickable                                                                           |
| **20** | Footer / legal pages reference phone or Revolut                                    | Legacy placeholder text                                                       |     `S45`     | `MarcomFooter.tsx`, `pravno/*.mdx`, `kontakt/page.tsx`                  | Grep: `0` phone numbers, `0` `"Revolut Business SEPA"`                                                                         |
| **21** | `/iskalnik` filter UX & empty states clunky                                        | Basic form without clear parcel criteria feedback                             |     `S45`     | `iskalnik/_components/IskalnikClient.tsx`                               | Playwright: criteria search returns linked parcels cleanly                                                                     |
| **22** | `/izracun` (`/donosnost`) disconnected from parcel & missing net/VAT/design splits | Standalone calculator without `BTP`/`82 %` net sellable/VAT/design lines      |     `S45`     | `izracun/_components/IzracunClient.tsx`                                 | Playwright: `?areaM2=`/`FI` hydrates, `82 %` net, VAT `9,5 %`/`22 %`, `formatDecimalSI`                                        |
| **23** | `/partnerji` uses `ZKN`, split architect roles & wrong komunalni prispevek copy    | Legacy terminology & fragmented partner categories                            |     `S45`     | `partnerji/_components/PartnerjiClient.tsx`                             | Copy & E2E check: `ZKatN`, merged architects/designers, geomechanics/structural, `Oddajte povpraševanje`, `info@geopodatki.si` |
| **24** | `/api-docs` examples & auth instructions incomplete                                | Static snippets                                                               |     `S45`     | `api-docs/page.tsx`, `api/openapi.json/route.ts`                        | OpenAPI JSON valid + examples match live endpoints                                                                             |
| **25** | Advanced tools lack unified breadcrumb / back nav                                  | Inconsistent top spacing                                                      |     `S45`     | `iskalnik`, `izracun`, `partnerji`, `api-docs`                          | Playwright: consistent `<Breadcrumbs/>` & `1440px` layout                                                                      |
| **26** | Calculator number formatting uses dots instead of commas                           | Missing `formatDecimalSI` in inputs/outputs                                   |     `S45`     | `IzracunClient.tsx`                                                     | Unit/Playwright: `formatDecimalSI` used everywhere                                                                             |
| **27** | `/iskalnik` missing `noindex` / canonical clarity                                  | SEO meta incomplete                                                           |     `S45`     | `iskalnik/page.tsx`                                                     | Head meta check                                                                                                                |
| **28** | `/partnerji` & `/kontakt` email routing unclear                                    | Generic mailto/labels                                                         |     `S45`     | `partnerji/page.tsx`, `kontakt/page.tsx`                                | Uses `info@geopodatki.si` & `podpora@geopodatki.si`                                                                            |
| **29** | Free `/povzetek` gives away too much synthesis                                     | Weak conversion incentive to `14,90 €` / `19,90 €`                            |     `S44`     | `povzetek/[ko]/[st]/page.tsx`, `MapPortalClient.tsx`                    | Facts Free / Synthesis Paid split verified                                                                                     |
| **30** | Grammar & _tikanje_ slips in UI strings                                            | Mixed informal verbs                                                          |     `S44`     | `apps/ui/locales/sl.json`, `(marcom)/**`                                | Copy audit: 100 % formal _vikanje_                                                                                             |
| **31** | Left Drawer & `/povzetek` metrics differ from `/analiza`                           | Separate data loaders (`geo-summary` vs `elaborate`)                          | `S43` / `S44` | `buildParcelReport(eid)`, `povzetek`, `MapPortalClient`                 | Golden parity test: identical metrics                                                                                          |
| **32** | Mobile Left Drawer / Bottom Sheet overlaps controls                                | Fixed height / z-index conflict                                               |     `S44`     | `MapPortalClient.tsx`                                                   | Playwright 375×812: zero overlap                                                                                               |
| **33** | Wrong municipality shown for cross-border k.o. parcels                             | Derived municipality from `ko_name`                                           |     `S43`     | `build-parcel-report.ts`, `gurs-wfs.ts`                                 | Golden test: `KN_PARCELE_X_RPE_OBCINE` exact match                                                                             |
| **34** | Non-VAT notice repeated on every `/cenik` card                                     | Per-card rendering                                                            |     `S44`     | `CenikTabbedView.tsx`                                                   | DOM check: `"Nismo zavezanci za DDV"` appears **once**                                                                         |
| **35** | Dates shown in ISO `YYYY-MM-DD` in parts of UI                                     | Missing `formatDateSI`                                                        |     `S44`     | `apps/ui/src/**`                                                        | Grep/Playwright: `31. 12. 2026` European format                                                                                |
| **36** | Stripe Checkout defaults to English UI                                             | Missing `locale: 'sl'` in session creation                                    |     `S43`     | `apps/ui/src/app/api/checkout/route.ts`                                 | Unit test: Stripe payload includes `locale: "sl"`                                                                              |
| **37** | Decimal dots in NRP % / area badges                                                | Missing `formatDecimalSI`                                                     |     `S44`     | `ParcelPreviewCard.tsx`, `povzetek`, `analiza`                          | DOM check: decimal commas only                                                                                                 |
| **38** | `39,00 €` Deep OPN sold when EUP has `0` articles & needs richer EUP deliverables  | No per-EUP availability check or EUP feasibility/brief                        |     `S43`     | `analiza-export-gate.ts`, `checkout/route.ts`, `unicode-analiza-pdf.ts` | Test: `39,00 €` hidden when `0` articles; PDF includes EUP summary & inquiry brief                                             |
| **39** | Lower-tier purchase / promo leaks higher artifacts                                 | Boolean unlock instead of `assertEntitlement`                                 |     `S43`     | `analiza-export-gate.ts`, `promo-entitlement.ts`                        | Test: `dxf_only` returns `403` on `/dokument.pdf`                                                                              |
| **40** | Utility distances truncated (`LIMIT 4`) & centroid-based                           | Ad-hoc query in `geo-summary.ts`                                              |     `S43`     | `0004_*.sql` (`fn_utility_profile`), `build-parcel-report.ts`           | SQL test: boundary `ST_Distance`, all 6 utility kinds                                                                          |
| **41** | `.gpkg` `buildings` & `utilities` layers missing `EPSG:3794`                       | Incomplete OGR/GPKG SRS metadata                                              |     `S43`     | `analiza-cad-export.ts`, `export_dxf.py`                                | GPKG inspection: all 3 layers `srs_id = 3794`                                                                                  |
| **42** | PDF & Web show different building counts / footprints                              | Separate `STAVBE` queries                                                     |     `S43`     | `build-parcel-report.ts`, `unicode-analiza-pdf.ts`                      | 60-parcel golden parity test                                                                                                   |
| **43** | `FZ` formatted differently (`0.856` vs `0,86 (85,6 %)`)                            | No shared `formatFZ` helper                                                   |     `S43`     | `packages/mod-cadastre/src/format/slovenian.ts`                         | Golden parity test: `web === pdf === gpkg`                                                                                     |
| **44** | PDF missing vector scale bar / north arrow or crisp legend                         | Incomplete cartographic frame                                                 |     `S43`     | `unicode-analiza-pdf.ts`, `analiza-report-pdf.ts`                       | PDF render test passes                                                                                                         |
| **45** | `Plazljiva območja` duplicated & shows raw code `NUV1`                             | Unmerged polygons + raw attribute string                                      |     `S43`     | `build-parcel-report.ts`, `unicode-analiza-pdf.ts`                      | Test: grouped by probability class, `0` raw `NUV1`                                                                             |
| **46** | PDF long OPN text overflows or clips table cells                                   | Missing line-wrap / page-break guard                                          |     `S43`     | `unicode-analiza-pdf.ts`                                                | PDF test with multi-paragraph OPN decree                                                                                       |
| **47** | `GEODET-TEST` promo behavior leaks into prod logic                                 | Shared cookie flag without `promo.god_mode` isolation                         |     `S43`     | `promo-entitlement.ts`, `analiza-export-gate.ts`                        | Test: non-`GEODET-TEST` never gets `god_mode`                                                                                  |
| **48** | Parcel identifier formatted inconsistently across outputs                          | Ad-hoc string concatenation                                                   |     `S43`     | `formatParcelNo(ko, st)` in `mod-cadastre`                              | Golden parity test across Web, PDF, GPKG                                                                                       |
| **49** | `Arhivski DOF: ni na voljo` yields `verjetno izpolnjen`                            | Missing `evidence.length === 0` guard in evaluator                            |     `S43`     | `build-elaborate-v1.ts`, `legalization_regime`                          | Unit test: `0` evidence → `UNCERTAIN` invariant                                                                                |
| **50** | Minor Slovenian punctuation & unit spacing (`m2` vs `m²`)                          | Typo in templates                                                             |     `S44`     | `apps/ui/src/**`, `packages/mod-cadastre/src/**`                        | Grep: `m²` & metric units enforced                                                                                             |

---

## 4. Legal, GDPR, SEO & Security Hygiene Specifications

### 4.1 Statutory Disclosures (`ECO-VIVO d.o.o.`)

- **`/pravno/impressum`**: `ECO-VIVO d.o.o.`, `Krakovska ulica 35, 1000 Ljubljana`, Matična številka `3955109000`, Davčna številka `41827295`, Okrožno sodišče v Ljubljani, `non_vat` notice, `info@geopodatki.si` & `podpora@geopodatki.si`, **zero phone numbers**.
- **`/pravno/zasebnost`**: GDPR Art. 13 controller identity (`ECO-VIVO d.o.o.`), lawful bases (contract `6(1)(b)`, legal obligation `6(1)(c)`, legitimate interest `6(1)(f)`), retention periods, data subject rights, and supervisory authority (**Informacijski pooblaščenec RS**, Dunajska cesta 22, 1000 Ljubljana).
- **`/pravno/pogoji`**: ZVPot-1 Art. 135 explicit digital content withdrawal waiver acknowledged at checkout, ZIsRPS Art. 32 out-of-court consumer dispute resolution disclosure, and B2B vs. B2C liability caps.
- **`/pravno/piskotki`**: ZEKom-2 compliant cookie inventory table with exact durations (`gp_session`, `NEXT_LOCALE`, anonymized Umami) and an interactive **"Ponastavi nastavitve piškotkov"** button that re-opens `CookieConsent.tsx`.
- **`/pravno/viri`**: Clean, clickable `CC BY 4.0` attribution links for GURS, MNVP, DRSV, ARSO, ZVKD, MKGP, and GeoZS.

### 4.2 SEO Thin-Content Rule (`Vodnik`), `/slovar` & `<TermHint/>`

- **Vodnik (`S45`):** All 6 guides in `apps/ui/content/vodnik/*.mdx` must be `>= 600` words, structured with `h2`/`h3` headings, practical examples in metric units with decimal commas, and contextual CTAs to `/zemljevid` and `/cenik`. `/vodnik/legalizacija-gz-1c` displays the live `legalRulesHash` / `legalVerifiedAt` stamp.
- **Client Glossary (`/slovar`, `S45`) & `<TermHint/>` (`S44`):**
  - Searchable `/slovar` page covering ~30 real-estate, cadastral, and spatial terms (`FZ`, `FI`, `BTP`, `NRP`, `EUP`, `OPN`, `OPPN`, `GURS KN`, `ZKatN`, `ZKGJI`, `DOF025`, `D96/TM` / `EPSG:3794`, `VVO I–III`, `DRSV`, `GeoZS`, `eVRD`, `Boniteta zemljišča`, `Urejena meja`, `Gradbena parcela`, `GZ-1 (150. člen)`, `Predlog GZ-1C`, `UPN QR`), linked in Footer, `/vodnik`, `sitemap.ts`, and `/llms.txt`.
  - Reusable `<TermHint term="..."/>` inline `?` / dotted-underline popover in Left Drawer, `/povzetek`, `/analiza`, and `/iskalnik`.
- **Enhanced `/izracun` & `/partnerji` (`S45`, `#23`–`#26`):**
  - `/izracun` (`/donosnost`): parcel selector hydration (`?areaM2=` / `FI`), separate `BTP` vs. `82 %` net sellable area, VAT (`9,5 %` / `22 %`) & design/supervision cost lines, clean labels without repeated _"— vaše predpostavke"_, and thousand-separator formatting (`formatDecimalSI`).
  - `/partnerji`: fix `ZKN` → `ZKatN`, merge Architects & Responsible Designers into `Pooblaščeni arhitekti in projektanti`, add `Geomehaniki in gradbeni inženirji`, use _"priprava podatkov za odmero komunalnega prispevka"_, rename buttons to `Oddajte povpraševanje`, and add a B2B partner onboarding banner (`info@geopodatki.si`).

### 4.3 BeaverCheck / Lighthouse Security & Performance Fixes (`S46`)

- External links: `rel="noopener noreferrer"` on all `target="_blank"` anchors.
- Analytics script: Umami script (`/u/script.js`) loaded with `afterInteractive` / `defer` so it never blocks LCP.
- Cookies: `Secure` (in production HTTPS), `SameSite=Lax` on `NEXT_LOCALE`.
- Stripe Checkout: `locale: 'sl'`, non-Slovenian payment methods disabled in Stripe Dashboard.

### 4.4 Internal `vm209` Geocoder Cutover (`S46`)

- Route `/api/search/suggest` primary geocoder queries to internal `vm209` (`GEOCODER_INTERNAL_URL`, `192.168.200.209`) with a tight timeout and automatic cold fallback to Photon/Nominatim.
- Add permanent `apps/ui/src/lib/__tests__/search-gate.test.ts` verifying Slovenian street/house-number ranking, zero-teleport radius guards, and fallback behavior.

---

## 5. Blockers, Risks & Operational Dependencies Register

|   ID   | Dependency / Risk                                                                                | Owner                    | Mitigation / Gate                                                                                                                  | Target |
| :----: | :----------------------------------------------------------------------------------------------- | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :----: |
| **R1** | Legal sign-off on `cadastre_meta.legalization_regime` rows (`GZ-1`, `GZ-1B`, `Predlog GZ-1C`)    | Legal Advisor / Operator | `reviewed_by` & `reviewed_at` must be populated before `S43` prod deploy; `UNCERTAIN` invariant active by default                  | `S43`  |
| **R2** | Stripe Dashboard payment methods (`MB WAY`, `Bancontact`, `Satispay`, `EPS` enabled by default)  | Operator                 | Disable non-Slovenian APMs in Stripe Dashboard; verify `locale: 'sl'` + Card/Apple Pay/Google Pay only                             | `S46`  |
| **R3** | Resend DNS verification (`SPF`, `DKIM`, `DMARC`) for `racuni@`, `podpora@`, `info@geopodatki.si` | Operator / DNS           | Verify all 3 sender identities in Resend + DMARC `p=quarantine` before live transactional emails                                   | `S46`  |
| **R4** | Coolify host memory/CPU contention during simultaneous builds on `worker-vm226-ros`              | Infra / Ops              | **Sequential single-container rollout rule:** deploy `worker` → verify healthy → `admin` (`control-plane`) → verify healthy → `ui` | `S46`  |
| **R5** | `vm209` (`192.168.200.209`) network reachability from Coolify container                          | Infra / Ops              | Keep cold fallback to Photon/Nominatim in `/api/search/suggest` + monitor via `/api/health/ready`                                  | `S46`  |
| **R6** | Wave B open-data license & thin-sample distortion (ETN)                                          | Data / Engineering       | Enforce CC BY 4.0 attribution on `/pravno/viri` and minimum sample size `n >= 5` per KO/municipality                               | `S47`  |
