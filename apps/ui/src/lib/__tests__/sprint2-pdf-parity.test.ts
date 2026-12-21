import { describe, expect, it } from "vitest"

import { MAP_OVERLAY_STYLES } from "../pdf-v4/map-styles"
import { REPORT_V4_RENDERER_VERSION } from "../pdf-v4/report-cache"
import { buildReportV4Sections } from "../pdf-v4/templates"
import type { ReportV4Input } from "../pdf-v4/types"

function makeBaseInput(overrides?: Partial<ReportV4Input>): ReportV4Input {
  return {
    subjectKey: "parcel:100100000277540800",
    archetype: "HISA",
    classifierVersion: "1.0.0",
    parcelBundleHash: "",
    municipalityName: "Ljubljana",
    koName: "Bežigrad",
    koId: 1727,
    parcelLabel: "200/7 + 200/8",
    eid: "100100000277540800",
    generatedAtIso: "2026-12-21",
    heroKpis: [],
    provenance: {},
    regimes: [],
    mnenjedajalci: [],
    maps: [],
    parcelAreaM2: 4567,
    buildableAreaM2: 4567,
    buildableRectWidthM: 19,
    buildableRectHeightM: 32.7,
    buildableRectAreaM2: 621.7,
    freeRectAreaM2: 621.7,
    joinedParcels: [
      { parcelNumber: "200/7", areaM2: 4000 },
      { parcelNumber: "200/8", areaM2: 567 },
    ],
    buildableHeadroom: {
      remainingFootprintM2: 0,
      remainingGfaM2: 0,
      existingFootprintM2: 4538,
      existingGfaM2: 78762,
    },
    buildings: [
      {
        stStavbe: "123",
        typeLabelSl: "Večstanovanjska stavba",
        yearBuilt: 1975,
        floors: 5,
        footprintM2: 4538,
        partsCount: 42,
        registrationStatusSl: "Vpisana z deli stavbe",
      },
    ],
    legalizationVerdict: {
      classLabelSl: "Stavba po 1968",
      cutoffLabelSl: "rok 1. 1. 2005",
      verdict150Sl: "verjetno ni izpolnjen",
      verdict146aSl: "negotov — zahteva preveritev",
      boundaryStatusSl: "Urejena meja",
      multiUnitNoteSl: "Preverja se za celotno stavbo.",
    },
    seismicZone: {
      pgaG: 0.25,
      labelSl: "Zmerna do visoka potresna nevarnost",
    },
    hazardCrossChecks: [
      {
        buildingLabelSl: "Stavba 123",
        summarySl: "Brez prekrivanja s poplavnimi območji DRSV.",
      },
    ],
    knockoutFlags: [
      {
        labelSl: "Varovalni pas ceste",
        severity: "warning",
        source: "DRSI / ZCes-2",
      },
    ],
    utilityConnectionBand: {
      totalMinEur: 0,
      totalMaxEur: 0,
      disclaimerSl: "Informativna ocena.",
    },
    s55Perks: {
      eiz: {
        matched: false,
        summarySl: "Podatkovna zbirka je v sinhronizaciji",
      },
      arsoNoise: {
        inCoverage: false,
        summarySl: "Podatkovna zbirka je v sinhronizaciji",
      },
    },
    compositeIndices: [
      {
        key: "gradbeni_potencial",
        titleSl: "Gradbeni potencial",
        score: 72,
        coveragePct: 90,
        formulaSl: "NRP + FZ + ovoj",
        inputs: [
          {
            labelSl: "Uporabni gradbeni ovoj",
            rawValue: "621,7 m²",
            earnedPts: 20,
            weightPts: 20,
            available: true,
          },
        ],
      },
    ],
    recommendedNextSteps: [
      {
        step: "Preverite uporabno dovoljenje na upravni enoti",
        legalBasis: "GZ-1",
      },
    ],
    ...overrides,
  }
}

describe("Sprint 2 PDF v4 parity, cache version, and MAP_OVERLAY_STYLES", () => {
  it("bumps REPORT_V4_RENDERER_VERSION to 2.4.0", () => {
    expect(REPORT_V4_RENDERER_VERSION).toBe("pdf-v4-3pass-2.4.0")
  })

  it("renders all 8 /analiza cards without Deep OPN articles for 14,90 / 19,90 € reports", () => {
    const { sections } = buildReportV4Sections(makeBaseInput({ deepOpn: null }))
    const ids = sections.map((s) => s.id)
    expect(ids).toContain("land_buildability_and_utilities")
    expect(ids).toContain("registered_buildings")
    expect(ids).toContain("building_permit_comparison")
    expect(ids).toContain("protection_regimes_unified")
    expect(ids).toContain("composite_indices")
    expect(ids).toContain("recommended_next_steps")
    expect(ids).not.toContain("deep_opn_eup_articles")

    const flatText = JSON.stringify(sections)
    expect(flatText).toContain("19,0 m × 32,7 m")
    expect(flatText).toContain("deli stavb: 42")
    expect(flatText).toContain("Vpisana z deli stavbe")
    expect(flatText).toContain("ag = 0,250 g")
    expect(flatText).toContain("STAVBE × DRSV / eVRD")
    expect(flatText).toContain("Varovalni pas ceste")
    expect(flatText).toContain("Okvirni strošek komunalnih priključkov")
    expect(flatText).toContain(
      "podatkovne zbirke v sinhronizaciji (MOPE EIz, ARSO hrup)"
    )
  })

  it("renders Deep OPN section with partial-coverage percentage for bundle_deep_opn", () => {
    const { sections } = buildReportV4Sections(
      makeBaseInput({
        deepOpn: {
          eupCode: "BS-1",
          coveredParcelCount: 1,
          totalParcelCount: 2,
          coveredAreaShare: 0.88,
          uncoveredParcelNumbers: ["200/8"],
          articles: [
            {
              articleNo: "13. člen",
              paragraphNo: "6",
              topic: "Oblikovanje",
              titleSl: "13. člen (6) Višina objektov",
              verbatimText: "Največja višina objektov je 12 m 16",
              citationLocator: "13. člen, 6. odst.",
            },
          ],
        },
      })
    )
    const opnSection = sections.find((s) => s.id === "deep_opn_eup_articles")
    expect(opnSection).toBeDefined()
    const flatText = JSON.stringify(opnSection)
    expect(flatText).toContain("1/2 parcel (88 % površine)")
    expect(flatText).toContain("13. člen, 6. odst. — Višina objektov")
    expect(flatText).not.toContain("12 m 16")
  })

  it("defines valid RGB tuples in MAP_OVERLAY_STYLES", () => {
    const allStyles = [
      MAP_OVERLAY_STYLES.parcelPhoto,
      MAP_OVERLAY_STYLES.building,
      MAP_OVERLAY_STYLES.inscribedRect,
      MAP_OVERLAY_STYLES.regimeHalo,
      ...Object.values(MAP_OVERLAY_STYLES.zkgji),
      ...Object.values(MAP_OVERLAY_STYLES.hazards),
    ]
    for (const st of allStyles) {
      expect(st.rgb).toHaveLength(3)
      for (const ch of st.rgb) {
        expect(ch).toBeGreaterThanOrEqual(0)
        expect(ch).toBeLessThanOrEqual(1)
      }
      expect(st.labelSl.length).toBeGreaterThan(2)
    }
  })
})
