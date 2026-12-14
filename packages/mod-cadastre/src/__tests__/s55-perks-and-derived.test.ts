import { describe, expect, it, vi } from "vitest"

import {
  ARSO_OUTSIDE_COVERAGE_LABEL_SL,
  ZCES2_CORRIDOR_WIDTHS_M,
  classifyHisaPermitRegime,
  classifyUtilityAccessibility,
  computeS55DerivedMetrics,
  evaluateArsoNoise,
  evaluateMopeEiz,
  evaluateTwoRowLegalization,
  evaluateZces2Corridors,
  fetchPvgisSolarYield,
  resolveRegimesAndMnenjedajalci,
  roundPvgisCoordKey,
} from "../index.js"

describe("S55 Data Perks & Zero-ETL Derived Metrics", () => {
  it("evaluates MOPE EIz matching on KO + stavba + del stavbe", () => {
    const res = evaluateMopeEiz(
      [
        {
          eizId: "EIZ-1001",
          koId: 9999,
          stavbaNum: 12,
          delStavbeNum: 3,
          stavbaEid: "100200300",
          delStavbeEid: "100200303",
          energyClass: "B2",
          heatingDemandKwhM2a: 34.5,
          validUntil: "2034-06-01",
        },
      ],
      { delStavbeEid: "100200303" }
    )
    expect(res.matched).toBe(true)
    expect(res.energyClass).toBe("B2")
    expect(res.heatingDemandKwhM2a).toBe(34.5)
    expect(res.summarySl).toContain("B2")
  })

  it("evaluates DRSI / DARS ZCes-2 corridors and auto-appends mnenjedajalci", () => {
    expect(ZCES2_CORRIDOR_WIDTHS_M).toEqual({
      AC: 40,
      HC: 25,
      G1_G2: 15,
      R1_R2_RT: 10,
      LC: 5,
    })

    const zces = evaluateZces2Corridors([
      {
        corridorId: "ac-a1",
        roadCategory: "AC",
        roadCode: "A1",
        operator: "DARS",
        corridorWidthM: 40,
        overlapsParcel: true,
        distanceM: 0,
      },
      {
        corridorId: "r1-210",
        roadCategory: "R1_R2_RT",
        roadCode: "R1-210",
        operator: "DRSI",
        corridorWidthM: 10,
        overlapsParcel: false,
        distanceM: 6.5,
      },
    ])

    expect(zces.affected).toBe(true)
    expect(zces.highestRoadCategory).toBe("AC")
    expect(zces.regimeRecords).toHaveLength(2)

    const unified = resolveRegimesAndMnenjedajalci(zces.regimeRecords)
    const codes = unified.mnenjedajalci.map((m) => m.authorityCode)
    expect(codes).toContain("DARS")
    expect(codes).toContain("DRSI")
  })

  it("fetches PVGIS v5.3 with DB cache, persists fresh results, and falls back gracefully on timeout", async () => {
    expect(roundPvgisCoordKey(46.051234, 14.506789).coordKey).toBe(
      "46.051_14.507"
    )

    // 1. Cache hit
    const cachedSql = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            annual_kwh_per_kwp: 1142.5,
            monthly_kwh_per_kwp: [40, 60, 100],
            optimal_slope_deg: 35,
            optimal_azimuth_deg: 0,
            horizon_used: true,
            source_version: "PVGIS-5.3",
          },
        ],
      }),
    }
    const cacheHit = await fetchPvgisSolarYield({
      lat: 46.0512,
      lon: 14.5068,
      sql: cachedSql,
    })
    expect(cacheHit.cached).toBe(true)
    expect(cacheHit.annualKwhPerKwp).toBe(1142.5)
    expect(cacheHit.fallbackUsed).toBe(false)

    // 2. Timeout / network failure graceful fallback
    const failingFetch = vi
      .fn()
      .mockRejectedValue(
        new DOMException("Aborted", "AbortError")
      ) as unknown as typeof fetch
    const fallbackRes = await fetchPvgisSolarYield({
      lat: 46.0512,
      lon: 14.5068,
      fetchImpl: failingFetch,
      timeoutMs: 3000,
    })
    expect(fallbackRes.fallbackUsed).toBe(true)
    expect(fallbackRes.annualKwhPerKwp).toBeNull()
  })

  it("reports explicit ARSO outside-coverage message instead of 0 dB and classifies WHO 55/45 dB", () => {
    const outside = evaluateArsoNoise({ inCoverage: false, contours: [] })
    expect(outside.status).toBe("outside_coverage")
    expect(outside.ldenDb).toBeNull()
    expect(outside.labelSl).toBe(ARSO_OUTSIDE_COVERAGE_LABEL_SL)

    const exceeded = evaluateArsoNoise({
      inCoverage: true,
      contours: [
        { noiseSource: "ceste", indicator: "L_den", dbLow: 60, dbHigh: 64 },
        { noiseSource: "ceste", indicator: "L_night", dbLow: 50, dbHigh: 54 },
      ],
    })
    expect(exceeded.status).toBe("mapped_exceeded")
    expect(exceeded.whoExceeded).toBe(true)
    expect(exceeded.whoClassSl).toBe("WHO 55/45 dB presežen")
  })

  it("enforces mutually exclusive 150. čl. GZ-1 vs 146.a čl. GZ-1C cutoffs with zero 2006 copy", () => {
    expect(classifyHisaPermitRegime({ yearBuilt: 1965 }).code).toBe(
      "GZ1_150_PRE_1967"
    )
    expect(
      classifyHisaPermitRegime({ yearBuilt: 1998, isSingleFamily: true }).code
    ).toBe("GZ1_150_SINGLE_FAMILY_PRE_2003")
    expect(
      classifyHisaPermitRegime({ yearBuilt: 2004, isSingleFamily: true }).code
    ).toBe("GZ1C_146A_PRE_2005")
    expect(classifyHisaPermitRegime({ yearBuilt: 2010 }).code).toBe(
      "POST_2005_REGULAR_GD"
    )

    const twoRow = evaluateTwoRowLegalization({
      archetype: "HISA",
      hasRegisteredBuilding: true,
      permitEvidenceSource: "unknown",
      buildingYear: 1995,
    })
    expect(twoRow.applicable).toBe(true)
    expect(JSON.stringify(twoRow)).not.toContain("pred letom 2006")
  })

  it("computes all PARCELA, HISA, STANOVANJE, KMETIJSKO/POSLOVNO and cross-archetype derived metrics", () => {
    expect(classifyUtilityAccessibility(0)).toBe("crosses")
    expect(classifyUtilityAccessibility(3.2)).toBe("adjacent")
    expect(classifyUtilityAccessibility(24)).toBe("near")
    expect(classifyUtilityAccessibility(120)).toBe("far")

    const metrics = computeS55DerivedMetrics({
      archetype: "STANOVANJE",
      areaM2: 650,
      existingFootprintM2: 180,
      existingBtpM2: 400,
      maxFz: 0.4,
      maxFi: 1,
      aminM2: 800,
      roadSegmentsTouching: 2,
      consolidationCandidateEids: ["EID-ADJ-1"],
      steepAreaShareGt15Pct: 12,
      steepAreaShareGt25Pct: 2,
      preemptionCount: 1,
      preemptionEarliestDeadlineDays: 15,
      utilities: [
        { kind: "vodovod", nearestDistanceM: 0 },
        { kind: "kanalizacija", nearestDistanceM: 4 },
      ],
      yearBuilt: 1978,
      heatedAreaM2: 68,
      pvgisAnnualKwhPerKwp: 1150,
      eizRecords: [
        {
          eizId: "EIZ-1",
          koId: 100,
          stavbaNum: 1,
          energyClass: "C",
          heatingDemandKwhM2a: 62,
          validUntil: "2033-01-01",
        },
      ],
      etnRentEurM2: 14.5,
      etnSaleEurM2: 3480,
      eurM2PercentileKo: 64,
      etnIqrEurM2: 420,
      etnMedianEurM2: 3500,
      netAreaM2: 75,
      usableAreaM2: 68,
      ancillaryAreaM2: 7,
      floorNumber: 4,
      hasElevator: false,
      zvetlConditionCount: 4,
      sharedBoundaryM: 18.5,
      zkzPreemptionApplies: true,
      zgPreemptionApplies: true,
      gerkActiveUseSharePct: 85,
      bonitetniIndex: 64,
    })

    expect(metrics.parcela.fzHeadroomM2).toBe(80)
    expect(metrics.parcela.cornerParcelFlag).toBe(true)
    expect(metrics.parcela.aminShortfallM2).toBe(150)
    expect(metrics.parcela.utilityAccessibility[0]?.accessClass).toBe("crosses")
    expect(metrics.parcela.utilityAccessibility[1]?.accessClass).toBe(
      "adjacent"
    )

    expect(metrics.hisa.annualHeatingCostEur).toBe(Math.round(62 * 68 * 0.14))
    expect(metrics.hisa.solarSelfSufficiencyPct).toBe(100)

    expect(metrics.stanovanje.grossRentalYieldPct).toBe(5)
    expect(metrics.stanovanje.paybackYears).toBe(20)
    expect(metrics.stanovanje.iqrMedianDispersion).toBe(0.12)
    expect(metrics.stanovanje.floorGe4NoElevator).toBe(true)
    expect(metrics.stanovanje.zvetl4ConditionRisk).toBe(true)
    expect(metrics.stanovanje.seismicEra).toContain("1964–1981")

    expect(metrics.kmetijskoPoslovno.zkzZgPreemptionStack).toEqual([
      "ZKZ 23. čl.",
      "ZG 47. čl.",
    ])
    expect(metrics.kmetijskoPoslovno.fiHeadroomM2).toBe(250)
    expect(metrics.crossArchetype.dataCompletenessPct).toBeGreaterThan(0)
    expect(
      metrics.crossArchetype.whatDataDoesNotCoverSl.length
    ).toBeGreaterThan(0)
  })
})
