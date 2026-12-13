# geopodatki.si — Prostorski, katastrski in GZ-1C portal

**geopodatki.si** je slovenski spletni portal in B2B/B2C platforma za takojšen vpogled v nepremičnine, kataster stavb, komunalno opremljenost (ZKGJI), naravne omejitve (DRSV, GeoZS, ARSO), občinske prostorske akte (OPN / EUP) in presojo gradbene ter legalizacijske pripravljenosti po **GZ-1C**.

Operater platforme je **ECO VIVO d.o.o.** Vse cene so v režimu **`non_vat`** (_"Cena je končna. Nismo zavezanci za DDV."_).

---

## 1. Povzetek vrednosti in pokritost

- **Pokritost celotne Slovenije (212 občin):** Takojšen izpis parcelnih mej (`EPSG:3794`), uradne in geometrijske površine, odstopanja meje, stavb (`STAVBE`, `DELI_STAVB`), največjega vrisanega pravokotnika, obstoječega faktorja zazidanosti (`FZ`), komunalnih vodov (`ZKGJI`), reliefa (`MKGP GERK`) in naravnih/varstvenih režimov.
- **Globinski OPN za 12 mestnih občin:** Ljubljana, Maribor, Celje, Kranj, Koper, Novo mesto, Velenje, Nova Gorica, Krško, Ptuj, Murska Sobota in Slovenj Gradec z verificiranimi določili odloka (`cadastre.opn_decree_articles`), referencami na Uradni list RS in dinamično ceno `39,00 €`.
- **Kompozitni indeksi (`0–100`) in izvedeni izračuni:** Deterministični indeksi (_Gradbeni potencial_, _Komunalna opremljenost in dostopnost_, _Okoljska varnost_), izključitvene omejitve (_knock-out_), preostali dovoljeni tloris/BTP, GURS ETN 3-letne mediane (`n ≥ 5`) z nadomestno referenco **GURS REN** (`CC BY 4.0`), pasovi stroškov priključkov (ZKGJI), sončni potencial (`kWp`/`kWh/leto`), optika AKOS FTTH, neposredni stik z javno cesto (GURS RPE), dostopnost JPP (NAP GTFS) in prostorski akti **OPPN / DPN** (MNVP eProstor).
- **Profesionalni izvozi in poročila:** PDF Dossier v2 (z ortofotom `DOF025`, vektorsko skico, tabelama DRSV in OPN ter možnostjo `co_brand` / `white_label` podobe), vektorski `DXF` (`EPSG:3794`) in `GeoPackage` (`.gpkg`).
- **Zasebnost po zasnovi (GDPR / ZVOP-2):** Portal ne obdeluje in ne objavlja imen, priimkov ali EMŠO lastnikov parcel; za uradni vpogled v lastništvo usmerja na Elektronsko zemljiško knjigo (eZK).

---

## 2. Arhitektura monorepozitorija in topologija

| Delovni prostor                                                                         | Opis                                                                                                                                                                   |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/ui`                                                                               | Javni portal in B2B/B2C aplikacija (`Next.js 16` App Router, `React 19`, `TailwindCSS v4`, Better Auth + Passkey, MapLibre GL)                                         |
| `apps/control-plane`                                                                    | Operativna nadzorna plošča `admin.geopodatki.si` (namestljiva PWA aplikacija, naročila, SEPA, kontakti, Umami analitika, Minimax outbox)                               |
| `apps/worker`                                                                           | Ozadnji delavec `Node.js 24` (`core.job_queue`, `email.send` SMTP, `revolut.reconcile_sepa`, `billing.dunning_tick`, `minimax.sync_outbox`, GURS delta sinhronizacija) |
| `packages/mod-cadastre`                                                                 | Katastrski in prostorski motor (`ElaborateV1`, `geohub-drsv-client.ts`, `deep-opn-resolver.ts`, `DXF` / `GPKG` / `PDF` gradniki)                                       |
| `packages/mod-ops`                                                                      | Cenik, B2B kvote, enotni ukazni vodilo `mod-ops`, transakcijske e-poštne predloge in PostgreSQL sheme `ops.*` / `pricing.*`                                            |
| `packages/mod-accounting-minimax`                                                       | ZDavPR EOR varovalo, `NonVatInvoiceRenderer` (`NON_VAT_INVOICE_CLAUSE`), zaporedje računov in nočna rekonciliacija                                                     |
| `packages/core`, `mod-auth`, `mod-admin-ui`, `mod-commerce`, `mod-crm`, `mod-telemetry` | **Podpisano jedro** (`kernel.manifest.json`) — nespremenljivi koreni platforme                                                                                         |

**Infrastruktura in uvajanje (Coolify):** Dvojni PostgreSQL/PostGIS 16 (`:5432` `geopodatki_app` in `:5433` `geopodatki_geo`), S3/RustFS shramba (logotipi partnerjev in predpomnilnik `pdf/v2/{cacheKey}.pdf`), Coolify + Caddy v2 + Cloudflare v dvonivojskem zaporedju uvajanja **`worker` → `admin` (`apps/control-plane`) → `ui` (`apps/ui`)**.

---

## 3. Pregled javnih poti in funkcij

### Javni portal (`geopodatki.si`)

- `/` in `/zemljevid` — Interaktivni katastrski zemljevid (`DOF025`, katastrske meje, stavbe, ZKGJI, sloji DRSV/MK) s stranskim predalom (zgodovina, priljubljene parcele, brezplačni/plačljivi predogled).
- `/povzetek/[ko]/[st]` — Brezplačni povzetek parcele in 1-stranski PDF povzetek (`/povzetek/[ko]/[st]/pdf`).
- `/analiza/[ko]/[st]` — Polna spletna analiza parcele ter prenosi `/dokument.pdf` (PDF Dossier v2), `/skica.dxf` in `/skica.gpkg`.
- `/cenik`, `/cenik/zasebniki`, `/cenik/podjetja` — Nakup posameznih paketov, B2B naročnine in SEPA predplačila.
- `/racun` — Samopostrežni uporabniški račun: Better Auth + Passkey, stanje kvote, nalaganje logotipa partnerja (`Pro+` / `Studio`), Stripe Billing Portal, odpoved ob koncu obdobja, upravljanje ključev `X-API-Key` in 1-klik GDPR izbris računa.
- `/vodnik` in `/vodnik/[slug]` — 6 strokovnih vodnikov (eZK, branje povzetka, GZ-1C, urejena meja, priprava na legalizacijo, DRSV/GeoZS/OPN pred nakupom).
- `/kontakt` — Kontaktni obrazec s projektnim kontekstom (`koId`, `parcelNumber`) in avtomatskim obveščanjem.
- `/pravno/*` — `impressum`, `pogoji`, `zasebnost`, `piskotki`, `viri` (vse licence `CC BY 4.0`).
- `/api-docs`, `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`.

### Nadzorna plošča (`admin.geopodatki.si`)

- Namestljiva **PWA** (`manifest.webmanifest`, `sw.js` brez predpomnjenja `/api/*` ali `/login`).
- Pregledne KPI **ploščice**, 3-nivojsko obračunavanje (`order` / `company` / `billingCompanyId`), tabela naročil z enokliknim potrjevanjem SEPA nakazil, generator **promo kod** (`ops.promo_code`), kontaktni nabiralnik, **Analitika (Umami)** (`7d` / `30d`), **Računovodstvo (Minimax & FURS outbox)** (`minimax.sync_outbox`, `furs.sync_registry`, vnos `EOR` kode in ponovni poskus), urejevalnik legalizacijskih režimov (`cadastre_meta.legalization_regime` + PISRS nadzor), urejevalnik pravil OPN in bralni SQL vmesnik.

---

## 4. Zunanji prostorski viri in končne točke API

### Zunanji javni registri (`CC BY 4.0`)

- **GURS:** Kataster nepremičnin (`SI.GURS.KN`), Register prostorskih enot (`SI.GURS.RPE`), ZKGJI (`SI.GURS.KGI:LINIJE`), Ortofoto (`SI.GURS.ZPDZ:DOF025`), Evidenca trga nepremičnin (ETN) in Množično vrednotenje nepremičnin (REN).
- **MNVP PIS / eProstor:** Namenska raba prostora in EUP (`SI.MNVP.PA:NRP_OPN`), občinski podrobni prostorski načrti (`OPPN`) in državni prostorski načrti (`DPN`).
- **NAP, AKOS & ARSO:** Javni potniški promet (NAP GTFS), optična pokritost (AKOS FTTH), LiDAR / DMR naklon in sončni potencial.
- **DRSV & GeoZS (`geohub.gov.si/ags/rest/services`, `EPSG:3794`):** `DRSV/Opozorilna_KP_new`, `DRSV/Ogrozena_obmocja`, `DRSV/Varstvo_voda`, `DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS`, `DRSV/Vodna_zemljisca`, `DRSV/Zavarovana_in_varovana_obmocja_po_ZON`, `MK` (kulturna dediščina), `MKGP` (GERK).

### Notranje končne točke API

- **Javno iskanje in izvoz:** `GET /api/parcels/suggest`, `GET /api/parcels/lookup` (tudi `X-API-Key` z B2B omejitvami), `GET /api/parcels/viewport`, `GET /api/overlays/viewport`, `GET /api/sample-pdf`.
- **Naročila in račun:** `POST /api/checkout`, `POST /api/checkout/webhook`, `GET/POST /api/account/workspace`, `GET/POST/DELETE /api/account/brand`, `GET/POST/DELETE /api/account/api-keys`, `GET/POST/DELETE /api/account/saved-parcels`, `POST /api/account/billing-portal`, `POST /api/account/subscription/cancel`, `POST /api/account/delete`, `POST /api/contact`.
- **Nadzorna plošča (`/api/ops/*`):** `/orders`, `/contacts`, `/analytics`, `/accounting`, `/commands`, `/companies`, `/offers`, `/opn-rules`, `/sql`.

---

## 5. Cenovna matrika, kvote in blagovna podoba

| Paket / SKU                            | Cena (`non_vat`)                    | Vsebina / Kvota                                                                                     |
| -------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| `summary_free`                         | `0,00 €`                            | Brezplačni povzetek parcele in 1-stranski PDF                                                       |
| `dxf_only`                             | `9,90 €`                            | Vektorski `DXF` (`D96/TM`) in `GPKG`                                                                |
| `pdf_report`                           | `14,90 €`                           | PDF Dossier v2 + spletna analiza (standardne občine)                                                |
| `bundle_pdf_dxf`                       | `19,90 €`                           | PDF Dossier v2 + DRSV + `DXF` + `GPKG` (199 občin)                                                  |
| `bundle_deep_opn`                      | `39,00 €`                           | Dinamična cena za 12 mestnih občin z globinskim OPN                                                 |
| **Pro** (`b2b_pro_*`)                  | `49,00 €/mes.` (`470,40 €/leto`)    | 10 paketov/mes., 100 DXF/dan, 1.000 API/mes., top-up `19,00 €`                                      |
| **Pro+** (`b2b_pro_plus_*`)            | `99,00 €/mes.` (`950,40 €/leto`)    | 30 paketov/mes., 100 DXF/dan, 5.000 API/mes., **so-blagovna podoba (`co_brand`)**, top-up `14,00 €` |
| **Studio** (`b2b_studio_*`)            | `199,00 €/mes.` (`1.910,40 €/leto`) | 80 paketov/mes., 100 DXF/dan, 20.000 API/mes., **bela oznaka (`white_label`)**, top-up `9,00 €`     |
| **Pro 6M SEPA** (`b2b_pro_prepaid_6m`) | `249,00 €`                          | 60 paketov skupaj (10/mes.) v 6 mesecih preko SEPA nakazila                                         |

---

## 6. Operacije, okoljske spremenljivke in zagon

### Osnovni ukazi

```bash
pnpm dev                 # Lokalni razvoj vseh aplikacij
pnpm typecheck           # TypeScript preverjanje po vseh paketih
pnpm lint                # ESLint preverjanje
pnpm test                # Vitest testi
pnpm build               # Produkcijska gradnja
node scripts/geopodatki-pre-deploy-migrate.mjs   # Predprodukcijske SQL migracije
```

### Ključne okoljske spremenljivke (`CONSTANT_CASE`)

- **Baze:** `DATABASE_URL_APP`, `DATABASE_URL_GEO`, `DATABASE_URL_CONTROL_PLANE`
- **Avtentikacija in URL:** `BETTER_AUTH_SECRET`, `APP_PUBLIC_URL`, `APP_TRUSTED_ORIGINS`, `DISABLE_HTTPS_REDIRECT`
- **Plačila (Stripe & Revolut):** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `REVOLUT_API_TOKEN`, `REVOLUT_ACCOUNT_ID`, `REVOLUT_API_BASE_URL`, `SEPA_RECIPIENT_IBAN`, `SEPA_RECIPIENT_BIC`, `SEPA_RECIPIENT_NAME`
- **Shramba S3 / RustFS:** `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_EXPORTS_BUCKET`
- **E-pošta SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_NOTIFY_TO`
- **Prostorske storitve, analitika & Minimax:** `GEOHUB_DRSV_TIMEOUT_MS`, `GEOHUB_DRSV_CACHE_TTL_HOURS`, `UMAMI_WEBSITE_ID`, `UMAMI_INTERNAL_URL`, `UMAMI_BASE_URL`, `UMAMI_API_TOKEN`, `MINIMAX_CLIENT_ID`, `MINIMAX_CLIENT_SECRET`, `MINIMAX_USERNAME`, `MINIMAX_PASSWORD`, `MINIMAX_ORG_ID`, `MINIMAX_SANDBOX_MODE`
