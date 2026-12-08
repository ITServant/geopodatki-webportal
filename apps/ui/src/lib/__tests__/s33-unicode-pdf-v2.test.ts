import { inflateSync } from "node:zlib"

import { buildElaborateV1 } from "@itservant/mod-cadastre"
import { PDFDocument } from "pdf-lib"
import { describe, expect, it } from "vitest"

import type { GeoParcelFound } from "@/lib/analiza-export-gate"
import { buildUnicodeAnalizaPdf } from "@/lib/unicode-analiza-pdf"

function extractPdfStreamsText(pdfBytes: Uint8Array): string {
  const raw = Buffer.from(pdfBytes).toString("latin1")
  const chunks: string[] = []
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let match = streamRe.exec(raw)
  while (match) {
    const body = match[1]
    if (body) {
      try {
        const inflated = inflateSync(Buffer.from(body, "latin1")).toString(
          "utf8"
        )
        if (inflated.includes("BT") && inflated.includes("Tj")) {
          chunks.push(inflated)
        }
      } catch {
        // Non-deflated or binary font stream; skip
      }
    }
    match = streamRe.exec(raw)
  }

  return chunks.join("\n")
}

const SAMPLE_PARCEL = {
  kind: "found",
  eid: "100100000172800100",
  koId: 1728,
  koName: "Bežigrad",
  parcelNumber: "100/1",
  municipality: "Mestna občina Ljubljana",
  areaOfficialM2: 642,
  areaGeomM2: 640.5,
  areaDeltaPct: 0.2,
  boundaryStatus: "UREJENA",
  centroidD96X: 462115,
  centroidD96Y: 102111,
  nrpSplit: [
    {
      code: "SSse",
      label: "Splošne stanovanjske površine",
      sharePct: 100,
    },
  ],
  parcelRingD96: [
    [462100, 102100],
    [462130, 102100],
    [462130, 102122],
    [462100, 102122],
  ],
  buildingRingsD96: [
    [
      [462106, 102106],
      [462116, 102106],
      [462116, 102116],
      [462106, 102116],
    ],
  ],
  inscribedRect: {
    widthM: 12.4,
    heightM: 18.2,
    areaM2: 225.7,
    polygonD96: [
      [462105, 102103],
      [462123, 102103],
      [462123, 102115],
      [462105, 102115],
    ],
  },
} as unknown as GeoParcelFound

function makeSampleElaborate() {
  return buildElaborateV1({
    snapshotId: "gurs-kn-2026-12",
    eid: "100100000172800100",
    koId: 1728,
    koName: "Bežigrad",
    parcelNumber: "100/1",
    municipality: "Mestna občina Ljubljana",
    areaOfficialM2: 642,
    areaGeomM2: 640.5,
    centroidD96TM: [462115, 102111],
    boundaryStatus: "UREJENA",
    geometry: {
      maxInscribedRectWM: 12.4,
      maxInscribedRectHM: 18.2,
      maxInscribedRectAreaM2: 225.7,
      rectFillPct: 35.1,
      elongation: 1.47,
      orientationDeg: 0,
      existingFz: 0.156,
      obstojecFzPct: 15.6,
    },
    terrain: {
      elevM: 298,
      slopeDeg: 1.5,
      aspect: "J",
    },
    utilities: [
      {
        parcelEid: "100100000172800100",
        kind: "water",
        nearestDistanceM: 4.2,
        isUnderground: true,
        operator: "VO-KA Snaga",
        opuscenost: false,
      },
      {
        parcelEid: "100100000172800100",
        kind: "electricity",
        nearestDistanceM: 3.1,
        isUnderground: true,
        operator: "Elektro Ljubljana",
        opuscenost: false,
      },
    ],
    nrpCode: "SSse",
    nrpLabel: "Splošne stanovanjske površine",
    eupCode: "BE-112",
    opnRules: [],
    buildings: [
      {
        stavbaEid: "2001000001",
        stStavbe: "145",
        registeredInKn: true,
        yearBuilt: 1988,
        floors: 2,
        typeLabel: "Enostanovanjska stavba",
        partsCount: 1,
        footprintAreaM2: 100,
        cadastreFootprintAreaM2: 100,
      },
    ],
    cutoffStatus: "proposed",
    filingHorizon: "2027-12-31",
    arsoHazards: {
      hazardsCompleteness: "complete",
      floodHazard: null,
      waterProtectionVvo: null,
      natura2000: false,
      landslideRisk: null,
      seismicAgG: 0.25,
    },
    urszrHazards: {
      sevesoZone: null,
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
    },
    evrdHeritage: [],
    roadCorridor: null,
    zgsForestZone: null,
    mkgpAgriClass: null,
  })
}

describe("buildUnicodeAnalizaPdf (S33 PDF Dossier v2)", () => {
  it("generates a valid multi-page PDF with DRSV, Deep OPN, and zero forbidden words", async () => {
    const elaborate = makeSampleElaborate()
    const { pdfBytes, contentHash } = await buildUnicodeAnalizaPdf(
      SAMPLE_PARCEL,
      elaborate,
      {
        brand: {
          mode: "co_brand",
          displayName: "Arhitektura Kovač",
          subtitle: "Projektiranje in urbanizem",
        },
        drsvHazards: [
          {
            serviceLayerKey: "drsv_flood_q100",
            domain: "flood",
            severityRank: 2,
            sourceObjectId: "42",
            labelSl: "Območje redkih poplav Q100",
            detailSl: "Preveriti koto pritličja.",
            intersectAreaM2: 120.4,
            intersectSharePct: 18.8,
            nearestDistanceM: null,
            ocZanNormalized: null,
            attributes: {},
          },
        ],
        opnDecreeArticles: [
          {
            id: "art-1",
            municipalityCode: "061",
            eupCode: "BE-112",
            nrpCode: "SSse",
            articleNo: "42. člen",
            paragraphNo: "2",
            topic: "FZ",
            titleSl: "Faktor zazidanosti",
            verbatimText: "Največji faktor zazidanosti znaša 0,40.",
            parameters: { fzMax: 0.4 },
            citationLocator: "42. člen/2",
            uradniListRef: "Ur. l. RS, št. 78/10",
            sourceUrl: null,
            confidence: "verbatim",
          },
        ],
        opnEupCode: "BE-112",
        opnEupName: "Bežigrad center",
      }
    )

    expect(contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-")

    const parsedDoc = await PDFDocument.load(pdfBytes)
    expect(parsedDoc.getPageCount()).toBeGreaterThanOrEqual(9)

    const extracted = extractPdfStreamsText(pdfBytes)
    expect(extracted.toLowerCase()).not.toContain("elaborat")
    expect(extracted.toLowerCase()).not.toContain("izvod")
    expect(extracted).not.toContain("&")
  })

  it("supports white_label mode cleanly without throwing", async () => {
    const elaborate = makeSampleElaborate()
    const { pdfBytes } = await buildUnicodeAnalizaPdf(
      SAMPLE_PARCEL,
      elaborate,
      {
        brand: {
          mode: "white_label",
          displayName: "Studio Zeleni Kvadrat",
          subtitle: "Pooblaščeni projektanti",
          footerContact: "info@zelenikvadrat.si",
          accentHex: "#B4532A",
        },
      }
    )

    expect(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-")
    const parsedDoc = await PDFDocument.load(pdfBytes)
    expect(parsedDoc.getPageCount()).toBeGreaterThanOrEqual(9)
  })
})
