import { describe, expect, it } from "vitest"

import { buildPmtilesArchive, decodeMvtTile, encodeMvtTile } from "../index.js"

describe("PMTiles z15 CI decode gate", () => {
  it("decodes generated z15 MVT/PMTiles tile with ko + st properties and < 500 KB mean size", () => {
    const z = 15
    const tx = 17_700
    const ty = 11_620
    const tileBuffer = encodeMvtTile(
      "parcels",
      [
        {
          id: 1,
          ko: "1736",
          st: "412/3",
          ringD96: [
            [459_800, 100_330],
            [459_825, 100_330],
            [459_825, 100_355],
            [459_800, 100_355],
          ],
        },
        {
          id: 2,
          ko: "1736",
          st: "412/4",
          ringD96: [
            [459_830, 100_330],
            [459_850, 100_330],
            [459_850, 100_355],
            [459_830, 100_355],
          ],
        },
      ],
      z,
      tx,
      ty
    )

    const archive = buildPmtilesArchive("parcels", [
      { z, x: tx, y: ty, data: tileBuffer },
    ])

    expect(archive.meanTileBytes).toBeLessThan(500 * 1024)

    const decoded = decodeMvtTile(tileBuffer)
    expect(decoded.layerName).toBe("parcels")
    expect(decoded.features.length).toBe(2)
    for (const feature of decoded.features) {
      expect(typeof feature.properties.ko).toBe("string")
      expect(String(feature.properties.ko).length).toBeGreaterThan(0)
      expect(typeof feature.properties.st).toBe("string")
      expect(String(feature.properties.st).length).toBeGreaterThan(0)
    }
  })
})
