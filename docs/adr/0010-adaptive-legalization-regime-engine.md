# ADR-0010: Data-Driven Adaptive Legalization Regime Engine (`cadastre_meta.legalization_regime`)

## Status

Proposed (Target: Sprint `S43`).

## Context

Slovenian construction and legalization law (`GZ-1`, `GZ-1B`, `Predlog GZ-1C` of `3. 12. 2026`, and subsequent amendments/decrees) evolves via statutory cutoffs, filing deadlines, and evidence rules. Currently, `packages/mod-cadastre/src/evaluator/build-elaborate-v1.ts` embeds date checks and cutoff logic in TypeScript alongside the minimal `cadastre_meta.legalization_cutoff` table (`packages/mod-cadastre/src/db/schema.ts`), and an edge case allows `Arhivski DOF: ni na voljo` (`0` evidence items) to still produce `verjetno izpolnjen` (`#49`).

Hardcoded statutory dates require code deployments whenever parliament enacts, amends, or repeals a legalization window, and cannot express per-building applicability across multiple overlapping regimes.

## Decision

1. **New Table `cadastre_meta.legalization_regime` (`geopodatki_geo` migration `0004_s43_s48_report_pipeline_regime_and_derived.sql`):**
   - Replace static cutoff assumptions with a structured, versioned rule table:
     - `id` (`text PRIMARY KEY`)
     - `act` (`text NOT NULL` — e.g. `'GZ-1'`, `'GZ-1B'`, `'GZ-1C'`)
     - `article` (`text NOT NULL` — e.g. `'146.a člen (Predlog GZ-1C, 3. 12. 2026)'`, `'150. člen (GZ-1)'`, `'GZ-1B'`; note that the earlier `146. člen` was annulled by the Constitutional Court)
     - `title_sl` (`text NOT NULL`)
     - `effect` (`text NOT NULL` — statutory effect summary)
     - `applies_to` (`text NOT NULL` — building/use scope)
     - `cutoff_date` (`date NOT NULL`)
     - `filing_deadline_date` (`date`)
     - `effective_from` (`date` — nullable so `status = 'proposed'` rows such as `Predlog GZ-1C` can be stored without a fake enactment date)
     - `repealed_at` (`date`)
     - `status` (`text NOT NULL CHECK (status IN ('enacted', 'proposed', 'repealed'))`)
     - `conditions_json` (`jsonb NOT NULL DEFAULT '{}'::jsonb`)
     - `evidence_priority_json` (`jsonb NOT NULL DEFAULT '[]'::jsonb`)
     - `legal_basis_url` (`text`)
     - `explanation_template_sl` (`text NOT NULL`)
     - `reviewed_by` (`text`)
     - `reviewed_at` (`timestamptz`)

2. **Zero-Deploy Admin Management (`admin.geopodatki.si`):**
   - Expose a dedicated Legalization Regime editor in `apps/control-plane` (`admin.geopodatki.si`) protected by Passkey WebAuthn + `Origin` CSRF + `ops.command` audit logging, allowing legal/operator updates to `cutoff_date`, `filing_deadline_date`, `status`, and `explanation_template_sl` with **zero code deployment**.

3. **Per-Building Matrix Evaluation & Hard `UNCERTAIN` Invariant:**
   - `buildParcelReport(eid)` evaluates each building on the parcel against all non-repealed regimes (`status IN ('enacted', 'proposed')`) and assigns an explicit `evidence_class` (`'A' | 'B' | 'C' | 'D'`).
   - **Hard Invariant:** Whenever available evidence count is `0` (e.g., `Arhivski DOF: ni na voljo` and no corroborating `GURS REN`/`ZKP` record), the engine **must** return status `UNCERTAIN` (`ni mogoče zanesljivo potrditi`), never `verjetno izpolnjen`.
   - Proposed regimes (`status = 'proposed'`, such as `Predlog GZ-1C` of `3. 12. 2026`) must be labelled explicitly as proposed legislation in Web and PDF outputs with formal _vikanje_ safe-harbor copy.

   - **Unreviewed Seeded Regimes (`reviewed_by IS NULL`):** Unreviewed seeded rows still evaluate transparently with an explicit UI/PDF badge `"Osnutek pravil — čaka na pravno potrditev"` (`UNCERTAIN` on borderline cutoffs) until `reviewed_by` is populated in Admin (`admin.geopodatki.si`).

4. **Tamper-Evident Legislation Snapshot (`rules_sha256` + Append-Only History & Watch Tables):**
   - Compute a deterministic SHA-256 digest (`rules_sha256`, displayed as an 8-character fingerprint) over **all columns** of every active row in `cadastre_meta.legalization_regime` (`id`, `act`, `article`, `title_sl`, `effect`, `applies_to`, `cutoff_date`, `filing_deadline_date`, `effective_from`, `repealed_at`, `status`, `conditions_json`, `evidence_priority_json`, `legal_basis_url`, `explanation_template_sl`, `reviewed_by`, `reviewed_at`).
   - Add two append-only tables in `0004_s43_s48_*.sql`:
     - `cadastre_meta.legalization_regime_history`: Full row snapshot on every `INSERT`/`UPDATE` so historical `rules_sha256` fingerprints remain 100 % reproducible.
     - `cadastre_meta.legalization_verification_log`: Stores `(rules_sha256, verified_by, verified_at, pisrs_checked_at, pisrs_diff_summary)`.
   - Persist `legalRulesHash` and `legalVerifiedAt` inside every `ParcelReportV1` snapshot and render a live verification stamp in `/analiza`, `dokument.pdf`, and `/vodnik/legalizacija-gz-1c` (_"Pravni okvir preverjen: 10. 12. 2026 · Odtis pravil: `<hash>`"_).

5. **Automated Weekly PISRS Watchdog (`legal.pisrs_watch`, Sprint `S47`):**
   - Weekly BullMQ job in `apps/worker` checking `pisrs.si/api` for `GZ-1` / `GZ-1C` amendments or _Uradni list RS_ updates and surfacing an alert banner in `admin.geopodatki.si` whenever PISRS changes or `last_verified_at > 30 days`.

## Consequences

- Statutory changes (e.g., enactment or amendment of `GZ-1C`) become an audited database edit in `admin.geopodatki.si` rather than an emergency TypeScript hotfix.
- Eliminates false-positive legalization readiness conclusions when historical orthophoto evidence is absent.
- Requires legal sign-off (`reviewed_by`, `reviewed_at`) on initial seeded rows before production promotion.

## Reversal Cost

Low: `cadastre_meta.legalization_cutoff` remains readable during transition; `build-elaborate-v1.ts` reads `legalization_regime` through a thin repository interface.
