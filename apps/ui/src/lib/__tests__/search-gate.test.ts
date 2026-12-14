import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  GET as suggestGet,
  resetSuggestRateLimiter,
} from "../../app/api/search/suggest/route"

describe("S47.1 vm209 Search Cutover & Permanent Regression Gate", () => {
  beforeEach(() => {
    resetSuggestRateLimiter()
    delete process.env.GEOCODER_INTERNAL_URL
    delete process.env.PHOTON_INTERNAL_URL
    delete process.env.DATABASE_URL_GEO
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("routes primary geocoder queries to GEOCODER_INTERNAL_URL (vm209) without calling public fallbacks", async () => {
    process.env.GEOCODER_INTERNAL_URL = "http://192.168.200.209:2322"

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.startsWith("http://192.168.200.209:2322")) {
          return {
            ok: true,
            json: async () => ({
              features: [
                {
                  geometry: { coordinates: [14.4825, 46.0412] },
                  properties: {
                    street: "Tržaška cesta",
                    housenumber: "42",
                    postcode: "1000",
                    city: "Ljubljana",
                    type: "house",
                  },
                },
              ],
            }),
          } as Response
        }

        return new Response("Not Found", { status: 404 })
      })

    const res = await suggestGet(
      new NextRequest(
        "http://localhost/api/search/suggest?q=Tr%C5%BEa%C5%A1ka%20cesta%2042&lat=46.04&lon=14.48",
        { headers: { "x-forwarded-for": "198.51.100.41" } }
      )
    )

    expect(res.status).toBe(200)
    const internalCalls = fetchSpy.mock.calls.filter(([u]) =>
      String(u).startsWith("http://192.168.200.209:2322/api?")
    )
    expect(internalCalls).toHaveLength(1)
    const calledUrl = String(internalCalls[0]?.[0] ?? "")
    expect(calledUrl).toContain("lat=46.04")
    expect(calledUrl).toContain("lon=14.48")
    expect(
      fetchSpy.mock.calls.some(
        ([u]) =>
          String(u).includes("photon.komoot.io") ||
          String(u).includes("nominatim.openstreetmap.org")
      )
    ).toBe(false)

    const body = (await res.json()) as {
      suggestions: {
        source: string
        kind: string
        housenumber: string | null
        addressLabel: string
      }[]
    }
    expect(body.suggestions[0]?.source).toBe("photon")
    expect(body.suggestions[0]?.kind).toBe("house")
    expect(body.suggestions[0]?.housenumber).toBe("42")
    expect(body.suggestions[0]?.addressLabel).toContain("Tržaška cesta 42")
  })

  it("ranks exact house-number + suffix matches ahead of base numbers and street hits", async () => {
    process.env.GEOCODER_INTERNAL_URL = "http://192.168.200.209:2322"

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith("http://192.168.200.209:2322")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [14.51, 46.06] },
                properties: {
                  street: "Celovška cesta",
                  postcode: "1000",
                  city: "Ljubljana",
                  type: "street",
                },
              },
              {
                geometry: { coordinates: [14.502, 46.062] },
                properties: {
                  street: "Celovška cesta",
                  housenumber: "14",
                  postcode: "1000",
                  city: "Ljubljana",
                  type: "house",
                },
              },
              {
                geometry: { coordinates: [14.501, 46.061] },
                properties: {
                  street: "Celovška cesta",
                  housenumber: "12",
                  postcode: "1000",
                  city: "Ljubljana",
                  type: "house",
                },
              },
              {
                geometry: { coordinates: [14.5015, 46.0615] },
                properties: {
                  street: "Celovška cesta",
                  housenumber: "12a",
                  postcode: "1000",
                  city: "Ljubljana",
                  type: "house",
                },
              },
            ],
          }),
        } as Response
      }

      return new Response("Not Found", { status: 404 })
    })

    const res = await suggestGet(
      new NextRequest(
        "http://localhost/api/search/suggest?q=Celov%C5%A1ka%20cesta%2012%20a",
        { headers: { "x-forwarded-for": "198.51.100.42" } }
      )
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestions: { housenumber: string | null; kind: string }[]
    }
    expect(body.suggestions.map((s) => s.housenumber)).toEqual([
      "12a",
      "12",
      "14",
      null,
    ])
  })

  it("enforces zero-teleport radius guards when lat, lon, and maxDistKm are provided", async () => {
    process.env.GEOCODER_INTERNAL_URL = "http://192.168.200.209:2322"

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith("http://192.168.200.209:2322")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [14.5058, 46.0569] },
                properties: {
                  street: "Prešernova cesta",
                  housenumber: "10",
                  postcode: "1000",
                  city: "Ljubljana",
                  type: "house",
                },
              },
              {
                // Maribor (~100 km away) must be filtered out by maxDistKm=5
                geometry: { coordinates: [15.6459, 46.5547] },
                properties: {
                  street: "Prešernova ulica",
                  housenumber: "10",
                  postcode: "2000",
                  city: "Maribor",
                  type: "house",
                },
              },
            ],
          }),
        } as Response
      }

      return new Response("Not Found", { status: 404 })
    })

    const res = await suggestGet(
      new NextRequest(
        "http://localhost/api/search/suggest?q=Pre%C5%A1ernova%2010&lat=46.0569&lon=14.5058&maxDistKm=5",
        { headers: { "x-forwarded-for": "198.51.100.43" } }
      )
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestions: { addressLabel: string }[]
    }
    expect(body.suggestions).toHaveLength(1)
    expect(body.suggestions[0]?.addressLabel).toContain("Ljubljana")
    expect(body.suggestions[0]?.addressLabel).not.toContain("Maribor")
  })

  it("falls back to public Photon and Nominatim when vm209 returns HTTP 503", async () => {
    process.env.GEOCODER_INTERNAL_URL = "http://192.168.200.209:2322"

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.startsWith("http://192.168.200.209:2322")) {
          return new Response("Service Unavailable", { status: 503 })
        }
        if (url.startsWith("https://photon.komoot.io/api")) {
          return {
            ok: true,
            json: async () => ({ features: [] }),
          } as Response
        }
        if (url.startsWith("https://nominatim.openstreetmap.org/search")) {
          return {
            ok: true,
            json: async () => [
              {
                lat: "46.0511",
                lon: "14.5051",
                address: {
                  road: "Slovenska cesta",
                  house_number: "1",
                  postcode: "1000",
                  city: "Ljubljana",
                  country_code: "si",
                },
              },
            ],
          } as Response
        }

        return new Response("Not Found", { status: 404 })
      })

    const res = await suggestGet(
      new NextRequest(
        "http://localhost/api/search/suggest?q=Slovenska%20cesta%201",
        { headers: { "x-forwarded-for": "198.51.100.44" } }
      )
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestions: { addressLabel: string; kind: string }[]
    }
    expect(body.suggestions).toHaveLength(1)
    expect(body.suggestions[0]?.kind).toBe("house")
    expect(body.suggestions[0]?.addressLabel).toContain("Slovenska cesta 1")
    expect(fetchSpy).toHaveBeenCalled()
  })

  it("falls back to public Photon when vm209 times out or rejects", async () => {
    process.env.GEOCODER_INTERNAL_URL = "http://192.168.200.209:2322"

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith("http://192.168.200.209:2322")) {
        throw new DOMException("The operation was aborted.", "AbortError")
      }
      if (url.startsWith("https://photon.komoot.io/api")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [14.5058, 46.0569] },
                properties: {
                  street: "Dunajska cesta",
                  housenumber: "5",
                  postcode: "1000",
                  city: "Ljubljana",
                  countrycode: "SI",
                  type: "house",
                },
              },
            ],
          }),
        } as Response
      }

      return new Response("Not Found", { status: 404 })
    })

    const res = await suggestGet(
      new NextRequest(
        "http://localhost/api/search/suggest?q=Dunajska%20cesta%205",
        { headers: { "x-forwarded-for": "198.51.100.45" } }
      )
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      suggestions: { addressLabel: string; housenumber: string | null }[]
    }
    expect(body.suggestions).toHaveLength(1)
    expect(body.suggestions[0]?.housenumber).toBe("5")
    expect(body.suggestions[0]?.addressLabel).toContain("Dunajska cesta 5")
  })
})
