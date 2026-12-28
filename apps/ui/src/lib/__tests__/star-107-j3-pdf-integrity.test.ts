import {
  PROVENANCE_MISSING,
  cleanOpnArticleBody,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import { REPORT_V4_RENDERER_VERSION } from "../pdf-v4/report-cache"
import { buildReportV4Sections } from "../pdf-v4/templates"
import type { ReportV4Input } from "../pdf-v4/types"
import { sanitizePdfV4Text } from "../pdf-v4/typography"
import { buildRegisterProvenanceFromRows } from "../register-provenance"

function makeMinimalInput(
  overrides: Partial<ReportV4Input> = {}
): ReportV4Input {
  return {
    subjectKey: "parcel:100100000000123456",
    archetype: "PARCELA",
    classifierVersion: "1.0.0",
    parcelBundleHash: "",
    municipalityName: "Ljubljana",
    koName: "Bežigrad",
    koId: 1727,
    parcelLabel: "100/7",
    eid: "100100000000123456",
    generatedAtIso: "2026-12-28",
    heroKpis: [],
    provenance: {},
    regimes: [],
    mnenjedajalci: [],
    maps: [],
    ...overrides,
  }
}

describe("STAR-107 J3 data & PDF integrity", () => {
  it("wires swapped cadastre.pipeline_run rows into provenance without fabricating dates", () => {
    const prov = buildRegisterProvenanceFromRows(
      [],
      [
        {
          id: "run-kn155-swapped",
          dataset_key: "KN_155_OMEJITVE",
          source_register: "GURS_KN_155",
          datum_stanja: "2026-12-26",
          finished_at: "2026-12-28T08:00:00Z",
          started_at: "2026-12-28T07:59:00Z",
          status: "swapped",
        },
        {
          id: "run-kn156-failed",
          dataset_key: "KN_156_POS_REZIMI",
          source_register: "GURS_KN_156",
          datum_stanja: "2026-12-26",
          finished_at: "2026-12-28T08:00:00Z",
          started_at: "2026-12-28T07:59:00Z",
          status: "failed",
        },
        {
          id: "run-ev361-no-date",
          dataset_key: "EV_361_VALUATIONS",
          source_register: "GURS_EV_361",
          datum_stanja: null,
          finished_at: "2026-12-28T08:00:00Z",
          started_at: "2026-12-28T07:59:00Z",
          status: "swapped",
        },
      ],
      new Date("2026-12-28T10:00:00Z")
    )

    const map = prov as Record<string, { as_of: string; confidence: string }>
    expect(map.GURS_KN_155?.as_of).toBe("2026-12-26")
    expect(map.GURS_KN_155?.confidence).toBe("high")
    expect(map.GURS_KN_156).toBeUndefined()
    expect(map.GURS_EV_361?.as_of).toBe(PROVENANCE_MISSING)
    expect(map.GURS_EV_361?.confidence).toBe("low")
  })

  it("labels EV 361 as parcel-only and includes exact parcel/eid on merged parcels", () => {
    const { sections } = buildReportV4Sections(
      makeMinimalInput({
        joinedParcels: [
          { parcelNumber: "572/1", areaM2: 400 },
          { parcelNumber: "572/2", areaM2: 300 },
        ],
        j2: {
          ev: {
            matchMethod: "eid",
            eid: "100100000000572001",
            koId: 428,
            parcelNo: "572/1",
            modelCode: "PPL",
            valueLevel: "14",
            generalizedValueEur: 85000,
            valueEurM2: 120,
            refDate: "2025-01-01",
            subjectType: "parcel",
            provenance: {
              sourceRegister: "GURS_EV_361",
              datumStanja: "2025-01-01",
              pipelineRunId: "run-ev-1",
            },
          },
          emvZones: [],
          provenance: {
            sourceRegister: "GURS_EMV_128",
            datumStanja: "2025-05-13",
            pipelineRunId: "run-emv-1",
          },
        },
      })
    )

    const j2Section = sections.find((s) => s.id === "j2_ev_emv_register")
    const evRow = j2Section?.blocks.find((b) => b.id === "j2-ev-361-row")
    expect(evRow?.tableCells?.[0]).toContain("parcela")
    expect(evRow?.tableCells?.[1]).toContain("samo zemljišče / parcela")
    expect(evRow?.tableCells?.[1]).toContain("brez stavb in delov stavb")
    expect(evRow?.tableCells?.[1]).toContain("Povezana parcela: 572/1")
    expect(evRow?.tableCells?.[1]).toContain("EID 100100000000572001")
  })

  it("fixes Razred Brok spacing, deduplicates GeoZS landslide rows, adds ZKGJI distance context, and bumps renderer version", () => {
    expect(sanitizePdfV4Text("Razred Brok 31. 12. 2030")).toBe(
      "Razred B — rok 31. 12. 2030"
    )
    expect(sanitizePdfV4Text("Brok 31. 12. 2030")).toBe(
      "Razred B — rok 31. 12. 2030"
    )
    expect(REPORT_V4_RENDERER_VERSION).toBe("pdf-v4-3pass-2.8.2")

    const { sections } = buildReportV4Sections(
      makeMinimalInput({
        drsvHazards: [
          {
            domain: "landslide",
            serviceLayerKey: "geozs_landslide",
            labelSl: "Plazovitost — visoka verjetnost",
            detailSl: "Območje verjetnosti zemeljskih plazov.",
            severityRank: 2,
            intersectAreaM2: 120,
            intersectSharePct: 30,
          },
          {
            domain: "landslide",
            serviceLayerKey: "geozs_landslide",
            labelSl: "Plazovitost — visoka verjetnost",
            detailSl: "Območje verjetnosti zemeljskih plazov.",
            severityRank: 2,
            intersectAreaM2: 120,
            intersectSharePct: 30,
          },
        ],
        compositeIndices: [
          {
            key: "komunalna_opremljenost",
            titleSl: "Komunalna opremljenost",
            score: 70,
            coveragePct: 100,
            formulaSl: "formula",
            inputs: [
              {
                labelSl: "Vodovod",
                rawValue: "12,5 m",
                earnedPts: 10,
                weightPts: 10,
                available: true,
              },
            ],
          },
        ],
      })
    )

    const regSection = sections.find(
      (s) => s.id === "protection_regimes_unified"
    )
    const landslideRows =
      regSection?.blocks.filter((b) => b.id.startsWith("regime-drsv-hz-")) ?? []
    expect(landslideRows).toHaveLength(1)

    const idxSection = sections.find((s) => s.id === "composite_indices")
    const waterRow = idxSection?.blocks.find((b) =>
      b.tableCells?.[0]?.includes("Vodovod")
    )
    expect(waterRow?.tableCells?.[1]).toContain("od meje parcele (ZKGJI)")
  })

  it("cleans raw <<, <<<, and Tabela 6 artifacts from OPN excerpts", () => {
    expect(
      cleanOpnArticleBody(
        "<<Dopustni pogoji gradnje Tabela 6>> FZ = 0,4 Tabela 6"
      )
    ).toBe("Dopustni pogoji gradnje FZ = 0,4")
    expect(cleanOpnArticleBody("SS - stanovanjske površine<<<")).toBe(
      "SS - stanovanjske površine"
    )
  })

  it("maps snapshot snake_case keys onto canonical provenance rows without duplicates", () => {
    const prov = buildRegisterProvenanceFromRows(
      [
        {
          dataset_key: "evrd_rnpd",
          source: "evrd_rnpd",
          as_of: "2026-12-26",
          cadence_days: 30,
        },
        {
          dataset_key: "opn_eup",
          source: "MNVP OPN",
          as_of: "2026-12-20",
          cadence_days: 90,
        },
        {
          dataset_key: "etn_sales",
          source: "GURS ETN",
          as_of: "2026-12-01",
          cadence_days: 90,
        },
        {
          dataset_key: "etn_land_sales",
          source: "GURS ETN",
          as_of: "2026-12-22",
          cadence_days: 90,
        },
        {
          dataset_key: "zces2_road_corridors",
          source: "zces2_road_corridors",
          as_of: "2026-12-26",
          cadence_days: 90,
        },
      ],
      [],
      new Date("2026-12-28T10:00:00Z")
    ) as Record<string, { as_of: string; source: string }>

    expect(prov.ZVKD_EVRD_RNPD?.as_of).toBe("2026-12-26")
    expect(prov.MNVP_OPN_NRP?.as_of).toBe("2026-12-20")
    expect(prov.GURS_ETN_SALES?.as_of).toBe("2026-12-22")
    expect(prov.ZCES2_ROAD_CORRIDORS?.as_of).toBe("2026-12-26")
    expect(prov.evrd_rnpd).toBeUndefined()
    expect(prov.opn_eup).toBeUndefined()
    expect(prov.etn_sales).toBeUndefined()
    expect(prov.etn_land_sales).toBeUndefined()
    expect(prov.zces2_road_corridors).toBeUndefined()
  })

  it("falls back to registerProvenance dates for empty KN 155/156 inline Viri line and dedupes landslide label/value", () => {
    const { sections } = buildReportV4Sections(
      makeMinimalInput({
        provenance: {
          GURS_KN_155: {
            source: "GURS_KN_155",
            as_of: "2026-12-26",
            cadence_days: 30,
            is_stale: false,
            confidence: "high",
          },
          GURS_KN_156: {
            source: "GURS_KN_156",
            as_of: "2026-12-26",
            cadence_days: 30,
            is_stale: false,
            confidence: "high",
          },
        } as ReportV4Input["provenance"],
        j3a: {
          consentZones: [],
          regimeZones: [],
          bonitete: [
            {
              eidBonite: "b1",
              boniteta: 45,
              povrsinaM2: null,
              statementSl: "Boniteta 45 točk.",
            },
          ],
          provenance: {
            kn155: {
              sourceRegister: "GURS_KN_155",
              datumStanja: PROVENANCE_MISSING,
              pipelineRunId: null,
            },
            kn156: {
              sourceRegister: "GURS_KN_156",
              datumStanja: PROVENANCE_MISSING,
              pipelineRunId: null,
            },
            kn124: {
              sourceRegister: "GURS_KN_124",
              datumStanja: "2026-12-26",
              pipelineRunId: null,
            },
          },
        },
        drsvHazards: [
          {
            domain: "landslide",
            serviceLayerKey: "geozs_landslide",
            labelSl:
              "Opozorilna karta plazovitosti - srednja verjetnost (GeoZS/DRSV)",
            detailSl:
              "Opozorilna karta plazovitosti - srednja verjetnost (GeoZS/DRSV)",
            severityRank: 2,
          },
        ],
      })
    )

    const j3aSection = sections.find((s) => s.id === "j3a_register_facts")
    const viriNote = j3aSection?.blocks.find(
      (b) => b.id === "j3a-provenance-note"
    )
    expect(viriNote?.textLines?.[0]).toContain("26. 12. 2026")
    expect(viriNote?.textLines?.[0]).not.toContain(PROVENANCE_MISSING)

    const regSection = sections.find(
      (s) => s.id === "protection_regimes_unified"
    )
    const landslideRow = regSection?.blocks.find(
      (b) => b.id === "regime-drsv-hz-0"
    )
    expect(landslideRow?.tableCells?.[0]).toBe("Plazovitost (GeoZS / DRSV)")
    expect(landslideRow?.tableCells?.[1]).toBe(
      "Opozorilna karta — srednja verjetnost"
    )
  })
})
