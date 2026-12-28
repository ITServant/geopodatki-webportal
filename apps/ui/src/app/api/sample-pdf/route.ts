import { NextResponse, type NextRequest } from "next/server"

import {
  buildParcelReportFromSummary,
  type GeoParcelFound,
} from "@/lib/analiza-export-gate"
import {
  fetchAtlasLayerSnapshots,
  type ZkgjiVectorFeature,
} from "@/lib/atlas-snapshots"
import { buildReportV4InputFromParcelSummary } from "@/lib/canonical-subject"
import { fetchDofParcelSnapshot } from "@/lib/dof-parcel-snapshot"
import { REPORT_V4_RENDERER_VERSION } from "@/lib/pdf-v4/report-cache"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"
import { buildReportPdfV4 } from "@/lib/unicode-analiza-pdf"

const samplePdfLimiter = new BoundedRateLimiter(20, 60_000)
const SAMPLE_PDF_CACHE_TTL_MS = 60 * 60 * 1000

let cachedSamplePdf: null | {
  rendererVersion: string
  expiresAt: number
  bytes: Buffer
} = null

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

async function safeFetchDof() {
  try {
    return await fetchDofParcelSnapshot(SAMPLE_SUMMARY)
  } catch {
    return null
  }
}

async function safeFetchAtlas() {
  try {
    return await fetchAtlasLayerSnapshots(SAMPLE_SUMMARY)
  } catch {
    return null
  }
}

const SAMPLE_ZKGJI_FEATURES: ZkgjiVectorFeature[] = [
  {
    kind: "road",
    coordsD96: [
      [
        [459852, 100588],
        [459889, 100591],
        [459926, 100594],
      ],
    ],
  },
  {
    kind: "water",
    coordsD96: [
      [
        [459854, 100591],
        [459889, 100593],
        [459924, 100596],
      ],
      [
        [459886, 100593],
        [459887, 100604],
      ],
    ],
  },
  {
    kind: "wastewater",
    coordsD96: [
      [
        [459854, 100589],
        [459891, 100592],
        [459925, 100595],
      ],
      [
        [459891, 100592],
        [459890, 100604],
      ],
    ],
  },
  {
    kind: "electricity",
    coordsD96: [
      [
        [459856, 100622],
        [459889, 100620],
        [459922, 100619],
      ],
      [
        [459889, 100620],
        [459889, 100611],
      ],
    ],
  },
]

export async function GET(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!samplePdfLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtev. Počakajte trenutek." },
      { status: 429 }
    )
  }

  const now = Date.now()
  if (
    cachedSamplePdf &&
    cachedSamplePdf.rendererVersion === REPORT_V4_RENDERER_VERSION &&
    cachedSamplePdf.expiresAt > now
  ) {
    return new NextResponse(new Uint8Array(cachedSamplePdf.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'inline; filename="primer-porocila-1723-699.pdf"',
        "Cache-Control": "public, max-age=3600",
        "X-Sample-Pdf-Cache": "HIT",
      },
    })
  }

  const [parcelReport, dofSnapshot, atlasSnapshots] = await Promise.all([
    buildParcelReportFromSummary(SAMPLE_SUMMARY),
    safeFetchDof(),
    safeFetchAtlas(),
  ])
  const elaborate = parcelReport.legacyReport
  const mergedAtlasSnapshots = {
    bbox: atlasSnapshots?.bbox ?? dofSnapshot?.bbox ?? null,
    nrpPngBytes: atlasSnapshots?.nrpPngBytes ?? null,
    drsvPngBytes: atlasSnapshots?.drsvPngBytes ?? null,
    drsvExtraPngBytes: atlasSnapshots?.drsvExtraPngBytes,
    regimesPngBytes: atlasSnapshots?.regimesPngBytes ?? null,
    regimesExtraPngBytes: atlasSnapshots?.regimesExtraPngBytes,
    zkgjiPngBytes: atlasSnapshots?.zkgjiPngBytes ?? null,
    zkgjiFeatures:
      atlasSnapshots?.zkgjiFeatures && atlasSnapshots.zkgjiFeatures.length > 0
        ? atlasSnapshots.zkgjiFeatures
        : SAMPLE_ZKGJI_FEATURES,
  }
  const v4Input = buildReportV4InputFromParcelSummary(
    SAMPLE_SUMMARY,
    elaborate,
    {
      dofPngBytes: dofSnapshot?.pngBytes ?? null,
      dofBbox: dofSnapshot?.bbox ?? null,
      atlasBbox: mergedAtlasSnapshots.bbox,
      nrpPngBytes: mergedAtlasSnapshots.nrpPngBytes,
      drsvPngBytes: mergedAtlasSnapshots.drsvPngBytes,
      drsvExtraPngBytes: mergedAtlasSnapshots.drsvExtraPngBytes,
      regimesPngBytes: mergedAtlasSnapshots.regimesPngBytes,
      regimesExtraPngBytes: mergedAtlasSnapshots.regimesExtraPngBytes,
      zkgjiPngBytes: mergedAtlasSnapshots.zkgjiPngBytes,
      zkgjiFeatures: mergedAtlasSnapshots.zkgjiFeatures,
      opnParameters: {
        fzMax: "0,40",
        fiMax: "1,20",
        heightMax: "P+2+M (11,0 m)",
        setbackMinM: "4,0",
      },
      drsvHazards: [
        {
          serviceLayerKey: "drsv_vvo",
          domain: "water_protection",
          severityRank: 1,
          labelSl: "Vodno varstveno območje VVO IIIB (Ljubljansko polje)",
          detailSl:
            "Velja splošni vodovarstveni režim za ožje vodovarstveno območje IIIB (Uredba o vodovarstvenem območju za vodno telo vodonosnika Ljubljanskega polja).",
          intersectAreaM2: 642,
          intersectSharePct: 100,
          nearestDistanceM: null,
        },
        {
          serviceLayerKey: "drsv_flood",
          domain: "flood",
          severityRank: 0,
          labelSl: "Opozorilna karta poplav (DRSV)",
          detailSl: "Parcela ne leži na poplavno ogroženem območju.",
          intersectAreaM2: 0,
          intersectSharePct: 0,
          nearestDistanceM: null,
        },
      ],
      deepOpn: {
        eupCode: "VI-423",
        eupName: "Vič – stanovanjsko območje",
        opnActRef: "OPN MOL",
        uradniListRef: "Uradni list RS, št. 78/10 in spremembe",
        articles: [
          {
            articleNo: "28. člen",
            paragraphNo: "1",
            topic: "FZ",
            titleSl: "Faktor zazidanosti in odprte bivanjske površine",
            verbatimText:
              "V enotah urejanja prostora z namensko rabo SSse je največji dovoljeni faktor zazidanosti (FZ) 0,40, delež zelenih površin na raščenem terenu (FZP) pa najmanj 0,25.",
            citationLocator: "OPN MOL, 28. člen, 1. odst.",
          },
          {
            articleNo: "31. člen",
            paragraphNo: "2",
            topic: "odmik",
            titleSl: "Odmiki objektov od parcelnih meja",
            verbatimText:
              "Odmik zahtevnih in manj zahtevnih objektov od meje sosednjih zemljiških parcel mora znašati najmanj 4,0 m, ob pisnem soglasju lastnika sosednje parcele pa je lahko manjši.",
            citationLocator: "OPN MOL, 31. člen, 2. odst.",
          },
        ],
      },
    }
  )
  const { pdfBytes } = await buildReportPdfV4(v4Input)
  const pdfBuffer = Buffer.from(pdfBytes)
  cachedSamplePdf = {
    rendererVersion: REPORT_V4_RENDERER_VERSION,
    expiresAt: now + SAMPLE_PDF_CACHE_TTL_MS,
    bytes: pdfBuffer,
  }

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="primer-porocila-1723-699.pdf"',
      "Cache-Control": "public, max-age=3600",
      "X-Sample-Pdf-Cache": "MISS",
    },
  })
}
