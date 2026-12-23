import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_TXT = [
  "# geopodatki.si",
  "",
  "> Neodvisni slovenski agregator nespremenjenih uradnih javnih prostorskih registrov Republike Slovenije (GURS, MNVP eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) za parcele, hiše, stanovanja (etažna lastnina), kmetijska in poslovna zemljišča.",
  "> Omejitev odgovornosti: geopodatki.si ni uradni državni portal. Vsi podatki so združeni iz javno dostopnih državnih virov z navedbo vira (CC BY 4.0) za informativno uporabo.",
  "> Operater: ECO-VIVO d.o.o. (nismo zavezanci za DDV — cena je končna).",
  "> Kanonična domena: https://geopodatki.si",
  "",
  "## AI usmerjanje in kanonične URL predloge (Deep-Link Routing)",
  "- Parcela (povzetek): [Povzetek parcele](https://geopodatki.si/povzetek/{ko}/{st}) — nadomesti `{ko}` s šifro katastrske občine in `{st}` s parcelno številko (npr. `123-4` za podparcelo `123/4`).",
  "- Stavba (hiša / objekt): [Profil stavbe](https://geopodatki.si/stavba/{ko}/{stavba}) — nadomesti `{ko}` s šifro k.o. in `{stavba}` s številko stavbe.",
  "- Stanovanje (del stavbe / etažna lastnina): [Profil stanovanja](https://geopodatki.si/stanovanje/{ko}/{stavba}/{del}) — nadomesti `{ko}`, `{stavba}` in `{del}` (številka dela stavbe).",
  "- Občina (vseh 212 občin): [Profil občine](https://geopodatki.si/obcine/{slug}) — npr. `/obcine/ljubljana`, `/obcine/maribor`, `/obcine/koper`.",
  "- Predlogi in napake: [Oddaja predloga](https://geopodatki.si/predlogi?predmet={subject_key})",
  "",
  "## Podatkovni viri in S55 razširitve (EPSG:3794 / D96-TM)",
  "- GURS Kataster nepremičnin (SI.GURS.KN): PARCELE, UREJENE_MEJE, STAVBE, DELI_STAVB, PROSTORI, DEJANSKA_RABA, BONITETE (mesečno osveževanje, 30 dni).",
  "- GURS Evidenca trga nepremičnin (ETN prodaje in najemi, četrtletno / 90 dni) ter GURS Vrednotenje REN (letno / 365 dni).",
  "- GURS DMR (digitalni model reliefa, nakloni/višine) in Zbirni kataster GJI (SI.GURS.KGI:LINIJE, mesečno / 30 dni).",
  "- MNVP Prostorski informacijski sistem (PIS OPN/OPPN, NRP, EUP — četrtletno / 90 dni + mesečno preverjanje zgoščenk poligonov za 12 mestnih občin).",
  "- MK / ZVKD eVRD in RNPD (kulturna dediščina, EŠD spomeniki in vplivno območje — mesečno / 30 dni).",
  "- DRSV (poplavna in vodovarstvena območja), ARSO (narava, potresna cona in strateške karte hrupa ARSO), ZGS (gozdovi), MKGP (GERK/RABA).",
  "- S55 energijski, infrastrukturni in okoljski sloji: Register energetskih izkaznic (EIz), kategorizacija državnih in občinskih cest (ZCes-2), sončno obsevanje PVGIS v5.3 ter hrupno območje ARSO.",
  "- Zakonita predkupna pravica: občinski odloki vseh 212 slovenskih občin (ZUreP-3, 199.–201. čl.), ZKZ (23. čl.), ZG (47. čl.), ZVKD-1 (62. čl.), ZON (87. čl.), ZV-1 (16. čl.).",
  "",
  "## Cenik in produkti (končne cene brez DDV)",
  "- Brezplačni povzetek: 0,00 € (1-stranski informativni PDF).",
  "- CAD paket (DXF + GPKG): 9,90 € / parcelo (ni na voljo za stanovanja).",
  "- Poročilo o nepremičnini (PARCELA, HIŠA, STANOVANJE): 14,90 € / predmet.",
  "- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo (za STANOVANJE je na voljo Poročilo za 14,90 €).",
  "- Globinski OPN (12 mestnih občin): 39,90 €.",
  "",
  "## Podprte mestne občine za globinski OPN (12 občin)",
  "- Celje, Koper, Kranj, Krško, Ljubljana, Maribor, Murska Sobota, Nova Gorica, Novo mesto, Ptuj, Slovenj Gradec, Velenje.",
  "",
  "## Ključne povezave",
  "- [Zemljevid](https://geopodatki.si/)",
  "- [Iskalnik parcel in stavb](https://geopodatki.si/iskalnik)",
  "- [Občine (212)](https://geopodatki.si/obcine)",
  "- [Cenik](https://geopodatki.si/cenik)",
  "- [Vodniki](https://geopodatki.si/vodnik)",
  "- [Slovar pojmov](https://geopodatki.si/slovar)",
  "- [Pravno](https://geopodatki.si/pravno)",
  "- [Predlogi](https://geopodatki.si/predlogi)",
  "- [Celotna dokumentacija za LLM](https://geopodatki.si/llms-full.txt)",
].join("\n")

export function GET() {
  return new NextResponse(LLMS_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
