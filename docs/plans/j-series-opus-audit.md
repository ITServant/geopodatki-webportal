# J-Series Adversarial Audit (Step 3)

> Scope: `j-series-spec.md` + the 5 flagged slices, plus a few targeted greps to check specific claims. No code, migration, `.env` or DB changes.

## Overall Verdict: **GO WITH FIXES**

`feat/j-alpha-1` can be cut **after** the spec edits listed at the end. Nothing here blocks the architecture outright. But the spec misses two traps that would ship wrong output: a second PDF cache layer and an extra `NOW()` stamp on the WFS path.

---

## Q1 — WFS → J2 (`EV 361`) / J3A join integrity: **PASS (with fixes)**

- **EID is exact.** `fetchWfsParcelDetailsSafe` (`gurs-wfs.ts:2457`) queries `SI.GURS.KN:PARCELE`. `parseParcelFeature` (`:657–680`) rejects features without `EID` and sets `summary.eid = String(p.EID).trim()`. The same value is used verbatim as `EID_PARCELA` in `STAVBE_PARCELE` / `PARCELE_X_*` filters (`:961`, `:1456–1464`). So the WFS EID equals GURS `EID_PARCELA` and can join EV 361 without KN 121.
- **Trap 1: the path.** `resolveSubjectKeyPhase1` (`subject-bundle.ts:207–215`) returns `miss` for every non-sample parcel, so anything added only to `fn_subject_bundle` will **never** run for WFS parcels. J2/J3A must be standalone lookups keyed by `summary.eid` / ring, called next to `loadParcelSpatialExtras`.
- **Trap 2: EID drift.** EV is valued at 1. 1. 2025. Parcels split or merged since then have new EIDs, so an EID-only join silently misses. Use EID first, then fall back to `(ko_id, parcel_no)`, and flag `match_method` in provenance.
- **Trap 3: subject type.** EV values parcels _and_ building parts. A bare `subject_eid` is ambiguous, so add `subject_type`.
- **Unverified:** the key columns of the EV 361 bulk file. Confirm on the first sample download before writing DDL.
- **Reuse, don't duplicate:** `cadastre.parcel_valuation_ren` (0005) already has `eid`, `ko_id`, `parcel_no` (indexed), `generalized_value_eur` and `valuation_zone`. **Drop `cadastre.ev_valuations`.** Instead, add `model_code`, `ref_date`, `datum_stanja`, `pipeline_run_id`, `subject_type` to that table. Two caveats: `eid` is the sole PK, so change it to `(eid, ref_date)` if you want history; and `updated_at DEFAULT now()` must **not** be shown as provenance.

## Q2 — Entitlements & pricing: **FAIL as specified → fixable**

- **Drift is broader than stated.** Studio `annualMonthlyEur` also differs (159,20 vs 151,20). The real fix is the **Stripe price**: changing the catalog does not change what is charged. Create a new 199 € Stripe price, move the `lookup_key`, and grandfather existing 189 € subscribers explicitly.
- **Third source of truth.** The spec adds `ops.feature_entitlement` but `pricing.price_version` already exists. Rule: prices live **only** in `pricing.price_version`; `feature_entitlement` holds gates and limits only (no amounts).
- **Hidden consumers that break if the matrices are deleted:** `racun/page.tsx`, `api/checkout/route.ts`, `api/account/workspace/route.ts`, `api/account/company/members/route.ts`, `analiza-export-gate.ts`, `mod-ops/quotas/b2b-quotas.ts`, both package `index.ts` re-exports, and the tests `s55-entitlement-matrix.test.ts` / `mod-ops.test.ts`. The committed `dist/*.d.ts` are stale, so rebuild them. Keep both matrices as deprecated re-exports **derived from the DB seed** for one release, plus a parity test.
- **VAT exposure.** `taxRegime: "non_vat"` / `NON_VAT_PRICE_LABEL` appears in **50 files** as per-SKU literals. If ECO-VIVO crosses the ZDDV-1 threshold, every label, Stripe tax setting and invoice template breaks at once. Fix: make the seller-level `tax_regime` effective-dated in `pricing.price_version`. Decide now whether consumer prices are gross (absorb VAT) or net. Also drop "excl. VAT" from the institutional tier: it is meaningless for a non-VAT seller. Parameterise the cap in `ops.org_institutional_license` against the buyer's ZJN-3 threshold.
- **Tier-dependent output.** `j3a_blockers_preview` = badge vs full means rendered content depends on tier. The PDF/web cache key must include the hash of the resolved feature set (see Q4).

## Q3 — Removing `NOW()`: **PASS for the `"ni podatka"` string, FAIL for `null`**

- **Missed stamp:** `gurs-wfs.ts:676` (`parseParcelFeature`) also stamps `today` into `snapshotDate`. That is the **WFS path**, i.e. the J-Alpha critical path. The spec lists only `:2862` (actually `:2868`).
- **The `"ni podatka"` string is safe:** `computeIsStale` returns `true` on NaN, so confidence becomes `low`. `fmtDateSlPravopis` returns raw text. `ParcelSummaryV1Schema.snapshotDate` is `z.string().min(1)`, so it passes. One cosmetic bug: the PDF prints `stanje ni podatka` plus the stale tag. Suppress the stale tag when the value is missing.
- **`null` crashes:** `as_of: string` (`buildDatasetProvenanceEntry`) breaks typing, `raw.trim()` in `templates.ts:16` throws, and the Zod `min(1)` rejects it. Use one exported constant `PROVENANCE_MISSING = "ni podatka"` at the data layer. If you prefer `null`, bump the contract to `parcel-summary-v2` and update every consumer in the same PR.
- **Poisoned caches:** values already stamped live in `parcel_enrichment_cache` and the in-memory `lookupCache`. **Bump `ENRICHMENT_CACHE_SCHEMA_VERSION` 3 → 4** in `feat/j-alpha-2`.

## Q4 — PDF cache & sync timeout: **BLOCKER (spec targets the wrong cache)**

- The route has its **own S3 cache in front of** `report_cache` (`dokument.pdf/route.ts:271–296`). Its `contentSeed` hashes only **counts** (`drsvCount`, `opnCount`, `zkgjiCount`) plus eid/area. That is the same collision class as `regimeCount`, and it ignores provenance, J3A/J2 data and tier. Fixing only `computeDataFingerprint` leaves stale PDFs served from S3.
- **Fix:** one `computeReportPayloadKey()`, used by both S3 and `report_cache`. It should be a JCS (RFC 8785) canonical JSON SHA-256 over: normalised section payloads, regime IDs, J3A/J2 row IDs + `pipeline_run_id`, provenance sidecars, map hashes, branding, resolved feature-set hash and renderer version. No `generatedAtIso`. Print "datum podatkov" in the body; do not print the render time.
- **Zero-downtime pattern:**
  1. Compute the key → S3 `HEAD`/`GET`. If the object is valid (`%PDF-` header + `%%EOF` trailer + stored sha256 metadata; replace the `byteLength > 100` check), return 200.
  2. On a miss, debit the entitlement **once** (idempotency key = `user + payloadKey`), then render inline with a budget of about 8 s.
  3. If the render is not done in time, enqueue `export-pdf` with `jobId = payloadKey` (dedupe) and return **202** with `Location: …/status?k=` and `Retry-After`.
  4. The worker writes to S3 only after the full render. S3 PUT is atomic, so a half-rendered PDF can never be cached.
  5. **Deploy trap:** during a Coolify rollout, new UI code can enqueue jobs that an old worker picks up, writing old-renderer output under a new key. Put `rendererVersion` in the job payload; the worker must requeue on mismatch. Set the worker's SIGTERM drain and visibility timeout to at least the render p99.

## Q5 — Sprint slicing & rollback: **FAIL (fixable)**

- **Order:** `j-alpha-1 → 2 → 3 → 4`. This is valid, but pull the **unified payload key (Q4) into `j-alpha-2`**. Otherwise `j-alpha-3` data reaches cached PDFs/pages under stale keys. At minimum, `j-alpha-3` must bump `REPORT_V4_RENDERER_VERSION`.
- **The infra gate is not stated anywhere in §6.** Add a hard gate: Phase 1 (80–100 GB, 8–12 GB RAM, Docker `json-file` `max-size`/`max-file` and Postgres log rotation) must be **verified before the `j-alpha-2` staging-swap ingest is enabled in prod** (shadow tables double the footprint), and in any case before `j-alpha-3` merges.
- **Migration trap:** one file `0016_…` split into "Part A/Part B" across two branches will hit Drizzle journal/hash drift once Part A is applied. The spec also uses two different names for it. Split it into `mod-cadastre 0016_pipeline_run` (α-2), `0017_j3a_j2` (α-3) and `mod-ops 0021_feature_entitlement` (α-1).
- **Rollback:** all DDL is additive, so a code revert is safe. But Stripe price moves and deleted TS matrices are **not** reversible by revert. Keep the matrices as deprecated re-exports and keep the old Stripe price active until α-1 has been stable for one billing cycle.

---

## Required edits to `j-series-spec.md` before cutting `feat/j-alpha-1`

1. §4 J-Alpha: delete `cadastre.ev_valuations` and replace it with an `ALTER cadastre.parcel_valuation_ren` (Q1). Add `subject_type` and EID→`(ko_id, parcel_no)` fallback join semantics.
2. §2/§6-α1: prices only in `pricing.price_version`; `feature_entitlement` holds no amounts. Add the Stripe new-price + grandfathering step, the consumer list from Q2, and an effective-dated seller `tax_regime`.
3. §1/§5/§6-α2: add `gurs-wfs.ts:676`, fix `:2862`→`:2868`, standardise on the `PROVENANCE_MISSING` constant, and bump the enrichment cache to v4.
4. §4 PDF/§5/§6: name the route S3 `contentSeed` (`route.ts:271–296`) as the primary cache; specify one shared payload key, the bounded-render + 202 flow, and the worker renderer-version guard. Move the key fix to α-2.
5. §6: add an explicit **Infra Phase 1 gate** before the α-2 prod ingest and before the α-3 merge.
6. §4/§6: replace the "0016 Part A/B" split with three separate migration files (α-1 ops 0021, α-2 cadastre 0016, α-3 cadastre 0017).
