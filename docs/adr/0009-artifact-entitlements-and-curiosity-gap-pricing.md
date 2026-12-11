# ADR-0009: Artifact-Level Entitlements, Per-EUP Deep OPN Gating & Curiosity-Gap Pricing

## Status

Proposed (Target: Sprints `S43`–`S44`).

## Context

Previously, `apps/ui/src/lib/analiza-export-gate.ts` and `apps/ui/src/lib/promo-entitlement.ts` treated parcel unlock as a coarse boolean (`unlocked` vs `locked`), allowing a lower-tier purchase or promo unlock to grant unintended access, while `39,00 €` Deep OPN (`bundle_deep_opn`) could be offered even when the parcel's specific EUP (`cadastre.opn_decree_articles`) had `0` verbatim articles. Additionally, `/povzetek` and the Left Drawer on `/zemljevid` exposed too much synthesis for free or relied on grey blur boxes instead of clean curiosity-gap value cards (`#3, #4, #6, #7, #29, #31`).

## Decision

1. **Artifact-Level Entitlement Enforcement (`assertEntitlement`):**
   - Introduce `assertEntitlement(principal, artifact, parcelEid)` in `apps/ui/src/lib/analiza-export-gate.ts` backed by a strict `SKU_ENTITLEMENTS` map:
     - `dxf_only` (`9,90 €`): `['dxf', 'gpkg']`
     - `pdf_report` (`14,90 €`): `['pdf_report', 'analiza_web']`
     - `bundle_pdf_dxf` (`19,90 €`): `['pdf_report', 'analiza_web', 'dxf', 'gpkg']`
     - `bundle_deep_opn` (`39,00 €`): `['pdf_report', 'analiza_web', 'dxf', 'gpkg', 'deep_opn']`
   - Any request to `/analiza/[ko]/[st]/dokument.pdf`, `/skica.dxf`, `/skica.gpkg`, or Deep OPN sections without the matching artifact entitlement returns HTTP `403` (or `402` on unauthenticated export gate) with a structured upgrade prompt.
   - Isolate `promo.god_mode` exclusively behind explicit `GEODET-TEST` promo metadata so beta/reviewer override behavior never leaks into production SKUs or B2B quotas.

2. **Per-EUP Availability Gate & Enhanced Deliverables for `39,00 €` Deep OPN:**
   - `bundle_deep_opn` (`39,00 €`) is offered and purchasable **only** when `opn_rule.confidence === 'verbatim'` **and** `articles.length > 0` for the parcel's specific `(municipality_code, eup_code, nrp_code)`.
   - When a parcel's EUP has `0` matched verbatim articles, the UI and `/api/checkout` hide/block `bundle_deep_opn` and default to `bundle_pdf_dxf` (`19,90 €`), preventing customers from paying `39,00 €` for empty OPN decree tables.
   - When `articles.length > 0` for the parcel's `EUP`, the `39,00 €` **Celoten paket z globinskim OPN** deliverable explicitly includes:
     - Matched `EUP` spatial zone + all verbatim municipal OPN decree articles for that `EUP`/`NRP`,
     - Structured `FZ`/`FI`/height/setback summary table,
     - **Automated `EUP` Feasibility Summary** (_"Povzetek dopustnih gradenj, faktorjev in odmikov za vaš EUP"_), and
     - **Ready-to-use Architect / Municipality Inquiry Brief** inside the PDF.

3. **Sequenced Pricing Strategy, B2B Quotas & `Projektna zaloga`:**
   - **B2C Launch Rate Card** (ordered ascending on `/cenik`, `#3`):
     - `summary_free`: `0,00 €` (Informativni povzetek)
     - `dxf_only`: `9,90 €` (CAD paket: DXF in GPKG)
     - `pdf_report`: `14,90 €` (Poročilo o nepremičnini)
     - `bundle_pdf_dxf`: `19,90 €` (Celoten paket: Poročilo, DXF in GPKG)
     - `bundle_deep_opn`: `39,00 €` (Celoten paket z globinskim OPN — mestne občine)
   - **Sequenced roll-out**: Ship the free-tier synthesis lock first, measure B2C conversion for `14` days via Umami + checkout attribution, and only then evaluate a price-version step-up via `pricing.price_version` (`ADR-0003`).
   - **Tightened B2B Quotas** (`packages/mod-ops/src/quotas/b2b-quotas.ts`):
     - `Pro` (`49 €/mesec`): `5` Celoten paket / mesec + `60` DXF / mesec
     - `Pro+` (`99 €/mesec`): `15` paketov (vklj. z globinskim OPN) / mesec + `200` DXF / mesec + lasten logotip
     - `Studio` (`199 €/mesec`): `40` paketov (vklj. z globinskim OPN) / mesec + `500` DXF / mesec + white-label + `5` uporabnikov
     - **DXF Overage**: `0,60 € / DXF` beyond monthly quota.
     - **6-Month Prepaid Pro**: `249 €` via `"SEPA nakazilo na račun podjetja"` (with standard European **EPC QR (`BCD` SCT)** payment slips, subject to accountant confirmation).
   - **Non-Recurring `Projektna zaloga` Credit Packs** (`geopodatki_app` migration `0005_s43_s48_*.sql`):
     - `pack_5`: `5×` Celoten paket = `79,00 €` (12-mesečna veljavnost, enoten račun)
     - `pack_10`: `10×` Celoten paket = `139,00 €` (12-mesečna veljavnost, enoten račun)
     - Reference `price_version_id` in `pricing.price_version` (no hardcoded SKU/credit-count DB constraints); 7-day bundle delta upgrade is computed dynamically (`bundle_pdf_dxf.amount_eur - order.amount_paid_eur`).
     - Require inline ZVPot-1 Art. 135 digital-content withdrawal waiver checkbox + `Projektna zaloga` 12-month expiry disclosure at checkout in `S44.3` (or keep `pack_5`/`pack_10` behind a feature flag until `S45.3` completes).
   - **Non-VAT & Payment Branding Guardrails**:
     - `non_vat` notice (_"Cena je končna. Nismo zavezanci za DDV."_) printed **once** at the `/cenik` and checkout footer, never repeated per card.
     - Zero public mentions of `"Revolut Business SEPA"` — always `"SEPA nakazilo na račun podjetja"`.

4. **"Facts Free, Measurement & Synthesis Paid" Curiosity-Gap UX:**
   - Free `/povzetek` and Left Drawer show raw facts (parcel ID, official vs geometric area, boundary status, basic NRP code, elevation/slope).
   - Synthesis & measurement items (buildable envelope dimensions, FZ headroom, GZ-1C legalization matrix, utility distance profile, hazard intersection synthesis) are **never hidden behind grey blur boxes**; instead, they render as crisp, labelled preview cards explaining exactly what unlocks in the paid tiers.
   - The `/povzetek/[ko]/[st]` server component must **strip all paid synthesis fields** (`fz_headroom_m2`, `max_btp_m2`, `buildable_envelope`, exact utility distances, legalization verdict, verbatim OPN) from the serialized RSC props payload so inspecting HTML/JSON source never leaks paid values.

## Consequences

- Prevents revenue leakage across SKUs and eliminates false-expectation purchases on `39,00 €` Deep OPN.
- Cleanly separates raw cadastral facts (SEO/trust builder) from actionable engineering synthesis (paid conversion driver).

## Reversal Cost

Low: `SKU_ENTITLEMENTS` and `pricing.price_version` are data-driven; credit packs are additive tables in `ops.*`.
