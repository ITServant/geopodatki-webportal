import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { buildReportV4Sections } from "../pdf-v4/templates"
import { sanitizePdfV4Text, stripLatexMathTokens } from "../pdf-v4/typography"

const ROOT = path.resolve(__dirname, "../../..")

function baseInput(
  overrides: Record<string, unknown> = {}
): Parameters<typeof buildReportV4Sections>[0] {
  return {
    archetype: "HISA",
    subjectKey: "parcel:1",
    koId: 1735,
    koName: "Test",
    parcelNumber: "100/1",
    municipality: "Ljubljana",
    areaOfficialM2: 500,
    regimes: [],
    mnenjedajalci: [],
    provenance: {},
    heroKpis: [],
    ...overrides,
  } as unknown as Parameters<typeof buildReportV4Sections>[0]
}

describe("Sprint F2 Round 5 — PDF Typography & Templates", () => {
  it("stripLatexMathTokens strips trailing semicolons inside $...$ and normalizes spacing", () => {
    expect(stripLatexMathTokens("$ag=0,084;$ g")).toBe("ag = 0,084 g")
    expect(stripLatexMathTokens("Vrednost $a_g=0,125;;$ g na lokaciji.")).toBe(
      "Vrednost a_g = 0,125 g na lokaciji."
    )
    expect(sanitizePdfV4Text("$ag=0,084;$ g")).toBe("ag = 0,084 g")
  })

  it("templates formats Slovenian singular/plural for building parts count", () => {
    const extractRow = (partsCount: number) => {
      const { sections } = buildReportV4Sections(
        baseInput({
          buildings: [
            {
              stStavbe: "3686",
              typeLabelSl: "Stanovanjska stavba",
              yearBuilt: 1995,
              floors: 2,
              footprintM2: 120,
              partsCount,
              registrationStatusSl: "Vpisana z deli stavbe",
            },
          ],
        })
      )
      const sec = sections.find((s) => s.id === "registered_buildings")
      const row = sec?.blocks.find((b) => b.id.startsWith("bldg-row-"))

      return row?.tableCells?.[1] ?? ""
    }

    expect(extractRow(1)).toContain("1 del stavbe")
    expect(extractRow(1)).toContain("status: vpisana z deli stavbe")
    expect(extractRow(2)).toContain("2 dela stavbe")
    expect(extractRow(3)).toContain("3 deli stavbe")
    expect(extractRow(5)).toContain("5 delov stavbe")
  })

  it("templates prefixes bare legalization class letter with Razred — rok", () => {
    const { sections } = buildReportV4Sections(
      baseInput({
        legalizationVerdict: {
          classLabelSl: "Brok 31. 12. 2030",
          cutoffLabelSl: null,
          verdict150Sl: "Preverba",
          verdict146aSl: "Preverba",
          boundaryStatusSl: "Neurejena",
        },
      })
    )

    const sec = sections.find((s) => s.id === "building_permit_comparison")
    const row = sec?.blocks.find((b) => b.id === "leg-class")
    expect(row?.tableCells?.[1]).toContain("Razred B — rok 31. 12. 2030")
    expect(row?.tableCells?.[1]).not.toContain("Brok")
  })

  it("templates empty-state text does not contradict detected natural hazards", () => {
    const { sections } = buildReportV4Sections(
      baseInput({
        drsvHazards: [
          {
            serviceLayerKey: "geozs_landslide",
            labelSl: "Plazovitost",
            detailSl: "Srednja verjetnost",
            severityRank: 2,
          },
        ],
      })
    )

    const sec = sections.find((s) => s.id === "protection_regimes_unified")
    const emptyBlock = sec?.blocks.find((b) => b.id === "regimes-none")
    const text = emptyBlock?.textLines?.join(" ") ?? ""
    expect(text).toContain("pravnih varstvenih režimov")
    expect(text).toContain("naravne nevarnosti")
  })
})

describe("Sprint F2 Round 5 — F1 Sanity & Multi-Company Guards", () => {
  it(
    String.raw`prijava/potrditev rejects both // and /\ callbackURL prefixes`,
    () => {
      const src = readFileSync(
        path.resolve(
          ROOT,
          "src/app/[locale]/(marcom)/prijava/potrditev/page.tsx"
        ),
        "utf8"
      )
      expect(src).toContain('!callbackURL.startsWith("//")')
      expect(src).toContain(String.raw`!callbackURL.startsWith("/\\")`)
    }
  )

  it("companies route returns 409 on user-linked tax collision and does not overwrite legal_name", () => {
    const src = readFileSync(
      path.resolve(ROOT, "src/app/api/account/companies/route.ts"),
      "utf8"
    )
    expect(src).toContain("{ status: 409 }")
    expect(src).not.toContain("UPDATE ops.company")
  })

  it("tokens.css defines --gp-status-danger", () => {
    const src = readFileSync(
      path.resolve(ROOT, "src/styles/tokens.css"),
      "utf8"
    )
    expect(src).toContain("--gp-status-danger:")
  })
})
