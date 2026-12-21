import { describe, expect, it, vi } from "vitest"

import {
  evaluateDeepOpnCoverageMatrix,
  getDeepOpnEligibility,
} from "../opn/deep-opn-eligibility.js"

describe("getDeepOpnEligibility (Sprint A Track A3)", () => {
  it("fails closed with status=unknown when geoSql is null or throws", async () => {
    const nullRes = await getDeepOpnEligibility(null, ["1001"])
    expect(nullRes.status).toBe("unknown")

    const errRes = await getDeepOpnEligibility(
      {
        query: vi.fn().mockRejectedValue(new Error("connection timeout")),
      },
      ["1001"]
    )
    expect(errRes.status).toBe("unknown")
  })

  it("computes eligible vs ineligible on cache miss, upserts opn.parcel_eligibility, and reports partial for mixed bundles", async () => {
    const queryMock = vi
      .fn()
      // 1. cache lookup -> miss
      .mockResolvedValueOnce({ rows: [] })
      // 2. spatial compute -> 1001 eligible, 1002 park 10520 ineligible
      .mockResolvedValueOnce({
        rows: [
          {
            parcel_eid: "1001",
            has_parcel: true,
            has_geom: true,
            is_city_muni: true,
            is_park_10520: false,
            primary_eup_code: "TR-133",
            eup_codes: ["TR-133"],
            coverage_share: 1,
            intersection_area_m2: 500,
            verbatim_articles: 4,
          },
          {
            parcel_eid: "1002",
            has_parcel: true,
            has_geom: true,
            is_city_muni: true,
            is_park_10520: true,
            primary_eup_code: "CI-10",
            eup_codes: ["CI-10"],
            coverage_share: 0,
            intersection_area_m2: 0,
            verbatim_articles: 0,
          },
        ],
      })
      // 3 & 4. upserts
      .mockResolvedValue({ rows: [] })

    const res = await getDeepOpnEligibility({ query: queryMock }, [
      "1001",
      "1002",
    ])
    expect(res.status).toBe("partial")
    expect(res.coveredParcelEids).toEqual(["1001"])
    expect(res.uncoveredParcelEids).toEqual(["1002"])
    expect(res.perParcel[1]?.reasonCodes).toContain("PUBLIC_GREEN_10520")
  })

  it("refreshes stale opn.parcel_eligibility rows older than 24 hours", async () => {
    const queryMock = vi
      .fn()
      // 1. cache lookup -> stale row from 2026-12-15
      .mockResolvedValueOnce({
        rows: [
          {
            parcel_eid: "100100000278430787",
            dataset_version: "opn-v1",
            status: "ineligible",
            reason_codes: ["NO_VERBATIM_ARTICLES"],
            primary_eup_code: null,
            eup_codes: [],
            coverage_share: 0,
            verbatim_articles: 0,
            computed_at: "2026-12-15T00:00:00.000Z",
          },
        ],
      })
      // 2. recomputed spatial query -> now eligible
      .mockResolvedValueOnce({
        rows: [
          {
            parcel_eid: "100100000278430787",
            has_parcel: true,
            has_geom: true,
            is_city_muni: true,
            is_park_10520: false,
            primary_eup_code: "SS-1",
            eup_codes: ["SS-1"],
            coverage_share: 1,
            intersection_area_m2: 450,
            verbatim_articles: 3,
          },
        ],
      })
      // 3. upsert
      .mockResolvedValueOnce({ rows: [] })

    const res = await getDeepOpnEligibility({ query: queryMock }, [
      "100100000278430787",
    ])
    expect(res.status).toBe("eligible")
    expect(res.coveredParcelEids).toEqual(["100100000278430787"])
    expect(queryMock).toHaveBeenCalledTimes(3)
  })
})

describe("evaluateDeepOpnCoverageMatrix (unified >= 1 parcel rule)", () => {
  it("allows 1/5 parcels at 30% direct area with partial disclosure and no hard block", () => {
    const res = evaluateDeepOpnCoverageMatrix([
      { parcelEid: "p1", areaM2: 300, basis: "direct" },
      { parcelEid: "p2", areaM2: 200, basis: "no_eup" },
      { parcelEid: "p3", areaM2: 200, basis: "no_eup" },
      { parcelEid: "p4", areaM2: 150, basis: "superseding_act" },
      { parcelEid: "p5", areaM2: 150, basis: "ambiguous" },
    ])
    expect(res.sellable).toBe(true)
    expect(res.reason).toBe("ok")
    expect(res.requiresUncoveredAck).toBe(true)
    expect(res.lowCoverageNudge).toBe(false)
    expect(res.directAreaShare).toBe(0.3)
    expect(res.recommendedFallbackSku).toBeNull()
    expect(res.coveredParcelEids).toEqual(["p1"])
    expect(res.uncoveredParcelEids).toEqual(["p2", "p3", "p4", "p5"])
  })

  it("sets non-blocking lowCoverageNudge when partial coverage is below 20% area", () => {
    const res = evaluateDeepOpnCoverageMatrix([
      { parcelEid: "p1", areaM2: 100, basis: "direct" },
      { parcelEid: "p2", areaM2: 900, basis: "no_eup" },
    ])
    expect(res.sellable).toBe(true)
    expect(res.lowCoverageNudge).toBe(true)
    expect(res.directAreaShare).toBe(0.1)
    expect(res.recommendedFallbackSku).toBe("full_report")
  })
})
