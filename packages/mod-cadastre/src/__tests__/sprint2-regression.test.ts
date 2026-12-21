import { describe, expect, it } from "vitest"

import {
  buildElaborateV1,
  buildWaveBSummary,
  cleanOpnArticleBody,
  computeRemainingBuildableHeadroom,
  formatDeepOpnPartialDisclosureSl,
  formatOpnArticleHeading,
} from "../index.js"

describe("Sprint 2 regressions (1727/200-7, OPN formatter, DRSV vs ARSO)", () => {
  it("caps remainingFootprintM2 at 0 when existing FZ >= allowed FZ and rejects misparsed fzMax/fiMax", () => {
    const headroom = computeRemainingBuildableHeadroom({
      areaOfficialM2: 4567,
      fzMax: 0.4,
      fiMax: 2,
      existingFootprintM2: 4538,
      existingGfaM2: 78762,
    })
    expect(headroom).not.toBeNull()
    expect(headroom?.remainingFootprintM2).toBe(0)
    expect(headroom?.remainingGfaM2).toBe(0)

    const bogus = computeRemainingBuildableHeadroom({
      areaOfficialM2: 4567,
      fzMax: 129,
      fiMax: 30,
      existingFootprintM2: 4538,
      existingGfaM2: 78762,
    })
    expect(bogus).toBeNull()
  })

  it("uses inscribedRectAreaM2 (621.7 m²) for Uporabni gradbeni ovoj when setback envelope collapses to 0", () => {
    const waveB = buildWaveBSummary({
      areaOfficialM2: 4567,
      boundaryStatus: "UREJENA",
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjske površine",
          areaM2: 4567,
          sharePct: 100,
        },
      ],
      utilityDistances: [],
      hazardClasses: [],
      derivedMetrics: {
        nrpNetBuildableM2: 4567,
        nrpDeductionPct: 0,
        floodDeductionPct: 0,
        vvoDeductionPct: 0,
        slopeDeductionPct: 0,
        effectiveBuildableM2: 4567,
        fzHeadroomM2: 0,
        maxBtpM2: null,
        buildableEnvelopeWM: 0,
        buildableEnvelopeHM: 0,
        buildableEnvelopeAreaM2: 0,
        setbackMUsed: 4,
        setbackIsInformative: true,
        roadFrontageM: 10,
        hasDirectRoadAccess: true,
        elevationM: 295,
        slopeDeg: 1,
        aspect: "FLAT",
      },
      existingFz: 4538 / 4567,
      inscribedRectAreaM2: 621.7,
      fzMax: 0.4,
      fiMax: 2,
      existingFootprintM2: 4538,
      existingGfaM2: 78762,
      hasExistingBuilding: true,
    })
    const gradbeni = waveB.compositeIndices.find(
      (i) => i.key === "gradbeni_potencial"
    )
    const envInp = gradbeni?.inputs.find((i) => i.key === "envelope_adequacy")
    expect(envInp?.rawValue).toBe("621,7 m²")
    expect(envInp?.earnedPts).toBe(20)
    expect(waveB.buildableHeadroom?.remainingFootprintM2).toBe(0)
  })

  it("translates radonZone codes to Slovenian in okoljska_varnost", () => {
    for (const [raw, expected] of [
      ["low", "nizko"],
      ["moderate", "zmerno"],
      ["high", "visoko"],
    ] as const) {
      const waveB = buildWaveBSummary({
        areaOfficialM2: 1000,
        boundaryStatus: "UREJENA",
        nrpBreakdown: [],
        utilityDistances: [],
        hazardClasses: [],
        derivedMetrics: {
          fzHeadroomM2: null,
          maxBtpM2: null,
          buildableEnvelopeWM: null,
          buildableEnvelopeHM: null,
          buildableEnvelopeAreaM2: null,
          setbackAppliedM: 4,
          setbackIsInformative: true,
          roadFrontageM: null,
          isCornerParcel: null,
          landlockedRisk: false,
          shapeCompactness: null,
          radonZone: raw,
          dataCompletenessPct: 50,
          neighborhood150m: null,
          multiParcelBuilding: false,
          linkedParcelEids: [],
        },
      })
      const env = waveB.compositeIndices.find(
        (i) => i.key === "okoljska_varnost"
      )
      const radonInp = env?.inputs.find((i) => i.key === "radon_zone")
      expect(radonInp?.rawValue).toBe(expected)
    }
  })

  it("emits DRSV (not ARSO) when only waterProtectionVvo is active", () => {
    const elab = buildElaborateV1({
      eid: "100100000277540800",
      koId: 1727,
      koName: "Bežigrad",
      parcelNumber: "200/7",
      municipality: "Ljubljana",
      areaOfficialM2: 4567,
      areaGeomM2: 4567,
      centroidD96TM: [461500, 102500],
      boundaryStatus: "UREJENA",
      nrpCode: "SS",
      nrpLabel: "Stanovanjske površine",
      eupCode: "BS-1",
      buildings: [],
      utilities: [],
      arsoHazards: {
        floodHazard: null,
        waterProtectionVvo: "VVO III",
        natura2000: false,
        seismicAgG: 0.25,
        hazardsCompleteness: "complete",
        landslideRisk: "nizka",
      },
      urszrHazards: {
        sevesoZone: null,
        landslideRisk: "nizka",
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
      },
      evrdHeritage: [],
      roadCorridor: null,
      zgsForestZone: null,
      terrain: { elevM: 295, slopeDeg: 1, aspect: null },
      geometry: {
        existingFz: 0.99,
        obstojecFzPct: 99,
        maxInscribedRectWM: 19,
        maxInscribedRectHM: 32.7,
        maxInscribedRectAreaM2: 621.7,
        rectFillPct: 13.6,
        elongation: 1.7,
        orientationDeg: 0,
      },
      opnRules: [],
      snapshotId: "snap-test",
    })
    const agencies = elab.legalizationReadiness.mnenjedajalci.map(
      (m) => m.agency
    )
    expect(agencies).toContain("DRSV")
    expect(agencies).not.toContain("ARSO")
  })

  it("deduplicates OPN article headings and truncates body cleanly at word boundaries", () => {
    const heading = formatOpnArticleHeading({
      articleNo: "13. člen",
      paragraphNo: "6",
      titleSl: "13. člen (6) Oblikovanje objektov",
    })
    expect(heading).toBe("13. člen, 6. odst. — Oblikovanje objektov")

    const longBody =
      "Območje namenske rabe prostora se ureja v skladu s pogoji prostorskega načrta in splošnimi določbami 16"
    const cleanedShort = cleanOpnArticleBody(longBody, 200)
    expect(cleanedShort.endsWith("16")).toBe(false)

    const trunc = cleanOpnArticleBody(longBody, 45)
    expect(trunc.endsWith("…")).toBe(true)
    expect(trunc).not.toMatch(/namenske ra…$/)
  })

  it("formats canonical partial-coverage disclosure string", () => {
    expect(
      formatDeepOpnPartialDisclosureSl({
        coveredCount: 2,
        totalCount: 5,
        coveredAreaShare: 0.64,
        uncoveredParcelNumbers: ["200/8", "200/9", "201/1"],
      })
    ).toBe(
      "Delna pokritost OPN/EUP: 2/5 parcel (64 % površine). Nepokrite parcele: 200/8, 200/9, 201/1."
    )
  })
})
