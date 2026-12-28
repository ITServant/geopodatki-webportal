import { describe, expect, it, vi } from "vitest"

import {
  buildBonitetaStatementSl,
  buildConsentZoneStatementSl,
  buildRegimeZoneStatementSl,
  FORBIDDEN_J3A_J2_PHRASES_SL,
  J2_ZMVN1_DISCLAIMER_SL,
  lookupEvValuationWithFallback,
  type GeoSqlLike,
} from "../parcel-j3a-j2"

describe("J-Alpha-3: EV fallback lookup & strict legal phrasing", () => {
  it("matches EV valuation by eid first", async () => {
    const query = vi.fn(async () => ({
      rows: [
        {
          eid: "1001",
          ko_id: 1727,
          parcel_no: "50/1",
          model_code: "PPL",
          value_level: "10",
          generalized_value_eur: "125000.00",
          value_eur_m2: "125.00",
          ref_date: "2025-01-01",
          datum_stanja: "2025-05-13",
          pipeline_run_id: "00000000-0000-0000-0000-000000000001",
          subject_type: "parcel" as const,
          model_breakdown: [],
        },
      ],
    }))

    const res = await lookupEvValuationWithFallback(
      { query } as unknown as GeoSqlLike,
      { eid: "1001", koId: 1727, parcelNo: "50/1" }
    )

    expect(query).toHaveBeenCalledTimes(1)
    expect(res.matchMethod).toBe("eid")
    expect(res.generalizedValueEur).toBe(125000)
    expect(res.provenance.datumStanja).toBe("2025-05-13")
  })

  it("falls back to (ko_id, parcel_no) when eid misses", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "1000-old",
            ko_id: 1727,
            parcel_no: "50/2",
            model_code: "HIS",
            value_level: "14",
            generalized_value_eur: "210000",
            value_eur_m2: null,
            ref_date: "2025-01-01",
            datum_stanja: null,
            pipeline_run_id: null,
            subject_type: "parcel" as const,
            model_breakdown: [],
          },
        ],
      })

    const res = await lookupEvValuationWithFallback(
      { query } as unknown as GeoSqlLike,
      { eid: "9999-split", koId: 1727, parcelNo: "50/2" }
    )

    expect(query).toHaveBeenCalledTimes(2)
    expect(res.matchMethod).toBe("ko_parcel_no")
    expect(res.provenance.datumStanja).toBe("ni podatka")
  })

  it("emits strictly factual statements with zero forbidden legal conclusions", () => {
    const allCopy = [
      buildConsentZoneStatementSl("Odlok 12/2020"),
      buildRegimeZoneStatementSl("N+N+GVM+N"),
      buildBonitetaStatementSl(53),
      J2_ZMVN1_DISCLAIMER_SL,
    ]
      .join(" ")
      .toLowerCase()

    for (const forbidden of FORBIDDEN_J3A_J2_PHRASES_SL) {
      expect(allCopy).not.toContain(forbidden)
    }
    expect(allCopy).toContain("zmvn-1")
    expect(allCopy).toContain("1. 1. 2025")
  })
})
