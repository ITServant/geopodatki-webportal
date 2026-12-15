import { afterEach, describe, expect, it, vi } from "vitest"

import * as geoDb from "../geo-db"
import {
  searchAddressSuggestions,
  searchStructuredHouseSuggestions,
} from "../geo-summary"
import {
  isUnconfirmedHouseLookup,
  lookupParcelByCoords,
  lookupParcelByStavba,
  searchGursWfsAddresses,
} from "../gurs-wfs"

describe("deterministic GURS address-to-parcel resolution pipeline", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("parses postal code + city in searchGursWfsAddresses without breaking CQL filter", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              ULICA_NAZIV: "Prešernova cesta",
              HS_STEVILKA: 10,
              HS_DODATEK: null,
              POSTNI_OKOLIS_SIFRA: 1000,
              POSTNI_OKOLIS_NAZIV: "Ljubljana",
              NASELJE_NAZIV: "Ljubljana",
              OBCINA_NAZIV: "Ljubljana",
              E: 461520,
              N: 100510,
              KO_ID: 9999,
              ST_STAVBE: 42,
              EID_STAVBA: "100200000999999042",
            },
          },
        ],
      })
    )

    const hits = await searchGursWfsAddresses(
      "Prešernova cesta 10, 1000 Ljubljana",
      5
    )

    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      source: "gurs",
      kind: "house",
      street: "Prešernova cesta",
      housenumber: "10",
      koId: 9999,
      stStavbe: "42",
      stavbaEid: "100200000999999042",
    })
    const calledUrl = decodeURIComponent(
      String(fetchSpy.mock.calls[0]?.[0] ?? "")
    )
    expect(calledUrl).not.toContain("1000 Ljubljana")
    expect(calledUrl).toContain("Ljubljana")
  })

  it("returns approximate_area without selecting a neighbor when an unconfirmed coordinate lands on a vacant parcel", async () => {
    // 14.50210, 46.04910 -> D96/TM approx (461505, 100510)
    const emptyGardenRing = [
      [461490, 100495],
      [461510, 100495],
      [461510, 100525],
      [461490, 100525],
      [461490, 100495],
    ]
    const neighborBuildingRing = [
      [461510, 100495],
      [461535, 100495],
      [461535, 100525],
      [461510, 100525],
      [461510, 100495],
    ]

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = decodeURIComponent(String(input))
      if (url.includes("NASLOVI_HS") || url.includes("HISNE_STEVILKE")) {
        return Response.json({ type: "FeatureCollection", features: [] })
      }
      if (url.includes("SI.GURS.KN:PARCELE")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {
                EID: "100100000000000001",
                KO_ID: 9999,
                KO_NAZIV: "Testna KO",
                ST_PARCELE: "101/1",
                OBCINA_NAZIV: "Ljubljana",
                POVRSINA: 600,
                E_CEN: 461500,
                N_CEN: 100510,
                UREJENOST: "DA",
              },
              geometry: {
                type: "Polygon",
                coordinates: [emptyGardenRing],
              },
            },
            {
              type: "Feature",
              properties: {
                EID: "100100000000000002",
                KO_ID: 9999,
                KO_NAZIV: "Testna KO",
                ST_PARCELE: "101/2",
                OBCINA_NAZIV: "Ljubljana",
                POVRSINA: 750,
                E_CEN: 461522,
                N_CEN: 100510,
                UREJENOST: "DA",
              },
              geometry: {
                type: "Polygon",
                coordinates: [neighborBuildingRing],
              },
            },
          ],
        })
      }
      if (url.includes("SI.GURS.KN:STAVBE")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {
                EID: "100200000000000042",
                ST_STAVBE: 42,
                LETO_IZGRADNJE: 1995,
                STEVILO_ETAZ: 2,
                E_CEN: 461522,
                N_CEN: 100510,
              },
            },
          ],
        })
      }

      return Response.json({ type: "FeatureCollection", features: [] })
    })

    const result = await lookupParcelByCoords(14.5021, 46.0491, {
      address: "Prešernova cesta 10, 1000 Ljubljana",
      isHouseAddress: true,
    })

    expect(isUnconfirmedHouseLookup(result)).toBe(true)
    if (isUnconfirmedHouseLookup(result)) {
      expect(result.addressMatchPrecision).toBe("approximate_area")
    }
  })

  it("prioritizes cadastre.building_parcels by is_primary and overlap_m2 and attaches multi-parcel linkedParcels", async () => {
    const ring1 = [
      [461490, 100495],
      [461510, 100495],
      [461510, 100525],
      [461490, 100525],
      [461490, 100495],
    ]
    const ring2 = [
      [461510, 100495],
      [461535, 100495],
      [461535, 100525],
      [461510, 100525],
      [461510, 100495],
    ]

    const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM cadastre.building_parcels")) {
        expect(sql).toContain(
          "ORDER BY is_primary DESC, overlap_m2 DESC NULLS LAST"
        )
        expect(params?.[0]).toBe("100200000999999042")

        return {
          rows: [
            { ko_id: 9999, parcel_number: "101/2" },
            { ko_id: 9999, parcel_number: "101/1" },
          ],
        }
      }

      return { rows: [] }
    })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = decodeURIComponent(String(input))
      if (url.includes("ST_PARCELE='101/2'")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {
                EID: "100100000000000002",
                KO_ID: 9999,
                KO_NAZIV: "Testna KO",
                ST_PARCELE: "101/2",
                OBCINA_NAZIV: "Ljubljana",
                POVRSINA: 750,
                E_CEN: 461522,
                N_CEN: 100510,
                UREJENOST: "DA",
              },
              geometry: { type: "Polygon", coordinates: [ring2] },
            },
          ],
        })
      }
      if (url.includes("ST_PARCELE='101/1'")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {
                EID: "100100000000000001",
                KO_ID: 9999,
                KO_NAZIV: "Testna KO",
                ST_PARCELE: "101/1",
                OBCINA_NAZIV: "Ljubljana",
                POVRSINA: 600,
                E_CEN: 461500,
                N_CEN: 100510,
                UREJENOST: "DA",
              },
              geometry: { type: "Polygon", coordinates: [ring1] },
            },
          ],
        })
      }

      return Response.json({ type: "FeatureCollection", features: [] })
    })

    const result = await lookupParcelByStavba({
      stavbaEid: "100200000999999042",
    })

    expect(result).not.toBeNull()
    expect(result?.parcel.parcelNumber).toBe("101/2")
    expect(result?.addressMatchPrecision).toBe("exact_rpe")
    expect(
      result?.linkedParcels.some((lp) => lp.parcelNumber === "101/1")
    ).toBe(true)
  })

  it("groups street-only queries across multiple municipalities without hitting WFS", async () => {
    const queryMock = vi.fn(async (sql: string) => {
      if (sql.includes("FROM cadastre.address_search")) {
        expect(sql).toContain("GROUP BY")
        expect(sql).toContain("a.postal_code")

        return {
          rows: [
            {
              street: "Testna cesta",
              search_text: "Testna cesta, 1230 Domžale",
              centroid_x: 468000,
              centroid_y: 110000,
            },
            {
              street: "Testna cesta",
              search_text: "Testna cesta, 1000 Ljubljana",
              centroid_x: 461500,
              centroid_y: 100500,
            },
            {
              street: "Testna cesta",
              search_text: "Testna cesta, 4208 Šenčur",
              centroid_x: 455000,
              centroid_y: 123000,
            },
          ],
        }
      }

      return { rows: [] }
    })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)
    const fetchSpy = vi.spyOn(globalThis, "fetch")

    const suggestions = await searchAddressSuggestions("Testna cesta", 8)

    expect(suggestions).toHaveLength(3)
    expect(suggestions.map((s) => s.addressLabel)).toEqual([
      "Testna cesta, 1230 Domžale",
      "Testna cesta, 1000 Ljubljana",
      "Testna cesta, 4208 Šenčur",
    ])
    expect(suggestions.every((s) => s.kind === "street")).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("orders WFS STAVBE_PARCELE by POVRSINA DESC before falling back to STAVBE centroid", async () => {
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue(null)
    const ringPrimary = [
      [461510, 100495],
      [461535, 100495],
      [461535, 100525],
      [461510, 100525],
      [461510, 100495],
    ]

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = decodeURIComponent(String(input))
        if (
          url.includes("SI.GURS.KN:STAVBE_PARCELE") &&
          url.includes("EID_STAVBA=")
        ) {
          return Response.json({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  EID_STAVBA: "100200000999999042",
                  KO_ID: 9999,
                  ST_PARCELE: "200/1",
                  POVRSINA: 12,
                },
              },
              {
                type: "Feature",
                properties: {
                  EID_STAVBA: "100200000999999042",
                  KO_ID: 9999,
                  ST_PARCELE: "200/2",
                  POVRSINA: 185,
                },
              },
            ],
          })
        }
        if (url.includes("ST_PARCELE='200/2'")) {
          return Response.json({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  EID: "100100000000000202",
                  KO_ID: 9999,
                  KO_NAZIV: "Testna KO",
                  ST_PARCELE: "200/2",
                  OBCINA_NAZIV: "Ljubljana",
                  POVRSINA: 650,
                  E_CEN: 461522,
                  N_CEN: 100510,
                  UREJENOST: "DA",
                },
                geometry: { type: "Polygon", coordinates: [ringPrimary] },
              },
            ],
          })
        }

        return Response.json({ type: "FeatureCollection", features: [] })
      })

    const result = await lookupParcelByStavba({
      stavbaEid: "100200000999999042",
    })

    expect(result?.parcel.parcelNumber).toBe("200/2")
    expect(result?.addressMatchPrecision).toBe("exact_rpe")
    expect(
      fetchSpy.mock.calls.some((call) =>
        decodeURIComponent(String(call[0])).includes(
          "SI.GURS.KN:STAVBE&CQL_FILTER"
        )
      )
    ).toBe(false)
  })

  it("never falls back to parsed[0] when STAVBE centroid is outside returned parcel polygons", async () => {
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue(null)
    const distantRing = [
      [461600, 100600],
      [461620, 100600],
      [461620, 100620],
      [461600, 100620],
      [461600, 100600],
    ]

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = decodeURIComponent(String(input))
        if (url.includes("SI.GURS.KN:STAVBE_PARCELE")) {
          return Response.json({ type: "FeatureCollection", features: [] })
        }
        if (url.includes("SI.GURS.KN:STAVBE")) {
          expect(url).toContain("EID_STAVBA='100200000999999042'")

          return Response.json({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  EID: "100200000999999042",
                  ST_STAVBE: 42,
                  E_CEN: 461500,
                  N_CEN: 100500,
                },
              },
            ],
          })
        }
        if (url.includes("SI.GURS.KN:PARCELE")) {
          expect(url).toContain("461498,100498,461502,100502")

          return Response.json({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {
                  EID: "100100000000000999",
                  KO_ID: 9999,
                  KO_NAZIV: "Testna KO",
                  ST_PARCELE: "999/1",
                  OBCINA_NAZIV: "Ljubljana",
                  POVRSINA: 500,
                  E_CEN: 461610,
                  N_CEN: 100610,
                  UREJENOST: "DA",
                },
                geometry: { type: "Polygon", coordinates: [distantRing] },
              },
            ],
          })
        }

        return Response.json({ type: "FeatureCollection", features: [] })
      })

    const result = await lookupParcelByStavba({
      stavbaEid: "100200000999999042",
    })

    expect(result).toBeNull()
    expect(fetchSpy).toHaveBeenCalled()
  })

  it("ranks street and settlement results ahead of house hits when query has no digits", async () => {
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue(null)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              ULICA_NAZIV: "Prešernova cesta",
              HS_STEVILKA: 1,
              HS_DODATEK: null,
              POSTNI_OKOLIS_SIFRA: 1000,
              POSTNI_OKOLIS_NAZIV: "Ljubljana",
              NASELJE_NAZIV: "Ljubljana",
              OBCINA_NAZIV: "Ljubljana",
              E: 461520,
              N: 100510,
              KO_ID: 9999,
              ST_STAVBE: 42,
              EID_STAVBA: "100200000999999042",
            },
          },
          {
            type: "Feature",
            properties: {
              ULICA_NAZIV: "Prešernova cesta",
              HS_STEVILKA: null,
              HS_DODATEK: null,
              POSTNI_OKOLIS_SIFRA: 1230,
              POSTNI_OKOLIS_NAZIV: "Domžale",
              NASELJE_NAZIV: "Domžale",
              OBCINA_NAZIV: "Domžale",
              E: 468000,
              N: 110000,
            },
          },
        ],
      })
    )

    const hits = await searchAddressSuggestions("Prešernova cesta", 5)

    const firstHouseIdx = hits.findIndex((h) => h.kind === "house")
    let lastStreetIdx = -1
    for (const [idx, hit] of hits.entries()) {
      if (hit.kind === "street" || hit.kind === "settlement") {
        lastStreetIdx = idx
      }
    }

    expect(hits.length).toBeGreaterThanOrEqual(2)
    expect(lastStreetIdx).toBeGreaterThanOrEqual(0)
    expect(firstHouseIdx).toBeGreaterThan(lastStreetIdx)
  })

  it("ranks exact house_number ahead of prefix/suffix variants when query contains digits", async () => {
    const queryMock = vi.fn().mockResolvedValueOnce({
      rows: [
        {
          eid: "100100000000000036",
          ko_id: 9999,
          ko_name: "Testna KO",
          parcel_number: "102/2",
          stavba_eid: "100200000999999036",
          st_stavbe: "36",
          street: "Prešernova cesta",
          house_number: "35A",
          search_text: "Prešernova cesta 35A, 1000 Ljubljana",
          centroid_x: 461525,
          centroid_y: 100515,
        },
        {
          eid: "100100000000000037",
          ko_id: 9999,
          ko_name: "Testna KO",
          parcel_number: "102/3",
          stavba_eid: "100200000999999037",
          st_stavbe: "37",
          street: "Prešernova cesta",
          house_number: "35B",
          search_text: "Prešernova cesta 35B, 1000 Ljubljana",
          centroid_x: 461528,
          centroid_y: 100518,
        },
        {
          eid: "100100000000000035",
          ko_id: 9999,
          ko_name: "Testna KO",
          parcel_number: "102/1",
          stavba_eid: "100200000999999035",
          st_stavbe: "35",
          street: "Prešernova cesta",
          house_number: "35",
          search_text: "Prešernova cesta 35, 1000 Ljubljana",
          centroid_x: 461520,
          centroid_y: 100510,
        },
      ],
    })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)

    const hits = await searchAddressSuggestions("Prešernova cesta 35", 5)

    expect(queryMock).toHaveBeenCalled()
    expect(String(queryMock.mock.calls[0]?.[0])).toContain("LIKE $2 || '%'")
    expect(hits.map((h) => h.housenumber)).toEqual(["35", "35A", "35B"])
  })

  it("supports structured house-number lookup for multi-comma streets, streetless villages, and spaced suffixes", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "100100000000000109",
            ko_id: 1720,
            ko_name: "Vič",
            parcel_number: "201/1",
            stavba_eid: "100200000000000109",
            st_stavbe: "109",
            street: "Vrhovci, cesta XVIII",
            settlement: "Ljubljana",
            postal_code: "1000",
            house_number: "9",
            search_text: "Vrhovci, cesta XVIII 9, 1000 Ljubljana",
            centroid_x: 458100,
            centroid_y: 99800,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "100100000000000212",
            ko_id: 1456,
            ko_name: "Koroška vas",
            parcel_number: "305/2",
            stavba_eid: "100200000000000212",
            st_stavbe: "12",
            street: null,
            settlement: "Koroška vas",
            postal_code: "8000",
            house_number: "12",
            search_text: "Koroška vas 12, 8000 Novo mesto",
            centroid_x: 512000,
            centroid_y: 72000,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "100100000000000304",
            ko_id: 9999,
            ko_name: "Testna KO",
            parcel_number: "404/1",
            stavba_eid: "100200000000000304",
            st_stavbe: "4",
            street: "Prešernova cesta",
            settlement: "Ljubljana",
            postal_code: "1000",
            house_number: "4A",
            search_text: "Prešernova cesta 4A, 1000 Ljubljana",
            centroid_x: 461520,
            centroid_y: 100510,
          },
        ],
      })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)

    const commaHits = await searchStructuredHouseSuggestions({
      street: "Vrhovci, cesta XVIII",
      settlement: "Ljubljana",
      postalCode: "1000",
      housenumber: "9",
    })
    expect(commaHits[0]?.street).toBe("Vrhovci, cesta XVIII")
    expect(commaHits[0]?.housenumber).toBe("9")

    const villageHits = await searchStructuredHouseSuggestions({
      street: null,
      settlement: "Koroška vas",
      postalCode: "8000",
      housenumber: "12",
    })
    expect(queryMock.mock.calls[1]?.[1]).toEqual([
      "koroska vas",
      "Koroška vas",
      "8000",
      "12",
      20,
    ])
    expect(villageHits[0]?.street).toBeNull()
    expect(villageHits[0]?.settlement).toBe("Koroška vas")

    const suffixHits = await searchStructuredHouseSuggestions({
      street: "Prešernova cesta",
      settlement: "Ljubljana",
      postalCode: "1000",
      housenumber: "4 a",
    })
    expect(queryMock.mock.calls[2]?.[1]).toEqual([
      "Prešernova cesta",
      "Ljubljana",
      "1000",
      "4a",
      20,
    ])
    expect(suffixHits[0]?.housenumber).toBe("4A")
  })

  it("keeps dotted date streets in street mode until a real house number is typed", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            street: "Ulica 1. maja",
            settlement: "Domžale",
            postal_code: "1230",
            search_text: "Ulica 1. maja, 1230 Domžale",
            centroid_x: 468100,
            centroid_y: 110100,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            eid: "100100000000000505",
            ko_id: 1966,
            ko_name: "Domžale",
            parcel_number: "505/1",
            stavba_eid: "100200000000000505",
            st_stavbe: "5",
            street: "Ulica 1. maja",
            settlement: "Domžale",
            postal_code: "1230",
            house_number: "5",
            search_text: "Ulica 1. maja 5, 1230 Domžale",
            centroid_x: 468120,
            centroid_y: 110120,
          },
        ],
      })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)

    const streetHits = await searchAddressSuggestions("Ulica 1. maja", 5)
    expect(streetHits[0]?.kind).toBe("street")
    expect(streetHits[0]?.housenumber).toBeNull()
    expect(String(queryMock.mock.calls[0]?.[0])).toContain("GROUP BY")

    const houseHits = await searchAddressSuggestions("Ulica 1. maja 5", 5)
    expect(houseHits[0]?.kind).toBe("house")
    expect(houseHits[0]?.housenumber).toBe("5")
    expect(queryMock.mock.calls[1]?.[1]?.[1]).toBe("5")
  })

  it("expands Roman and Arabic ordinal street names (2. prekomorske, Trata 14)", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            street: "II. prekomorske brigade",
            settlement: "Ljubljana",
            postal_code: "1000",
            search_text: "II. prekomorske brigade, 1000 Ljubljana",
            centroid_x: 461500,
            centroid_y: 100500,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            street: "Trata XIV",
            settlement: "Škofja Loka",
            postal_code: "4220",
            search_text: "Trata XIV, 4220 Škofja Loka",
            centroid_x: 446500,
            centroid_y: 113500,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
    vi.spyOn(geoDb, "getGeoPool").mockReturnValue({
      query: queryMock,
    } as never)

    const brigadeHits = await searchAddressSuggestions(
      "2. prekomorske brigade",
      5
    )
    expect(queryMock.mock.calls[0]?.[1]?.[0]).toContain(
      "%ii. prekomorske brigade%"
    )
    expect(brigadeHits[0]?.street).toBe("II. prekomorske brigade")

    const trataHits = await searchAddressSuggestions("Trata 14", 5)
    expect(queryMock.mock.calls[1]?.[1]?.[0]).toContain("%trata xiv%")
    expect(trataHits[0]?.kind).toBe("street")
    expect(trataHits[0]?.street).toBe("Trata XIV")
  })
})
