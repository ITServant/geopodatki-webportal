import { describe, expect, it, vi } from "vitest"

import {
  computeParcelGeometryMetrics,
  FeatureFlaggedUrszrAdapter,
  filterActiveUtilities,
  ingestGursSnapshot,
  PhotonFallbackClient,
  resolveParcelTerrain,
  runDeriveStageAndActivate,
  sanitizeLayerRow,
} from "../index.js"

describe("Sprint S1 adapters, GURS ETL & derive stage", () => {
  it("returns null civil-protection fields when URSZR_HAZARDS_ENABLED is false", async () => {
    const adapter = new FeatureFlaggedUrszrAdapter({ enabled: false })
    const result = await adapter.lookupByParcel("1001000001")

    expect(result).toEqual({
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
      sevesoZone: null,
    })
  })

  it("returns [] from PhotonFallbackClient when baseUrl is unset or unreachable", async () => {
    const unconfigured = new PhotonFallbackClient()
    expect(await unconfigured.search("Ljubljana")).toEqual([])

    const failingFetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    const unreachable = new PhotonFallbackClient({
      baseUrl: "http://192.168.200.209:2322",
      timeoutMs: 50,
      fetchFn: failingFetch as unknown as typeof fetch,
    })
    expect(await unreachable.search("Bežigrad")).toEqual([])
    expect(failingFetch).toHaveBeenCalledTimes(1)
  })

  it("parses Photon hits cleanly when reachable", async () => {
    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [14.5058, 46.0569] },
            properties: {
              name: "Prešernov trg",
              city: "Ljubljana",
              postcode: "1000",
              osm_type: "W",
              osm_id: 12345,
            },
          },
        ],
      }),
    })
    const client = new PhotonFallbackClient({
      baseUrl: "http://192.168.200.209:2322",
      fetchFn: okFetch as unknown as typeof fetch,
    })
    const hits = await client.search("Prešernov trg", 3)

    expect(hits).toEqual([
      {
        name: "Prešernov trg",
        street: null,
        housenumber: null,
        placeType: null,
        city: "Ljubljana",
        postcode: "1000",
        lon: 14.5058,
        lat: 46.0569,
        osmType: "W",
        osmId: 12345,
      },
    ])
  })

  it("rejects PII columns in sanitizeLayerRow and filters to allowlist", () => {
    expect(() =>
      sanitizeLayerRow("NEP_PARCELE", {
        eid: "1001",
        lastnik_naziv: "Janez Novak",
      })
    ).toThrow(/PII tripwire/)

    const clean = sanitizeLayerRow("NEP_PARCELE", {
      eid: "1001",
      ko_id: 1722,
      extra_ignored_field: "drop-me",
    })
    expect(clean).toEqual({ eid: "1001", ko_id: 1722 })
  })

  it("computes derive geometry math, GERK slope fallback, and opuscenost = false filter", () => {
    const geom = computeParcelGeometryMetrics({
      areaGeomM2: 500,
      footprintAreaM2: 125,
      rectW: 20,
      rectH: 10,
      elongation: 2,
      orientationDeg: 45,
    })
    expect(geom).toEqual({
      maxInscribedRectWM: 20,
      maxInscribedRectHM: 10,
      maxInscribedRectAreaM2: 200,
      rectFillPct: 40,
      elongation: 2,
      orientationDeg: 45,
      existingFz: 0.25,
      obstojecFzPct: 25,
    })

    const terrain = resolveParcelTerrain({
      dmrElevM: 310,
      dmrSlopeDeg: null,
      dmrAspect: "JV",
      gerkNagibAvg: 4.8,
    })
    expect(terrain.slopeDeg).toBe(4.8)

    const active = filterActiveUtilities([
      {
        parcelEid: "1001",
        kind: "water",
        nearestDistanceM: 3,
        isUnderground: true,
        operator: "VO-KA",
        opuscenost: false,
      },
      {
        parcelEid: "1001",
        kind: "gas",
        nearestDistanceM: 5,
        isUnderground: true,
        operator: "Legacy",
        opuscenost: true,
      },
    ])
    expect(active).toHaveLength(1)
    expect(active[0]?.kind).toBe("water")
  })

  it("stages GURS snapshot and runs derive + activate_snapshot()", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async (text: string) => {
        queries.push(text)

        return { rows: [] }
      },
    }

    const res = await ingestGursSnapshot(mockSql, {
      snapshotId: "snap-2026-12",
      source: "GURS_KN",
      releaseDate: "2026-12-06",
      checksumSha256: "abc123",
      parcels: [
        {
          eid: "1001",
          ko_id: 1722,
          ko_name: "Bežigrad",
          parcel_number: "123/4",
          municipality: "Ljubljana",
          area_official_m2: 500,
          area_geom_m2: 500,
          boundary_status: "UREJENA",
          centroid_d96_x: 462500,
          centroid_d96_y: 102300,
          geom_wkt: "MULTIPOLYGON(((0 0,10 0,10 10,0 10,0 0)))",
        },
      ],
      buildings: [],
      buildingParts: [],
      houseNumbers: [],
      zoningNrp: [],
      restrictions: [],
      historyDeltas: [],
    })

    await runDeriveStageAndActivate(mockSql, "snap-2026-12")

    expect(res.stagedCounts.parcels).toBe(1)
    expect(queries.some((q) => q.includes("cadastre_stg.parcels"))).toBe(true)
    expect(
      queries.some((q) => q.includes("cadastre_meta.activate_snapshot($1)"))
    ).toBe(true)
  })
})
