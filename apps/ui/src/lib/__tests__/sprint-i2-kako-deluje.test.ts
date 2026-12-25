import fs from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/navigation", () => ({
  Link: () => null,
}))

import {
  XRAY_INTENTS,
  XRAY_LAYERS,
} from "@/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray"

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("Sprint I2: /kako-deluje 5-layer stack, 5-item nav, sitemap & LiDAR teaser", () => {
  it("defines all 4 intent pills with valid layer references and expected CTAs", () => {
    expect(XRAY_INTENTS.map((i) => i.label)).toEqual([
      "Nakup zemljišča",
      "Legalizacija objekta",
      "Gradnja in sončna energija",
      "Za projektante in geodete",
    ])

    for (const intent of XRAY_INTENTS) {
      expect(intent.highlightedLayers.length).toBeGreaterThanOrEqual(2)
      expect(intent.highlightedLayers.length).toBeLessThanOrEqual(3)
      for (const id of intent.highlightedLayers) {
        expect(XRAY_LAYERS.some((l) => l.id === id)).toBe(true)
      }
      expect(intent.ctaLabel).toContain("Preverite svoje zemljišče")
    }

    const legalizacijaIntent = XRAY_INTENTS.find((i) => i.id === "legalizacija")
    expect(legalizacijaIntent?.ctaHref).toBe("/legalizacija")
  })

  it("defines all 5 layers with honest LiDAR positioning", () => {
    expect(XRAY_LAYERS.map((l) => l.title)).toEqual([
      "Kataster in stavbe",
      "LiDAR teren in osončenost",
      "OPN in namenska raba",
      "Varovanja in mnenjedajalci",
      "Trg (ETN) in legalizacija",
    ])

    const lidar = XRAY_LAYERS.find((l) => l.id === 2)
    expect(lidar?.supportingNote).toMatch(/podporni sloj/i)
  })

  it("renders live pilot example, metadata, and transparency block on /kako-deluje", () => {
    const pageSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/kako-deluje/page.tsx"),
      "utf8"
    )
    expect(pageSource).toContain("/povzetek/1723/699")
    expect(pageSource).toContain("Kaj dobite")
    expect(pageSource).toContain("Česa poročilo NE nadomešča")
    expect(pageSource).toContain("openGraph")
    expect(pageSource).toContain("twitter")
  })

  it("configures 5-link MarcomHeader with md:flex breakpoint and mobile dropdown", () => {
    const headerSource = fs.readFileSync(
      path.join(UI_ROOT, "src/components/elementary/MarcomHeader.tsx"),
      "utf8"
    )
    expect(headerSource).toContain('{ href: "/", label: "Zemljevid" }')
    expect(headerSource).toContain(
      '{ href: "/legalizacija", label: "Legalizacija" }'
    )
    expect(headerSource).toContain(
      '{ href: "/kako-deluje", label: "Kako deluje" }'
    )
    expect(headerSource).toContain('{ href: "/cenik", label: "Cenik" }')
    expect(headerSource).toContain('{ href: "/vodnik", label: "Vodnik" }')
    expect(headerSource).toContain("md:flex")
    expect(headerSource).toContain("md:hidden")
  })

  it("includes /legalizacija and /kako-deluje in MarcomFooter TOOL_LINKS", () => {
    const footerSource = fs.readFileSync(
      path.join(UI_ROOT, "src/components/elementary/MarcomFooter.tsx"),
      "utf8"
    )
    expect(footerSource).toContain('href: "/legalizacija"')
    expect(footerSource).toContain('href: "/kako-deluje"')
  })

  it("registers /kako-deluje (0.8) and /legalizacija (0.9) in sitemap.ts", () => {
    const sitemapSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/sitemap.ts"),
      "utf8"
    )
    expect(sitemapSource).toContain('"/kako-deluje"')
    expect(sitemapSource).toMatch(
      /kakoDelujeUrl\.href[\s\S]{0,80}priority:\s*0\.8/
    )
    expect(sitemapSource).toContain('"/legalizacija"')
    expect(sitemapSource).toMatch(
      /legalizacijaUrl\.href[\s\S]{0,80}priority:\s*0\.9/
    )
  })

  it("adds Kako deluje link and restrained terrain/LiDAR teasers", () => {
    const mapSource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx"
      ),
      "utf8"
    )
    expect(mapSource).toMatch(
      /<LivingParcelStack \/>[\s\S]{0,260}href="\/kako-deluje"/
    )
    expect(mapSource).toContain("matchedTerrain?.slopeDeg")

    const summarySource = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx"
      ),
      "utf8"
    )
    expect(summarySource).toContain("previewWaveB?.lidarSolar")
    expect(summarySource).toContain("slopeGt15Pct")
    expect(summarySource).toContain("slopeGt25Pct")
    expect(summarySource).toContain("estimatedRoofPvKwp")
  })
})
