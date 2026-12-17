1. Environment Variable Audit (No Raw Values Printed)
   Service │ Key │ Status │ Action
   ──────────────────────────────────────────┼────────────────────────────────────────────────────────────┼───────────────────────┼───────────────────────────────────────────────────────
   ui (f4zx2upi6mu7bs5ekjy4wbef) │ NODE*ENV │ PRESENT (production) │ None
   ui │ PAYMENT_MODE │ PRESENT (test) │ None
   ui │ DATABASE_URL_APP │ PRESENT │ None
   ui │ DATABASE_URL_GEO │ PRESENT │ None
   ui │ BETTER_AUTH_SECRET │ PRESENT (>= 32 chars) │ None
   ui │ STRIPE_SECRET_KEY │ PRESENT │ None
   ui │ STRIPE_WEBHOOK_SECRET │ PRESENT (whsec*...) │ None
   ui │ RESEND_API_KEY │ PRESENT │ None
   ui │ S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, │ PRESENT │ None
   │ S3_SECRET_ACCESS_KEY │ │
   ui │ SEPA_RECIPIENT_IBAN │ MISSING │ Added (LT06... Revolut IBAN, mod-97 valid)
   ui │ SEPA_RECIPIENT_NAME │ MISSING │ Added (ECO-VIVO d.o.o.)
   ui │ S3_EXPORTS_BUCKET │ MISSING │ Added (matched S3_BUCKET)
   ui │ S3_REGION │ MISSING │ Added (from .env)
   worker (sotlt5beydbe1oe2uc0okuyi) │ NODE_ENV │ PRESENT (production) │ None
   worker │ PAYMENT_MODE │ PRESENT (test) │ None
   worker │ DATABASE_URL_APP, DATABASE_URL_GEO │ PRESENT │ None
   worker │ RESEND_API_KEY │ PRESENT │ None
   worker │ S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, │ PRESENT │ None
   │ S3_SECRET_ACCESS_KEY │ │
   worker │ BETTER_AUTH_SECRET │ MISSING │ Added (synced from ui)
   worker │ STRIPE_SECRET_KEY │ MISSING │ Added (synced from ui)
   worker │ STRIPE_WEBHOOK_SECRET │ MISSING │ Added (synced from ui)
   worker │ SEPA_RECIPIENT_IBAN │ MISSING │ Added (LT06... Revolut IBAN, mod-97 valid)
   worker │ SEPA_RECIPIENT_NAME │ MISSING │ Added (ECO-VIVO d.o.o.)
   worker │ S3_EXPORTS_BUCKET │ MISSING │ Added (matched S3_BUCKET)
   worker │ S3_REGION │ MISSING │ Added (from .env)
   control-plane (zzdafajj7connarlazpfllsc) │ NODE_ENV │ PRESENT (production) │ None
   control-plane │ DATABASE_URL_APP │ PRESENT │ None
   control-plane │ BETTER_AUTH_SECRET │ PRESENT │ None
   control-plane │ CF_ACCESS_AUD │ MISSING │ Not in local .env or Coolify shared env; requires
   │ │ │ Cloudflare Zero Trust AUD for /api/ops/_ auth
   control-plane │ CF_ACCESS_TEAM_DOMAIN │ MISSING │ Not in local .env or Coolify shared env; requires
   │ │ │ Cloudflare Zero Trust team domain for /api/ops/_ auth
   ──────
2. Git Commit

• Working tree was already clean and pushed on main:
• 23be8126c8166f294d41b602b10a6f109e51d188 (fix(ui): harden payment integrity, deep opn eligibility and pdf rendering)

────── 3. Sequential Coolify Deployment & Health Verification

1. geopodatki-worker (sotlt5beydbe1oe2uc0okuyi, deployment vbxkgt7axehdcyhxtftx91sb)
   • Status: finished (healthy, return code 0)
   • Logs: Clean startup (Starting background worker service, healthPort: 3004); no live-secrets-guard abort.
2. geopodatki-ui (f4zx2upi6mu7bs5ekjy4wbef, deployment v9mib063diwfpgcecb1r5wpd)
   • Status: finished (healthy, return code 0)
   • Health Checks:
   • GET https://geopodatki.si/api/health -> HTTP 200 ({"data":"OK"})
   • GET https://geopodatki.si/api/health/ready -> HTTP 200 ({"status":"ready", ...})

3. geopodatki-admin (control-plane) (zzdafajj7connarlazpfllsc, deployment hnkumcj2wuxlwyvcex5ltwyg)
   • Status: finished (healthy, return code 0)
   • Logs: Clean startup (Next.js 16.2.11, http://localhost:3003, Ready in 0ms).
   • Note: Add CF_ACCESS_AUD and CF_ACCESS_TEAM_DOMAIN in Coolify for geopodatki-admin before operator API calls (currently fails closed with 401 when missing).

---

1. Damir Data Reconciliation Report (docs/data/DAMIR-DATA-RECONCILIATION-2026-12.md)
   Damir Data Reconciliation Report — Live DLD PROD (16. 12. 2026)
   Namen: Neodvisna vsebinska preverba produkcijskih podatkov DLD (emirati_prod) pred dokončnim podpisom mejnika G0 (emirati.si).
   Vir: Uradni DDA / Dubai Pulse OpenAPI (https://apis.data.dubai), preneseno prek izoliranega dubajskega tunela WireGuard (81.85.95.3) s potrjenimi kontrolnimi vsotami SHA-256 v WORM
   arhivu RustFS (emirati-dld-raw-worm).
   Tečaj in pravila donosa: 1 EUR = 3,95 AED (ECB EUR/USD × CBUAE 3,6725) · yieldRules: 4,5 % vstopni stroški amortizirani na 5 let, 8 % praznost, 5 % upravljanje, plus območni stroški
   Mollak (2–65 AED/sqft/leto).
1. Pregled zajetih zbirk (dld_raw.\*) in kontrolne vsote SHA-256
   Jedrne zbirke (SIX_DATASETS, dld_sync_runs.id = 6, datum 15. 12. 2026)

• Manifest SHA-256: ba3afb8e5c335851c27275bfce89db9d1a7ad9d9d5392c9df6cd213171d060de

Tabela (dld_raw.\*) │ Število vrstic │ Najzgodnejši datum │ Najnovejši datum │ Opomba
───────────────────────────────────┼───────────────────────────────────┼───────────────────────────────────┼──────────────────────────────────┼────────────────────────────────────────
transactions │ 834.122 │ 02. 01. 2018 │ 14. 12. 2026 │ Prodaje DLD (2018–2026)
rent_contracts │ 5.184.383 │ 01. 01. 2018 │ 15. 12. 2026 │ Registrirane pogodbe Ejari (2018–2026)
project_snapshots │ 3.505 │ 01. 12. 2026 │ 01. 12. 2026 │ Projekti in skrbniški računi
developers │ 2.382 │ 01. 12. 2026 │ 01. 12. 2026 │ Register razvijalcev DLD
oa_service_charges │ 169.109 │ 2017 │ 2026 │ Proračuni Mollak OA (usage_id = 1)
escrow_agents │ 25 │ 01. 12. 2026 │ 01. 12. 2026 │ Pooblaščene skrbniške banke RERA
Dodatne referenčne in kataloške zbirke (16. 12. 2026, 1,5 s zamik med zahtevki)
• Manifest SHA-256: ea807e3e29524503451261875053512715b222500625e465139e770fb3e49d9b

Tabela (dld_raw.\*) │ Zajem (vrstic) │ Najzgodnejši │ Najnovejši │ SHA-256 arhiva (jsonl.gz)
─────────────────────────────┼────────────────────────────┼────────────────────────────┼────────────────────────────┼──────────────────────────────────────────────────────────────────
lkp_areas │ 301 │ 01. 12. 2026 │ 01. 12. 2026 │ 5044d14a5dc240a6c5fc8af8d7d3256b51e968df17f6e881d8387076063a9d96
licenced_owner_associations │ 110 │ 07. 07. 2026 │ 07. 07. 2026 │ 95318b42aaa7a03bb76a3d7d0766f94d9f6e36bb8d2ee3771750ab797ccaffbc
real_estate_licenses │ 2.929 │ 01. 01. 1963 │ 18. 07. 2022 │ caf0dc5a4e3289da7bdd683a2fe81a00d58b8268a1c46cd94da6bc724b2a6811
brokers │ 8.112 │ 06. 09. 2006 │ 01. 12. 2026 │ ac9dc2fd3a353586328a43aee14d1a45fb220fbcf781d035c164035c6059726b
real_estate_permits │ 20.000 (omej.) │ 21. 07. 2016 │ 29. 04. 2027 │ cdacfef4419468a0f24b0a7d980f8266342a696d6b82e114a2631f3aa04255ba
valuations │ 20.000 (omej.) │ 07. 05. 2000 │ 15. 12. 2026 │ 97e5064d3a7b6539e483a66aecc2da43a0984c416d99c820c6219713b9cd3a8f
buildings │ 10.000 (omej.) │ 15. 12. 2026 │ 15. 12. 2026 │ a50baf2622bd5f5c2f154b9759508bde639160fcb90b1d2979243c0e043a049b
land_registry │ 10.000 (omej.) │ 15. 12. 2026 │ 15. 12. 2026 │ 5d33637de32197745cd560bda04a04f605aeee7986476fd688d9e6dcfac783e1
units │ 10.000 (omej.) │ 15. 12. 2026 │ 15. 12. 2026 │ 930c890ba1d9de48f796cfdeaf3804e973562542353a0e48cb045a64195dc8f4
map_requests │ 0 v DB (10k WORM) │ — │ — │ 8450f3ea2780c479da66f6938fe664112198d37efd2b870445ee970ef8281852

│ Opomba: Končna točka dld/dld_valuations-open-api (množina) vrača HTTP 404, medtem ko uradna dld/dld_valuation-open-api (ednina) vrača HTTP 200.

2. Primerjalna tabela po 13 območjih (obdobje 2026-12, k >= 5)

Območje (Atlas) │ Št. prodaj │ Najemi Ejari │ Mediana (€/m²) │ Bruto donos (%) │ Mollak (AED/sqft) │ Neto donos (%) │ YoY (%)
────────────────────────────┼──────────────────────┼─────────────────────┼─────────────────────┼─────────────────────┼─────────────────────┼─────────────────────┼─────────────────────
Dubai South │ 10.586 │ 5.620 │ 4.123 € │ 4,63 % │ 13,39 │ 2,24 % │ +0,53 %
Jumeirah Village Circle │ 6.794 │ 20.250 │ 4.421 € │ 5,90 % │ 14,14 │ 3,15 % │ +0,99 %
Arabian Ranches │ 5.466 │ 10.662 │ 3.761 € │ 4,83 % │ 11,25 │ 2,47 % │ +4,11 %
Business Bay │ 3.292 │ 12.418 │ 6.712 € │ 4,36 % │ 18,81 │ 2,11 % │ +1,53 %
Dubai Creek Harbour │ 2.313 │ 4.163 │ 6.923 € │ 5,06 % │ 21,37 │ 2,64 % │ +5,18 %
Dubai Marina │ 2.147 │ 12.891 │ 6.186 € │ 4,64 % │ 18,63 │ 2,26 % │ -12,85 %
MBR City (Meydan) │ 1.698 │ 8.118 │ 5.455 € │ 5,93 % │ 22,89 │ 3,11 % │ -1,30 %
Jumeirah Lake Towers (JLT) │ 1.598 │ 6.187 │ 6.097 € │ 4,02 % │ 15,85 │ 1,88 % │ +3,55 %
Dubai Hills Estate │ 1.500 │ 5.195 │ 5.872 € │ 5,41 % │ 21,08 │ 2,84 % │ -1,50 %
Downtown Dubai │ 1.314 │ 6.439 │ 8.917 € │ 4,40 % │ 25,12 │ 2,29 % │ -3,31 %
City Walk (Al Wasl) │ 826 │ 1.513 │ 9.389 € │ 2,80 % │ 14,61 │ 1,11 % │ -1,08 %
Palm Jumeirah │ 621 │ 2.769 │ 9.902 € │ 3,23 % │ 24,43 │ 1,23 % │ +9,71 %
DIFC │ 49 │ 1.528 │ 13.172 € │ 2,50 % │ 14,61 │ 0,97 % │ 0,00 %

• Kurirani razvijalci (public.developers): Vseh 15 izbranih razvijalcev ima neposredno povezavo na projekte v dld_raw.project_snapshots (34 do 150 projektov na razvijalca).

3. Opozorila, redki segmenti in predlogi za kuriranje (Damir Sanity Check)

1. Zelo redki luksuzni segmenti (n_sale < 15 ali n_rent < 15):
   • City Walk (bedrooms = 5): 8 prodaj / 46 najemov — bruto donos 0,64 %, neto donos -0,67 %.
   • Downtown Dubai (bedrooms = 5): 5 prodaj / 5 najemov — YoY +31,99 %.
   • Palm Jumeirah (bedrooms = 5): 9 prodaj / 84 najemov — YoY +32,24 %.
   • Business Bay (bedrooms = 6): 5 prodaj / 5 najemov — YoY ni izračunljiv (null).
   • DIFC (Trade Center Second): Samo 49 skupnih prodaj (bedrooms = 1 ima 7 prodaj), ekstremna cena (13.172 €/m²) in nizka donosnost (0,97 % neto). Predlog za Damirja: ali obdržimo
   DIFC kot referenco ali dvignemo prag za javni prikaz na n_sale >= 15?
1. Osamelci pri Mollak stroških (dld_raw.oa_service_charges): ~5–10 % projektov vsebuje zneske nad 65 AED/sqft/leto (do 6.459 AED); v aggregate.ts smo uvedli razpon [2, 65]
   AED/sqft/leto, s čimer so območne mediane realne (11,25–25,12 AED/sqft/leto).
1. Negativni YoY na zrelih območjih (Dubai Marina -12,85 %, Downtown -3,31 %): Odraža mešanico novih manjših enot v letu 2025 proti starejšemu sekundarnemu fondu v 2026.
   ──────
1. Coolify Staging Deployment (8afctmfgpfh3gz2djo1sbkne — a79646c)

• Status: finished (2026-12-16T07:38:33Z), strapi healthy, ui started.

3. Staging Smoke Checks (https://emirati.sluga.me)

• GET https://emirati.sluga.me/podatki: HTTP/2 200, x-robots-tag: noindex, nofollow, renders Dubai South, DIFC, Dubai Creek Harbour, zero Register X od Y placeholder, zero visible raw
ISO timestamps.
• GET https://emirati.sluga.me/obmocja: HTTP/2 200, x-robots-tag: noindex, nofollow.
• GET http://127.0.0.1:1337/api/public/market-overview: 200 OK, 500 signals across all 13 districts (2026-12), macro: { tx30dCount: 6196, medianAedSqft: 1663.59, yoyPct: 0.99 }, fx: {
aedPerEur: 3.95, asOf: '2026-12-14' }, yieldRules: true, with non-null district-specific oaChargePerSqft, grossYieldPct, netYieldPct, and yoyPct.
• GET http://127.0.0.1:1337/api/public/developers: 200 OK, 15 curated developers, all 15 with totalProjects > 0.
