import { describe, expect, it, vi } from "vitest"

import { getDeepOpnEligibility } from "../opn/deep-opn-eligibility.js"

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
