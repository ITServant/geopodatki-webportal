# Geopodatki.si — Verificiran arhitekturni načrt in izvedbeni načrt za sprinte S30–S34

- **Osnova repozitorija:** `main` @ `a71b7f1` (stanje preverjeno z neposrednim pregledom izvorne kode in živih končnih točk `geohub.gov.si`)
- **Obseg dokumenta:** Natančna tehnična specifikacija za sprinte **S30, S31, S32, S33 in S34**, pripravljena za neposredno izvedbo brez ugibanja shem, poti ali pravnih omejitev.
- **Pravni in jezikovni okvir:** Formalno slovensko vikanje, stavčni zapis (sentence case), slovenske decimalne vejice (`formatDecimalSI`), evropski datumi (`31. 12. 2026`), 24-urni zapis časa (`14:35`), metrične enote (`m`, `km`, `m²`, `ha`), brez emotikonov, brez znaka `&` v uporabniških besedilih (uporaba `in`), brez izrazov `"elaborat"` in `"izvod"` v uporabniških besedilih ter dosledna davčna ureditev `non_vat` (`"Cena je končna. Nismo zavezanci za DDV."`).

---

## 1. Zaščita podpisanega jedra (`kernel.manifest.json`) in obstoječe vrzeli

### 1.1 Nespremenljivi podpisani koreni (`kernel.manifest.json:3–16`)

Naslednjih paketov in skript **NE SMEMO** spreminjati v nobenem od sprintov S30–S34:

| Zaščitena pot                                                                                                          | Status               | Pravilo za S30–S34                                                                        |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------- |
| `packages/core`                                                                                                        | Podpisano jedro      | Samo uvoz (`WorkerRunner`, `outbox`, `contracts`)                                         |
| `packages/mod-admin-ui`                                                                                                | Podpisano jedro      | Samo uvoz (`PwaRegister`, `PwaInstallAction`, shell tipi)                                 |
| `packages/mod-commerce`                                                                                                | Podpisano jedro      | Samo uvoz                                                                                 |
| `packages/mod-consent`                                                                                                 | Podpisano jedro      | Samo uvoz                                                                                 |
| `packages/mod-crm`                                                                                                     | Podpisano jedro      | Samo branje/pisanje v `mod_crm.*` preko SQL z `app.brand_id`; razširitve gredo v `ops.*`  |
| `packages/mod-forms`, `packages/mod-geo`, `packages/mod-rental`, `packages/mod-reservations`, `packages/mod-telemetry` | Podpisano jedro      | Samo uvoz                                                                                 |
| `scripts/sign-manifest.mjs`, `scripts/coolify-pre-deploy-migrate.mjs`                                                  | Podpisani skripti    | Za migracije geopodatki uporabljamo izključno `scripts/geopodatki-pre-deploy-migrate.mjs` |
| `apps/ui/src/components/brand/Logo.tsx`, `apps/ui/src/styles/tokens.css`                                               | Zaščitena identiteta | Brez sprememb; `apps/control-plane` zrcali tokene v lastnem `globals.css`                 |

> **Opomba o paketih zunaj podpisanega jedra:** `packages/mod-ops`, `packages/mod-cadastre`, `packages/mod-accounting-minimax`, `packages/mod-accounting-vasco`, `apps/ui`, `apps/control-plane` in `apps/worker` **niso** v `kernel.manifest.json` in so namenjeni vertikalnemu razvoju `geopodatki.si`.

### 1.2 Kritične ugotovitve in predobstoječe napake, ki jih S30–S34 odpravljajo

1. **Dejanska pot noge (`MarcomFooter.tsx`):** Datoteka ne obstaja na `apps/ui/src/components/marcom/MarcomFooter.tsx`, temveč na **`apps/ui/src/components/elementary/MarcomFooter.tsx`** (`:41–174`). Trenutno vsebuje le `mailto:podpora@geopodatki.si` (`:70–78`) in nima povezave na `/kontakt`.
2. **Oštevilčenje migracij `mod-cadastre`:** `packages/mod-cadastre/drizzle/0002_parcel_lookup_idx_and_cache.sql` je **že uveljavljena** (indeks `parcels_ko_st_idx` in tabela `cadastre.parcel_enrichment_cache`). Nova migracija za DRSV in OPN mora zato nositi ime **`packages/mod-cadastre/drizzle/0003_drsv_hazards_and_opn_decree.sql`**, da preprečimo kolizijo in ohranimo SHA-256 kontrolne vsote v `public.__gp_migrations` (`scripts/geopodatki-pre-deploy-migrate.mjs:31–68`).
3. **Shemska neskladja v `apps/worker`:**
   - `apps/worker/src/gurs-sync-scheduler.ts:43` vstavlja `(parcel_eid, change_type, detail)` v `cadastre_meta.parcel_change_log`, vendar `packages/mod-cadastre/drizzle/0001_geo_plane.sql:46–54` določa stolpce `(eid, ko_id, parcel_number, change_type, diff_summary)`.
   - `apps/worker/src/index.ts:244` in `apps/worker/src/gurs-sync-scheduler.ts:139` kličeta `SELECT cadastre.activate_snapshot($1)`, dejanska funkcija v `0001_geo_plane.sql:228` pa je **`cadastre_meta.activate_snapshot(text)`**.
4. **Prioriteta cenika v `pricing-loader.ts:71–72`:** `base?.amountEur ?? r.amount_eur` daje statičnemu katalogu prednost pred bazo `pricing.price_version`. Za dinamične spremembe cen (npr. `Studio 199 €`, `Deep OPN 39 €`) mora imeti prednost aktivna vrstica iz `pricing.price_version` (`r.amount_eur ?? base?.amountEur`).
5. **B2B kvota se ne odšteva:** `apps/ui/src/lib/analiza-export-gate.ts:98–144` samo bere `ops.b2b_usage_monthly.reports_used < monthlyLimit`, nikoli pa ne pokliče `consumeMonthlyReportQuota` ali `consumeDailyDxfQuota` (`packages/mod-ops/src/quotas/b2b-quotas.ts:176–251`).
6. **Stanje `apps/ui` Better Auth in Passkey:** `apps/ui/src/lib/auth.ts:403–427` deluje v brezstanjskem načinu JWE piškotkov (brez PG adapterja in brez `@better-auth/passkey`), zaradi česar je gumb Passkey v `RacunClient.tsx:173–203,434–444` neaktiven.
7. **Nadzorna plošča (`apps/control-plane`):**
   - `OpsConsolePanel.tsx:268–281` pridobi `GET /api/ops/orders`, vendar izriše le YTD stolpec prihodkov, ne pa seznama naročil ali gumba za potrditev SEPA nakazila.
   - `CommandCenterClient.tsx:117` ima trdo zapisano temno ozadje `bg-[#0B0C0E]`, ki prezre svetlo temo `--gp-*`.
   - `apps/control-plane/src/app/api/v1/trial-manifest/route.ts:6–14` nima klica `verifySameOrigin(req)`.
8. **Obstoječi paket Minimax:** `packages/mod-accounting-minimax/src/index.ts:1–29` že obstaja in izvaža `MinimaxClient`, `NonVatInvoiceRenderer`, `allocateNextInvoiceNumber`, `assertZdavprEorGate`, `buildMinimaxOrderCallPlan`, `evaluateMinimaxTier` in `runNightlySequenceReconciliation`, vendar še ni povezan v `apps/worker` ali `apps/control-plane`.
9. **Mrežna dostopnost PostGIS (`5433`):** Pred uveljavitvijo S31 je treba na omrežju `coolify-db` (`192.168.200.238:5433/geopodatki_geo`) odpreti dostop iz `worker-vm226-ros` (`192.168.200.226`) in zagnati `node scripts/geopodatki-pre-deploy-migrate.mjs`.

---

## 2. Verificiran katalog živih storitev `geohub.gov.si` (`EPSG:3794`)

Vse spodnje storitve so bile neposredno preverjene z `?f=pjson` in z živimi prostorskimi poizvedbami (`inSR=3794`, `spatialRel=esriSpatialRelIntersects`, `f=json` in `f=geojson`).

- **Osnovni URL:** `https://geohub.gov.si/ags/rest/services`
- **Koordinatni sistem:** `WKID 3794` (`EPSG:3794`, D96/TM)
- **Zmožnosti:** `Map,Query,Data`, `maxRecordCount = 2000`
- **Podprti formati poizvedbe:** `f=json` (ArcGIS FeatureSet) in `f=geojson` (RFC 7946)

### 2.1 `DRSV/Opozorilna_KP_new/MapServer` (52 slojev — poplave in razlivna območja)

| ID sloja                                                       | Naziv sloja (uradni)                                                                     | Geometrija             | Ključna atributna polja                                                                                                 | Preverjen vzorec vrednosti                                     |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `4016`                                                         | Območje pogostih poplav (VK)                                                             | `esriGeometryPolygon`  | `PP_ID`, `PP_IME`, `KAT_NEV`, `OC_ZAN` (Double), `VERZIJA`, `DAT_ZAC`, `KOL_VRED`, `KOL_OPIS`                           | `PP_IME="Pogoste poplave"`, `KAT_NEV="flood"`, `OC_ZAN=3`      |
| `4017`                                                         | Območje redkih poplav (VK)                                                               | `esriGeometryPolygon`  | `RP_ID`, `RP_IME`, `KAT_NEV`, `OC_ZAN` (Double), `VERZIJA`, `DAT_ZAC`, `KOL_VRED`, `KOL_OPIS`                           | `RP_IME="Redke poplave"`, `KAT_NEV="flood"`, `OC_ZAN=9`        |
| `4018`                                                         | Območje zelo redkih (katastrofalnih) poplav (VK)                                         | `esriGeometryPolygon`  | `ZR_ID`, `ZR_IME`, `KAT_NEV`, `OC_ZAN` (**String**), `VERZIJA`, `DAT_ZAC`                                               | `ZR_IME="Zelo redke poplave"`, `KAT_NEV="flood"`, `OC_ZAN="7"` |
| `4019`                                                         | Funkcionalna razlivna površina                                                           | `esriGeometryPolygon`  | `RAZ_POV_ID`, `RAZ_POV_IM`, `VODPRE_ID`, `VODPRE_IM`, `VERZIJA`, `KOL_OPIS`                                             | —                                                              |
| `4020`                                                         | Odsek poplavljanja                                                                       | `esriGeometryPolyline` | `OP_ID`, `OP_IME`, `OC_ZAN`, `VERZIJA`                                                                                  | —                                                              |
| `4021`                                                         | Smer poplavljanja                                                                        | `esriGeometryPolygon`  | `ST_ID`, `ST_IME`, `KAT_NEV`, `OC_ZAN`                                                                                  | —                                                              |
| `4034`                                                         | Razlivna območja — operativni nivo: `OPN` (skupina `4028` → `4029`)                      | `esriGeometryPolygon`  | `ID_REG_RAZ`, `IME`, `VIR_P`, `VRSTA`, `PRIORITETA`, `KAT_I`, `KAT_II`, `KAT_III`, `HH_RANG`, `ECOL_RANG`, `SOCEC_RANG` | —                                                              |
| `4035`                                                         | Razlivna območja — `OPN - območja v pripravi` (`4029`)                                   | `esriGeometryPolygon`  | enaka polja kot `4034`                                                                                                  | —                                                              |
| `4038`, `4039`, `4042`, `4043`, `4045`, `4081`, `4092`, `4093` | Strateški nivo (`4036`: HHŠ, Sora, Kamniška Bistrica, Meža, Vipava, Savinja, Krka, NZPO) | `esriGeometryPolygon`  | enaka polja kot `4034`                                                                                                  | —                                                              |
| `4199`                                                         | Območja poplavljanja (združen pregled)                                                   | `esriGeometryPolygon`  | `OBMPOPL_ID`, `OBMPOPL_IME`, `OBMHHM_ID`, `OBMHHM_IME`, `TIP`, `VERZIJA`                                                | `OBMPOPL_IME="Območje poplavljanja"`, `TIP="P"`                |
| `4048`                                                         | Območje hidrološko-hidravličnega modeliranja                                             | `esriGeometryPolygon`  | `OBMHHM_ID`, `OBMHHM_IME`, `VERZIJA`                                                                                    | —                                                              |
| `4049` (skupina: `4050`–`4078`, `4134`)                        | Zgodovinski poplavni dogodki (VK)                                                        | `Point` / `Polygon`    | `ID_REG_P_DOG_*`, `PDG_*`                                                                                               | Opcijsko za napredni zgodovinski kontekst                      |

> **Kritičen podatek sheme:** V sloju `4018` je `OC_ZAN` tipa `String`, v slojih `4016` in `4017` pa tipa `Double`. Parser mora polje `OC_ZAN` normalizirati z `Number(attrs.OC_ZAN) || null`.

### 2.2 `DRSV/Ogrozena_obmocja/MapServer` (3 sloji — plazovi, erozija, lavine)

| ID sloja | Naziv sloja (uradni)                               | Geometrija            | Ključna atributna polja                                                                   | Preverjen vzorec vrednosti                                                         |
| -------- | -------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `4400`   | Plazovita območja — karta lavinske nevarnosti NUV1 | `esriGeometryPolygon` | `NEVARNOST` (Integer), `OPIS_NEV`, `VO_ID`, `VO_IME`                                      | `NEVARNOST=3`, `OPIS_NEV="Velika ogroženost"`, `VO_IME="Vodno območje Donave"`     |
| `4401`   | Erozijska območja — opozorilna karta erozije NUV1  | `esriGeometryPolygon` | `SIFRA`, `OZNAKA`, `OPIS`, `VSEBINA`, `DEJPOTKOMB`, `ZANESL`, `VODNO_OBM`, `VIR`, `DATUM` | Erozijska stopnja in ukrepi (`OZNAKA`, `OPIS`)                                     |
| `4402`   | Plazljiva območja NUV1                             | `esriGeometryPolygon` | `GRIDCODE` (Integer), `OPIS_GRID`, `POVR_M2` (Double)                                     | `GRIDCODE=3`, `OPIS_GRID="Majhna verjetnost pojavljanja plazov"`, `POVR_M2=400.34` |

### 2.3 `DRSV/Varstvo_voda/MapServer` (72 slojev — VVO, kanalizacija, aglomeracije)

Primarni sloji za gradbeno-pravno analizo parcele:

| ID sloja               | Naziv sloja (uradni)                                           | Geometrija                       | Ključna atributna polja                                                                                        | Preverjen vzorec vrednosti                                             |
| ---------------------- | -------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `5361`                 | Vodovarstvena območja — predpis Vlade RS (VK) (skupina `5360`) | `esriGeometryPolygon`            | `VVO_ID`, `VVO_IME`, `REZIM_ID`, `REZIM_IME`, `KATEG_ID`, `KATEG_IME`, `SODRSV_IME`, `OPOMBE`, `VODOVARSTV`    | `VVO_IME="Ljubljansko polje"`, `REZIM_IME="VVO IIIB"`, `KATEG_ID="3B"` |
| `5362`                 | Vodovarstvena območja — občinski odloki (VK) (`5360`)          | `esriGeometryPolygon`            | enaka polja kot `5361`                                                                                         | Občinski vodovarstveni režim                                           |
| `5363`                 | Vodovarstvena območja — arteški vodonosnik (`5360`)            | `esriGeometryPolygon`            | `VVO_ID`, `VVO_IME`, `REZIM_ID`, `REZIM_IME`, `SODRSV_IME`                                                     | Arteški vodonosnik                                                     |
| `5364`                 | Vodovarstvena območja — vrelčni nivo (`5360`)                  | `esriGeometryPolygon`            | `VVO_ID`, `VVO_IME`, `REZIM_ID`, `REZIM_IME`, `SODRSV_IME`                                                     | Vrelčni nivo                                                           |
| `5368`, `5369`         | Načrtovana VVO (`5365`: po 2004 / predlagani do 2002)          | `esriGeometryPolygon`            | `VVO_ID`, `VVO_IME`, `REZIM_IME`, `KATEG_IME`                                                                  | Informativna opozorila                                                 |
| `5426`                 | Aglomeracije (kanalizacija)                                    | `esriGeometryPolygon`            | `AGLO_ID`, `AGLO_IME`, `OB_MID`, `OB_IME`, `PE`, `PE_SKUPAJ`, `POOOE`, `POOOKV`, `VOKV`, `VVO`                 | Obveznost priklopa na javno kanalizacijo                               |
| `5432`, `5433`, `5434` | GJI kanalizacija (točke / linije / območje, skupina `5435`)    | `Point` / `Polyline` / `Polygon` | `EID_TOCKA`/`EID_LINIJA`, `ID_UPRAVLJAVCA`, `GJI_VRSTA_OBJEKTA_OPIS`, `GJI_OPUSCENOST_SIFRA`, `LETO_IZGRADNJE` | Dopolnitev GURS ZKGJI kanalizacije                                     |

_(Ostale skupine v `Varstvo_voda` — `5370` vodna telesa, `5374` WFD stanje voda, `5410` kopalne vode, `5414` tipologija, `5422` plovbne poti — niso potrebne za jedrno poizvedbo parcele.)_

### 2.4 `DRSV/Terensko_preverjeni_zemeljski_in_hribinski_plazovi__GeoZS/MapServer` (1 sloj)

| ID sloja | Naziv sloja (uradni)                                       | Geometrija          | Ključna atributna polja                                                                             | Preverjen vzorec vrednosti                                                           |
| -------- | ---------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `4403`   | Terensko preverjeni zemeljski in hribinski plazovi — GeoZS | `esriGeometryPoint` | `ST_ID`, `SERIJA`, `MESEC_TP`, `LETO_TP`, `OB_ID`, `OB_UIME`, `D96_Y`, `D96_X`, `PO_ID`, `PO_OPIS1` | `ST_ID=5248`, `LETO_TP=2024`, `OB_UIME="Dobrova - Polhov Gradec"`, `PO_OPIS1="Plaz"` |

> **Pravilo za točkovni sloj `4403`:** Ker so zapisi GeoZS točke, poizvedbo vedno izvajamo z **250 m medpomnilnikom (buffer)** okoli ovojnice parcele v `EPSG:3794` in v poročilu izpišemo natančno zračno razdaljo v metrih (`m`) ter letnico terenskega pregleda (`LETO_TP`).

### 2.5 `DRSV/Vodna_zemljisca/MapServer` (4 sloji — vodna in priobalna zemljišča)

| ID sloja | Naziv sloja (uradni)                    | Geometrija             | Ključna atributna polja                                                         | Preverjen vzorec vrednosti                                   |
| -------- | --------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `4300`   | Obalna linija                           | `esriGeometryPolyline` | `OBLIN_ID`, `OBLIN_IME`, `VERZIJA`, `KOL_OPIS`                                  | Izračun priobalnega pasu (ZV-1)                              |
| `4301`   | Vodno zemljišče tekočih celinskih voda  | `esriGeometryPolygon`  | `VZ_ID`, `VZ_IME`, `VRSTA_ID`, `VRSTA_IME`, `DRABA_OPIS`, `LOK_OPIS`, `VODE_ID` | `VZ_ID="VZ_5098"`, `VRSTA_IME="vodno zemljišče tekoče vode"` |
| `4302`   | Vodno zemljišče stoječih celinskih voda | `esriGeometryPolygon`  | enaka polja kot `4301`                                                          | Stoječe celinske vode                                        |
| `4303`   | Vodno zemljišče morja                   | `esriGeometryPolygon`  | enaka polja kot `4301`                                                          | Obalne parcele (Koper, Izola, Piran, Ankaran)                |

> **ZV-1 priobalni pas:** Poleg neposrednega preseka s sloji `4301`–`4303` se za detekcijo zahteve za vodno soglasje DRSV izvede poizvedba s **15 m** (vode 2. reda / 1. reda znotraj naselij) in **40 m** (vode 1. reda zunaj naselij) bufferjem okoli parcele.

### 2.6 `DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer` (17 slojev — varstvo narave)

| ID sloja       | Naziv sloja (uradni)                                    | Geometrija            | Ključna atributna polja                                                                     | Preverjen vzorec vrednosti                                                                |
| -------------- | ------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `5660`         | Lokalna zavarovana območja (informativni sloj) (`5657`) | `esriGeometryPolygon` | `SIF_OBM`, `IME_ZNAMEN`, `PREDPIS`, `STATUS`, `POMEN`, `SITE_CODE`, `GLASILO`, `STEVILKAGL` | Občinski odloki varstva narave                                                            |
| `5661`         | Državna zavarovana območja (`5657`)                     | `esriGeometryPolygon` | enaka polja kot `5660`                                                                      | Narodni/regijski/krajinski parki                                                          |
| `5662`         | Zavarovana območja — conacija (`5657`)                  | `esriGeometryPolygon` | `SIF_OBM`, `IME_ZNAMEN`, `PREDPIS`, `CONA`, `STATUS`                                        | Varstvena cona znotraj parka                                                              |
| `5659`, `5675` | Državna / lokalna zavarovana območja — točke (`5657`)   | `esriGeometryPoint`   | `IME_ZNAMEN`, `PREDPIS`, `POMEN`, `SITE_CODE`                                               | Točkovni naravni spomeniki                                                                |
| `5665`         | Ekološko pomembna območja — EPO (`5663`)                | `esriGeometryPolygon` | `ID_STEV`, `IME`, `POVRSINAHA`                                                              | `5664` za jame (Point)                                                                    |
| `5667`         | **Natura 2000 (2016)** (`5666`, primarni veljavni sloj) | `esriGeometryPolygon` | `SDF_ID`, `OBMOCJE`, `SKUPINA` (`SAC`/`SPA`), `HECTARES`                                    | `SDF_ID="SI3000291"`, `OBMOCJE="Ljubljanica - Gradaščica - Mali Graben"`, `SKUPINA="SAC"` |
| `5669`         | SPA-dodatki (`5666`)                                    | `esriGeometryPolygon` | `OBMOCJE`, `OSN_SDF_ID`, `POVRSINA_HA`                                                      | Dopolnitev SPA                                                                            |
| `5673`         | Naravne vrednote — poligoni (`5670`)                    | `esriGeometryPolygon` | `EVIDSTEV`, `IDENTSTEV`, `IME`, `KRATKAOZNAKA`, `ZVRST`, `POMEN`                            | `5671` točke, `5672` jame                                                                 |

### 2.7 Dopolnilne mape `MK` (kulturna dediščina) in `MKGP` (kmetijstvo)

- **Mapa `MK` (javno odprta, `WKID=3794`, `Map,Query,Data`, `maxRecordCount=2000`):**
  - `MK/ISKD_EVRD/MapServer/3319` (`esriGeometryPolygon`): `EID`, `IME`, `REZIM`, `PODREZIM`, `ZVRST`, `TIP`, `PREDPIS`, `PREDPISPOV`, `ZAVOD`, `OPIS`, `OBCINA`. Živi vzorec: `EID="1-00328"`, `IME="Ljubljana - Mestno jedro"`, `REZIM="dediščina"`, `PODREZIM="naselbinska dediščina"`.
  - `MK/MK_RNPD_EID/MapServer/3660` (`esriGeometryPoint`): `ESD`, `EID`, `IME`, `ZVRST`, `STATUS`, `PREDPIS`, `PREDPISHTTP`, `SPOMENIK`, `ZAVOD`, `USMERITVE`.
  - `MK/MK_ARHEO/MapServer` (`3692` izvedene arheološke raziskave, `3694` raziskave v teku, `3661` arheo izravnalni ukrepi, `3693` vloge — vse `esriGeometryPolygon`, polja `EID`, `ST_DOK`, `OE_ZVKDS`, `STATUS`, `VRSTA`, `REZULTATI`).
  - `MK/eVRD_mednarodno_varstvo/MapServer/3151` (`esriGeometryPolygon`): `EID`, `IME`, `REZIM`, `MEDNARODNO_VARSTVO_LIST`, `PREDPIS`.
- **Mapa `MKGP`:** Neposredna poizvedba `https://geohub.gov.si/ags/rest/services/MKGP?f=pjson` vrača **`{"error":{"code":499,"message":"Token Required"}}`**. Zato se v S30–S34 **ne zanašamo** na `geohub.gov.si/MKGP`; kmetijska raba (`dejanskaRaba`, GERK, boniteta) ostaja vezana na obstoječi javni vir v `apps/ui/src/lib/gurs-wfs.ts` in PostGIS `packages/mod-cadastre`.

---

## 3. Verificiran zemljevid integracijskih točk v kodi (`file:line`)

| Področje                      | Verificirana datoteka in vrstice                                                                                                                                                              | Trenutno stanje in vrzel                                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Noga in `/kontakt`**        | `apps/ui/src/components/elementary/MarcomFooter.tsx:41–174`, `apps/ui/src/app/api/crm/leads/route.ts:64–247`                                                                                  | Ni strani `/kontakt`; `POST /api/crm/leads` nima polj `subject`/`message`/`phone`/`company`, `external_ref_id` (`:110,:209`) pa brez UUID zavrne ponovno sporočilo istega e-naslova                         |
| **CRM (podpisano)**           | `packages/mod-crm/src/migrations/202611191201_crm_projection.ts:21–122`                                                                                                                       | RLS na `mod_crm.*` zahteva `set_config('app.brand_id', 'geopodatki', true)`; manjkajo inbox stolpci (`status`, `assigned_to`, `internal_notes`, `replied_at`) → dodamo `ops.contact_message`                |
| **Levi predal in povzetek**   | `apps/ui/src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx:650–861, 2070–2389`, `apps/ui/src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx:197–490`                     | `MapPortalClient` zavrže `data.regimes`, `data.bonitete`, `data.terrain`; gumb za shranjevanje obstaja le v združenem pogledu (`:1986–2055`); cena v predalu je trdo zapisana (`:2377`)                     |
| **Plačilni zid in analiza**   | `apps/ui/src/lib/analiza-export-gate.ts:26–160, 223–364`, `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/{page.tsx,dokument.pdf,skica.dxf,skica.gpkg}`                                  | `PartialHazardAdapter` je stub (`:226–240`), `eupCode: null, opnRules: []` sta trdo zapisana (`:338–339`), B2B kvota se ne odšteva (`:120–139`)                                                             |
| **Cenik in checkout**         | `packages/mod-ops/src/pricing/catalog.ts:14–184`, `apps/ui/src/lib/pricing-loader.ts:12–84`, `apps/ui/src/app/api/checkout/{route.ts,webhook/route.ts}`                                       | `Studio` je še na `189 €`, ni `bundle_deep_opn` (`39 €`) niti subscriber top-up SKU; `webhook/route.ts` obdela le `checkout.session.completed` z neobstojnim `Set` dedupe (`:12–13`)                        |
| **Samopostrežni `/racun`**    | `apps/ui/src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx:514–1057`, `apps/ui/src/app/api/account/{workspace,api-keys}/route.ts`                                                   | `/api/account/workspace` vrača trdo zapisan paket `"free"` (`0/0`) brez `koId`/`parcelNumber` na naročilih; sedeži ekipe so le React stanje; ni S3 logotipa, ni odpovedi naročnine, ni GDPR izbrisa         |
| **S3 / RustFS**               | `apps/strapi/config/plugins/upload.ts:47–91`, `packages/mod-cadastre/src/pdf/analiza-report-pdf.ts:158–164`                                                                                   | `@aws-sdk/client-s3` sploh ni v `apps/ui/package.json`; noben izvoz se ne shranjuje v `S3_EXPORTS_BUCKET`                                                                                                   |
| **Better Auth in GDPR**       | `apps/ui/src/lib/auth.ts:403–427`, `apps/control-plane/src/lib/passkey-auth.ts:5–79`, `scripts/geopodatki-pre-deploy-migrate.mjs:81–149`                                                      | `apps/ui` nima DB adapterja niti `@better-auth/passkey`; `ops.api_key` in `ops.order_ext` nimata FK na `"user"`; `ops.command_event` ima sprožilec `ops.forbid_mutation()`                                  |
| **PDF Dossier v2**            | `apps/ui/src/lib/unicode-analiza-pdf.ts:9–489`                                                                                                                                                | `pdf-lib` + `DejaVuSans`, enostranski slog brez naslovnice, brez glave/noge s številčenjem strani, brez DOF025 ortofota, brez DRSV in brez OPN določil                                                      |
| **Worker in e-pošta**         | `apps/worker/src/index.ts:37–421`, `apps/worker/src/outbox-worker.ts:60–302`, `apps/worker/src/gurs-sync-scheduler.ts:43,139`                                                                 | Ni `nodemailer` niti e-poštnega obdelovalca kljub prisotnim `SMTP_*` spremenljivkam v `.env`; dve shemski napaki v `gurs-sync-scheduler.ts`                                                                 |
| **Admin PWA, Umami, Minimax** | `apps/control-plane/src/app/{layout.tsx,page.tsx}`, `src/components/{CommandCenterClient.tsx,OpsConsolePanel.tsx}`, `src/lib/umami-client.ts`, `packages/mod-accounting-minimax/src/index.ts` | `public/` vsebuje le `.gitkeep`; ni PWA manifesta/SW; `OpsConsolePanel` ne prikazuje naročil; `umami-client.ts` vrača le `visitors30d`; `mod-accounting-minimax` ni vključen v `worker` ali `control-plane` |

---

## 4. Potrjena cenovna matrika, pravice in so-blagovna/belo-označena podoba

Vse cene so v režimu **`non_vat`** (`"Cena je končna. Nismo zavezanci za DDV."`). Pri letnem obračunu B2B paketov velja **−20 %** popust.

### 4.1 Zasebniki in enkratni nakupi (B2C / nakup posamezne parcele)

| SKU               | Naziv (`name_sl`)                              | Cena (EUR)    | Obračun   | Pogoj in vsebina                                                                                                                                                                                                                |
| ----------------- | ---------------------------------------------- | ------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary_free`    | Informativni povzetek                          | `0,00 €`      | `one_off` | Brezplačno: meje, površina, obstoječi FZ, največji vrisani pravokotnik, stavbe, ZKGJI bližina priključkov, osnovna oznaka prisotnosti režimov, 1-stranski PDF                                                                   |
| `dxf_only`        | CAD paket (DXF in GPKG)                        | `9,90 €`      | `one_off` | Vektorski DXF (D96/TM) in GeoPackage (GPKG) za eno parcelo (ali združeno skupino do 5 parcel)                                                                                                                                   |
| `pdf_report`      | Poročilo o nepremičnini                        | `14,90 €`     | `one_off` | Polno poročilo PDF Dossier v2 + spletna analiza `/analiza/[ko]/[st]` (standardne občine)                                                                                                                                        |
| `bundle_pdf_dxf`  | Celoten paket (Poročilo, DXF in GPKG)          | **`19,90 €`** | `one_off` | Privzeti priporočeni paket za standardne občine (199 občin): PDF Dossier v2 + DRSV + DXF + GPKG                                                                                                                                 |
| `bundle_deep_opn` | Celoten paket z globinskim OPN (mestne občine) | **`39,00 €`** | `one_off` | **Dinamična cena** za 12 mestnih občin z verificiranimi določili odloka (`cadastre.opn_decree_articles`): Ljubljana, Maribor, Celje, Kranj, Koper, Novo mesto, Velenje, Nova Gorica, Krško, Ptuj, Murska Sobota, Slovenj Gradec |

> **Pravilo dinamične cene `bundle_deep_opn`:** Strežnik na `/analiza/[ko]/[st]` in v `POST /api/checkout` preveri, ali parcela spada v mestno občino z aktivnim pokritjem v `cadastre.opn_eup_zones` in `cadastre.opn_decree_articles`. Če pokritje obstaja, je primarni enkratni SKU `bundle_deep_opn` (`39,00 €`); če pokritje še ni objavljeno, cena samodejno ostane `19,90 €` (`bundle_pdf_dxf`). Odjemalec nikoli ne določa cene.

### 4.2 Poslovni paketi (B2B naročnine in 6-mesečno SEPA predplačilo)

| Paket           | Mesečni SKU            | Mesečna cena                       | Letni SKU (−20 %)     | Letna cena (efektivno/mesec)             | Mesečna kvota paketov  | DXF/dan | API/mesec | Sedeži | Dokup paketa (Top-up)                   | Blagovna podoba PDF Dossier v2                                                                                                   |
| --------------- | ---------------------- | ---------------------------------- | --------------------- | ---------------------------------------- | ---------------------- | ------- | --------- | ------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Pro**         | `b2b_pro_monthly`      | **`49,00 €`**                      | `b2b_pro_annual`      | **`470,40 €/leto`** (`39,20 €/mesec`)    | `10`                   | `100`   | `1.000`   | `1`    | **`19,00 €`** (`topup_pro_single`)      | Standardna `geopodatki.si`                                                                                                       |
| **Pro+**        | `b2b_pro_plus_monthly` | **`99,00 €`**                      | `b2b_pro_plus_annual` | **`950,40 €/leto`** (`79,20 €/mesec`)    | `30`                   | `100`   | `5.000`   | `3`    | **`14,00 €`** (`topup_pro_plus_single`) | **So-blagovna (`co_brand`)**: partnerski logotip in naziv poleg `geopodatki.si`                                                  |
| **Studio**      | `b2b_studio_monthly`   | **`199,00 €`**                     | `b2b_studio_annual`   | **`1.910,40 €/leto`** (`159,20 €/mesec`) | `80`                   | `100`   | `20.000`  | `5`    | **`9,00 €`** (`topup_studio_single`)    | **Bela oznaka (`white_label`)**: popoln partnerski ovitek, logotip in poudarna barva (v nogi ostane pravna navedba javnih virov) |
| **Pro 6M SEPA** | `b2b_pro_prepaid_6m`   | **`249,00 €`** (enkratno / 6 mes.) | —                     | —                                        | `60` skupaj (10/mesec) | `100`   | `1.000`   | `1`    | **`19,00 €`** (`topup_pro_single`)      | Standardna `geopodatki.si` (Revolut Business SEPA TRR)                                                                           |

> **Pravilo za dokup paketa (Subscriber Top-up):** SKU-je `topup_pro_single` (`19,00 €`), `topup_pro_plus_single` (`14,00 €`) in `topup_studio_single` (`9,00 €`) lahko zakupi **izključno prijavljen uporabnik z aktivno ustrezno B2B naročnino** (strežniška validacija v `POST /api/checkout`). Veljajo tako za standardne parcele kot za parcele v mestnih občinah z globinskim OPN.

---

## 5. Natančne SQL DDL migracije

Obe migraciji sta zasnovani povsem idempotentno (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `ON CONFLICT DO NOTHING`) in sta združljivi z zaganjalnikom `scripts/geopodatki-pre-deploy-migrate.mjs`.

### 5.1 `packages/mod-ops/drizzle/0004_s30_s34_inbox_brand_saved_accounting.sql` (`DATABASE_URL_APP`)

```sql
-- S30–S34 additive ops & pricing schema (non_vat regime preserved)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Contact Inbox (S30) — replaces CRM-only write so mod-crm (signed kernel) stays untouched
CREATE TABLE IF NOT EXISTS ops.contact_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'splosno'
    CHECK (category IN ('splosno', 'narocilo', 'b2b_ponudba', 'podatki_opn', 'pravno_gdpr', 'tehnicno')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'resolved', 'archived')),
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  company_name text,
  subject text NOT NULL,
  message text NOT NULL,
  ko_id integer,
  parcel_number text,
  source_path text,
  user_id text,
  crm_contact_id uuid,
  ip_hash text,
  assigned_to text,
  internal_notes text,
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_contact_message_status_idx
  ON ops.contact_message (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_contact_message_email_idx
  ON ops.contact_message (lower(email), created_at DESC);

-- 2. Persistent Saved Parcels (S30/S32) — replaces/syncs localStorage gp_workspace_parcels_v1
CREATE TABLE IF NOT EXISTS ops.saved_parcel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  parcel_eid text NOT NULL,
  ko_id integer NOT NULL,
  ko_name text,
  parcel_number text NOT NULL,
  municipality text,
  area_m2 numeric(12, 2),
  label text,
  notes text,
  merged_group_id text,
  watch_alerts boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ko_id, parcel_number)
);

CREATE INDEX IF NOT EXISTS ops_saved_parcel_user_idx
  ON ops.saved_parcel (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS ops_saved_parcel_eid_idx
  ON ops.saved_parcel (parcel_eid);

-- 3. Partner Branding for Pro+ Co-Branding & Studio White-Labeling (S32/S33)
CREATE TABLE IF NOT EXISTS ops.partner_brand (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL UNIQUE,
  company_id uuid REFERENCES ops.company(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'co_brand'
    CHECK (mode IN ('co_brand', 'white_label')),
  display_name text NOT NULL,
  subtitle text,
  footer_contact text,
  accent_hex char(7) NOT NULL DEFAULT '#B4532A'
    CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  logo_s3_key text,
  logo_mime text CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg', 'image/webp')),
  logo_bytes integer CHECK (logo_bytes IS NULL OR (logo_bytes > 0 AND logo_bytes <= 524288)),
  logo_width_px integer,
  logo_height_px integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Transactional Accounting & Minimax Outbox (S34)
CREATE TABLE IF NOT EXISTS ops.accounting_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES ops.order_ext(order_id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL UNIQUE,
  invoice_number text,
  payment_method text NOT NULL CHECK (payment_method IN ('card', 'bank_transfer')),
  tax_regime text NOT NULL DEFAULT 'non_vat' CHECK (tax_regime IN ('non_vat', 'vat')),
  amount_eur numeric(10, 2) NOT NULL CHECK (amount_eur >= 0),
  sync_tier text NOT NULL DEFAULT 'tier_a_direct'
    CHECK (sync_tier IN ('tier_a_direct', 'tier_b_aggregate_posting')),
  eor_code text,
  zois_code text,
  revolut_tx_id text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'synced', 'awaiting_eor', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  minimax_external_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_accounting_outbox_poll_idx
  ON ops.accounting_outbox (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');

-- 5. Persistent Stripe Webhook Event Deduplication & Order Subscription Metadata (S32/S34)
CREATE TABLE IF NOT EXISTS ops.stripe_webhook_event (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  order_id uuid REFERENCES ops.order_ext(order_id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ops.order_ext
  ADD COLUMN IF NOT EXISTS stripe_customer_id text,
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text,
  ADD COLUMN IF NOT EXISTS stripe_invoice_id text,
  ADD COLUMN IF NOT EXISTS subscription_status text
    CHECK (subscription_status IS NULL OR subscription_status IN ('active', 'past_due', 'canceled', 'incomplete', 'trialing')),
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dunning_stage integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dunning_last_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS revolut_tx_id text,
  ADD COLUMN IF NOT EXISTS municipality_code text,
  ADD COLUMN IF NOT EXISTS deep_opn_applied boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS ops_order_ext_stripe_sub_idx
  ON ops.order_ext (stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ops_order_ext_user_state_idx
  ON ops.order_ext (user_id, payment_state, created_at DESC);

-- 6. Idempotent Per-Parcel Monthly Quota Ledger (prevents double-charging re-downloads, S31)
CREATE TABLE IF NOT EXISTS ops.b2b_usage_parcel_log (
  company_id uuid NOT NULL REFERENCES ops.company(id) ON DELETE CASCADE,
  period_ym char(7) NOT NULL,
  parcel_eid text NOT NULL,
  user_id text,
  first_unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period_ym, parcel_eid)
);

-- 7. Pricing Catalog Updates (S31 — non_vat regime, immutable price_version append-only!)
INSERT INTO pricing.product (sku, segment, name_sl, active) VALUES
  ('bundle_deep_opn', 'consumer', 'Celoten paket z globinskim OPN (mestna občina)', true),
  ('b2b_pro_annual', 'business', 'Pro (letna naročnina, -20 %)', true),
  ('b2b_pro_plus_annual', 'business', 'Pro+ (letna naročnina, -20 %)', true),
  ('b2b_studio_annual', 'business', 'Studio (letna naročnina, -20 %)', true),
  ('topup_pro_single', 'business', 'Dokup paketa — naročnik Pro', true),
  ('topup_pro_plus_single', 'business', 'Dokup paketa — naročnik Pro+', true),
  ('topup_studio_single', 'business', 'Dokup paketa — naročnik Studio', true)
ON CONFLICT (sku) DO UPDATE SET name_sl = EXCLUDED.name_sl, active = EXCLUDED.active;

-- Append new immutable price versions (only if exact current amount not yet published)
INSERT INTO pricing.price_version (sku, amount, currency, tax_regime, vat_rate, billing_period, published_by)
SELECT v.sku, v.amount, 'EUR', 'non_vat', 0, v.billing_period, 's31-migration'
FROM (VALUES
  ('bundle_deep_opn',       39.00::numeric, 'one_off'),
  ('b2b_studio_monthly',   199.00::numeric, 'monthly'),
  ('b2b_pro_annual',       470.40::numeric, 'annual'),
  ('b2b_pro_plus_annual',  950.40::numeric, 'annual'),
  ('b2b_studio_annual',   1910.40::numeric, 'annual'),
  ('topup_pro_single',      19.00::numeric, 'one_off'),
  ('topup_pro_plus_single', 14.00::numeric, 'one_off'),
  ('topup_studio_single',    9.00::numeric, 'one_off')
) AS v(sku, amount, billing_period)
WHERE NOT EXISTS (
  SELECT 1 FROM pricing.price_version pv
  WHERE pv.sku = v.sku AND pv.amount = v.amount AND pv.billing_period = v.billing_period
);
```

### 5.2 `packages/mod-cadastre/drizzle/0003_drsv_hazards_and_opn_decree.sql` (`DATABASE_URL_GEO`)

> **Opomba k oštevilčenju:** Datoteka `packages/mod-cadastre/drizzle/0002_parcel_lookup_idx_and_cache.sql` že obstaja v repozitoriju, zato ta migracija dobi zaporedno številko `0003`.

```sql
-- S31 geospatial cache for verified geohub.gov.si DRSV/MK layers & municipal Deep OPN (EPSG:3794)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Parcel-scoped DRSV / ZON / MK Spatial Hazard & Regime Cache
CREATE TABLE IF NOT EXISTS cadastre.drsv_hazards_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_eid text NOT NULL,
  service_layer_key text NOT NULL,
  -- Verified keys:
  -- drsv_flood_frequent_4016, drsv_flood_rare_4017, drsv_flood_catastrophic_4018,
  -- drsv_flood_frp_4019, drsv_flood_area_4199,
  -- drsv_avalanche_4400, drsv_erosion_4401, drsv_landslide_nuv1_4402, drsv_landslide_geozs_4403,
  -- drsv_vvo_state_5361, drsv_vvo_muni_5362, drsv_agglomeration_5426,
  -- drsv_water_running_4301, drsv_water_standing_4302, drsv_water_sea_4303,
  -- drsv_zon_local_5660, drsv_zon_state_5661, drsv_zon_zone_5662,
  -- drsv_epo_5665, drsv_natura2000_5667, drsv_natural_value_5673,
  -- mk_evrd_3319, mk_arheo_3692
  hazard_domain text NOT NULL
    CHECK (hazard_domain IN ('flood', 'erosion', 'landslide', 'avalanche', 'water_protection', 'water_land', 'nature', 'heritage', 'agglomeration')),
  severity_rank smallint NOT NULL DEFAULT 0 CHECK (severity_rank BETWEEN 0 AND 4),
  -- 0=ni preseka/informativno, 1=nizka, 2=srednja, 3=visoka, 4=kritična/prepoved
  source_object_id text,
  label_sl text NOT NULL,
  intersect_area_m2 numeric(12, 2),
  intersect_share_pct numeric(5, 2),
  nearest_distance_m numeric(8, 2),
  attributes_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(Geometry, 3794),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);

CREATE INDEX IF NOT EXISTS drsv_hazards_cache_parcel_idx
  ON cadastre.drsv_hazards_cache (parcel_eid, service_layer_key);
CREATE INDEX IF NOT EXISTS drsv_hazards_cache_expires_idx
  ON cadastre.drsv_hazards_cache (expires_at);
CREATE INDEX IF NOT EXISTS drsv_hazards_cache_geom_gix
  ON cadastre.drsv_hazards_cache USING GIST (geom);

-- 2. Municipal OPN Enote urejanja prostora (EUP) Polygons (12 mestne občine + širitev)
CREATE TABLE IF NOT EXISTS cadastre.opn_eup_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  municipality_code text NOT NULL,      -- GURS OB_MID (npr. '061' Ljubljana, '070' Maribor)
  municipality_name text NOT NULL,
  is_city_municipality boolean NOT NULL DEFAULT false,
  eup_code text NOT NULL,               -- npr. 'DR-214', 'CE-12'
  eup_name text,
  nrp_code text NOT NULL,               -- npr. 'SSse', 'CU', 'IG'
  nrp_detail text,
  pip_reference text,                   -- sklic na PIP / OPPN
  opn_act_ref text NOT NULL,            -- npr. 'Odlok o OPN MOL'
  uradni_list_ref text,                 -- npr. 'Ur. l. RS, št. 78/10 in nasl.'
  source_url text,
  effective_from date,
  geom geometry(MultiPolygon, 3794) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipality_code, eup_code, nrp_code)
);

CREATE INDEX IF NOT EXISTS opn_eup_zones_geom_gix
  ON cadastre.opn_eup_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS opn_eup_zones_muni_eup_idx
  ON cadastre.opn_eup_zones (municipality_code, eup_code);

-- 3. Structured Municipal OPN Decree Articles (Deep OPN — verbatim citati in parametri)
CREATE TABLE IF NOT EXISTS cadastre.opn_decree_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  municipality_code text NOT NULL,
  eup_code text,                        -- NULL = splošni člen za celotno občino / NRP
  nrp_code text,                        -- npr. 'SS', 'SSse', 'CU'
  article_no text NOT NULL,             -- npr. '61. člen'
  paragraph_no text,                    -- npr. '(2)'
  topic text NOT NULL
    CHECK (topic IN ('namembnost', 'fz_fi', 'visina_etaznost', 'odmiki', 'oblikovanje', 'zelene_povrsine', 'parkiranje', 'komunalna_oprema', 'varstvo', 'splosno')),
  title_sl text NOT NULL,
  verbatim_text text NOT NULL,
  parameters_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- npr. {"max_fz": 0.40, "max_fi": 1.2, "min_zbp": 0.25, "max_floors": "P+2+M", "min_setback_m": 4.0}
  citation_locator text NOT NULL,       -- npr. 'Odlok o OPN MOL, 61. člen (2)'
  uradni_list_ref text NOT NULL,
  source_url text,
  confidence text NOT NULL DEFAULT 'verbatim'
    CHECK (confidence IN ('verbatim', 'derived', 'curated', 'unverified')),
  valid_from date,
  valid_to date,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (municipality_code, COALESCE(eup_code, '*'), COALESCE(nrp_code, '*'), article_no, COALESCE(paragraph_no, '*'))
);

CREATE INDEX IF NOT EXISTS opn_decree_articles_lookup_idx
  ON cadastre.opn_decree_articles (municipality_code, eup_code, nrp_code);
CREATE INDEX IF NOT EXISTS opn_decree_articles_text_trgm_idx
  ON cadastre.opn_decree_articles USING GIN (verbatim_text gin_trgm_ops);
```

---

## 6. Izvedbeni načrt po sprintih (S30–S34)

### Sprint S30 — `/kontakt`, Admin Contact Inbox, enotna meja brezplačno/plačljivo in trajno shranjene parcele

#### Cilj

Vzpostaviti formalen kontaktni kanal `/kontakt` z administratorskim nabiralnikom na `admin.geopodatki.si`, odpraviti izgubo že pridobljenih prostorskih podatkov (`regimes`, `bonitete`, `terrain`) v levem predalu in na `/povzetek`, dodati shranjevanje posamezne parcele v bazo (`ops.saved_parcel`) ter zapreti 2 manjši napaki na nadzorni plošči.

#### Spremembe po datotekah

| Akcija     | Datoteka                                                                                         | Natančna sprememba                                                                                                                                                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create** | `packages/mod-ops/drizzle/0004_s30_s34_inbox_brand_saved_accounting.sql`                         | Uveljavi celotno aditivno migracijo iz poglavja 5.1 (vsi deli so vzvratno združljivi)                                                                                                                                                                                                                                                               |
| **Modify** | `packages/mod-ops/src/db/schema.ts`                                                              | Dodaj Drizzle definicije za `contactMessage`, `savedParcel`, `partnerBrand`, `accountingOutbox`, `stripeWebhookEvent`, `b2bUsageParcelLog`, `promoCode`, `apiKey`                                                                                                                                                                                   |
| **Create** | `apps/ui/src/app/[locale]/(marcom)/kontakt/page.tsx` in `_components/KontaktFormClient.tsx`      | Javna kontaktna stran v formalnem vikanju (kategorije, zadeva, sporočilo, opcijska parcela k.o./št., telefon, podjetje, soglasje GDPR, honeypot `website`)                                                                                                                                                                                          |
| **Create** | `apps/ui/src/app/api/contact/route.ts`                                                           | `POST`: `CF-Connecting-IP` limit (`8 req / 10 min`), Zod validacija, zapis v `ops.contact_message` + neobvezna projekcija v `mod_crm.contacts` + `mod_crm.activities` z unikatnim `external_ref_id = "contact:${messageId}"` (brez spreminjanja `packages/mod-crm`)                                                                                 |
| **Modify** | `apps/ui/src/components/elementary/MarcomFooter.tsx:70–78, 100–117`                              | Dodaj vidno povezavo `/kontakt` ("Kontakt in podpora") v stolpec 1 in/ali stolpec 3 (ohrani `podpora@geopodatki.si`)                                                                                                                                                                                                                                |
| **Create** | `apps/ui/src/app/api/account/saved-parcels/route.ts`                                             | `GET`, `POST`, `DELETE` nad `ops.saved_parcel` (zahteva `getSessionSSR`, `401` brez seje; vključno s paketnim uvozom `POST { items: [...] }` za sinhronizacijo iz `gp_workspace_parcels_v1`)                                                                                                                                                        |
| **Modify** | `apps/ui/src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx:650–861, 2070–2389` | Shrani `data.regimes`, `data.bonitete`, `data.terrain` v stanje; dodaj povzetek prisotnosti režimov (brezplačna značka: npr. `"Zaznani varstveni režimi"` brez globinskih citatov); dodaj gumb `"Shrani parcelo"` v glavo posamezne parcele (`:2091–2119`); zamenjaj trdo zapisano ceno (`:2377`) z dinamičnim propom iz `loadActivePricingSegment` |
| **Modify** | `apps/ui/src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx:433–490`                          | Prikaži brezplačno informativno značko zaznanih režimov (`result.regimes` — prisotnost Da/Ne brez zakonskih citatov in brez deležev m²), s čistim prehodom na plačljivo `/analiza/[ko]/[st]`                                                                                                                                                        |
| **Create** | `apps/control-plane/src/app/api/ops/contacts/route.ts`                                           | `GET` (seznam z filtri `status`, `category`, iskanjem) in `PATCH` (sprememba `status`, `assigned_to`, `internal_notes`, `replied_at`) z `authorizeControlPlaneOperator` + `verifySameOrigin`                                                                                                                                                        |
| **Modify** | `apps/control-plane/src/components/OpsConsolePanel.tsx:5–100`                                    | Dodaj zavihek `"Sporočila"` (`contacts`) z značko števila novih sporočil (`status = 'new'`), filtrom, ureditvijo statusa/opomb in hitrim odgovorom                                                                                                                                                                                                  |
| **Modify** | `apps/control-plane/src/components/CommandCenterClient.tsx:117`                                  | Zamenjaj trdo zapisano `bg-[#0B0C0E]` s semantičnimi tokeni `bg-[var(--gp-surface)] text-[var(--gp-text)] border-[var(--gp-border)]`                                                                                                                                                                                                                |
| **Modify** | `apps/control-plane/src/app/api/v1/trial-manifest/route.ts:6–14`                                 | Dodaj `verifySameOrigin(req)` pred `authorizeControlPlaneOperator`                                                                                                                                                                                                                                                                                  |

#### Merila sprejemljivosti in testi (S30)

- `POST /api/contact` vrne `201` z ID sporočila, zapiše vrstico v `ops.contact_message`, ponovljena oddaja z istim e-naslovom ustvari novo vrstico (brez tihega `ON CONFLICT DO NOTHING`), honeypot vrne `200` brez vpisa v bazo.
- `GET/PATCH /api/ops/contacts` vrne `401` brez prijave operaterja in `403` pri napačnem `Origin`.
- `GET/POST/DELETE /api/account/saved-parcels` vrne `401` neprijavljenemu in sinhronizira `gp_workspace_parcels_v1` po prijavi.
- Vitest: `apps/ui/src/app/api/contact/__tests__/contact-route.test.ts`, `apps/control-plane/src/app/api/ops/contacts/__tests__/contacts-route.test.ts`.
- Playwright: oddaja obrazca `/kontakt`, prikaz sporočila v Admin Contact Inbox, shranjevanje posamezne parcele v levem predalu.

---

### Sprint S31 — Živi DRSV/MK prostorski motor, globinski OPN (12 mestnih občin), dinamični cenik in atomična B2B kvota

#### Cilj

Zamenjati stub adapterje nevarnosti z živim predpomnjenim klientom za verificirane sloje `geohub.gov.si` (`EPSG:3794`), uvesti podatkovni model za globinski OPN 12 mestnih občin (`cadastre.opn_eup_zones`, `cadastre.opn_decree_articles`), uveljaviti potrjeno cenovno matriko (vključno z dinamično ceno `39,00 €` za mestne občine, `199 €` Studio in top-upi `19/14/9 €`) ter atomično odštevanje B2B kvote.

#### Spremembe po datotekah

| Akcija     | Datoteka                                                                                                                                        | Natančna sprememba                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Create** | `packages/mod-cadastre/drizzle/0003_drsv_hazards_and_opn_decree.sql`                                                                            | Uveljavi DDL iz poglavja 5.2 (`drsv_hazards_cache`, `opn_eup_zones`, `opn_decree_articles`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Modify** | `apps/worker/src/gurs-sync-scheduler.ts:43,139` in `apps/worker/src/index.ts:244`                                                               | Popravi stolpce `cadastre_meta.parcel_change_log (eid, ko_id, parcel_number, change_type, diff_summary)` in klic `SELECT cadastre_meta.activate_snapshot($1)`                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Create** | `packages/mod-cadastre/src/adapters/geohub-drsv-client.ts`                                                                                      | ArcGIS REST klient v `EPSG:3794` (`AbortSignal.timeout(2500)` na sloj, vzporednost max 6, varovalka ob izpadu): poplave (`4016`, `4017`, `4018`, `4019`, `4199`), ogroženost (`4400`, `4401`, `4402`, `4403` + 250 m buffer), VVO in aglomeracije (`5361`, `5362`, `5426`), vodna zemljišča (`4301`–`4303` + 15 m/40 m ZV-1 buffer), ZON/Natura (`5660`, `5661`, `5662`, `5665`, `5667`, `5673`), MK kulturna dediščina (`3319`, `3692`). Normalizira `OC_ZAN` (Double/String), izračuna presek `m²` in `%` ter shrani v `cadastre.drsv_hazards_cache` (TTL 7 dni) |
| **Create** | `packages/mod-cadastre/src/opn/deep-opn-resolver.ts`                                                                                            | Prostorski presek geometrije parcele z `cadastre.opn_eup_zones` (`ST_Intersects`), pridobitev povezanih členov iz `cadastre.opn_decree_articles` + `cadastre_meta.opn_rule` ter zastavica `hasDeepOpnCoverage: boolean` za 12 mestnih občin                                                                                                                                                                                                                                                                                                                        |
| **Modify** | `apps/ui/src/lib/analiza-export-gate.ts:98–144, 223–364`                                                                                        | Zamenjaj `PartialHazardAdapter` z `resolveDrsvAndMkHazards(geoSql, summary)`; poveži `eupCode` in `opnRules` iz `deep-opn-resolver.ts` (odpravi `eupCode: null, opnRules: []` na `:338–339`); dodaj atomično funkcijo `recordB2bParcelUnlock(appSql, { companyId, userId, parcelEid, monthlyLimit })`, ki uporabi `ops.b2b_usage_parcel_log` + `consumeMonthlyReportQuota` (ponovni prenosi iste parcele v istem mesecu ne porabijo dodatne kvote)                                                                                                                 |
| **Modify** | `packages/mod-ops/src/pricing/catalog.ts:14–184` in `packages/mod-ops/src/quotas/b2b-quotas.ts:15–34`                                           | Posodobi `b2b_studio_monthly` na `199 €` (`annualMonthlyEur: 159.2` / `1910.40 €/leto`), dodaj `bundle_deep_opn` (`39,00 €`), letne SKU (`-20 %`), top-up SKU (`19 / 14 / 9 €`), ter dodaj `coBrand: true` na `pro_plus` in `whiteLabel: true` na `studio`                                                                                                                                                                                                                                                                                                         |
| **Modify** | `apps/ui/src/lib/pricing-loader.ts:65–78`                                                                                                       | Obrni prednost: `r.amount_eur ?? base?.amountEur`, da so verzije iz `pricing.price_version` avtoritativne                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Modify** | `apps/ui/src/app/api/checkout/route.ts:17–55, 103–225`                                                                                          | Dodaj podporo za `bundle_deep_opn` (strežniško preverjanje mestne občine), letne B2B SKU in top-up SKU (`topup_pro_single`, `topup_pro_plus_single`, `topup_studio_single` strogo zahtevajo aktivno naročnino ustreznega razreda)                                                                                                                                                                                                                                                                                                                                  |
| **Modify** | `apps/ui/src/components/cenik/CenikTabbedView.tsx` in `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/_components/AnalizaUnlockClient.tsx` | Prikaži dinamično ceno `39,00 €` za parcele v mestnih občinah z globinskim OPN (`19,90 €` za ostale), posodobi B2B tabelo (`49 / 99 / 199 €`, −20 % letno, top-up cene `19 / 14 / 9 €`, oznaki _so-blagovna podoba_ na Pro+ in _bela oznaka_ na Studio)                                                                                                                                                                                                                                                                                                            |
| **Modify** | `apps/control-plane/src/app/api/ops/opn-rules/route.ts` in `OpsConsolePanel.tsx:315–486`                                                        | Razširi urejevalnik OPN pravil za upravljanje `cadastre.opn_decree_articles` in resnične statistike pokritosti po mestnih občinah (odpravi trdo zapisano porazdelitev `{ A: 24, B: 38, C: 26, D: 12 }`)                                                                                                                                                                                                                                                                                                                                                            |

#### Merila sprejemljivosti in testi (S31)

- Poizvedba za parcelo na območju Ljubljanskega barja (npr. k.o. 1735 / 1722) vrne realne zadetke iz `4016`/`4017`/`4018`/`5361`/`5667`/`3319`, jih predpomni v `cadastre.drsv_hazards_cache` in pri drugem klicu streže iz baze v `< 30 ms`.
- Izpad `geohub.gov.si` (timeout > 2500 ms) nikoli ne povzroči napake `500` na `/analiza/[ko]/[st]`; vrne status `"vir_nedosegljiv"` z opozorilom v poročilu.
- `POST /api/checkout` za `topup_studio_single` (`9,00 €`) zavrne z `403`, če uporabnik nima aktivne `b2b_studio_*` naročnine.
- Ponovni prenos `dokument.pdf` in `skica.dxf` za isto parcelo v istem mesecu zmanjša `ops.b2b_usage_monthly.reports_used` natanko **enkrat**.
- Vitest: `packages/mod-cadastre/src/adapters/__tests__/geohub-drsv-client.test.ts` (mockirani `pjson` odgovori vključno s string `OC_ZAN` iz `4018`), `apps/ui/src/lib/__tests__/s31-dynamic-pricing-quota.test.ts`.

---

### Sprint S32 — Samopostrežni `/racun` (S3/RustFS logotip, Stripe Portal in odpoved, GDPR izbris, Passkey pariteta)

#### Cilj

Dokončati samopostrežni uporabniški portal `/racun`, uvesti dejanski S3/RustFS pomnilnik za partnerske logotipe in izvoze, vzpostaviti polni življenjski cikel Stripe naročnin (vključno z obstojno idempotenco webhookov in odpovedjo naročnine), zagotoviti skladen GDPR izbris računa ter popraviti Better Auth Passkey prijavo na `apps/ui`.

#### Spremembe po datotekah

| Akcija     | Datoteka                                                                       | Natančna sprememba                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Modify** | `apps/ui/package.json`                                                         | Dodaj `@aws-sdk/client-s3` in `@better-auth/passkey`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Create** | `apps/ui/src/lib/s3-storage.ts`                                                | Pomožnik za RustFS/S3 (`S3Client` s `forcePathStyle: true`, env `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_EXPORTS_BUCKET ?? S3_BUCKET ?? "geopodatki-exports"`): `putObjectBuffer`, `getObjectBuffer`, `deleteObjectKey`, validacija čarobnih bajtov PNG/JPEG/WebP (SVG strogo zavrnjen zaradi XSS)                                                                                                                                                                                                                                               |
| **Create** | `apps/ui/src/app/api/account/brand/route.ts`                                   | `GET`, `POST` (multipart/form-data, limit `512 KB`, shranjevanje `brands/{userId}/logo.{ext}` v RustFS + upsert `ops.partner_brand`), `DELETE` (brisanje S3 objekta + zapisa). Strog tier gate: `Pro+` → samo `co_brand`; `Studio` → `co_brand` ali `white_label`; ostali → `403`                                                                                                                                                                                                                                                                                                   |
| **Create** | `apps/ui/src/app/api/account/billing-portal/route.ts`                          | `POST`: ustvari Stripe Billing Portal sejo (`/v1/billing_portal/sessions`) za `stripe_customer_id` prijavljenega uporabnika                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Create** | `apps/ui/src/app/api/account/subscription/cancel/route.ts`                     | `POST`: nastavi `cancel_at_period_end=true` na Stripe naročnini (`/v1/subscriptions/{id}`) in posodobi `ops.order_ext.cancel_at_period_end = true` (takojšnja možnost preklica pred potekom obdobja)                                                                                                                                                                                                                                                                                                                                                                                |
| **Create** | `apps/ui/src/app/api/account/delete/route.ts`                                  | `POST` (zahteva potrditev `confirmText: "IZBRIŠI MOJ RAČUN"` in veljavno sejo): v transakciji (1) prekliče aktivno Stripe naročnino, (2) prekliče vse `ops.api_key` (`revoked_at = now()`), (3) izbriše `ops.saved_parcel`, `ops.partner_brand` in S3 logotip, (4) psevdonimizira osebne podatke v `ops.order_ext` (`user_id = NULL`, `acquisition` odstrani `buyerEmail`/`phone`, ohrani davčne zneske za 10-letno hrambo po ZDDV-1/SRS), (5) izbriše vrstico v `"user"` (kaskadno izbriše `"session"`, `"account"`, `"passkey"`), ne dotika se nespremenljive `ops.command_event` |
| **Modify** | `apps/ui/src/app/api/account/workspace/route.ts:11–93`                         | Priključi `pricing.price_version`, `ops.b2b_usage_monthly`, `ops.partner_brand`, `ops.saved_parcel`, ter za naročila z `parcel_eid` razreši `koId` in `parcelNumber` (da delujejo gumbi PDF/DXF/GPKG v `RacunClient.tsx:822–843`); vrni realni aktivni paket, porabo in status naročnine                                                                                                                                                                                                                                                                                            |
| **Modify** | `apps/ui/src/app/api/checkout/route.ts:261–354` in `webhook/route.ts:12–134`   | V checkoutu shrani `stripe_customer_id` in `stripe_subscription_id`; v webhooku zamenjaj neobstojni `processedEventIds` `Set` z `INSERT INTO ops.stripe_webhook_event ... ON CONFLICT DO NOTHING`; obdelaj `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`                                                                                                                                                                                                              |
| **Modify** | `apps/ui/src/lib/auth.ts:403–427` in `apps/ui/src/lib/auth-client.ts`          | Poveži `DATABASE_URL_APP` PG bazen in `@better-auth/passkey` vtičnik (usklajeno z `apps/control-plane/src/lib/passkey-auth.ts:12–35`), da Passkey prijava in dodajanje ključa na `/racun` dejansko delujeta                                                                                                                                                                                                                                                                                                                                                                         |
| **Modify** | `apps/ui/src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx:514–1057` | Poveži resnični paket/kvoto iz `/api/account/workspace`, dodaj kartico _"Blagovna podoba poročil (Pro+ / Studio)"_ (nalaganje logotipa, barva, predogled), gumba _"Upravljaj naročnino (Stripe)"_ in _"Prekliči naročnino ob koncu obdobja"_, odsek _"Izbris računa (GDPR)"_ s potrditvenim modalom; začasno skrij lokalno neobstojno polje sedežev ekipe, dokler ni vezano na bazo                                                                                                                                                                                                 |
| **Modify** | `apps/ui/src/app/api/account/api-keys/route.ts:118–192`                        | Omejitev ustvarjanja API ključev na aktivne B2B naročnike (max 10 aktivnih ključev na uporabnika)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

#### Merila sprejemljivosti in testi (S32)

- Nalaganje SVG ali datoteke > 512 KB na `POST /api/account/brand` vrne `400`; nalaganje PNG uporabniku na `free` ali `pro` vrne `403`; uporabnik na `pro_plus` shrani `co_brand`, uporabnik na `studio` pa `white_label` v RustFS in `ops.partner_brand`.
- `POST /api/checkout/webhook` z istim `event.id` (tudi po ponovnem zagonu strežnika) vrne `200 { deduplicated: true }` in ne podvoji knjižbe.
- Po klicu `POST /api/account/delete` obstoječi `X-API-Key` takoj vrne `401`, seja se prekliče, logotip v RustFS je izbrisan, vrstica v `ops.order_ext` pa ohrani `amount`/`price_version_id` brez `buyerEmail` in brez `user_id`.
- Vitest: `apps/ui/src/app/api/account/__tests__/s32-brand-gdpr-stripe.test.ts`.

---

### Sprint S33 — PDF Dossier v2 (ovitek, ortofoto DOF025 + vektorska skica, DRSV, globinski OPN) in transakcijska e-pošta

#### Cilj

Preoblikovati poročilo `dokument.pdf` v celovit strokovni **PDF Dossier v2** s podporo za so-blagovno (`Pro+`) in belo-označeno (`Studio`) naslovnico, visoko-ločljivostnim ortofotom (`DOF025`) z vektorsko nadgradnjo, poglavjema DRSV in globinskega OPN ter predpomnjenjem v RustFS; hkrati vzpostaviti zanesljiv transakcijski e-poštni pogon preko obstoječih spremenljivk `SMTP_*` v `apps/worker`.

#### Spremembe po datotekah

| Akcija     | Datoteka                                                                          | Natančna sprememba                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Modify** | `apps/ui/src/lib/unicode-analiza-pdf.ts:1–489`                                    | Razširi podpis na `buildUnicodeAnalizaPdf(summary, elaborate, options?: { brand?: PartnerBrandPdfConfig; dofPngBytes?: Uint8Array; drsvHazards?: DrsvHazardItem[]; opnDecreeArticles?: OpnDecreeArticle[] })`: **(1) Naslovnica** (standardna `geopodatki.si`, `co_brand` z logotipom partnerja + `geopodatki.si`, ali `white_label` s popolnim partnerskim logotipom/barvo in samo pravnim navedkom javnih virov v nogi), **(2) Tekoča glava in noga** (`Stran X od Y`, datum `31. 12. 2026`, `EID`), **(3) Velika karta parcele** (`doc.embedPng` DOF025 izrez v `EPSG:3794` + vektorske meje parcele, sosednjih parcel, stavb, največjega vrisanega pravokotnika, severnice, metričnega merila in legende), **(4) Poglavje Naravne nevarnosti in varstveni režimi (DRSV / ARSO / MK)** s tabelo stopenj, presek `m²` in `%`, razdaljo GeoZS plazov v `m`, **(5) Poglavje Prostorski akt (OPN — EUP in določila odloka)** s parametri FZ/FI/etažnost/odmiki ter dobesednimi citati členov in `uradni_list_ref` |
| **Create** | `apps/ui/src/lib/dof-parcel-snapshot.ts`                                          | Strežniški izrez PNG ortofota `DOF025` za ovojnico parcele (`EPSG:3794` z 25 % robom, največ `1024×768 px`, timeout `2500 ms`, graceful fallback na čisti vektorski prikaz brez ortofota ob izpadu GURS WMS/WMTS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Modify** | `apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts:46–85` | Naloži `ops.partner_brand` za prijavljenega B2B naročnika (ali lastnika naročila), pridobi `dofPngBytes` + `drsvHazards` + `opnDecreeArticles`, izračuna sestavljen `cacheKey = sha256(contentHash + brandHash + "v2")`, preveri/zapiše predpomnilnik v RustFS (`pdf/v2/{cacheKey}.pdf`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Modify** | `apps/worker/package.json`                                                        | Dodaj `nodemailer` in `@types/nodemailer`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Create** | `packages/mod-ops/src/email/smtp-mailer.ts` in `templates.ts`                     | Enoten pošiljatelj preko `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_NOTIFY_TO` (brez zunanjih plačljivih SaaS odvisnosti). Predloge v formalnem vikanju (brez `&`, brez emotikonov, brez `"elaborat"`/`"izvod"`): (1) potrditev naročila s povezavami PDF/DXF/GPKG, (2) UPN SEPA navodila (referenca `SI00`, 15-dnevni rok), (3) potrditev plačila + PDF račun brez DDV, (4) opomniki za neuspešno plačilo naročnine (dan 0 / 3 / 7), (5) potrditev kontaktnega sporočila in obvestilo na `SMTP_NOTIFY_TO`, (6) potrditev GDPR izbrisa računa                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Modify** | `apps/worker/src/index.ts:43–95`                                                  | Registriraj vrsto `email.send` z eksponentnim ponavljanjem (max 5 poskusov, DLQ ob trajni napaki) in priključi klic iz `POST /api/contact`, `POST /api/checkout`, `POST /api/checkout/webhook` in `POST /api/account/delete` preko `core.jobs` (`enqueueJob`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

#### Merila sprejemljivosti in testi (S33)

- PDF Dossier v2 se pravilno odpre s šumniki (`č, š, ž, Č, Š, Ž`), vsebuje naslovnico, številčenje strani `Stran X od Y`, ortofoto z vektorskim prekritjem (ali čisto vektorsko skico ob nedostopnem DOF025), tabelo DRSV nevarnosti ter tabelo OPN členov; v celotnem besedilu PDF ni nobene pojavitve `"elaborat"`, `"izvod"` ali `"&"`.
- V načinu `white_label` (`Studio`) se na naslovnici in v glavi ne pojavi logotip `geopodatki.si`, v načinu `co_brand` (`Pro+`) pa sta prisotna oba.
- Pri nepovezanem `SMTP_HOST` (v lokalnem/testnem okolju) e-poštna vrsta zabeleži strukturiran JSON dnevnik brez zrušitve glavnega HTTP zahtevka (`checkout` / `contact`).
- Vitest: `apps/ui/src/lib/__tests__/s33-unicode-pdf-v2.test.ts` (preveri veljavno glavo `%PDF-`, število strani ≥ 2, prisotnost blagovnega načina), `packages/mod-ops/src/email/__tests__/templates.test.ts` (guard proti `&`, emotikonom, `"elaborat"`, `"izvod"`).

---

### Sprint S34 — Admin PWA, Revolut SEPA usklajevanje, Dunning, Umami analitika in Minimax računovodski outbox

#### Cilj

Dokončati operativno avtonomijo `admin.geopodatki.si` kot namestljive PWA aplikacije, avtomatizirati potrjevanje Revolut Business SEPA nakazil in izterjavo (dunning) neuspešnih Stripe naročnin, dodati pregledno Umami analitiko v nadzorno ploščo ter povezati obstoječi paket `@itservant/mod-accounting-minimax` preko transakcijskega `ops.accounting_outbox`.

#### Spremembe po datotekah

| Akcija     | Datoteka                                                                                                                                                        | Natančna sprememba                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create** | `apps/control-plane/src/app/manifest.ts`, `apps/control-plane/public/sw.js`, `apps/control-plane/public/icons/{icon-192.png,icon-512.png,apple-touch-icon.png}` | Web App Manifest (`name: "geopodatki Nadzorna plošča"`, `short_name: "geopodatki Admin"`, `display: "standalone"`, `theme_color: "#B4532A"`, `background_color: "#F7F5F0"`). Service Worker `sw.js` **strogo nikoli** ne predpomni `/api/*`, `/login` ali avtenticiranega HTML (ohrani `Cache-Control: private, no-store`); predpomni izključno statične ikone in offline obvestilno stran                                                                                                                                                                                 |
| **Modify** | `apps/control-plane/src/app/layout.tsx:28–52` in `apps/control-plane/src/components/AdminHeader.tsx`                                                            | Dodaj `viewport` (`themeColor`), `appleWebApp`, ikone ter uvozi in priključi že obstoječi podpisani komponenti `PwaRegister` in `PwaInstallAction` iz `@itservant/mod-admin-ui` (brez spreminjanja podpisanega paketa!)                                                                                                                                                                                                                                                                                                                                                    |
| **Modify** | `apps/control-plane/src/components/OpsConsolePanel.tsx:268–281`                                                                                                 | V zavihku `orders` izriši polno tabelo `ordersData.orders` (ID, kupec, SKU, znesek, način plačila, stanje, referenca `SI00`, status Minimax) z enokliknim gumbom **"Potrdi SEPA plačilo"** (`POST /api/ops/orders` z `{ orderId }` in potrditvijo)                                                                                                                                                                                                                                                                                                                         |
| **Create** | `apps/worker/src/revolut-sepa-reconciler.ts`                                                                                                                    | Periodično opravilo `revolut.reconcile_sepa` (vsakih 15 min, aktivno samo kadar je nastavljen `REVOLUT_API_TOKEN` in `REVOLUT_ACCOUNT_ID`): prebere prihajajoče SEPA transakcije z Revolut Business API, poišče referenco `SI00 <orderId8>` med `ops.order_ext WHERE payment_method = 'bank_transfer' AND payment_state = 'awaiting_bank_transfer'`, preveri ujemanje zneska do centa, označi naročilo kot `'paid'`, zapiše `revolut_tx_id`, sproži `email.send` in vstavi vrstico v `ops.accounting_outbox`                                                               |
| **Create** | `apps/worker/src/billing-dunning.ts`                                                                                                                            | Periodično opravilo `billing.dunning_tick` (vsako uro): za `ops.order_ext WHERE subscription_status = 'past_due'` pošilja stopenjske opomnike (stopnja 1: dan 0, stopnja 2: dan 3, stopnja 3: dan 7) z direktno povezavo do Stripe Billing Portala; na dan 10 označi naročnino kot suspendirano, ob `invoice.paid` ponastavi `dunning_stage = 0`                                                                                                                                                                                                                           |
| **Create** | `apps/control-plane/src/app/api/ops/analytics/route.ts`                                                                                                         | `GET ?range=7d                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 30d`: razširi `src/lib/umami-client.ts` z agregiranimi metrikami (`visitors`, `pageviews`, `bounceRate`, top strani `/zemljevid`, `/povzetek/_`, `/analiza/_`, `/cenik/\*`, viri prometa) ter vrne podatke za nov zavihek **"Analitika (Umami)"** v `OpsConsolePanel.tsx` |
| **Modify** | `apps/worker/package.json`, `apps/control-plane/package.json`, `apps/control-plane/next.config.mjs`                                                             | Dodaj workspace odvisnost `@itservant/mod-accounting-minimax`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Create** | `apps/worker/src/minimax-outbox-worker.ts`                                                                                                                      | Poveže `ops.accounting_outbox` z obstoječim `@itservant/mod-accounting-minimax` (`allocateNextInvoiceNumber`, `NonVatInvoiceRenderer`, `NON_VAT_INVOICE_CLAUSE`, `assertZdavprEorGate`, `evaluateMinimaxTier`, `buildMinimaxOrderCallPlan`, `MinimaxClient`, `runNightlySequenceReconciliation`). Za kartična plačila uveljavi **ZDavPR EOR** (`assertZdavprEorGate`: če manjka `eor_code`, postavi `status = 'awaiting_eor'` in ne zaključi računa); za SEPA nakazila EOR ni zahtevan. Ob `MINIMAX_SANDBOX_MODE=true` deluje v načinu `sandbox_noop` brez zunanjih klicev |
| **Create** | `apps/control-plane/src/app/api/ops/accounting/route.ts`                                                                                                        | `GET` (pregled `ops.accounting_outbox`, števci po statusih, zadnja nočna rekonciliacija zaporedja računov) in `POST` (ročni ponovni poskus `retry` ali vnos `eor_code` z `verifySameOrigin` + `authorizeControlPlaneOperator`); nov zavihek **"Računovodstvo (Minimax)"** v `OpsConsolePanel.tsx`                                                                                                                                                                                                                                                                          |

#### Merila sprejemljivosti in testi (S34)

- Lighthouse PWA revizija na `admin.geopodatki.si` potrjuje veljaven manifest, ikone in registracijo `sw.js`; zahtevek `GET /api/ops/orders` v DevTools nikoli ni serviran iz Service Worker predpomnilnika.
- Revolut SEPA usklajevanje ujame natančen znesek in referenco `SI00` ter zavrne delna/napačna plačila z opozorilnim dnevnikom (nikoli ne označi plačano pri odstopanju zneska).
- Minimax outbox ob kartičnem plačilu brez `eor_code` ostane v stanju `awaiting_eor` (ZDavPR varovalo), pri SEPA plačilu pa izda račun s klavzulo `NON_VAT_INVOICE_CLAUSE` (`"DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1."`).
- Dunning pošlje natanko 3 opomnike (dan 0, 3, 7) brez podvajanja ob ponovnem zagonu workerja.
- Vitest: `apps/worker/src/__tests__/s34-revolut-dunning-minimax.test.ts`, `apps/control-plane/src/app/api/ops/accounting/__tests__/accounting-route.test.ts`.

---

## 7. Matrika okoljskih spremenljivk (`CONSTANT_CASE`)

Nobena skrivna vrednost ni zapisana v repozitoriju; vsaka nova spremenljivka mora biti navedena v telesu commita v `CONSTANT_CASE`.

| Spremenljivka                                                                                                                  | Storitev                  | Stanje                                                             | Namen                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL_APP`, `DATABASE_URL_GEO`, `DATABASE_URL_CONTROL_PLANE`                                                           | Vse                       | Obstoječa                                                          | PG16 `geopodatki_app` (`5432`) in PostGIS `geopodatki_geo` (`5433`)                        |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_NOTIFY_TO`                               | `ui`, `worker`            | Že v `.env` (še nepovezano)                                        | Transakcijska e-pošta in obvestila za `/kontakt` (S30/S33)                                 |
| `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`                                            | `ui`, `worker`            | Že v `.env`                                                        | RustFS / S3 povezava (S32/S33)                                                             |
| `S3_EXPORTS_BUCKET`                                                                                                            | `ui`, `worker`            | **Nova (S32)**                                                     | Ime vedra za izvoze in logotipe partnerjev (privzeto `S3_BUCKET` oz. `geopodatki-exports`) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                             | `ui`                      | Že v `.env` (testni ključi → zamenjava z live pred javnim zagonom) | Stripe Checkout, Billing Portal, odpoved naročnine, webhooki (S31/S32)                     |
| `UMAMI_WEBSITE_ID`, `UMAMI_INTERNAL_URL`, `UMAMI_BASE_URL`, `UMAMI_API_TOKEN`                                                  | `ui`, `control-plane`     | Obstoječa                                                          | Zasebna analitika in grafi v Admin plošči (S34)                                            |
| `GEOHUB_DRSV_TIMEOUT_MS`, `GEOHUB_DRSV_CACHE_TTL_HOURS`                                                                        | `ui`, `worker`            | **Nova (S31)**                                                     | Časovna omejitev (`2500`) in TTL predpomnilnika (`168`) za `geohub.gov.si`                 |
| `REVOLUT_API_TOKEN`, `REVOLUT_ACCOUNT_ID`, `REVOLUT_API_BASE_URL`                                                              | `worker`                  | **Nova (S34, opcijska)**                                           | Samodejno usklajevanje SEPA nakazil Revolut Business                                       |
| `MINIMAX_CLIENT_ID`, `MINIMAX_CLIENT_SECRET`, `MINIMAX_USERNAME`, `MINIMAX_PASSWORD`, `MINIMAX_ORG_ID`, `MINIMAX_SANDBOX_MODE` | `worker`, `control-plane` | **Nova (S34)**                                                     | Sinhronizacija računov `non_vat` preko `@itservant/mod-accounting-minimax`                 |

---

## 8. Zaporedje izvedbe, migracij in preverjanja

1. **Pred S31 (infrastrukturni predpogoj):** Odpreti TCP povezavo `192.168.200.226 → 192.168.200.238:5433` (`geopodatki_geo`) in preveriti uspešen tek `node scripts/geopodatki-pre-deploy-migrate.mjs` za oba bazna sklopa (`app` in `geo`).
2. **Pred vsakim potiskom sprinta (obvezna vrata kakovosti):**
   - `git diff --stat -- kernel.manifest.json scripts/coolify-pre-deploy-migrate.mjs packages/core packages/mod-admin-ui packages/mod-commerce packages/mod-crm packages/mod-telemetry apps/ui/src/components/brand/Logo.tsx apps/ui/src/styles/tokens.css` mora vrniti **prazen izhod**.
   - `pnpm --filter @repo/ui typecheck && pnpm --filter @repo/ui lint && pnpm --filter @repo/ui test`
   - `pnpm --filter @repo/control-plane build && pnpm --filter @repo/worker build`
   - Preverjanje prepovedanih nizov v uporabniškem UI (`elaborat`, `izvod`, `&` v slovenskih napisih, emotikoni).
3. **Vrsta namestitve na Coolify (`worker-vm226-ros`):**
   1. Zaženi `node scripts/geopodatki-pre-deploy-migrate.mjs` proti `coolify-db`.
   2. Namesti in potrdi `running:healthy` za `geopodatki-worker` (`sotlt5beydbe1oe2uc0okuyi`), nato `geopodatki-admin` (`zzdafajj7connarlazpfllsc`) in nazadnje `geopodatki-ui` (`f4zx2upi6mu7bs5ekjy4wbef`).
