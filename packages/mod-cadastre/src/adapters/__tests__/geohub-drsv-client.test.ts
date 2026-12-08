import { describe, expect, it, vi } from "vitest"

import {
  GEOHUB_DRSV_LAYERS,
  normalizeOcZan,
  resolveDrsvAndMkHazards,
  type GeoSqlClient,
} from "../geohub-drsv-client.js"

describe("geohub-drsv-client (EPSG:3794)", () => {
  it("normalizes OC_ZAN across Double (4016) and String (4018)", () => {
    expect(normalizeOcZan(3)).toBe(3)
    expect(normalizeOcZan("7")).toBe(7)
    expect(normalizeOcZan("")).toBeNull()
    expect(normalizeOcZan(null)).toBeNull()
  })

  it("parses flood (4018 string OC_ZAN), GeoZS 250m buffer point (4403), and writes/reads cache", async () => {
    const cacheRows: Record<string, unknown>[] = []
    const geoSql: GeoSqlClient = {
      query: vi.fn(async (text: string, params?: unknown[]) => {
        if (text.includes("FROM cadastre.drsv_hazards_cache")) {
          return { rows: cacheRows as never[] }
        }
        if (text.includes("INSERT INTO cadastre.drsv_hazards_cache")) {
          cacheRows.push({
            service_layer_key: params?.[1],
            hazard_domain: params?.[2],
            severity_rank: params?.[3],
            source_object_id: params?.[4],
            label_sl: params?.[5],
            intersect_area_m2: params?.[6],
            intersect_share_pct: params?.[7],
            nearest_distance_m: params?.[8],
            attributes_json: JSON.parse(String(params?.[9] ?? "{}")),
          })
        }

        return { rows: [] }
      }),
    }

    const subsetLayers = GEOHUB_DRSV_LAYERS.filter((l) =>
      ["drsv_flood_catastrophic_4018", "drsv_landslide_geozs_4403"].includes(
        l.key
      )
    )

    const mockFetch = vi.fn(async (input: string | URL) => {
      const u = String(input)
      if (u.includes("/4018/query")) {
        return Response.json(
          {
            features: [
              {
                attributes: {
                  OBJECTID: 12,
                  ZR_ID: "24",
                  ZR_IME: "Zelo redke poplave",
                  KAT_NEV: "flood",
                  OC_ZAN: "7",
                },
                geometry: {
                  rings: [
                    [
                      [459870, 100590],
                      [459910, 100590],
                      [459910, 100625],
                      [459870, 100625],
                      [459870, 100590],
                    ],
                  ],
                },
              },
            ],
          },
          { status: 200 }
        )
      }
      if (u.includes("/4403/query")) {
        return Response.json(
          {
            features: [
              {
                attributes: {
                  ST_ID: 5248,
                  LETO_TP: 2024,
                  OB_UIME: "Ljubljana",
                  PO_OPIS1: "Plaz",
                },
                geometry: {
                  x: 459989.03,
                  y: 100607.03,
                },
              },
            ],
          },
          { status: 200 }
        )
      }

      return Response.json({ features: [] }, { status: 200 })
    }) as unknown as typeof fetch

    const first = await resolveDrsvAndMkHazards({
      geoSql,
      parcelEid: "100100000277540800",
      parcelAreaM2: 494,
      centroidD96TM: [459889.03, 100607.03],
      fetchFn: mockFetch,
      layers: subsetLayers,
    })

    expect(first.status).toBe("ok")
    expect(first.fromCache).toBe(false)
    expect(first.items).toHaveLength(2)

    const floodItem = first.items.find(
      (i) => i.serviceLayerKey === "drsv_flood_catastrophic_4018"
    )
    expect(floodItem?.ocZanNormalized).toBe(7)
    expect(floodItem?.intersectAreaM2).toBeGreaterThan(0)

    const geozsItem = first.items.find(
      (i) => i.serviceLayerKey === "drsv_landslide_geozs_4403"
    )
    expect(geozsItem?.nearestDistanceM).toBe(100)
    expect(geozsItem?.detailSl).toBe("Plaz (2024)")

    // Second call must hit cache without calling fetchFn
    const second = await resolveDrsvAndMkHazards({
      geoSql,
      parcelEid: "100100000277540800",
      parcelAreaM2: 494,
      centroidD96TM: [459889.03, 100607.03],
      fetchFn: mockFetch,
      layers: subsetLayers,
    })

    expect(second.status).toBe("ok")
    expect(second.fromCache).toBe(true)
    expect(second.items).toHaveLength(2)
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it("degrades gracefully with status 'vir_nedosegljiv' when all layers time out", async () => {
    const subsetLayers = GEOHUB_DRSV_LAYERS.slice(0, 2)
    const failingFetch = vi.fn(async () => {
      throw new DOMException("Timed out", "TimeoutError")
    }) as unknown as typeof fetch

    const res = await resolveDrsvAndMkHazards({
      geoSql: null,
      parcelEid: "100100000277540800",
      parcelAreaM2: 494,
      centroidD96TM: [459889.03, 100607.03],
      fetchFn: failingFetch,
      layers: subsetLayers,
    })

    expect(res.status).toBe("vir_nedosegljiv")
    expect(res.items).toEqual([])
    expect(res.failedLayers).toHaveLength(2)
  })
})
