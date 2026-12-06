import { describe, expect, it } from "vitest"

import { buildSummaryPdf } from "../index.js"

describe("summary-pdf builder", () => {
  it("builds a deterministic 2-page PDF with informativni povzetek watermark and CC BY 4.0", () => {
    const input = {
      eid: "10010000173604123",
      koId: 1736,
      koName: "Vič",
      parcelNumber: "412/3",
      municipality: "Ljubljana",
      areaOfficialM2: 648,
      areaGeomM2: 640,
      areaDeltaPct: -1.23,
      boundaryStatus: "UREJENA",
      existingFz: 0.24,
      elevM: 298,
      slopeDeg: 1.2,
      aspect: "J",
      nrpSplit: [{ code: "SSse", label: "Stanovanjske povrsine", pct: 100 }],
      utilities: [{ kind: "water", nearestDistanceM: 4.5, operator: "VO-KA" }],
      generatedDateSl: "06. 12. 2026",
    }

    const pdfA = buildSummaryPdf(input)
    const pdfB = buildSummaryPdf(input)
    expect(pdfA).toEqual(pdfB)

    const decoder = new TextDecoder()
    const text = decoder.decode(pdfA)
    expect(text.startsWith("%PDF-1.4")).toBe(true)
    expect(text).toContain("/Count 2")
    expect(text).toContain("informativni povzetek")
    expect(text).toContain("CC BY 4.0")
    expect(text).not.toMatch(/elaborat|izvod/i)
  })
})
