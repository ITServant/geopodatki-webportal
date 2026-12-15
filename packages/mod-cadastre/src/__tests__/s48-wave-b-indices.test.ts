import { describe, expect, it } from "vitest"

import {
  PARCEL_REPORT_ALGO_VERSION,
  ParcelReportV1Schema,
  WAVE_B_ALGO_VERSION,
  WAVE_B_PUBLISHED_FORMULAS,
  applyEtnSampleGuard,
  buildParcelReport,
  computeCanonicalMergedFz,
  computeWaveBCompositeIndices,
  type BuildParcelReportDataInput,
} from "../index.js"

function makeBaseInput(
  overrides?: Partial<BuildParcelReportDataInput>
): BuildParcelReportDataInput {
  return {
    snapshotId: "gurs-kn-2026-12",
    eid: "10010000000099",
    koId: 1722,
    koName: "Vižmarje",
    parcelNumber: "100/1",
    municipality: "Ljubljana",
    areaOfficialM2: 650,
    areaGeomM2: 650,
    centroidD96TM: [461200, 105400],
    boundaryStatus: "UREJENA",
    geometry: {
      maxInscribedRectWM: 16,
      maxInscribedRectHM: 12,
      maxInscribedRectAreaM2: 192,
      rectFillPct: 72,
      elongation: 1.33,
      orientationDeg: 0,
      existingFz: 0.15,
      obstojecFzPct: 15,
    },
    terrain: {
      elevM: 302,
      slopeDeg: 2.5,
      aspect: "S",
    },
    utilities: [
      {
        parcelEid: "10010000000099",
        kind: "road",
        nearestDistanceM: 0,
        isUnderground: false,
        operator: "MOL",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000099",
        kind: "water",
        nearestDistanceM: 4,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000099",
        kind: "electricity",
        nearestDistanceM: 6,
        isUnderground: true,
        operator: "Elektro Ljubljana",
        opuscenost: false,
      },
      {
        parcelEid: "10010000000099",
        kind: "wastewater",
        nearestDistanceM: 8,
        isUnderground: true,
        operator: "VO-KA",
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
    ],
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

describe("S48.1 & S48.5 — ETN n >= 5 Guard & Wave B Composite Indices", () => {
  it("suppresses ETN medians when sampleCount < 5 and preserves them when n >= 5", () => {
    const thin = applyEtnSampleGuard({
      municipalityCode: "Ljubljana",
      koId: 1722,
      propertyType: "nezazidano_stavbno_zemljisce",
      periodLabel: "2024-2026",
      sampleCount: 4,
      medianEurM2: 310,
      p25EurM2: 260,
      p75EurM2: 360,
    })
    expect(thin.suppressedDueToSmallSample).toBe(true)
    expect(thin.medianEurM2).toBeNull()
    expect(thin.p25EurM2).toBeNull()
    expect(thin.p75EurM2).toBeNull()
    expect(thin.sourceLicense).toBe("CC BY 4.0")

    const valid = applyEtnSampleGuard({
      municipalityCode: "Ljubljana",
      koId: 1722,
      propertyType: "nezazidano_stavbno_zemljisce",
      periodLabel: "2024-2026",
      sampleCount: 5,
      medianEurM2: 310,
      p25EurM2: 260,
      p75EurM2: 360,
    })
    expect(valid.suppressedDueToSmallSample).toBe(false)
    expect(valid.medianEurM2).toBe(310)
    expect(valid.p25EurM2).toBe(260)
    expect(valid.p75EurM2).toBe(360)
    expect(valid.sourceLicense).toBe("CC BY 4.0")
  })

  it("computes deterministic 0-100 composite indices with transparent inputs", () => {
    expect(WAVE_B_PUBLISHED_FORMULAS).toHaveLength(3)

    const highIndices = computeWaveBCompositeIndices({
      areaOfficialM2: 650,
      boundaryStatus: "UREJENA",
      nrpBreakdown: [
        {
          nrpCode: "SS",
          nrpLabel: "Stanovanjske",
          eupCode: "VI-10",
          sharePct: 100,
        },
      ],
      utilityDistances: [
        {
          kind: "road",
          nearestDistanceM: 0,
          sharedBoundaryM: 12,
          intersects: true,
          isUnderground: false,
          operator: null,
          opuscenost: false,
        },
        {
          kind: "water",
          nearestDistanceM: 5,
          sharedBoundaryM: null,
          intersects: false,
          isUnderground: true,
          operator: null,
          opuscenost: false,
        },
        {
          kind: "electricity",
          nearestDistanceM: 5,
          sharedBoundaryM: null,
          intersects: false,
          isUnderground: true,
          operator: null,
          opuscenost: false,
        },
        {
          kind: "wastewater",
          nearestDistanceM: 10,
          sharedBoundaryM: null,
          intersects: false,
          isUnderground: true,
          operator: null,
          opuscenost: false,
        },
        {
          kind: "gas",
          nearestDistanceM: null,
          sharedBoundaryM: null,
          intersects: false,
          isUnderground: null,
          operator: null,
          opuscenost: false,
        },
        {
          kind: "telecom",
          nearestDistanceM: 5,
          sharedBoundaryM: null,
          intersects: false,
          isUnderground: true,
          operator: null,
          opuscenost: false,
        },
      ],
      hazardClasses: [],
      derivedMetrics: {
        fzHeadroomM2: 260,
        maxBtpM2: 520,
        buildableEnvelopeWM: 16,
        buildableEnvelopeHM: 12,
        buildableEnvelopeAreaM2: 192,
        setbackAppliedM: 4,
        roadFrontageM: 12,
        isCornerParcel: false,
        landlockedRisk: false,
        shapeCompactness: 0.78,
        radonZone: "nizka",
        dataCompletenessPct: 100,
        multiParcelBuilding: false,
        linkedParcelEids: [],
      },
      accessibility: {
        walkSchoolMin: 8,
        walkKindergartenMin: 6,
        driveMotorwayMin: 5,
        driveHealthCenterMin: 10,
        routerEngine: "valhalla",
      },
      lidarSolar: {
        slopeGt15Pct: 0,
        slopeGt25Pct: 0,
        estimatedRoofPvKwp: 12,
        solarIrradianceKwhM2Yr: 1180,
      },
      telecom: {
        ftthAvailable: true,
        maxDownMbps: 1000,
        providerCount: 3,
        akosSnapshotDate: "2026-12-01",
      },
    })

    expect(highIndices[0].score).toBe(100)
    expect(highIndices[1].score).toBe(100)
    expect(highIndices[2].score).toBe(100)

    const lowIndices = computeWaveBCompositeIndices({
      areaOfficialM2: 1000,
      boundaryStatus: "NEUREJENA",
      nrpBreakdown: [
        {
          nrpCode: "K1",
          nrpLabel: "Najboljša kmetijska",
          eupCode: null,
          sharePct: 100,
        },
      ],
      utilityDistances: [],
      hazardClasses: [
        {
          domain: "flood",
          rawCode: "HQ10",
          severityRank: 4,
          probabilityClass: "Q10",
          labelSl: "Pogosta poplavna nevarnost (Q10)",
          intersectAreaM2: 500,
          intersectSharePct: 50,
          polygonCount: 1,
        },
        {
          domain: "landslide",
          rawCode: "NUV4",
          severityRank: 4,
          probabilityClass: "visoka",
          labelSl: "Visoka plazljivost",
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
          intersectAreaM2: 1000,
          intersectSharePct: 100,
          polygonCount: 1,
        },
      ],
      derivedMetrics: {
        fzHeadroomM2: 0,
        maxBtpM2: 0,
        buildableEnvelopeWM: 0,
        buildableEnvelopeHM: 0,
        buildableEnvelopeAreaM2: 0,
        setbackAppliedM: 4,
        roadFrontageM: 0,
        isCornerParcel: false,
        landlockedRisk: true,
        shapeCompactness: 0.3,
        radonZone: "visoka",
        dataCompletenessPct: 50,
        multiParcelBuilding: false,
        linkedParcelEids: [],
      },
      lidarSolar: {
        slopeGt15Pct: 80,
        slopeGt25Pct: 60,
        estimatedRoofPvKwp: 0,
        solarIrradianceKwhM2Yr: 950,
      },
      accessibility: null,
      telecom: null,
    })

    expect(lowIndices[0].score).toBe(4) // 2 (terrain) + 2 (boundary)
    expect(lowIndices[1].score).toBe(0)
    expect(lowIndices[2].score).toBe(10) // 100 - 40 - 25 - 15 - 10
  })

  it("populates ParcelReportV1 with algoVersion = wave_b_v1 from SQL Wave B tables", async () => {
    expect(PARCEL_REPORT_ALGO_VERSION).toBe("wave_b_v2")
    expect(WAVE_B_ALGO_VERSION).toBe("wave_b_v2")

    const sql = {
      query: async <T = Record<string, unknown>>(
        text: string
      ): Promise<{ rows: T[] }> => {
        if (text.includes("FROM cadastre.etn_market_medians")) {
          return {
            rows: [
              {
                municipality_code: "Ljubljana",
                ko_id: 1722,
                property_type: "nezazidano_stavbno_zemljisce",
                period_label: "2024-2026",
                sample_count: 14,
                median_eur_m2: "345.50",
                p25_eur_m2: "290.00",
                p75_eur_m2: "410.00",
                source_license: "CC BY 4.0",
              },
            ] as unknown as T[],
          }
        }
        if (text.includes("FROM cadastre.parcel_accessibility")) {
          return {
            rows: [
              {
                walk_school_min: "9.5",
                walk_kindergarten_min: "7.0",
                drive_motorway_min: "6.5",
                drive_health_center_min: "11.0",
                router_engine: "valhalla",
              },
            ] as unknown as T[],
          }
        }
        if (text.includes("FROM cadastre.parcel_lidar_solar")) {
          return {
            rows: [
              {
                slope_gt_15_pct: "5.0",
                slope_gt_25_pct: "0.0",
                estimated_roof_pv_kwp: "10.8",
                solar_irradiance_kwh_m2_yr: "1195.0",
              },
            ] as unknown as T[],
          }
        }
        if (text.includes("FROM cadastre.parcel_telecom")) {
          return {
            rows: [
              {
                ftth_available: true,
                max_down_mbps: 1000,
                provider_count: 2,
                akos_snapshot_date: "2026-12-01",
              },
            ] as unknown as T[],
          }
        }

        return { rows: [] }
      },
    }

    const report = await buildParcelReport("10010000000099", {
      sql,
      data: makeBaseInput(),
    })

    const parsed = ParcelReportV1Schema.parse(report)
    expect(parsed.algoVersion).toBe("wave_b_v2")
    expect(parsed.waveB?.algoVersion).toBe("wave_b_v2")
    expect(parsed.waveB?.etnMarketMedian?.medianEurM2).toBe(345.5)
    expect(parsed.waveB?.etnMarketMedian?.suppressedDueToSmallSample).toBe(
      false
    )
    expect(parsed.waveB?.accessibility?.routerEngine).toBe("valhalla")
    expect(parsed.waveB?.lidarSolar?.estimatedRoofPvKwp).toBe(10.8)
    expect(parsed.waveB?.telecom?.ftthAvailable).toBe(true)
    expect(parsed.waveB?.compositeIndices).toHaveLength(3)
  })

  it("S64b: computes canonical merged FZ with deduplicated buildings and clamps composite sub-scores", () => {
    const fz = computeCanonicalMergedFz([
      {
        areaOfficialM2: 500,
        buildings: [{ stavbaEid: "b1", areaM2: 120 }],
      },
      {
        areaOfficialM2: 500,
        buildings: [
          { stavbaEid: "b1", areaM2: 120 },
          { stavbaEid: "b2", areaM2: 80 },
        ],
      },
    ])
    expect(fz.totalAreaM2).toBe(1000)
    expect(fz.buildingFootprintM2).toBe(200)
    expect(fz.fzPct).toBe(20)

    const [gradbeni] = computeWaveBCompositeIndices({
      areaOfficialM2: 1000,
      boundaryStatus: "UREJENA",
      nrpBreakdown: [
        { nrpCode: "SSse", nrpLabel: "Stanovanja", sharePct: 100 },
      ],
      utilityDistances: [],
      hazardClasses: [],
      derivedMetrics: null,
      existingFz: 0.2,
      elevM: null,
      slopeDeg: null,
      lidarSolar: null,
    })
    for (const inp of gradbeni.inputs) {
      expect(inp.earnedPts).toBeLessThanOrEqual(inp.weightPts)
      expect(inp.earnedPts).toBeGreaterThanOrEqual(0)
    }
    const fzInput = gradbeni.inputs.find((i) => i.key === "fz_headroom")
    expect(fzInput?.available).toBe(true)
    expect(fzInput?.earnedPts).toBeGreaterThan(0)
    const terrainInput = gradbeni.inputs.find(
      (i) => i.key === "terrain_suitability"
    )
    expect(terrainInput?.available).toBe(false)
    expect(terrainInput?.earnedPts).toBe(0)
  })
})
