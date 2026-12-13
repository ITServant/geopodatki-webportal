import { describe, expect, it } from "vitest"

import {
  LOW_COVERAGE_NOTICE_SL,
  buildParcelReport,
  computeIndicativeLandValueBand,
  computeKnockoutFlags,
  computeRemainingBuildableHeadroom,
  computeSolarAnnualYieldKwh,
  computeUtilityConnectionCostBand,
  computeWaveBCompositeIndices,
  type BuildParcelReportDataInput,
} from "../index.js"

function makeS49Input(
  overrides?: Partial<BuildParcelReportDataInput>
): BuildParcelReportDataInput {
  return {
    snapshotId: "gurs-kn-2026-12",
    eid: "10010000000123",
    koId: 1722,
    koName: "Vižmarje",
    parcelNumber: "200/1",
    municipality: "Ljubljana",
    areaOfficialM2: 800,
    areaGeomM2: 800,
    centroidD96TM: [461200, 105400],
    boundaryStatus: "UREJENA",
    geometry: {
      maxInscribedRectWM: 16,
      maxInscribedRectHM: 12,
      maxInscribedRectAreaM2: 192,
      rectFillPct: 70,
      elongation: 1.33,
      orientationDeg: 0,
      existingFz: 0.15,
      obstojecFzPct: 15,
    },
    terrain: {
      elevM: 302,
      slopeDeg: 2,
      aspect: "J",
    },
    utilities: [
      {
        parcelEid: "10010000000123",
        kind: "road",
        nearestDistanceM: 0,
        isUnderground: false,
        operator: "MOL",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000123",
        kind: "water",
        nearestDistanceM: 10,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000123",
        kind: "wastewater",
        nearestDistanceM: 25,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000123",
        kind: "electricity",
        nearestDistanceM: 60,
        isUnderground: true,
        operator: "Elektro Ljubljana",
        opuscenost: false,
      },
    ],
    nrpCode: "SS",
    nrpLabel: "Stanovanjske površine",
    eupCode: "VI-10",
    opnRules: [
      {
        ruleId: "r-fz",
        parameter: "FZ max",
        value: "0,40",
        sourceAct: "OPN MOL",
        citationText: "Največji FZ je 0,40.",
        citationLocator: "12. člen",
        confidence: "verbatim",
        sourceUrl: null,
        validFrom: "2020-01-01",
        validTo: null,
      },
      {
        ruleId: "r-fi",
        parameter: "FI max",
        value: "0,80",
        sourceAct: "OPN MOL",
        citationText: "Največji FI je 0,80.",
        citationLocator: "12. člen",
        confidence: "verbatim",
        sourceUrl: null,
        validFrom: "2020-01-01",
        validTo: null,
      },
    ],
    buildings: [
      {
        stavbaEid: "20010000000123",
        stStavbe: "123",
        registeredInKn: true,
        yearBuilt: 1998,
        floors: 2,
        partsCount: 1,
        footprintAreaM2: 120,
        cadastreFootprintAreaM2: 120,
      },
    ],
    cutoffStatus: "enacted",
    filingHorizon: "2028-12-31",
    arsoHazards: {
      hazardsCompleteness: "complete",
      seismicAgG: 0.25,
      landslideRisk: null,
      waterProtectionVvo: null,
      floodHazard: null,
      natura2000: false,
    },
    urszrHazards: {
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
      sevesoZone: null,
    },
    evrdHeritage: [],
    roadCorridor: null,
    zgsForestZone: null,
    mkgpAgriClass: null,
    ...overrides,
  }
}

describe("S49.1 & S49.2 — Index Hardening, Knock-out Flags & Derived Calculations", () => {
  it("awards zero silent neutral defaults and flags < 50% coverage", () => {
    const [gradbeni, komunalna] = computeWaveBCompositeIndices({
      areaOfficialM2: 500,
      boundaryStatus: "UNKNOWN",
      nrpBreakdown: [],
      utilityDistances: [],
      hazardClasses: [],
      derivedMetrics: null,
      slopeDeg: null,
      accessibility: null,
      lidarSolar: null,
      telecom: null,
    })

    expect(gradbeni.score).toBe(0)
    expect(gradbeni.coveragePct).toBe(0)
    expect(gradbeni.lowCoverageNoticeSl).toBe(LOW_COVERAGE_NOTICE_SL)

    expect(komunalna.score).toBe(0)
    expect(komunalna.coveragePct).toBe(0)
    expect(komunalna.lowCoverageNoticeSl).toBe(LOW_COVERAGE_NOTICE_SL)
  })

  it("emits deterministic knock-out flags without distorting index math", () => {
    const flags = computeKnockoutFlags({
      areaOfficialM2: 1000,
      boundaryStatus: "UREJENA",
      nrpBreakdown: [
        { nrpCode: "K1", nrpLabel: "Kmetijska", eupCode: null, sharePct: 100 },
      ],
      utilityDistances: [],
      hazardClasses: [
        {
          domain: "flood",
          rawCode: "HQ10",
          severityRank: 4,
          probabilityClass: "Q10",
          labelSl: "Pogosta poplavna nevarnost",
          intersectAreaM2: 200,
          intersectSharePct: 20,
          polygonCount: 1,
        },
        {
          domain: "water_protection",
          rawCode: "VVO_I",
          severityRank: 4,
          probabilityClass: "VVO I",
          labelSl: "VVO I",
          intersectAreaM2: 100,
          intersectSharePct: 10,
          polygonCount: 1,
        },
        {
          domain: "heritage",
          probabilityClass: "eVRD",
          labelSl: "Kulturna dediščina",
          intersectAreaM2: 50,
          intersectSharePct: 5,
          polygonCount: 1,
        },
      ],
      derivedMetrics: {
        fzHeadroomM2: null,
        maxBtpM2: null,
        buildableEnvelopeWM: null,
        buildableEnvelopeHM: null,
        buildableEnvelopeAreaM2: null,
        setbackAppliedM: 4,
        roadFrontageM: 0,
        isCornerParcel: false,
        landlockedRisk: true,
        shapeCompactness: 0.5,
        radonZone: "nizka",
        dataCompletenessPct: 80,
        multiParcelBuilding: false,
        linkedParcelEids: [],
      },
      roadCorridor: "Državna cesta R1",
      zgsForestZone: "Gozdno zemljišče",
    })

    const codes = flags.map((f) => f.code)
    expect(codes).toContain("NON_BUILDABLE_NRP")
    expect(codes).toContain("LANDLOCKED_NO_ROAD")
    expect(codes).toContain("FLOOD_HQ10")
    expect(codes).toContain("VVO_I")
    expect(codes).toContain("ROAD_CORRIDOR")
    expect(codes).toContain("EVRD_HERITAGE")
    expect(codes).toContain("ZGS_FOREST")
  })

  it("computes remaining buildable headroom, land value band, utility cost band, and solar kWh", () => {
    const headroom = computeRemainingBuildableHeadroom({
      areaOfficialM2: 800,
      fzMax: 0.4,
      fiMax: 0.8,
      existingFootprintM2: 120,
      existingGfaM2: 240,
    })
    expect(headroom).toEqual({
      fzMax: 0.4,
      fiMax: 0.8,
      existingFootprintM2: 120,
      existingGfaM2: 240,
      remainingFootprintM2: 200,
      remainingGfaM2: 400,
      sourceLabel: "OPN + KN Stavbe",
    })

    const valueBand = computeIndicativeLandValueBand({
      areaOfficialM2: 800,
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjska",
          eupCode: "VI-10",
          sharePct: 100,
        },
      ],
      etnMarketMedian: {
        municipalityCode: "Ljubljana",
        koId: 1722,
        propertyType: "stavbno",
        periodLabel: "2024-2026",
        sampleCount: 10,
        medianEurM2: 300,
        p25EurM2: 250,
        p75EurM2: 350,
        suppressedDueToSmallSample: false,
        sourceLicense: "CC BY 4.0",
      },
      hazardClasses: [
        {
          domain: "flood",
          rawCode: "HQ100",
          severityRank: 3,
          probabilityClass: "Q100",
          labelSl: "Q100",
          intersectAreaM2: 400,
          intersectSharePct: 50,
          polygonCount: 1,
        },
      ],
      slopeGt25Pct: 0,
    })
    expect(valueBand?.adjustmentFactor).toBe(0.75)
    expect(valueBand?.medianEur).toBe(Math.round(300 * 800 * 0.75))
    expect(valueBand?.disclaimerSl).toContain("ZUPPS")

    const suppressedValueBand = computeIndicativeLandValueBand({
      areaOfficialM2: 800,
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjska",
          eupCode: "VI-10",
          sharePct: 100,
        },
      ],
      etnMarketMedian: {
        municipalityCode: "Ljubljana",
        koId: 1722,
        propertyType: "stavbno",
        periodLabel: "2024-2026",
        sampleCount: 4,
        medianEurM2: null,
        p25EurM2: null,
        p75EurM2: null,
        suppressedDueToSmallSample: true,
        sourceLicense: "CC BY 4.0",
      },
      hazardClasses: [],
    })
    expect(suppressedValueBand).toBeNull()

    const utilityBand = computeUtilityConnectionCostBand([
      {
        kind: "road",
        nearestDistanceM: 0,
        sharedBoundaryM: 10,
        intersects: true,
        isUnderground: false,
        operator: null,
        opuscenost: false,
      },
      {
        kind: "water",
        nearestDistanceM: 10,
        sharedBoundaryM: null,
        intersects: false,
        isUnderground: true,
        operator: null,
        opuscenost: false,
      },
      {
        kind: "wastewater",
        nearestDistanceM: 25,
        sharedBoundaryM: null,
        intersects: false,
        isUnderground: true,
        operator: null,
        opuscenost: false,
      },
      {
        kind: "electricity",
        nearestDistanceM: 60,
        sharedBoundaryM: null,
        intersects: false,
        isUnderground: true,
        operator: null,
        opuscenost: false,
      },
    ])
    expect(utilityBand.komunalnoNeopremljeno).toBe(true)
    expect(utilityBand.totalMinEur).toBeGreaterThan(0)
    expect(utilityBand.disclaimerSl).toContain("komunalnega prispevka")

    const solar = computeSolarAnnualYieldKwh(10, 1200, "J")
    expect(solar.aspectFactor).toBe(1)
    expect(solar.estimatedAnnualYieldKwh).toBe(10200)
  })

  it("cross-checks building footprints against parcel hazards in buildParcelReport", async () => {
    const reportCornerOnly = await buildParcelReport("10010000000123", {
      data: makeS49Input({
        rawHazards: [
          {
            domain: "flood",
            rawCode: "HQ100",
            severityRank: 3,
            labelSl: "Srednja poplavna nevarnost (Q100)",
            intersectAreaM2: 40,
            intersectSharePct: 5,
          },
        ],
      }),
    })
    expect(
      reportCornerOnly.buildingMatrix[0]?.hazardCrossCheck?.parcelCornerOnly
    ).toBe(true)
    expect(
      reportCornerOnly.buildingMatrix[0]?.hazardCrossCheck
        ?.buildingFootprintDirectlyAffected
    ).toBe(false)
    expect(
      reportCornerOnly.waveB?.buildableHeadroom?.remainingFootprintM2
    ).toBe(200)
    expect(reportCornerOnly.waveB?.buildableHeadroom?.remainingGfaM2).toBe(400)

    const reportDirectHit = await buildParcelReport("10010000000123", {
      data: makeS49Input({
        buildingFootprintAffectedDomains: {
          "20010000000123": ["flood"],
        },
        rawHazards: [
          {
            domain: "flood",
            rawCode: "HQ100",
            severityRank: 3,
            labelSl: "Srednja poplavna nevarnost (Q100)",
            intersectAreaM2: 40,
            intersectSharePct: 5,
          },
        ],
      }),
    })
    expect(
      reportDirectHit.buildingMatrix[0]?.hazardCrossCheck
        ?.buildingFootprintDirectlyAffected
    ).toBe(true)
    expect(
      reportDirectHit.buildingMatrix[0]?.hazardCrossCheck?.parcelCornerOnly
    ).toBe(false)
    expect(
      reportDirectHit.legacyReport.legalizationReadiness.mnenjedajalci.some(
        (m) => m.basis.includes("neposreden vpliv na tloris stavbe")
      )
    ).toBe(true)
  })
})
