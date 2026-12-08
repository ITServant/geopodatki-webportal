import { NextResponse } from "next/server"

import {
  buildAnalizaFromSummary,
  type GeoParcelFound,
} from "@/lib/analiza-export-gate"
import { buildUnicodeAnalizaPdf } from "@/lib/unicode-analiza-pdf"

const SAMPLE_SUMMARY: GeoParcelFound = {
  kind: "found",
  eid: "100100000277540800",
  koId: 1723,
  koName: "Vič",
  parcelNumber: "699",
  municipality: "Ljubljana",
  areaOfficialM2: 494,
  areaGeomM2: 494.2,
  areaDeltaPct: 0.04,
  boundaryStatus: "UREJENA",
  centroidD96X: 459889.03,
  centroidD96Y: 100607.03,
  existingFz: 24.5,
  elevM: 298,
  slopeDeg: 1.2,
  aspect: "Ravnina",
  nrpSplit: [
    {
      code: "SSse",
      label: "Splošne enodružinske stanovanjske površine",
      pct: 100,
    },
  ],
  utilities: [
    {
      kind: "road",
      operator: "MOL Javne ceste",
      nearestDistanceM: 4,
    },
    {
      kind: "water",
      operator: "JP VOKA SNAGA d.o.o.",
      nearestDistanceM: 6,
    },
    {
      kind: "wastewater",
      operator: "JP VOKA SNAGA d.o.o.",
      nearestDistanceM: 7,
    },
    {
      kind: "electricity",
      operator: "Elektro Ljubljana d.d.",
      nearestDistanceM: 5,
    },
  ],
  cacheTag: "sample-1723-699",
  buildings: [
    {
      stStavbe: "412",
      typeLabel: "Enostanovanjska stavba",
      yearBuilt: 1998,
      floors: 2,
      areaM2: 121,
    },
  ],
  inscribedRect: {
    widthM: 17.5,
    heightM: 12.2,
    areaM2: 213.5,
    rectFillPct: 43.2,
    elongation: 1.43,
    orientationDeg: 12,
    polygon4326: [
      [14.482, 46.041],
      [14.4822, 46.041],
      [14.4822, 46.0411],
      [14.482, 46.0411],
      [14.482, 46.041],
    ],
    polygonD96: [
      [459880, 100601],
      [459897.5, 100601],
      [459897.5, 100613.2],
      [459880, 100613.2],
      [459880, 100601],
    ],
  },
  parcelRingD96: [
    [459877, 100596],
    [459901, 100596],
    [459901, 100617],
    [459877, 100617],
    [459877, 100596],
  ],
  buildingRingsD96: [
    [
      [459883, 100602],
      [459895, 100602],
      [459895, 100612],
      [459883, 100612],
      [459883, 100602],
    ],
  ],
  regimes: {
    floodHazard: "ni_poplav",
    waterProtectionVvo: "VVO IIIB (Ljubljansko polje)",
    evrdHeritage: [],
    roadCorridor: null,
    zgsForestZone: null,
    mkgpAgriClass: null,
    natura2000: false,
  },
}

export async function GET() {
  const elaborate = await buildAnalizaFromSummary(SAMPLE_SUMMARY)
  const { pdfBytes } = await buildUnicodeAnalizaPdf(SAMPLE_SUMMARY, elaborate)

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="primer-porocila-1723-699.pdf"',
      "Cache-Control": "public, max-age=3600",
    },
  })
}
