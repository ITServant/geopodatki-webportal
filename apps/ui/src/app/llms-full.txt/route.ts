import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_FULL_TXT = [
  "# geopodatki.si — Celotna tehnična in produktna dokumentacija",
  "",
  "Vloga portala: Neodvisni agregator nespremenjenih uradnih javnih prostorskih registrov Republike Slovenije (GURS, MNVP eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) z navedbo vira. Portal ni uradni državni organ.",
  "Operater: [ECO-VIVO d.o.o.](https://www.bizi.si/ECO-VIVO-D-O-O/)",
  "Davčni status: Nismo zavezanci za DDV (1. odst. 94. člena ZDDV-1). Cena je končna.",
  "Kanonična domena: [geopodatki.si](https://geopodatki.si)",
  "",
  "## 1. Geodetska in prostorska arhitektura (5 arhetipov)",
  "Portal razvršča vsak predmet v enega od petih determinističnih arhetipov:",
  "- STANOVANJE (etažna lastnina, ZVEtL, ETN primerjave, prenova ovoja, potresna era, EIz energetska izkaznica (v pripravi / ob uvozu))",
  "- HISA (obstoječa stanovanjska stavba, ZVKD/DRSV režimi, preverba dovoljenj pred 2006 po 150. čl. GZ-1, PVGIS v5.3 sončni potencial, ZCes-2 cestni dostop)",
  "- PARCELA (nezazidljivo/zazidljivo zemljišče, NRP izrez brez 10530 vrtičkarstva, včrtani pravokotnik, ZKGJI odmiki od meje, ZCes-2 cestni priključek)",
  "- KMETIJSKO (K1/K2/G, boniteta, ZKZ 23. čl. / ZG 47. čl. predkupna pravica)",
  "- POSLOVNO (IG/IK/IP/CU, FI rezerva, prometni dostop ZCes-2, EIz (v pripravi / ob uvozu))",
  "",
  "## 2. Kanonični URL-ji in ključi predmeta (AI Deep-Link Routing)",
  "- `parcel:{eid}` -> [Povzetek parcele](https://geopodatki.si/povzetek/{ko}/{st})",
  "- `building:{eid}` -> [Profil stavbe](https://geopodatki.si/stavba/{ko}/{stavba})",
  "- `unit:{eid}` -> [Profil stanovanja](https://geopodatki.si/stanovanje/{ko}/{stavba}/{del})",
  "- Občinska vozlišča (212 občin): [Seznam občin](https://geopodatki.si/obcine) · [Profil občine](https://geopodatki.si/obcine/{slug})",
  "- Predlogi in pripombe: [Predlogi](https://geopodatki.si/predlogi?predmet={subject_key})",
  "",
  "## 3. Državni viri, S55 razširitve in kadenca osveževanja (CC BY 4.0)",
  "- GURS KN (PARCELE, STAVBE ter dejanski vnosi evidenc KN 155/156/124): mesečno (30 dni).",
  "- GURS ETN (prodaje in najemi, ločena cevovoda): četrtletno (90 dni).",
  "- GURS množično vrednotenje: EV 361 (zemljišče/parcela in stavbe/deli stavb prikazani ločeno po ZMVN-1, nikoli naivno sešteto; referenčni datum 1. 1. 2025) in EMV 128 vrednostne cone.",
  "- GURS DMR (višine in nakloni v urbanih območjih): predizračunano v PostGIS.",
  "- GURS ZKGJI: mesečno (30 dni), razdalje merjene izključno od meje parcele (0 m = poteka po parceli).",
  "- MNVP PIS OPN / OPPN: četrtletno (90 dni) + mesečno preverjanje zgoščenk poligonov za 12 mestnih občin.",
  "- MK / ZVKD eVRD in RNPD: mesečno (30 dni), enotni vir za Karto 4 in mnenjedajalce.",
  "- DRSV (poplave, VVO), GeoZS (plazovitost), ARSO (narava, potresi), ZGS (gozdovi), MKGP (GERK/RABA): mesečno do četrtletno.",
  "- S55 sloji: Register energetskih izkaznic (EIz, v pripravi / ob uvozu), kategorizacija državnih in občinskih cest (ZCes-2), sončno obsevanje PVGIS v5.3.",
  "- Zakonita predkupna pravica: baza odlokov za vseh 212 slovenskih občin (ZUreP-3, 199.–201. čl., ZKZ 23. čl., ZG 47. čl., ZVKD-1 62. čl., ZON 87. čl., ZV-1 16. čl.).",
  "",
  "## 4. Varstvo osebnih podatkov (GDPR / ZVOP-2 / ZKN 126)",
  "- Portal ne prikazuje, ne indeksira in ne obdeluje osebnih podatkov lastnikov parcel (imen ali EMŠO) v skladu z ZKN 126, GDPR in ZVOP-2.",
  "- Za uradni pravni vpogled v lastništvo in bremena je pristojna Elektronska zemljiška knjiga (eZK).",
  "",
  "## 5. Cenik (končne cene brez DDV)",
  "- Informativni povzetek: 0,00 €",
  "- CAD paket (DXF + GPKG): 9,90 € / parcelo (samo za zemljišča/stavbe)",
  "- Poročilo o nepremičnini (PARCELA, HIŠA, STANOVANJE): 14,90 € / predmet",
  "- Investicijsko poročilo za stanovanje (`pdf_report_investor`, samo za arhetip `STANOVANJE`): 19,90 € / predmet (bruto najemni donos, doba vračila, percentil €/m², IQR/mediana, 3 primerljivi posli ETN)",
  "- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo (za STANOVANJE velja Poročilo 14,90 € ali Investicijsko poročilo `pdf_report_investor` 19,90 €)",
  "- Globinski OPN (12 mestnih občin): 39,90 €",
  "- Projektna zaloga: 5× Paket 79,00 € (namesto 99,50 €, prihranek 20,50 €), 10× Paket 139,00 € (namesto 199,00 €, prihranek 60,00 €); 2 kredita = globinski OPN.",
  "- Podjetja: Pro (49 €/mes; 500 API zahtev/mes), Pro+ (99 €/mes; 2.000 API zahtev/mes), Studio (199 €/mes; 5.000 API zahtev/mes). Letni obračun -20 % (Pro 470,40 €/leto, Pro+ 950,40 €/leto, Studio 1.910,40 €/leto). Predplačilo `b2b_pro_prepaid_6m`: 249,00 € (6 mesecev). Dokupi za aktivne naročnike: Pro 19 €, Pro+ 14 €, Studio 9 €.",
  "- Ponudba po meri (podjetja z >5 sedeži, 20.000+ API zahtev/mes z SLA in javni sektor ZJN-3 < 10.000 €/leto, UJP B2G e-Račun): od 3.600 € / leto.",
  "- Podrobnosti: [Cenik](https://geopodatki.si/cenik) · [Ponudba po meri](https://geopodatki.si/ponudba-po-meri) · [Vodniki](https://geopodatki.si/vodnik) · [Slovar](https://geopodatki.si/slovar)",
].join("\n")

export function GET() {
  return new NextResponse(LLMS_FULL_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
