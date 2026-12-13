import { describe, expect, it } from "vitest"

import {
  REN_FALLBACK_LABEL_SL,
  REN_SOURCE_ATTRIBUTION,
  buildParcelReport,
  computeWaveBCompositeIndices,
  type BuildParcelReportDataInput,
  type GeoSqlClient,
} from "../index.js"

function makeBaseInput(
  overrides?: Partial<BuildParcelReportDataInput>
): BuildParcelReportDataInput {
  return {
    snapshotId: "gurs-kn-2026-12",
    eid: "10010000000500",
    koId: 1736,
    koName: "Vič",
    parcelNumber: "412/3",
    municipality: "Ljubljana",
    areaOfficialM2: 600,
    areaGeomM2: 600,
    centroidD96TM: [460500, 100200],
    boundaryStatus: "UREJENA",
    geometry: {
      maxInscribedRectWM: 14,
      maxInscribedRectHM: 12,
      maxInscribedRectAreaM2: 168,
      rectFillPct: 70,
      elongation: 1.17,
      orientationDeg: 0,
      existingFz: 0.2,
      obstojecFzPct: 20,
    },
    terrain: {
      elevM: 298,
      slopeDeg: 1.5,
      aspect: "S",
    },
    utilities: [
      {
        parcelEid: "10010000000500",
        kind: "road",
        nearestDistanceM: 0,
        isUnderground: false,
        operator: "MOL",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000500",
        kind: "water",
        nearestDistanceM: 5,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000500",
        kind: "electricity",
        nearestDistanceM: 8,
        isUnderground: true,
        operator: "Elektro Ljubljana",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000500",
        kind: "wastewater",
        nearestDistanceM: 10,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
    ],
    nrpCode: "SS",
    nrpLabel: "Stanovanjske površine",
    eupCode: "VI-12",
    opnRules: [],
    buildings: [],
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

describe("S50 Open Datasets — REN fallback, Road Frontage, GTFS Transit & OPPN/DPN", () => {
  it("exposes GURS REN valuation fallback when ETN sampleCount < 5 and omits it when ETN n >= 5", async () => {
    const renData = {
      eid: "10010000000500",
      koId: 1736,
      parcelNo: "412/3",
      valuationZone: "LJ-Z-14",
      generalizedValueEur: 142000,
      valueEurM2: 236.67,
      referenceYear: 2025,
      sourceAttribution: REN_SOURCE_ATTRIBUTION,
      labelSl: REN_FALLBACK_LABEL_SL,
    }

    const thinReport = await buildParcelReport("10010000000500", {
      data: makeBaseInput({
        etnMarketMedian: {
          municipalityCode: "Ljubljana",
          koId: 1736,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          sampleCount: 3,
          medianEurM2: 320,
          p25EurM2: 280,
          p75EurM2: 360,
        },
        valuationRen: renData,
      }),
    })

    expect(thinReport.waveB?.etnMarketMedian?.suppressedDueToSmallSample).toBe(
      true
    )
    expect(thinReport.waveB?.landValueBand).toBeNull()
    expect(thinReport.waveB?.valuationRen?.generalizedValueEur).toBe(142000)
    expect(thinReport.waveB?.valuationRen?.labelSl).toBe(REN_FALLBACK_LABEL_SL)

    const richReport = await buildParcelReport("10010000000500", {
      data: makeBaseInput({
        etnMarketMedian: {
          municipalityCode: "Ljubljana",
          koId: 1736,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          sampleCount: 8,
          medianEurM2: 320,
          p25EurM2: 280,
          p75EurM2: 360,
        },
        valuationRen: renData,
      }),
    })

    expect(richReport.waveB?.etnMarketMedian?.suppressedDueToSmallSample).toBe(
      false
    )
    expect(richReport.waveB?.landValueBand).not.toBeNull()
    expect(richReport.waveB?.valuationRen).toBeNull()
  })

  it("triggers easement warning knockout flag when roadCategory is brez_neposrednega_stika and clears it with direct frontage", async () => {
    const noContactReport = await buildParcelReport("10010000000500", {
      data: makeBaseInput({
        roadAccess: {
          eid: "10010000000500",
          directPublicRoadFrontageM: 0,
          roadCategory: "brez_neposrednega_stika",
          roadName: null,
          nearestPublicRoadM: 28.5,
          requiresEasementCaution: true,
        },
      }),
    })

    expect(noContactReport.waveB?.roadAccess?.requiresEasementCaution).toBe(
      true
    )
    const easementFlag = noContactReport.waveB?.knockoutFlags.find(
      (f) => f.code === "NO_DIRECT_PUBLIC_ROAD"
    )
    expect(easementFlag).toBeDefined()
    expect(easementFlag?.severity).toBe("warning")

    const directReport = await buildParcelReport("10010000000500", {
      data: makeBaseInput({
        roadAccess: {
          eid: "10010000000500",
          directPublicRoadFrontageM: 18.4,
          roadCategory: "obcinska_cesta",
          roadName: "Tržaška cesta",
          nearestPublicRoadM: 0,
          requiresEasementCaution: false,
        },
      }),
    })

    expect(directReport.waveB?.roadAccess?.requiresEasementCaution).toBe(false)
    expect(
      directReport.waveB?.knockoutFlags.some(
        (f) => f.code === "NO_DIRECT_PUBLIC_ROAD"
      )
    ).toBe(false)
  })

  it("factors GTFS transit into komunalna_dostopnost without penalizing or changing coveragePct when missing", () => {
    const baseData = makeBaseInput()
    const baseIndices = computeWaveBCompositeIndices({
      areaOfficialM2: baseData.areaOfficialM2,
      boundaryStatus: baseData.boundaryStatus,
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjske",
          eupCode: "VI-12",
          sharePct: 100,
        },
      ],
      utilityDistances: baseData.utilities.map((u) => ({
        kind: u.kind as "road" | "water" | "electricity" | "wastewater",
        nearestDistanceM: u.nearestDistanceM,
        sharedBoundaryM: 0,
        intersects: u.nearestDistanceM === 0,
        isUnderground: u.isUnderground,
        operator: u.operator,
        opuscenost: u.opuscenost,
      })),
      hazardClasses: [],
      derivedMetrics: null,
      accessibility: {
        walkSchoolMin: 25,
        walkKindergartenMin: 25,
        driveMotorwayMin: 25,
        driveHealthCenterMin: 25,
        routerEngine: "valhalla",
      },
    })

    const withTransitIndices = computeWaveBCompositeIndices({
      areaOfficialM2: baseData.areaOfficialM2,
      boundaryStatus: baseData.boundaryStatus,
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjske",
          eupCode: "VI-12",
          sharePct: 100,
        },
      ],
      utilityDistances: baseData.utilities.map((u) => ({
        kind: u.kind as "road" | "water" | "electricity" | "wastewater",
        nearestDistanceM: u.nearestDistanceM,
        sharedBoundaryM: 0,
        intersects: u.nearestDistanceM === 0,
        isUnderground: u.isUnderground,
        operator: u.operator,
        opuscenost: u.opuscenost,
      })),
      hazardClasses: [],
      derivedMetrics: null,
      accessibility: {
        walkSchoolMin: 25,
        walkKindergartenMin: 25,
        driveMotorwayMin: 25,
        driveHealthCenterMin: 25,
        routerEngine: "valhalla",
        nearestTransitStopName: "Vič P+R",
        transitMode: "bus_rail",
        transitWalkMin: 4,
        dailyDepartures: 48,
      },
    })

    const baseKom = baseIndices.find((i) => i.key === "komunalna_dostopnost")!
    const transitKom = withTransitIndices.find(
      (i) => i.key === "komunalna_dostopnost"
    )!

    expect(transitKom.coveragePct).toBe(baseKom.coveragePct)
    expect(transitKom.score).toBeGreaterThan(baseKom.score)
  })

  it("reports OPPN and DPN spatial acts and adds OBCINA / MNVP to mnenjedajalci", async () => {
    const report = await buildParcelReport("10010000000500", {
      data: makeBaseInput({
        spatialActs: [
          {
            actType: "OPPN",
            actCode: "OPPN-112",
            actTitle: "Stanovanjska soseska Vič jug",
            status: "veljaven",
            municipalityCode: "Ljubljana",
            intersectSharePct: 100,
            uradniListRef: "Ur. l. RS, št. 42/2021",
          },
          {
            actType: "DPN",
            actCode: "DPN-LJ-RING",
            actTitle: "Rekonstrukcija južne obvoznice",
            status: "v pripravi",
            municipalityCode: null,
            intersectSharePct: 12.5,
            uradniListRef: "Ur. l. RS, št. 18/2024",
          },
        ],
      }),
    })

    expect(report.waveB?.spatialActs).toHaveLength(2)
    expect(
      report.legacyReport.legalizationReadiness.mnenjedajalci.some(
        (m) => m.agency === "OBCINA" && m.basis.includes("OPPN-112")
      )
    ).toBe(true)
    expect(
      report.legacyReport.legalizationReadiness.mnenjedajalci.some(
        (m) => m.agency === "MNVP" && m.basis.includes("DPN-LJ-RING")
      )
    ).toBe(true)
  })

  it("hydrates S50 tables via SQL in buildParcelReport", async () => {
    const mockSql: GeoSqlClient = {
      async query<T = Record<string, unknown>>(text: string) {
        if (text.includes("parcel_valuation_ren")) {
          return {
            rows: [
              {
                eid: "10010000000500",
                ko_id: 1736,
                parcel_no: "412/3",
                valuation_zone: "LJ-Z-14",
                generalized_value_eur: "135000.00",
                value_eur_m2: "225.00",
                reference_year: 2025,
                source_attribution: REN_SOURCE_ATTRIBUTION,
              },
            ] as T[],
          }
        }
        if (text.includes("parcel_road_access")) {
          return {
            rows: [
              {
                eid: "10010000000500",
                direct_public_road_frontage_m: "14.50",
                road_category: "obcinska_cesta",
                road_name: "Cesta v Gorice",
                nearest_public_road_m: "0.00",
              },
            ] as T[],
          }
        }
        if (text.includes("parcel_spatial_acts")) {
          return {
            rows: [
              {
                act_type: "OPPN",
                act_code: "OPPN-99",
                act_title: "Vič Zahod",
                status: "veljaven",
                municipality_code: "Ljubljana",
                intersect_share_pct: "100.00",
                uradni_list_ref: "Ur. l. RS, št. 5/2023",
              },
            ] as T[],
          }
        }

        return { rows: [] as T[] }
      },
    }

    const report = await buildParcelReport("10010000000500", {
      sql: mockSql,
      data: makeBaseInput(),
    })

    expect(report.waveB?.valuationRen?.generalizedValueEur).toBe(135000)
    expect(report.waveB?.roadAccess?.directPublicRoadFrontageM).toBe(14.5)
    expect(report.waveB?.spatialActs).toHaveLength(1)
  })
})
