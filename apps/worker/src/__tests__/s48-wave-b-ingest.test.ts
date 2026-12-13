import { describe, expect, it, vi } from "vitest"

import {
  ingestAkosTelecomCoverage,
  ingestEtnMarketMedians,
  ingestParcelAccessibility,
  ingestParcelLidarSolar,
} from "../wave-b-ingest.js"

describe("S48.1–S48.4 Wave B Worker Ingests", () => {
  it("S48.1: ingests GURS ETN medians with n >= 5 guard and CC BY 4.0 attribution", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestEtnMarketMedians({
      geoSql,
      transactions: [
        // Group A: n = 5 (published)
        {
          municipalityCode: "Ljubljana",
          koId: 1722,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 200,
        },
        {
          municipalityCode: "Ljubljana",
          koId: 1722,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 250,
        },
        {
          municipalityCode: "Ljubljana",
          koId: 1722,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 300,
        },
        {
          municipalityCode: "Ljubljana",
          koId: 1722,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 350,
        },
        {
          municipalityCode: "Ljubljana",
          koId: 1722,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 400,
        },
        // Group B: n = 3 (suppressed due to n < 5)
        {
          municipalityCode: "Kocevje",
          koId: 1600,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 50,
        },
        {
          municipalityCode: "Kocevje",
          koId: 1600,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 60,
        },
        {
          municipalityCode: "Kocevje",
          koId: 1600,
          propertyType: "stavbno",
          periodLabel: "2024-2026",
          pricePerM2Eur: 70,
        },
      ],
    })

    expect(res).toEqual({
      groupsProcessed: 2,
      publishedMedians: 1,
      suppressedSmallSamples: 1,
    })
    expect(calls).toHaveLength(2)
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.etn_market_medians")
    expect(calls[0]?.params?.[4]).toBe(5) // sample_count
    expect(calls[0]?.params?.[5]).toBe(300) // median_eur_m2
    expect(calls[0]?.params?.[8]).toBe("CC BY 4.0")

    expect(calls[1]?.params?.[4]).toBe(3) // sample_count
    expect(calls[1]?.params?.[5]).toBeNull() // suppressed median
    expect(calls[1]?.params?.[6]).toBeNull() // suppressed p25
    expect(calls[1]?.params?.[7]).toBeNull() // suppressed p75
    expect(calls[1]?.params?.[8]).toBe("CC BY 4.0")
  })

  it("S48.2: computes Valhalla travel times and gracefully falls back when offline", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const targets = [
      {
        parcelEid: "10010000000001",
        origin: { lat: 46.0569, lon: 14.5058 },
        school: { lat: 46.061, lon: 14.51 },
        kindergarten: { lat: 46.059, lon: 14.508 },
        motorway: { lat: 46.08, lon: 14.54 },
        healthCenter: { lat: 46.055, lon: 14.52 },
      },
    ]

    // 1. Online Valhalla
    const fetchOnline = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ trip: { summary: { time: 420 } } }),
    } as Response)

    const onlineRes = await ingestParcelAccessibility({
      geoSql,
      targets,
      valhallaUrl: "http://localhost:8002",
      fetchFn: fetchOnline as unknown as typeof fetch,
    })
    expect(onlineRes.processed).toBe(1)
    expect(onlineRes.routerEngineCounts.valhalla).toBe(1)
    expect(calls[0]?.params?.[1]).toBe(7) // 420s = 7.0 min
    expect(calls[0]?.params?.[5]).toBe("valhalla")

    // 2. Offline Valhalla + OSRM -> graceful fallback
    const fetchOffline = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    const warn = vi.fn()
    const offlineRes = await ingestParcelAccessibility({
      geoSql,
      targets,
      valhallaUrl: "http://localhost:8002",
      osrmUrl: "http://localhost:5000",
      fetchFn: fetchOffline as unknown as typeof fetch,
      logger: { info: vi.fn(), warn },
    })

    expect(offlineRes.processed).toBe(1)
    expect(offlineRes.routerEngineCounts.haversine_fallback).toBe(1)
    expect(warn).toHaveBeenCalled()
    expect(calls[1]?.params?.[5]).toBe("haversine_fallback")
    expect(typeof calls[1]?.params?.[1]).toBe("number")
  })

  it("S48.3: computes LiDAR/DMR >15% and >25% slope shares and roof PV kWp", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const res = await ingestParcelLidarSolar({
      geoSql,
      parcels: [
        {
          parcelEid: "10010000000002",
          slopeSamplesPct: [5, 10, 18, 22, 30], // 3/5 = 60% >15%, 1/5 = 20% >25%
          roofAreaM2: 100, // 100 * 0.6 * 0.2 = 12 kWp
          solarIrradianceKwhM2Yr: 1210,
        },
      ],
    })

    expect(res).toEqual({ processed: 1 })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.parcel_lidar_solar")
    expect(calls[0]?.params).toEqual(["10010000000002", 60, 20, 12, 1210])
  })

  it("S48.4: ingests AKOS FTTH optical broadband coverage into cadastre.parcel_telecom", async () => {
    const calls: { text: string; params?: readonly unknown[] }[] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      calls.push({ text, params })

      return []
    }

    const csvText = [
      "eid;ftth;mbps;operaterji;datum",
      "10010000000001;da;1000;3;2026-12-01",
      "10010000000002;ne;0;0;2026-12-01",
    ].join("\n")

    const res = await ingestAkosTelecomCoverage({ geoSql, csvText })
    expect(res).toEqual({ processed: 2, ftthAvailableCount: 1 })
    expect(calls[0]?.text).toContain("INSERT INTO cadastre.parcel_telecom")
    expect(calls[0]?.params).toEqual([
      "10010000000001",
      true,
      1000,
      3,
      "2026-12-01",
    ])
    expect(calls[1]?.params).toEqual([
      "10010000000002",
      false,
      null,
      0,
      "2026-12-01",
    ])
  })
})
