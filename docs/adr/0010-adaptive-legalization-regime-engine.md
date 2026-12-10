# ADR-0010: Data-Driven Adaptive Legalization Regime Engine (`cadastre_meta.legalization_regime`)

## Status

Proposed (Target: Sprint `S43`).

## Context

Slovenian construction and legalization law (`GZ-1`, `GZ-1B`, `Predlog GZ-1C` of `3. 12. 2026`, and subsequent amendments/decrees) evolves via statutory cutoffs, filing deadlines, and evidence rules. Currently, `packages/mod-cadastre/src/evaluator/build-elaborate-v1.ts` embeds date checks and cutoff logic in TypeScript alongside the minimal `cadastre_meta.legalization_cutoff` table (`packages/mod-cadastre/src/db/schema.ts`), and an edge case allows `Arhivski DOF: ni na voljo` (`0` evidence items) to still produce `verjetno izpolnjen` (`#49`).

Hardcoded statutory dates require code deployments whenever parliament enacts, amends, or repeals a legalization window, and cannot express per-building applicability across multiple overlapping regimes.

## Decision

1. **New Table `cadastre_meta.legalization_regime` (`geopodatki_geo` migration `0004`):**
   - Replace static cutoff assumptions with a structured, versioned rule table:
     - `id` (`text PRIMARY KEY`)
     - `act` (`text NOT NULL` — e.g. `'GZ-1'`, `'GZ-1B'`, `'GZ-1C'`)
     - `article` (`text NOT NULL` — e.g. `'146. člen'`, `'150. člen'`)
     - `title_sl` (`text NOT NULL`)
     - `effect` (`text NOT NULL` — statutory effect summary)
     - `applies_to` (`text NOT NULL` — building/use scope)
     - `cutoff_date` (`date NOT NULL`)
     - `filing_deadline_date` (`date`)
     - `effective_from` (`date NOT NULL`)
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

## Consequences

- Statutory changes (e.g., enactment or amendment of `GZ-1C`) become an audited database edit in `admin.geopodatki.si` rather than an emergency TypeScript hotfix.
- Eliminates false-positive legalization readiness conclusions when historical orthophoto evidence is absent.
- Requires legal sign-off (`reviewed_by`, `reviewed_at`) on initial seeded rows before production promotion.

## Reversal Cost

Low: `cadastre_meta.legalization_cutoff` remains readable during transition; `build-elaborate-v1.ts` reads `legalization_regime` through a thin repository interface.
