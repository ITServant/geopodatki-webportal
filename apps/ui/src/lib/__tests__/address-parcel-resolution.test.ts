import { afterEach, describe, expect, it, vi } from "vitest"

import {
  isUnconfirmedHouseLookup,
  lookupParcelByCoords,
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
})
