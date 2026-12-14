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
})
