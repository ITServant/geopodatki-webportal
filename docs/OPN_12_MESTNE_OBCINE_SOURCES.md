# Verificirani prostorski viri `EUP` / `NRP` (MNVP PIS) in uradni odloki OPN za 12 mestnih občin

**Datum preverjanja:** 8. 12. 2026  
**Namen:** Natančen, v živo preverjen katalog javnih prostorskih slojev `EPSG:3794` (`EUP` in `NRP`) ter uradnih virov prečiščenih besedil odlokov OPN za vseh 12 slovenskih mestnih občin (brez ugibanja, z neposrednimi poizvedbami `GetCapabilities`, `DescribeFeatureType`, `GetFeature` in preverjanjem HTTP 200).

---

## 1. Preverjeni prostorski končni naslovi (`EPSG:3794`)

### 1.1 Nacionalni MNVP PIS WFS 2.0.0 (`ipi.eprostor.gov.si`) — **PRIMARNI JAVNI VIR (HTTP 200)**

- **Osnovni URL:** `https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs`
- **Podprti formati:** `application/json` (GeoJSON, `urn:ogc:def:crs:EPSG::3794`), GML 3.2
- **Prostorsko filtriranje:** Standardni WFS 2.0.0 `bbox=minX,minY,maxX,maxY,EPSG:3794` (opomba: parameter `cql_filter` zavrne požarni zid z HTML odgovorom; za strežniške poizvedbe uporabljati `bbox` ali OGC XML Filter).
- **Razpoložljivi sloji (`GetCapabilities`):**
  1. `SI.MNVP.PA:EUP_OPN` — Enote urejanja prostora (EUP)
  2. `SI.MNVP.PA:NRP_OPN` — Namenska raba prostora (NRP) s strukturiranimi parametri PIP
  3. `SI.MNVP.PA:PEUP_OPN` — Podenote urejanja prostora (PEUP)
  4. `SI.MNVP.PA:OBM_PA_ZAKLJUCENI` — Območja zaključenih prostorskih aktov (vključno z `ID_PA`, `PO_EPL_ID`, `NAZIV_AKTA`, `DATUM_VEL`, `URL`)
  5. `SI.MNVP.PA:OBM_PA_V_PRIPRAVI` — Območja prostorskih aktov v pripravi
  6. `SI.MNVP.PA:REG_POVRSINE_OPN` — Regulacijske površine OPN
  7. `SI.MNVP.PA:REG_CRTE_OPN` — Regulacijske črte OPN

#### Verificirane sheme atributov (`DescribeFeatureType` + vzorčni `GetFeature`)

| Sloj                           | Tip geometrije                         | CRS         | Ključna atributna polja                                                                                                                                                                                                                                                                                             |
| ------------------------------ | -------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SI.MNVP.PA:EUP_OPN`           | `Polygon` (`gml:GeometryPropertyType`) | `EPSG:3794` | `FEATUREID`, `PO_EPL_ID`, `ID_PA`, `EUP_OZN`, `NAZIV_PA`, `DATUM_SPR`, `DATUM_OBJ`, `DATUM_VEL`, `VRSTAPA_ID` (`1` = OPN), `VRSTAPA_OP`, `VRSTAPO_ID`, `VRSTAPO_OP`                                                                                                                                                 |
| `SI.MNVP.PA:NRP_OPN`           | `Polygon` (`gml:GeometryPropertyType`) | `EPSG:3794` | `FEATUREID`, `NRP_ID`, `NRP_RAVEN`, `NRP_OPIS`, `NRP_DOZN`, `NRP_OZN`, `EUP_OZN`, `PEUP_OZN`, `FZ_MIN`, `FZ_MAX`, `FI_MIN`, `FI_MAX`, `FZP_MIN`, `FZP_MAX`, `GP_P_MIN`, `GP_P_MAX`, `GP_MIN`, `GP_MAX`, `E` (etažnost), `V`, `VS`, `VK`, `VP`, `VF`, `STR`, `OPPN_P`, `ID_PA`, `PO_EPL_ID`, `NAZIV_PA`, `DATUM_VEL` |
| `SI.MNVP.PA:PEUP_OPN`          | `Polygon` (`gml:GeometryPropertyType`) | `EPSG:3794` | `FEATUREID`, `PO_EPL_ID`, `ID_PA`, `PEUP_OZN`, `NAZIV_PA`, `DATUM_SPR`, `DATUM_OBJ`, `DATUM_VEL`, `VRSTAPA_ID`, `VRSTAPA_OP`                                                                                                                                                                                        |
| `SI.MNVP.PA:OBM_PA_ZAKLJUCENI` | `Polygon` (`gml:GeometryPropertyType`) | `EPSG:3794` | `FEATUREID`, `URL`, `PO_EPL_ID`, `ID_PA`, `NAZIV_AKTA`, `DATUM_SPR`, `DATUM_OBJ`, `DATUM_VEL`, `VRSTAPA_ID`, `VRSTAPA_OP`, `STATUS`, `VARIANTA`                                                                                                                                                                     |

> **Pomembna ugotovitev za `cadastre.opn_eup_zones`:** Sloj `SI.MNVP.PA:NRP_OPN` že neposredno vsebuje ne le `NRP_OZN` in `EUP_OZN`, temveč tudi polja `FZ_MAX`, `FI_MAX`, `FZP_MIN`, `E`, `V` in `OPPN_P`, kadar jih je občina izvozila v PIS. Kjer so ta polja `null`, se uporabijo verificirani členi odloka v `cadastre.opn_decree_articles`.

### 1.2 Preverjanje `geohub.gov.si` in ostalih storitev

| Končni naslov                                                  | Status preverjanja        | Ugotovitev                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://geohub.gov.si/ags/rest/services?f=pjson`              | `HTTP 200`                | ArcGIS Server `11.5`; javne mape vključujejo `DRSV`, `GURS`, `MDP`, `MDP_DGO_APPS`, `MK`, `MKGP`, `MOP`, `TEMELJNE_VSEBINE`                                                                                    |
| `https://geohub.gov.si/ags/rest/services/MDP?f=pjson`          | `HTTP 200`                | Storitvi `MDP/DIGI_INFO_TOCKE` in `MDP/GH_ZK_KO_TEST` (brez sloja EUP)                                                                                                                                         |
| `https://geohub.gov.si/ags/rest/services/MDP_DGO_APPS?f=pjson` | `HTTP 200`                | Storitvi `MDP_DGO_APPS/eUprava_GH_prostorske_enote` in `MDP_DGO_APPS/eUprava_KO_PARC` (upravne enote in KO, brez sloja EUP)                                                                                    |
| `https://geohub.gov.si/ags/rest/services/MOP?f=pjson`          | `HTTP 200` (ArcGIS `499`) | `Token Required` — ni javno odprto za anonimne poizvedbe                                                                                                                                                       |
| `https://geohub.gov.si/ags/rest/services/MNVP?f=pjson`         | `HTTP 200` (ArcGIS `499`) | `Token Required` — ni javno odprto                                                                                                                                                                             |
| `https://storitve.eprostor.gov.si/wfs-si-mnvp-pa/wfs`          | `HTTP 404`                | Ne obstaja; uradni aktivni naslov je `https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs`                                                                                                                          |
| `https://pis.eprostor.gov.si/pis-evt-web/...`                  | `fetch failed`            | Povezave v polju `URL` sloja `OBM_PA_ZAKLJUCENI` se ne odzivajo z neposrednim HTTP dostopom; za strojno branje besedila odlokov je treba uporabljati **PISRS** (`pisrs.si`) in uradne občinske PDF/HTML objave |

---

## 2. Verificirana matrika 12 mestnih občin (`EUP_OPN` pokritost in uradni odloki OPN)

Vsi spodnji `source_url` naslovi so bili preverjeni z `HTTP 200`, podatki `ID_PA`, `PO_EPL_ID`, `DATUM_VEL` in vzorčni `EUP_OZN` pa neposredno iz živega sloja `SI.MNVP.PA:EUP_OPN` / `SI.MNVP.PA:OBM_PA_ZAKLJUCENI`.

| #   | Mestna občina (`OB_MID`)   | `SI.MNVP.PA:EUP_OPN` v živo (vzorčni `EUP_OZN`, `ID_PA`, veljavnost)         | Uradno glasilo (`uradni_list_ref`)                                       | Verificiran neposreden `source_url` (HTTP 200)                                                                                                                      |
| --- | -------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Ljubljana (`061`)**      | **Da** (`GR-51`, `ID_PA: 4329`, 5. SD OPN, vel. `4. 8. 2026`)                | _Uradni list RS_, št. 78/10 (izvedbeni del, z dopolnitvami do 5. SD OPN) | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO30887` · Prečiščeno besedilo PDF: `https://www.ljubljana.si/assets/OPN-MOL/2010-78-4264-NPB21.pdf`               |
| 2   | **Maribor (`070`)**        | **Da** (`TA-26`, `ID_PA: 7257`, SD OPN kratek postopek, vel. `22. 10. 2026`) | _Medobčinski uradni vestnik (MUV)_, št. 4/25 (in kasnejše SD OPN)        | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO59848` · Občina: `https://prostor.maribor.si/prostorski-akti/javne-objave/objava/1237/279`                       |
| 3   | **Celje (`011`)**          | **Še brez poligonov v `EUP_OPN`** (v `OBM_PA_ZAKLJUCENI` samo DPN/OPPN)      | _Uradni list RS_, št. 1859/26 (sprejet OPN MOC)                          | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO61170`                                                                                                           |
| 4   | **Kranj (`052`)**          | **Da** (`KR J 33`, `ID_PA: 6095`, TP SD OPN 7, vel. `6. 12. 2025`)           | _Uradni list RS_, št. 74/14 (IPN MOK s spremembami do SD OPN 7)          | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO38042` · Prečiščeno besedilo PDF: `https://www.kranj.si/files/05_dokumentacija/neuradno-precisceno-besedilo.pdf` |
| 5   | **Koper (`050`)**          | **Še brez poligonov v `EUP_OPN`** (v `OBM_PA_ZAKLJUCENI` samo DPN/PPPS)      | _Uradne objave / Uradni list RS_ (čistopis odloka OPN MOK v prehodu)     | Občina PDF: `https://www.koper.si/wp-content/uploads/2022/02/11_odlok_cistopis.pdf`                                                                                 |
| 6   | **Novo mesto (`085`)**     | **Da** (`NKG_01`, `ID_PA: 4378`, TP vel. `7. 8. 2025`; UPB1 `ID_PA: 3191`)   | _Uradni list RS_, št. 101/09; UPB1 _Dolenjski uradni list_, št. 24/22    | PISRS (UPB1): `https://pisrs.si/pregledPredpisa?id=MP_ODLO51480`                                                                                                    |
| 7   | **Velenje (`133`)**        | **Da** (`PK8`, `ID_PA: 3471`, TP vel. `23. 11. 2023`; SD OPN `ID_PA: 1657`)  | _Uradni vestnik MO Velenje_, št. 2/2020 (in TP št. 20/2023)              | Občina: `https://www.velenje.si/za-obcane/urejanje-prostora/obcinski-prostorski-nacrt/`                                                                             |
| 8   | **Nova Gorica (`084`)**    | **Da** (`PV-01`, `ID_PA: 2371`, SD OPN 07, vel. `9. 7. 2026`)                | _Uradni list RS_, št. 95/12; UPB št. 13/18 (in SD OPN do 07)             | PISRS (UPB): `https://pisrs.si/pregledPredpisa?id=MP_ODLO42209`                                                                                                     |
| 9   | **Krško (`054`)**          | **Da** (`KRŠ 052`, `ID_PA: 1077`, SD OPN2, vel. `19. 10. 2019`)              | _Uradni list RS_, št. 61/15 (in SD OPN2 št. 61/19)                       | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO39151` · Občina: `https://www.krsko.si/act/27902`                                                                |
| 10  | **Ptuj (`096`)**           | **Da** (`PT06`, `ID_PA: 4106`, TP vel. `30. 5. 2025`)                        | _Uradni vestnik MO Ptuj_, št. 10/2015 (in SD OPN 6 / TP 2025)            | Občina: `https://www.ptuj.si/act/55362`                                                                                                                             |
| 11  | **Murska Sobota (`080`)**  | **Da** (`SO 28`, `ID_PA: 4369`, TP SD OPN 1, vel. `15. 5. 2025`)             | _Uradni list RS_, št. 63/14 (in SD OPN 1 št. 67/16)                      | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO43806`                                                                                                           |
| 12  | **Slovenj Gradec (`112`)** | **Da** (`SG-06`, `ID_PA: 4850`, TP vel. `15. 2. 2025`)                       | _Uradni list RS_, št. 65/17 (in dopolnitve št. 65/20)                    | PISRS: `https://pisrs.si/pregledPredpisa?id=MP_ODLO41807`                                                                                                           |

---

## 3. Priporočila za zajem v `cadastre.opn_eup_zones` in `cadastre.opn_decree_articles`

1. **Takojšen prostorski zajem za 10/12 mestnih občin:** Za Ljubljano, Maribor, Kranj, Novo mesto, Velenje, Novo Gorico, Krško, Ptuj, Mursko Soboto in Slovenj Gradec se poligoni `EUP` in atributi `FZ_MAX` / `FI_MAX` / `E` / `V` lahko samodejno uvozijo neposredno iz `https://ipi.eprostor.gov.si/wfs-si-mnvp-pa/wfs` (`SI.MNVP.PA:EUP_OPN` in `SI.MNVP.PA:NRP_OPN`) po prostorskem oknu (`bbox`, `EPSG:3794`).
2. **Celje (`011`) in Koper (`050`):** Ker v nacionalnem sloju `SI.MNVP.PA:EUP_OPN` poligoni še niso objavljeni, sistem dinamičnega cenika (`bundle_deep_opn` = `39,00 €`) zanje samodejno ohrani standardno ceno `19,90 €` (`bundle_pdf_dxf`), dokler ne bodo poligoni `EUP` in členi odloka uvoženi v bazo `geopodatki_geo`.
3. **Pravna varovalka in sledljivost:** Vsak uvožen člen v `cadastre.opn_decree_articles` naj hrani `uradni_list_ref`, `citation_locator` (npr. `42. člen, 2. odst.`), `source_url` iz zgornje tabele ter `confidence = 'verbatim'` (za neposreden citat iz PDF/PISRS) ali `'curated'` (za ročno preverjene parametre v nadzorni plošči).
