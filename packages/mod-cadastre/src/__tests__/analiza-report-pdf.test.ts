import { describe, expect, it } from "vitest"

import { buildAnalizaReportPdf, buildElaborateV1 } from "../index.js"

describe("buildAnalizaReportPdf", () => {
  it("renders deterministic paid Porocilo PDF with SHA-256 key, warnings, eZK steps, and naming guard", () => {
    const elaborate = buildElaborateV1({
      generatedAt: "2026-12-06T12:00:00.000Z",
      snapshotId: "snap-2026-12-01",
      eid: "100100173600041203",
      koId: 1736,
      koName: "Vič",
      parcelNumber: "412/3",
      municipality: "Ljubljana",
      areaOfficialM2: 650,
      areaGeomM2: 672,
      centroidD96TM: [459812.4, 101245.8],
      boundaryStatus: "UREJENA",
      geometry: {
        maxInscribedRectWM: 18,
        maxInscribedRectHM: 24,
        maxInscribedRectAreaM2: 432,
        rectFillPct: 66.5,
        elongation: 1.33,
        orientationDeg: 15,
        existingFz: 0.25,
        obstojecFzPct: 25,
      },
      terrain: { elevM: 298, slopeDeg: 2.1, aspect: "J" },
      utilities: [
        {
          parcelEid: "100100173600041203",
          kind: "water",
          nearestDistanceM: 8.5,
          isUnderground: true,
          operator: "VO-KA Snaga",
          opuscenost: false,
        },
      ],
      nrpCode: "SS",
      nrpLabel: "Stanovanjske površine",
      eupCode: "EUP-VI-04",
      opnRules: [],
      buildings: [],
      dofArchiveEnabled: false,
      arsoHazards: {
        hazardsCompleteness: "partial",
        seismicAgG: 0.25,
        floodHazard: null,
        landslideRisk: null,
        waterProtectionVvo: null,
        natura2000: false,
      },
      urszrHazards: {
        sevesoZone: null,
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
      },
      evrdHeritage: [],
      roadCorridor: null,
    })

    const resA = buildAnalizaReportPdf(elaborate, { exporterVersion: "1.0.0" })
    const resB = buildAnalizaReportPdf(elaborate, { exporterVersion: "1.0.0" })

    expect(resA.contentHash).toBe(resB.contentHash)
    expect(resA.objectKey).toBe(
      `geopodatki-exports/pdf/${resA.contentHash}.pdf`
    )
    expect(Buffer.from(resA.pdfBytes).equals(Buffer.from(resB.pdfBytes))).toBe(
      true
    )

    const decoder = new TextDecoder()
    const text = decoder.decode(resA.pdfBytes)
    expect(text.startsWith("%PDF-1.4")).toBe(true)
    expect(text).toContain("Porocilo o nepremicnini")
    expect(text).toContain("|odstopanje| > 1 %")
    expect(text).toContain("ni na voljo")
    expect(text).toContain("komunalni prispevek")
    expect(text).toContain("106. clen")
    expect(text).toContain("eZK")
    expect(text).toContain("CC BY 4.0")
    expect(text.toLowerCase()).not.toContain("elaborat")
    expect(text.toLowerCase()).not.toContain("izvod")
  })
})
