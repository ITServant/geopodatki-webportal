import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_TXT = [
  "# geopodatki.si",
  "",
  "> Enotni slovenski agregator prostorskih, katastrskih in nepremičninskih podatkov za parcele, hiše, stanovanja (etažna lastnina), kmetijska in poslovna zemljišča.",
  "> Operater: ECO-VIVO d.o.o. (nismo zavezanci za DDV — cena je končna).",
  "> Kanonična domena: https://geopodatki.si · Nadzorna plošča: https://admin.geopodatki.si",
  "",
  "## Podatkovni viri in osveževanje (EPSG:3794 / D96-TM)",
  "- GURS Kataster nepremičnin (SI.GURS.KN): PARCELE, UREJENE_MEJE, STAVBE, DELI_STAVB, PROSTORI, DEJANSKA_RABA, BONITETE (mesečno osveževanje, 30 dni).",
  "- GURS Evidenca trga nepremičnin (ETN prodaje in najemi, četrtletno / 90 dni) ter GURS Vrednotenje REN (letno / 365 dni).",
  "- GURS DMR (digitalni model reliefa, nakloni/višine) in Zbirni kataster GJI (SI.GURS.KGI:LINIJE, mesečno / 30 dni).",
  "- MNVP Prostorski informacijski sistem (PIS OPN/OPPN, NRP, EUP — četrtletno / 90 dni + mesečno preverjanje zgoščenk poligonov za 12 mestnih občin).",
  "- MK / ZVKD eVRD in RNPD (kulturna dediščina, EŠD spomeniki in vplivno območje — mesečno / 30 dni).",
  "- DRSV (poplavna in vodovarstvena območja), ARSO (narava in potresna cona), ZGS (gozdovi), MKGP (GERK/RABA).",
  "- Zakonita predkupna pravica: občinski odloki vseh 212 slovenskih občin (ZUreP-3, 199.–201. čl.), ZKZ (23. čl.), ZG (47. čl.), ZVKD-1 (62. čl.), ZON (87. čl.), ZV-1 (16. čl.).",
  "",
  "## Kanonične URL predloge",
  "- Parcela: https://geopodatki.si/povzetek/{ko}/{st}",
  "- Stavba: https://geopodatki.si/stavba/{ko}/{stavba}",
  "- Stanovanje (del stavbe): https://geopodatki.si/stanovanje/{ko}/{stavba}/{del}",
  "- Občina (212 občin): https://geopodatki.si/obcine/{slug}",
  "- Predlogi in napake: https://geopodatki.si/predlogi?predmet={subject_key}",
  "",
  "## Cenik in produkti (končne cene brez DDV)",
  "- Brezplačni povzetek: 0,00 € (1-stranski informativni PDF).",
  "- CAD paket (DXF + GPKG): 9,90 € / parcelo (ni na voljo za stanovanja).",
  "- Poročilo o nepremičnini: 14,90 € / predmet (pokriva parcele, hiše in stanovanja).",
  "- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo.",
  "- Globinski OPN (12 mestnih občin): 39,00 €.",
  "",
  "## Ključne povezave",
  "- Zemljevid: https://geopodatki.si/",
  "- Občine (212): https://geopodatki.si/obcine",
  "- Cenik: https://geopodatki.si/cenik",
  "- Vodniki: https://geopodatki.si/vodnik",
  "- Slovar pojmov: https://geopodatki.si/slovar",
  "- Predlogi: https://geopodatki.si/predlogi",
  "- Celotna dokumentacija za LLM: https://geopodatki.si/llms-full.txt",
].join("\n")

export function GET() {
  return new NextResponse(LLMS_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
