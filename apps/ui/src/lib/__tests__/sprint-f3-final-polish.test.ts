import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { buildReportV4CacheKey } from "../pdf-v4/report-cache"
import { buildReportV4Sections } from "../pdf-v4/templates"
import { sanitizePdfV4Text, stripLatexMathTokens } from "../pdf-v4/typography"

const ROOT = path.resolve(__dirname, "../../..")

function baseInput(
  overrides: Record<string, unknown> = {}
): Parameters<typeof buildReportV4Sections>[0] {
  return {
    archetype: "HISA",
    subjectKey: "parcel:1",
    koId: 2606,
    koName: "Test",
    parcelNumber: "100/7",
    municipality: "Ljubljana",
    areaOfficialM2: 500,
    regimes: [],
    mnenjedajalci: [],
    provenance: {},
    heroKpis: [],
    classifierVersion: "1.0.0",
    parcelBundleHash: "hash1",
    generatedAtIso: "2026-12-24T00:00:00.000Z",
    maps: [],
    ...overrides,
  } as unknown as Parameters<typeof buildReportV4Sections>[0]
}

describe("Sprint F3 — Final Polish regression tests", () => {
  it(
    String.raw`strips \mathfrak, \mathrm, and \text LaTeX tokens cleanly`,
    () => {
      expect(stripLatexMathTokens(String.raw`$ag=0,084\mathfrak{g}$`)).toBe(
        "ag = 0,084 g"
      )
      expect(stripLatexMathTokens(String.raw`$a_g=0,125\mathrm{g}$`)).toBe(
        "a_g = 0,125 g"
      )
      expect(stripLatexMathTokens(String.raw`$P=10\text{kW}$`)).toBe(
        "P = 10 kW"
      )
      expect(sanitizePdfV4Text(String.raw`$ag=0,084\mathfrak{g}$`)).toBe(
        "ag = 0,084 g"
      )
    }
  )

  it("prevents Brok 31. 12. 2030 across templates and typography", () => {
    const { sections } = buildReportV4Sections(
      baseInput({
        legalizationVerdict: {
          classLabelSl: "B",
          cutoffLabelSl: "rok 31. 12. 2030",
          verdict150Sl: "Preverba",
          verdict146aSl: "Preverba",
          boundaryStatusSl: "Urejena",
        },
      })
    )
    const sec = sections.find((s) => s.id === "building_permit_comparison")
    const row = sec?.blocks.find((b) => b.id === "leg-class")
    expect(row?.tableCells?.[1]).toBe("Razred B — rok 31. 12. 2030")
    expect(row?.tableCells?.[1]).not.toContain("Brok")
    expect(sanitizePdfV4Text("Brok 31. 12. 2030")).toBe(
      "Razred B — rok 31. 12. 2030"
    )
  })

  it("busts PDF v4 cache key when co_brand accentHex, updatedAt, or logoBytes change", () => {
    const sectionIds = ["cover", "summary"]
    const kBase = buildReportV4CacheKey(
      baseInput({
        branding: {
          mode: "co_brand",
          companyName: "Arhitektura & Geodezija",
          contactLine: "info@arhi-geo.si",
          accentHex: "#61EAC8",
          updatedAt: "2026-12-24T10:00:00Z",
          logoBytes: new Uint8Array([1, 2, 3]),
        },
      }),
      sectionIds
    )
    const kAccent = buildReportV4CacheKey(
      baseInput({
        branding: {
          mode: "co_brand",
          companyName: "Arhitektura & Geodezija",
          contactLine: "info@arhi-geo.si",
          accentHex: "#C8431A",
          updatedAt: "2026-12-24T10:00:00Z",
          logoBytes: new Uint8Array([1, 2, 3]),
        },
      }),
      sectionIds
    )
    const kLogo = buildReportV4CacheKey(
      baseInput({
        branding: {
          mode: "co_brand",
          companyName: "Arhitektura & Geodezija",
          contactLine: "info@arhi-geo.si",
          accentHex: "#61EAC8",
          updatedAt: "2026-12-24T10:05:00Z",
          logoBytes: new Uint8Array([9, 8, 7]),
        },
      }),
      sectionIds
    )

    expect(kBase.dataFingerprint).not.toBe(kAccent.dataFingerprint)
    expect(kBase.dataFingerprint).not.toBe(kLogo.dataFingerprint)
    expect(kAccent.dataFingerprint).not.toBe(kLogo.dataFingerprint)
  })

  it("shares gp-theme persistence across layout init script and ThemeToggle", () => {
    const layoutSrc = readFileSync(
      path.join(ROOT, "src/app/[locale]/layout.tsx"),
      "utf8"
    )
    const toggleSrc = readFileSync(
      path.join(ROOT, "src/components/theme/ThemeToggle.tsx"),
      "utf8"
    )
    expect(layoutSrc).toContain('localStorage.getItem("gp-theme")')
    expect(layoutSrc).toContain("gp-theme=(dark|light)")
    expect(layoutSrc).toContain("document.documentElement.dataset.theme")
    expect(toggleSrc).toContain("localStorage.setItem(THEME_KEY, next)")
    expect(toggleSrc).toContain("document.cookie =")
    expect(toggleSrc).toContain("pageshow")
  })

  it("defines custom thin rounded scrollbar utility and wires /racun sticky layout + badges", () => {
    const globalsSrc = readFileSync(
      path.join(ROOT, "src/styles/globals.css"),
      "utf8"
    )
    const racunSrc = readFileSync(
      path.join(
        ROOT,
        "src/app/[locale]/(marcom)/racun/_components/RacunClient.tsx"
      ),
      "utf8"
    )

    expect(globalsSrc).toContain(".gp-thin-scroll")
    expect(globalsSrc).toContain("scrollbar-width: thin")
    expect(globalsSrc).toContain("var(--gp-line-control)")
    expect(globalsSrc).toContain("::-webkit-scrollbar-button")

    expect(racunSrc).toContain("lg:sticky lg:top-24 lg:self-start")
    expect(racunSrc).toContain(
      "grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start"
    )
    expect(racunSrc).toContain("flex flex-col gap-6")
    expect(racunSrc).toContain("gp-thin-scroll")
    expect(racunSrc).toContain("whitespace-nowrap")
    expect(racunSrc).toContain("data.emailSent === true")
  })

  it("wires real team_invite email dispatch and never fakes success on failure", () => {
    const routeSrc = readFileSync(
      path.join(ROOT, "src/app/api/account/company/members/route.ts"),
      "utf8"
    )
    expect(routeSrc).toContain("enqueueEmailJob")
    expect(routeSrc).toContain('template: "team_invite"')
    expect(routeSrc).toContain("emailSent: false")
    expect(routeSrc).toContain("status: 502")
    expect(routeSrc).toContain("emailSent: true")
  })
})
