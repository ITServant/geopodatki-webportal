-- Sprint I9: Idempotent sync of cadastre.municipality_preemption to ZUreP-3C (30 dni)
-- and verified official citations for the 11 verified mestne občine.
-- Safe to re-run (applied automatically by scripts/geopodatki-pre-deploy-migrate.mjs).

-- 1. Align column default with ZUreP-3C 30-day statutory municipal deadline.
ALTER TABLE cadastre.municipality_preemption
  ALTER COLUMN response_days SET DEFAULT 30;

-- 2. Sync response_days = 30, as_of = DATE '2026-12-25', and replace any stale 15-day text in scope_summary_sl.
UPDATE cadastre.municipality_preemption
SET response_days = 30,
    as_of = DATE '2026-12-25',
    scope_summary_sl = REPLACE(REPLACE(scope_summary_sl, '15-dnevni', '30-dnevni'), '15 dni', '30 dni')
WHERE response_days IS DISTINCT FROM 30
   OR as_of IS DISTINCT FROM DATE '2026-12-25'
   OR scope_summary_sl LIKE '%15-dnevni%'
   OR scope_summary_sl LIKE '%15 dni%';

-- 3. Apply verified citations for the 11 verified mestne občine.
UPDATE cadastre.municipality_preemption AS mp
SET uradni_list_ref = v.uradni_list_ref,
    reviewed_by = 'verified_2026-12-25',
    as_of = DATE '2026-12-25'
FROM (VALUES
  ('011', 'Uradni list RS, št. 45/03'),
  ('050', 'Uradne objave, št. 17/03'),
  ('052', 'Uradni list RS, št. 95/14'),
  ('061', 'Uradni list RS, št. 75/23'),
  ('070', 'Medobčinski uradni vestnik, št. 1/04, 28/05, 17/06, 28/06, 11/08, 30/21'),
  ('080', 'Uradni list RS, št. 18/16'),
  ('084', 'Uradne objave časopisa OKO, št. 4/2003 in Uradni list RS, št. 9/2013'),
  ('085', 'Dolenjski uradni list, št. 14/26'),
  ('096', 'Uradni vestnik Mestne občine Ptuj, št. 5/03, 5/06'),
  ('110', 'Uradni list RS, št. 50/18 in 96/22'),
  ('133', 'Uradni vestnik MOV, št. 13/22')
) AS v(obcina_sifra, uradni_list_ref)
WHERE mp.obcina_sifra = v.obcina_sifra
  AND (
    mp.uradni_list_ref IS DISTINCT FROM v.uradni_list_ref
    OR mp.reviewed_by IS DISTINCT FROM 'verified_2026-12-25'
  );

-- 4. Krško (054): remove synthetic citation and mark pending verification.
UPDATE cadastre.municipality_preemption
SET uradni_list_ref = NULL,
    reviewed_by = 'pending_verification',
    scope_summary_sl = 'Preverite veljavni odlok na krsko.si ali v PISRS; zakonski rok občine po ZUreP-3C znaša 30 dni.',
    as_of = DATE '2026-12-25'
WHERE obcina_sifra = '054'
  AND (
    uradni_list_ref IS NOT NULL
    OR reviewed_by IS DISTINCT FROM 'pending_verification'
    OR scope_summary_sl IS DISTINCT FROM 'Preverite veljavni odlok na krsko.si ali v PISRS; zakonski rok občine po ZUreP-3C znaša 30 dni.'
  );

-- 5. Re-label the 200 unverified non-mestne rows seeded in S54.1.
UPDATE cadastre.municipality_preemption
SET reviewed_by = 'unverified_seed'
WHERE has_decree = false
  AND reviewed_by = 'S54.1';
