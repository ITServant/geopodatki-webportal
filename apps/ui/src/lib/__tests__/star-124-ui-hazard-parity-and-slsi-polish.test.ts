import fs from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/navigation", () => ({
  Link: () => null,
}))

import { XRAY_LAYERS } from "@/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray"
import {
  buildBuildingNaturalHazards,
  formatBuildingFzSiteNoteSl,
} from "@/lib/canonical-subject"
import { formatAreaGroupedNbspM2, formatEur } from "@/lib/format-si"
import { mapZkgjiKind } from "@/lib/gurs-wfs"

const UI_ROOT = path.resolve(__dirname, "../../..")

describe("STAR-124: hazard parity, dynamic FZ note, sl-SI formatting, ZKGJI labels & map/kako-deluje polish", () => {
  it("detects VVO and Q500 flood hazards alongside landslides on /stavba without duplicating or including heritage", () => {
    const hazards = buildBuildingNaturalHazards({
      landslideRows: [{ verjetnost: "majhna" }],
      drsvCacheRows: [
        {
          service_layer_key: "vvo_ii",
          hazard_domain: "water_protection",
          label_sl: "Vodovarstveno območje (VVO II)",
          detail_sl: "Ožje vodovarstveno območje",
        },
        {
          service_layer_key: "flood_q500",
          hazard_domain: "flood",
          label_sl: "Poplavna nevarnost (Q500)",
          detail_sl: "Območje redkih poplav Q500",
        },
        {
          service_layer_key: "evrd_heritage",
          hazard_domain: "heritage",
          label_sl: "Kulturna dediščina",
          detail_sl: "EŠD 1234",
        },
      ],
      regimes: [
        {
          source: "DRSV",
          kind: "vvo",
          tier: "VVO II",
          nameSl: "Vodovarstveno območje (VVO II)",
        },
      ],
    })

    expect(hazards.map((h) => h.kind)).toEqual(["landslide", "vvo", "flood"])
    expect(hazards.some((h) => h.labelSl.includes("VVO II"))).toBe(true)
    expect(hazards.some((h) => h.labelSl.includes("Q500"))).toBe(true)
    expect(hazards.some((h) => h.labelSl.includes("Kulturna dediščina"))).toBe(
      false
    )
  })

  it("formats dynamic single-building vs. whole-site FZ note in Slovenian", () => {
    expect(
      formatBuildingFzSiteNoteSl({
        buildingFzPct: 9.8,
        siteTotalFzPct: 10.6,
        siteBuildingCount: 2,
      })
    ).toBe("FZ samo za to stavbo; skupni FZ stavbišča (2 stavbi) je 10,6 %.")

    expect(
      formatBuildingFzSiteNoteSl({
        buildingFzPct: 9.8,
        siteTotalFzPct: 14.2,
        siteBuildingCount: 3,
      })
    ).toBe("FZ samo za to stavbo; skupni FZ stavbišča (3 stavbe) je 14,2 %.")

    expect(
      formatBuildingFzSiteNoteSl({
        buildingFzPct: 9.8,
        siteTotalFzPct: 9.8,
        siteBuildingCount: 1,
      })
    ).toBeNull()

    expect(
      formatBuildingFzSiteNoteSl({
        buildingFzPct: 9.8,
        siteTotalFzPct: 9.8,
        siteBuildingCount: 2,
      })
    ).toBeNull()
  })

  it("formats sl-SI areas with strict grouping + NBSP and Studio annual EUR price", () => {
    expect(formatAreaGroupedNbspM2(1848)).toBe("1.848\u{A0}m²")
    expect(formatAreaGroupedNbspM2(1848.5)).toBe("1.848,5\u{A0}m²")
    expect(formatEur(1910.4)).toBe("1.910,40 €")
  })

  it("resolves GURS/ZKGJI subtype labels before falling back to generic label", () => {
    expect(mapZkgjiKind("Vodovodno omrežje")).toBe("Vodovod")
    expect(mapZkgjiKind("Javna razsvetljava")).toBe("Javna razsvetljava")
    expect(mapZkgjiKind("Naftovod")).toBe("Naftovod")
    expect(mapZkgjiKind("Daljinsko ogrevanje")).toBe("Vročevod")
    expect(mapZkgjiKind("Železniška infrastruktura")).toBe("Železnica")
    expect(mapZkgjiKind("Zasebni optični vod")).toBe("Zasebni optični vod")
    expect(mapZkgjiKind(null, "10")).toBe("Javna razsvetljava")
    expect(mapZkgjiKind(null, "999")).toBe("Komunalni vod")
    expect(mapZkgjiKind("")).toBe("Komunalni vod")
  })

  it("raises bottom-right legend clearance above MapLibre attribution control", () => {
    const legendSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/zemljevid/_components/MapLayerLegend.tsx"
      ),
      "utf8"
    )
    const portalSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/zemljevid/_components/MapPortalClient.tsx"
      ),
      "utf8"
    )

    expect(legendSrc).toContain("bottom-12")
    expect(portalSrc).toContain(
      "pointer-events-none absolute right-3 bottom-11 left-3"
    )
    expect(portalSrc).toContain("sm:bottom-12")
    // Preserve STAR-121 mobile summary sheet containment
    expect(portalSrc).toContain("min-w-0 flex-col overflow-x-hidden")
  })

  it("updates /kako-deluje GZ-1C badge, focus-visible ring, and ročni izbor indicator", () => {
    const layer5 = XRAY_LAYERS.find((l) => l.id === 5)
    expect(layer5?.source).toContain("GZ-1 / GZ-1B / GZ-1C")

    const xraySrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray.tsx"
      ),
      "utf8"
    )
    expect(xraySrc).toContain("focus:outline-none focus-visible:ring-2")
    expect(xraySrc).toContain("ročni izbor")
  })
})
