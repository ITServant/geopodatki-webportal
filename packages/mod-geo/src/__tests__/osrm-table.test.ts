import { describe, expect, it, vi } from "vitest"

import { OsrmTableClient } from "../client/osrm-table.js"

describe("OsrmTableClient", () => {
  it("chunks coordinates, applies vehicle multiplier, and caches results", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json(
        {
          code: "Ok",
          durations: [[1000]],
          distances: [[15000]],
        },
        { status: 200 }
      )
    )

    const client = new OsrmTableClient({
      baseUrl: "https://osrm.test:5000",
      maxChunkSize: 1,
      vehicleMultipliers: { truck: 1.5 },
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const origin = { lat: 46.0569, lng: 14.5058 }
    const destinations = [
      { lat: 46.2397, lng: 14.3556 },
      { lat: 45.5481, lng: 13.7302 },
    ]

    const first = await client.getMatrix({
      origin,
      destinations,
      vehicleClass: "truck",
    })
    expect(first).toEqual([
      { durationSeconds: 1500, distanceMeters: 15000 },
      { durationSeconds: 1500, distanceMeters: 15000 },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const second = await client.getMatrix({
      origin,
      destinations,
      vehicleClass: "truck",
    })
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("returns null entries gracefully on transport error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNREFUSED")
    })

    const client = new OsrmTableClient({
      baseUrl: "https://osrm.test:5000",
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const res = await client.getMatrix({
      origin: { lat: 46.0569, lng: 14.5058 },
      destinations: [{ lat: 46.2397, lng: 14.3556 }],
    })
    expect(res).toEqual([null])
  })
})
