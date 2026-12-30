import {
  PROVENANCE_MISSING,
  buildDatasetProvenanceEntry,
  cleanOpnArticleBody,
  computeCanonicalMergedFz,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import { formatAreaGroupedM2, formatEurRangeSI } from "../format-si"
import { buildReportV4Sections } from "../pdf-v4/templates"
import type { ReportV4Input } from "../pdf-v4/types"
import { sanitizePdfV4Text } from "../pdf-v4/typography"

function makeMinimalReportInput(
  overrides: Partial<ReportV4Input> = {}
): ReportV4Input {
  const now = new Date("2026-12-30T12:00:00Z")

  return {
    archetype: "HISA",
    classifierVersion: "1.0.0",
    parcelBundleHash: "test-bundle-hash",
    subjectKey: "parcel:100100100001",
    koId: 1723,
    koName: "Bežigrad",
    parcelLabel: "700 + 686 + 699",
    eid: "100100100001",
    municipalityName: "Mestna občina Ljubljana",
    generatedAtIso: "2026-12-30T12:00:00Z",
    heroKpis: [
      {
        key: "area",
        labelSl: "Površina",
        valueFormatted: "1.848,0 m²",
        unit: "m²",
      },
    ],
    regimes: [],
    mnenjedajalci: [],
    maps: [],
    provenance: {
      GURS_KN_PARCELE: buildDatasetProvenanceEntry(
        { source: "GURS KN", as_of: "2026-12-01", cadence_days: 30 },
        now
      ),
      GURS_KN_STAVBE: buildDatasetProvenanceEntry(
        { source: "GURS KN", as_of: PROVENANCE_MISSING, cadence_days: 30 },
        now
      ),
      GURS_REN: buildDatasetProvenanceEntry(
        {
          source: "EV 361 / EMV 128",
          as_of: PROVENANCE_MISSING,
          cadence_days: 365,
        },
        now
      ),
    },
    joinedParcels: [
      {
        parcelNumber: "700",
        areaM2: 1000,
        boundaryStatus: "NEUREJENA",
        boundaryStatusSl: "Neurejena meja",
      },
      {
        parcelNumber: "686",
        areaM2: 500,
        boundaryStatus: "NEUREJENA",
        boundaryStatusSl: "Neurejena meja",
      },
      {
        parcelNumber: "699",
        areaM2: 348,
        boundaryStatus: "UREJENA",
        boundaryStatusSl: "Meja je urejena",
      },
    ],
    ...overrides,
  }
}

describe("STAR-123 Round 10 PDF & GPKG parity and branding regressions", () => {
  it("preserves per-parcel boundary_status on merged parcels (699 stays urejena even if 700 is neurejena)", () => {
    const built = buildReportV4Sections(makeMinimalReportInput())
    const landSection = built.sections.find(
      (s) => s.id === "land_buildability_and_utilities"
    )
    const joinedRow = landSection?.blocks.find(
      (b) => b.id === "land-joined-parcels"
    )

    expect(joinedRow).toBeDefined()
    const cellsText = (joinedRow?.tableCells ?? []).join(" ")
    expect(cellsText).toContain("700 (1.000,0 m², Neurejena meja)")
    expect(cellsText).toContain("699 (348,0 m², Meja je urejena)")
  })

  it("includes small/auxiliary buildings (like 9436, 14 m²) in union-of-parcels combined FZ", () => {
    const result = computeCanonicalMergedFz([
      {
        areaOfficialM2: 1000,
        existingFz: 182 / 1000,
        buildings: [{ stavbaEid: "eid-100", stStavbe: "100", areaM2: 182 }],
      },
      {
        areaOfficialM2: 500,
        existingFz: null,
        buildings: [],
      },
      {
        areaOfficialM2: 348,
        existingFz: null,
        buildings: [{ stavbaEid: "eid-9436", stStavbe: "9436", areaM2: 14 }],
      },
    ])

    expect(result.totalAreaM2).toBe(1848)
    expect(result.buildingFootprintM2).toBe(196)
    expect(result.fzPct).toBe(10.6)
  })

  it("deduplicates triplicated DRSV hazard rows while preserving distinct hazards", () => {
    const input = makeMinimalReportInput({
      drsvHazards: [
        {
          serviceLayerKey: "drsv_flood_q100",
          domain: "flood",
          labelSl: "Poplavno območje Q100",
          detailSl: "Razred srednje nevarnosti",
          severityRank: 2,
        },
        {
          serviceLayerKey: "drsv_flood_q100",
          domain: "flood",
          labelSl: "Poplavno območje Q100",
          detailSl: "Razred srednje nevarnosti",
          severityRank: 2,
        },
        {
          serviceLayerKey: "drsv_flood_q100",
          domain: "flood",
          labelSl: "Poplavno območje Q100",
          detailSl: "Razred srednje nevarnosti",
          severityRank: 2,
        },
        {
          serviceLayerKey: "drsv_landslide",
          domain: "landslide",
          labelSl: "Plazovitost",
          detailSl: "Majhna verjetnost",
          severityRank: 1,
        },
      ],
    })
    const built = buildReportV4Sections(input)
    const regimeSection = built.sections.find(
      (s) => s.id === "protection_regimes_unified"
    )
    const drsvRows = (regimeSection?.blocks ?? []).filter((b) =>
      b.id.startsWith("regime-drsv-hz-")
    )

    expect(drsvRows).toHaveLength(2)
  })

  it("resolves real Section 6 snapshot dates from sibling/register provenance instead of ni podatka", () => {
    const input = makeMinimalReportInput({
      j2: {
        ev: {
          subjectType: "parcel",
          eid: "100100100001",
          koId: 1723,
          parcelNo: "700",
          modelCode: "ZAZ",
          valueLevel: "10",
          generalizedValueEur: 120000,
          valueEurM2: 197,
          matchMethod: "eid",
          refDate: "2025-01-01",
          provenance: {
            sourceRegister: "EV 361",
            datumStanja: "2025-01-01",
            pipelineRunId: null,
          },
        },
        emvZones: [],
        evBuildings: [],
        provenance: {
          sourceRegister: "EMV 128",
          datumStanja: "2025-06-15",
          pipelineRunId: null,
        },
      },
    })
    const built = buildReportV4Sections(input)
    const provSection = built.sections.find(
      (s) => s.id === "dataset_provenance"
    )
    const renRow = provSection?.blocks.find((b) => b.id === "prov-GURS_REN")
    const stavbeRow = provSection?.blocks.find(
      (b) => b.id === "prov-GURS_KN_STAVBE"
    )

    expect(renRow?.tableCells?.join(" ")).toContain("1. 1. 2025")
    expect(renRow?.tableCells?.join(" ")).not.toContain("ni podatka")
    expect(stavbeRow?.tableCells?.join(" ")).toContain("1. 12. 2026")
    expect(stavbeRow?.tableCells?.join(" ")).not.toContain("ni podatka")
  })

  it("fixes OPN typos and unclosed guillemet quotes", () => {
    expect(cleanOpnArticleBody("Velja 34. člen, 14. odst. a odloka.")).toBe(
      "Velja 34. člen, 14. odst."
    )
    expect(cleanOpnArticleBody("Velja 34. člen, 14. odst. a odloka")).toBe(
      "Velja 34. člen, 14. odst."
    )
    expect(cleanOpnArticleBody("13. člen, 5. odst. besedilo>>")).toBe(
      "13. člen, 5. odst. besedilo"
    )
  })

  it("sanitizes §/m² currency glyph defect and formats sl-SI numbers and ranges", () => {
    expect(sanitizePdfV4Text("197 §/m²")).toBe("197 €/m²")
    expect(sanitizePdfV4Text("6.500 €-16.000 €")).toBe("6.500 € – 16.000 €")
    expect(formatAreaGroupedM2(1848)).toMatch(/1\.848/)
    expect(formatEurRangeSI(6500, 16000)).toBe("6.500 € – 16.000 €")
  })
})
