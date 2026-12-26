import { describe, expect, it } from "vitest"

import {
  computePublicRoadFrontage,
  ingestGursValuationRen,
  ingestMnvpOppnDpn,
  ingestNapGtfsTransit,
} from "../s50-open-datasets-ingest.js"

describe("S50 Open Datasets Worker Ingests", () => {
  it("S50.1: ingests GURS REN valuation CSV and handles offline feeds gracefully", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestGursValuationRen({
      geoSql,
      csvText: [
        "eid;ko_id;parcel_no;valuation_zone;generalized_value_eur;value_eur_m2;reference_year",
        "10010000000500;1736;412/3;LJ-Z-14;142000;236.67;2025",
      ].join("\n"),
    })

    expect(res).toEqual({ processed: 1, offlineFallback: false })
    expect(calls[0]?.text).toContain(
      "INSERT INTO cadastre.parcel_valuation_ren"
    )
    expect(calls[0]?.params?.[7]).toBe(
      "GURS EV/REN (GURS — Splošni pogoji, ZMVN-1)"
    )

    const offlineRes = await ingestGursValuationRen({
      geoSql,
      renUrl: "http://127.0.0.1:1/unreachable.csv",
      fetchFn: async () => {
        throw new Error("ECONNREFUSED")
      },
    })
    expect(offlineRes).toEqual({ processed: 0, offlineFallback: true })
  })

  it("S50.2: computes public road frontage and detects brez_neposrednega_stika", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await computePublicRoadFrontage({
      geoSql,
      targets: [
        {
          eid: "10010000000500",
          directPublicRoadFrontageM: 18.2,
          roadCategory: "obcinska_cesta",
          roadName: "Tržaška cesta",
        },
        {
          eid: "10010000000501",
          directPublicRoadFrontageM: 0,
          nearestPublicRoadM: 32,
        },
      ],
    })

    expect(res).toEqual({
      processed: 2,
      noDirectContactCount: 1,
      offlineFallback: false,
    })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.parcel_road_access")
    expect(calls[1]?.params?.[2]).toBe("brez_neposrednega_stika")
  })

  it("S50.3: ingests NAP GTFS transit stops and computes nearest walk minutes & departures", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestNapGtfsTransit({
      geoSql,
      stops: [
        {
          stopName: "Vič P+R",
          lat: 46.0405,
          lon: 14.4812,
          mode: "bus",
          dailyDepartures: 45,
        },
        {
          stopName: "Ljubljana Tivoli",
          lat: 46.054,
          lon: 14.496,
          mode: "rail",
          dailyDepartures: 20,
        },
      ],
      targets: [
        {
          parcelEid: "10010000000500",
          origin: { lat: 46.0398, lon: 14.4805 },
        },
      ],
    })

    expect(res).toEqual({ processed: 1, offlineFallback: false })
    expect(calls[0]?.text).toContain(
      "INSERT INTO cadastre.parcel_accessibility"
    )
    expect(calls[0]?.params?.[1]).toBe("Vič P+R")
    expect(calls[0]?.params?.[2]).toBe("bus")
    expect(Number(calls[0]?.params?.[3])).toBeGreaterThanOrEqual(1)
    expect(calls[0]?.params?.[4]).toBe(45)
  })

  it("S50.4: ingests MNVP OPPN/DPN spatial acts and handles offline WFS gracefully", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestMnvpOppnDpn({
      geoSql,
      records: [
        {
          eid: "10010000000500",
          actType: "OPPN",
          actCode: "OPPN-112",
          actTitle: "Stanovanjska soseska Vič jug",
          status: "veljaven",
          municipalityCode: "Ljubljana",
          intersectSharePct: 100,
          uradniListRef: "Ur. l. RS, št. 42/2021",
        },
      ],
    })

    expect(res).toEqual({ processed: 1, offlineFallback: false })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.parcel_spatial_acts")

    const offlineRes = await ingestMnvpOppnDpn({
      geoSql,
      mnvpWfsUrl: "http://127.0.0.1:1/wfs",
      fetchFn: async () => new Response("", { status: 503 }),
    })
    expect(offlineRes).toEqual({ processed: 0, offlineFallback: true })
  })
})
