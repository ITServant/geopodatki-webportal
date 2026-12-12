import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_TXT = `# geopodatki.si

> Geoprostorski portal za pregled slovenskih parcel, stavb, namenske rabe in legalizacije objektov (GZ-1, GZ-1B, Predlog GZ-1C).
> Operater: ECO-VIVO d.o.o. (nismo zavezanci za DDV — cena je končna).
> Javna beta različica · Domena: https://geopodatki.si · Nadzorna plošča: https://admin.geopodatki.si

## Osnovni podatki in viri (EPSG:3794 / D96-TM)
- GURS Kataster nepremičnin (SI.GURS.KN): parcele, urejene meje, stavbe (STAVBE, DELI_STAVB, STAVBE_PARCELE), dejanska raba in bonitete.
- GURS RPE in hišne številke (SI.GURS.RPE) + DOF025 ortofoto (SI.GURS.ZPDZ:DOF025_3857).
- MNVP Prostorski informacijski sistem (SI.MNVP.PA:NRP_OPN): namenska raba prostora (NRP) in enote urejanja prostora (EUP).
- Zbirni kataster gospodarske javne infrastrukture (SI.GURS.KGI:LINIJE) za aktivne vode GJI.
- MKGP GERK (GH_MKGP_GERK_RABA), MK/ZVKD eVRD (kulturna dediščina) in ARSO (vodovarstvena in poplavna območja).

## Legalizacija objektov po GZ-1C
- Preverjanje stavb in delov stavb glede na mejnik 1. 1. 2005 (daljši obstoj) in 1. 1. 2006 ter evidentiranost v KN.
- Upošteva se zasebnost po GDPR in ZVOP-2: osebnih podatkov lastnikov (EMŠO/imen) ne prikazujemo; uradni vpogled je prek Elektronske zemljiške knjige (eZK).

## Cenik in produkti (končne cene brez DDV)
- Informativni povzetek (/povzetek/[ko]/[st]): brezplačno, 1-stranski informativni PDF.
- CAD paket (DXF + GPKG): 9,90 € / parcelo.
- Poročilo o nepremičnini: 14,90 € / parcelo.
- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo (velja tudi za združeno gradbeno parcelo do 5 parcel).
- Poslovni paketi: Pro (49,00 € / mesec ali 39,00 € letno), Pro+ (99,00 € / mesec ali 79,00 € letno), Studio (189,00 € / mesec ali 149,00 € letno), 6-mesečni predplačniški Pro SEPA (249,00 €).

## Ključne povezave
- Zemljevid: https://geopodatki.si/
- Cenik: https://geopodatki.si/cenik
- Moj račun: https://geopodatki.si/racun
- API dokumentacija: https://geopodatki.si/api-docs
- Vodniki: https://geopodatki.si/vodnik
- Slovar pojmov: https://geopodatki.si/slovar
- Pravno in viri: https://geopodatki.si/pravno
- Celotna dokumentacija za LLM: https://geopodatki.si/llms-full.txt
`

export function GET() {
  return new NextResponse(LLMS_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
