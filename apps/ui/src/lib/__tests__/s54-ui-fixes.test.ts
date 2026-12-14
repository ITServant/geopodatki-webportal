import {
  computeAggregateBuildingFzPct,
  parseTrailingHouseNumber,
} from "@itservant/mod-cadastre"
import * as React from "react"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.stubGlobal("React", React)

vi.mock("@/lib/navigation", () => ({
  Link: ({ href, children }: { href: string; children: unknown }) =>
    createElement("a", { href }, children as never),
}))

import { searchAddressSuggestions } from "../geo-summary"
import { renderMdxBlocks } from "../render-mdx-blocks"

describe("S54 UI & Data Fixes", () => {
  it("parses street + house number even with trailing city suffix", () => {
    expect(parseTrailingHouseNumber("Dunajska cesta 100, Ljubljana")).toEqual({
      streetPart: "Dunajska cesta",
      houseNumber: "100",
      cityPart: "Ljubljana",
    })
    expect(parseTrailingHouseNumber("Dunajska cesta 100a")).toEqual({
      streetPart: "Dunajska cesta",
      houseNumber: "100a",
      cityPart: null,
    })
  })

  it("computes aggregate building FZ across multi-parcel stavbišče without exceeding 100%", () => {
    // 220 m2 footprint spanning 140 m2 + 326 m2 = 466 m2 aggregate stavbišče -> 47.2 %
    expect(computeAggregateBuildingFzPct(220, [140, 326])).toBe(47.2)
    expect(computeAggregateBuildingFzPct(0, [466])).toBeNull()
    expect(computeAggregateBuildingFzPct(220, [])).toBeNull()
  })

  it("parses {#anchor-id} into HTML id attributes and strips raw {#...} text", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        renderMdxBlocks(
          "## GURS — Kataster nepremičnin {#gurs-kn}\n\n### Podnaslov {#sub-anchor}\n\nBesedilo."
        )
      )
    )
    expect(html).toContain('id="gurs-kn"')
    expect(html).toContain('id="sub-anchor"')
    expect(html).not.toContain("{#gurs-kn}")
    expect(html).not.toContain("{#sub-anchor}")
  })

  it("computes multi-parcel stavbišče FZ for 1727/201 against aggregate 7-parcel area (< 100%)", () => {
    const sevenParcelAreas = [1120, 459, 1327, 268, 156, 5, 51]
    const fzPct = computeAggregateBuildingFzPct(3364, sevenParcelAreas)
    expect(fzPct).not.toBeNull()
    expect(fzPct!).toBeLessThan(100)
    expect(fzPct).toBe(99.4)
  })

  it("falls back to GURS WFS NASLOVI_HS when PostGIS address_search is empty", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {
                ULICA_NAZIV: "Poljanski nasip",
                HS_STEVILKA: 30,
                HS_DODATEK: null,
                POSTNI_OKOLIS_SIFRA: 1000,
                POSTNI_OKOLIS_NAZIV: "Ljubljana",
                NASELJE_NAZIV: "Ljubljana",
                OBCINA_NAZIV: "Ljubljana",
                E: 462468,
                N: 101325,
                KO_ID: 1727,
                ST_STAVBE: 167,
                EID_STAVBA: "100200000214389021",
              },
            },
          ],
        },
        { status: 200 }
      )
    )

    try {
      const results = await searchAddressSuggestions("poljanski nasip 30", 5)
      expect(results.length).toBeGreaterThan(0)
      expect(results[0]).toMatchObject({
        source: "gurs",
        kind: "house",
        street: "Poljanski nasip",
        housenumber: "30",
        koId: 1727,
        stStavbe: "167",
        stavbaEid: "100200000214389021",
      })
      expect(results[0]?.addressLabel).toContain("Poljanski nasip 30")
      expect(results[0]?.centroid).not.toBeNull()
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
