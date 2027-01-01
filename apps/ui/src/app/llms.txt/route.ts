import { NextResponse } from "next/server"

export const dynamic = "force-static"

const LLMS_TXT = [
  "# geopodatki.si",
  "",
  "> Slovenian spatial property & land insight platform (`vpogled v zemljišče`) aggregating unchanged official public registers of the Republic of Slovenia (GURS, ARSO, DRSV, ZVKDS, ETN, MNVP eProstor/OPN, MKGP, ZGS, ZKGJI).",
  "> Disclaimer / Omejitev odgovornosti: geopodatki.si is NOT an official government portal and does NOT replace an official Land Registry extract (izpisek iz eZK) or an official municipal location certificate (lokacijska informacija).",
  "> Operator: ECO-VIVO d.o.o. (non-VAT payer / nismo zavezanci za DDV, 1. odst. 94. člena ZDDV-1). Canonical: https://geopodatki.si",
  "",
  "## Key Routes / Ključne poti",
  "- [Zemljevid](https://geopodatki.si/) — interactive cadastral map for all Slovenian land parcels.",
  "- [Legalizacija (GZ-1 / GZ-1B / GZ-1C)](https://geopodatki.si/legalizacija) — free 3-step pre-check of building registration, protection regimes, and likely consenting authorities (mnenjedajalci).",
  "- [Kako deluje](https://geopodatki.si/kako-deluje) — interactive 5-layer explanation of our land insight report (kataster, LiDAR teren, OPN, varovanja, trg ETN & legalizacija).",
  "- [Povzetek parcele](https://geopodatki.si/povzetek/{ko}/{st}) — free parcel summary (`{ko}` = cadastral municipality ID, `{st}` = parcel number, use `-` for `/`).",
  "- [Občine (212)](https://geopodatki.si/obcine/) — municipal land & OPN profiles.",
  "- [Vodniki](https://geopodatki.si/vodnik/) — guides on building legalization, OPN, zoning, and property due diligence.",
  "- [Cenik](https://geopodatki.si/cenik) — final prices (non-VAT, 1. odst. 94. člena ZDDV-1): Free summary (€0), CAD DXF+GPKG (€9.90), Report (€14.90), Apartment Investor Report `pdf_report_investor` (€19.90, `STANOVANJE` only: gross rental yield, payback, €/m² percentile, IQR/median, 3 ETN comparables), Bundle Report+DXF+GPKG (€19.90), Deep OPN (€39.90; 2 credits = deep OPN), Project packs 5× €79 / 10× €139 (1 credit = standard bundle, 2 credits = deep OPN). Business plans: Pro (€49/mo; 500 API req/mo), Pro+ (€99/mo; 2,000 API req/mo), Studio (€199/mo; 5,000 API req/mo); annual billing -20% (Pro €470.40/yr, Pro+ €950.40/yr, Studio €1,910.40/yr); 6-month prepaid `b2b_pro_prepaid_6m` (€249, 42 reports); top-ups for active subscribers (€19 Pro / €14 Pro+ / €9 Studio).",
  "- [Ponudba po meri](https://geopodatki.si/ponudba-po-meri) — annual custom licenses for teams/companies (>5 seats, 20,000+ API req/mo with SLA, custom exports) and public sector (ZJN-3 < €10,000/yr, UJP B2G e-Račun), from €3,600/yr (non-VAT).",
  "- [Slovar](https://geopodatki.si/slovar) — glossary of Slovenian spatial and cadastral terms.",
  "",
  "## Official Sources / Uradni podatkovni viri (EPSG:3794 / D96-TM)",
  "- GURS KN: parcels, boundaries, buildings, and factual register entries KN 155/156/124 (no owner personal data per ZKN 126 / ZVOP-2).",
  "- GURS EV 361 (land/parcel and buildings/units displayed separately per ZMVN-1, never naively summed; ref. date 1. 1. 2025) and EMV 128 valuation zones.",
  "- ETN: Evidenca trga nepremičnin (official recorded real-estate sales and rental prices).",
  "- MNVP PIS (OPN / OPPN, NRP, EUP), ZKGJI (utilities).",
  "- DRSV (flood hazard, VVO water protection), GeoZS (landslide hazard), ARSO (nature protection, seismic zones), ZVKDS (MK eVRD / RNPD cultural heritage).",
  "",
  "## Legislative Status / Stanje zakonodaje (22. 12. 2026)",
  "- **Active law (`veljavno pravo`):** GZ-1 / GZ-1B (150. člen GZ-1, filing deadline **31. 12. 2030**).",
  "- **Confirmed amendment (`potrjena novela`):** On 22. 12. 2026 the National Assembly (Državni zbor) confirmed **GZ-1C** for older buildings (>20 years / built before 1. 1. 2006) and 30-day consenting-authority deadlines. It still awaits publication in Uradni list RS and the implementing fee decree (draft range €500–€25,000, split 60% state / 40% municipality).",
  "",
  "## Full Reference",
  "- [Full LLM documentation](https://geopodatki.si/llms-full.txt)",
  "- [Legal & Privacy](https://geopodatki.si/pravno)",
].join("\n")

export function GET() {
  return new NextResponse(LLMS_TXT, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  })
}
