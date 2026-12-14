import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_FULL_TXT = [
  "# geopodatki.si — Celotna tehnična in produktna dokumentacija",
  "",
  "Operater: ECO-VIVO d.o.o. (https://www.bizi.si/ECO-VIVO-D-O-O/)",
  "Davčni status: Nismo zavezanci za DDV. Cena je končna.",
  "Kanonična domena: https://geopodatki.si",
  "Nadzorna plošča: https://admin.geopodatki.si",
  "",
  "## 1. Geodetska in prostorska arhitektura (5 arhetipov)",
  "Portal razvršča vsak predmet v enega od petih determinističnih arhetipov:",
  "- STANOVANJE (etažna lastnina, DELI_STAVB + PROSTORI, ZVEtL, ETN primerjave, prenova ovoja, potresna era)",
  "- HISA (obstoječa stanovanjska stavba, ZVKD/DRSV režimi, preverba dovoljenj pred 2006 po 150. čl. GZ-1 / GZ-1C)",
  "- PARCELA (nezazidljivo/zazidljivo zemljišče, NRP izrez brez 10530 vrtičkarstva, včrtani pravokotnik, ZKGJI odmiki od meje)",
  "- KMETIJSKO (K1/K2/G, boniteta, ZKZ 23. čl. / ZG 47. čl. predkupna pravica)",
  "- POSLOVNO (IG/IK/IP/CU, FI rezerva, prometni dostop)",
  "",
  "## 2. Kanonični URL-ji in ključi predmeta (subject_key)",
  "- parcel:{eid} -> https://geopodatki.si/povzetek/{ko}/{st}",
  "- building:{eid} -> https://geopodatki.si/stavba/{ko}/{stavba}",
  "- unit:{eid} -> https://geopodatki.si/stanovanje/{ko}/{stavba}/{del}",
  "- Občinska vozlišča (212 občin): https://geopodatki.si/obcine/{slug}",
  "- Predlogi in pripombe: https://geopodatki.si/predlogi?predmet={subject_key}",
  "",
  "## 3. Državni viri in kadenca osveževanja (CC BY 4.0)",
  "- GURS KN (PARCELE, STAVBE, DELI_STAVB, PROSTORI): mesečno (30 dni).",
  "- GURS ETN (prodaje in najemi, ločena cevovoda): četrtletno (90 dni).",
  "- GURS REN (množično vrednotenje): letno (365 dni).",
  "- GURS DMR (višine in nakloni v urbanih območjih): predizračunano v PostGIS.",
  "- GURS ZKGJI: mesečno (30 dni), razdalje merjene izključno od meje parcele (0 m = poteka po parceli).",
  "- MNVP PIS OPN / OPPN: četrtletno (90 dni) + mesečno preverjanje zgoščenk poligonov za 12 mestnih občin.",
  "- MK / ZVKD eVRD in RNPD: mesečno (30 dni), enotni vir za Karto 4 in mnenjedajalce.",
  "- DRSV (poplave, VVO), ARSO (narava, potresi), ZGS (gozdovi), MKGP (GERK/RABA): mesečno do četrtletno.",
  "- Zakonita predkupna pravica: baza odlokov za vseh 212 slovenskih občin (ZUreP-3, 199.–201. čl., ZKZ 23. čl., ZG 47. čl., ZVKD-1 62. čl., ZON 87. čl., ZV-1 16. čl.).",
  "",
  "## 4. Varstvo osebnih podatkov (GDPR / ZVOP-2)",
  "- Portal ne prikazuje, ne indeksira in ne obdeluje osebnih podatkov lastnikov parcel (imen ali EMŠO).",
  "- Za uradni pravni vpogled v lastništvo in bremena je pristojna Elektronska zemljiška knjiga (eZK).",
  "",
  "## 5. Cenik (končne cene brez DDV)",
  "- Informativni povzetek: 0,00 €",
  "- CAD paket (DXF + GPKG): 9,90 € / parcelo (samo za zemljišča/stavbe)",
  "- Poročilo o nepremičnini: 14,90 € / predmet (parcele, hiše in stanovanja)",
  "- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo",
  "- Globinski OPN (12 mestnih občin): 39,00 €",
  "- Podjetja: Pro (49 € / mes), Pro+ (99 € / mes), Studio (189 € / mes), letni zakup -20 %.",
].join("\n")

export function GET() {
  return new NextResponse(LLMS_FULL_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
