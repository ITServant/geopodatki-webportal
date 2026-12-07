import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_FULL_TXT = `# geopodatki.si — Celotna tehnična in produktna dokumentacija

Operater: ECO VIVO d.o.o. (https://www.bizi.si/ECO-VIVO-D-O-O/)
Davčni status: Nismo zavezanci za DDV. Cena je končna.
Plačilni metodi: Kartično plačilo (Stripe) in nakazilo na poslovni TRR (Revolut Business SEPA).
Kanonična domena: https://geopodatki.si
Nadzorna plošča: https://admin.geopodatki.si

## 1. Geodetska in prostorska arhitektura
- Koordinatni sistem izvozov (DXF R2018 in GeoPackage GPKG): EPSG:3794 (Slovenia 1996 / Slovene National Grid, D96/TM).
- Spletna karta: MapLibre GL v WGS84 / WebMercator (EPSG:3857) z visoko ločljivostjo DOF025 (512 px predpomnjene plošče).
- Državni viri v živo (CC BY 4.0):
  - GURS Kataster nepremičnin (SI.GURS.KN): PARCELE, UREJENE_MEJE, STAVBE, DELI_STAVB, STAVBE_PARCELE, GRADBENE_PARCELE, DEJANSKA_RABA, BONITETE.
  - GURS Register prostorskih enot (SI.GURS.RPE) in HISNE_STEVILKE.
  - MNVP Prostorski informacijski sistem (SI.MNVP.PA:NRP_OPN): namenska raba prostora in EUP.
  - Zbirni kataster GJI (SI.GURS.KGI:LINIJE): aktivni vodi gospodarske javne infrastrukture.
  - MKGP GERK (GH_MKGP_GERK_RABA), MK/ZVKD eVRD in ARSO varovalni ter poplavni režimi.

## 2. Varstvo osebnih podatkov (GDPR / ZVOP-2) in eZK
- Portal geopodatki.si ne prikazuje, ne indeksira in ne obdeluje osebnih podatkov lastnikov parcel (imen, priimkov ali EMŠO).
- Za uradni pravni vpogled v lastništvo, hipoteke in služnosti uporabnike usmerjamo na Elektronsko zemljiško knjigo (eZK) Vrhovnega sodišča RS.

## 3. Legalizacija objektov po GZ-1C
- Modul /analiza/[ko]/[st] izvaja strukturirano presejalno analizo obstoječih stavb in delov stavb (DELI_STAVB) glede na zakonske mejnike 1. 1. 2005 in 1. 1. 2006.
- Vključuje izračun faktorja zazidanosti (FZ), največjega včrtanega pravokotnika, pregled mnenjedajalcev in prenos geodetske dokumentacije za vpis stavbe v kataster nepremičnin (dokument.pdf, skica.dxf, skica.gpkg).

## 4. Cenik in poslovni paketi
### Zasebniki (enkratno naročilo brez naročnine)
- Informativni povzetek (/povzetek/[ko]/[st]): 0,00 € (1-stranski PDF z vodnim žigom).
- CAD paket (DXF + GPKG): 9,90 € / parcelo.
- Poročilo o nepremičnini: 14,90 € / parcelo.
- Celoten paket (Poročilo + DXF + GPKG): 19,90 € / parcelo (prihranek 4,90 €; velja tudi za združeno gradbeno parcelo do 5 parcel).

### Podjetja (mesečni ali letni obračun -20 %)
- Pro: 49,00 € / mesec (39,00 € / mesec letno) — 10 celotnih paketov/mes, neomejen samostojni DXF (poštena raba 100/dan), 1 uporabnik, API 1 000 zahtev/mes, presežek 4,90 € / paket.
- Pro+: 99,00 € / mesec (79,00 € / mesec letno) — 30 celotnih paketov/mes, paketni uvoz CSV -> DXF (50 parcel/opravilo), 3 uporabniki, shranjeni projekti v oblaku, API 5 000 zahtev/mes.
- Studio: 189,00 € / mesec (149,00 € / mesec letno) — 80 celotnih paketov/mes, lastna glava in logotip na PDF poročilih, 5 uporabnikov, prioritetna podpora, API 20 000 zahtev/mes.
- Predplačniški zakup: 6-mesečni Pro prek nakazila na TRR (Revolut Business SEPA) za 249,00 € (60 paketov).

## 5. API in delovni prostor /racun
- OpenAPI 3.1 specifikacija: https://geopodatki.si/api/openapi.json
- Dokumentacija: https://geopodatki.si/api-docs
- Upravljanje nakupov, naročnin in X-API-Key ključev: https://geopodatki.si/racun
`

export function GET() {
  return new NextResponse(LLMS_FULL_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
