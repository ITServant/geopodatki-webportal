import {
  PROVENANCE_MISSING,
  STALE_DATASET_NOTICE_SL,
  buildDatasetProvenanceEntry,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import { ENRICHMENT_CACHE_SCHEMA_VERSION } from "@/lib/gurs-wfs"
import {
  canonicalizeJson,
  computeDataFingerprint,
  computeReportPayloadKey,
} from "@/lib/pdf-v4/report-cache"
import { buildReportV4Sections } from "@/lib/pdf-v4/templates"
import type { ReportV4Input } from "@/lib/pdf-v4/types"
import { formatRegisterAsOfFooterSl } from "@/lib/register-provenance"

function makeMinimalReportInput(
  overrides: Partial<ReportV4Input> = {}
): ReportV4Input {
  return {
    subjectKey: "parcel:100100001234567890",
    archetype: "PARCELA",
    classifierVersion: "cls-v1",
    parcelBundleHash: "bundle-hash-1",
    municipalityName: "Ljubljana",
    koName: "Bežigrad",
    koId: 1733,
    parcelLabel: "123/4",
    eid: "100100001234567890",
    generatedAtIso: "2026-12-28T06:00:00.000Z",
    heroKpis: [],
    provenance: {
      GURS_KN_PARCELE: buildDatasetProvenanceEntry(
        {
          source: "GURS KN",
          as_of: PROVENANCE_MISSING,
          cadence_days: 30,
        },
        new Date("2026-12-28T00:00:00Z")
      ),
      MNVP_OPN_NRP: buildDatasetProvenanceEntry(
        {
          source: "MNVP OPN",
          as_of: "2024-01-01",
          cadence_days: 90,
        },
        new Date("2026-12-28T00:00:00Z")
      ),
    },
    regimes: [
      {
        id: "regime-a",
        source: "DRSV",
        kind: "poplavno_obmocje",
        tier: null,
        esdId: null,
        nameSl: "Poplavno območje A",
        severity: "caution",
        legalRef: "ZV-1",
        asOf: "2026-01-01",
      },
    ],
    mnenjedajalci: [],
    maps: [],
    ...overrides,
  }
}

describe("J-Alpha-2: PROVENANCE_MISSING & cache version", () => {
  it("exports PROVENANCE_MISSING = 'ni podatka' and bumps ENRICHMENT_CACHE_SCHEMA_VERSION to 4", () => {
    expect(PROVENANCE_MISSING).toBe("ni podatka")
    expect(ENRICHMENT_CACHE_SCHEMA_VERSION).toBe(4)
  })

  it("marks missing provenance as low confidence without stale badge in PDF table", () => {
    const input = makeMinimalReportInput()
    expect(input.provenance.GURS_KN_PARCELE?.as_of).toBe(PROVENANCE_MISSING)
    expect(input.provenance.GURS_KN_PARCELE?.confidence).toBe("low")

    const { sections } = buildReportV4Sections(input)
    const provSection = sections.find((s) => s.id === "dataset_provenance")
    expect(provSection).toBeDefined()

    const gursRow = provSection?.blocks.find(
      (b) => b.id === "prov-GURS_KN_PARCELE"
    )
    expect(gursRow?.tableCells?.[1]).toContain(PROVENANCE_MISSING)
    expect(gursRow?.tableCells?.[1]).not.toContain(STALE_DATASET_NOTICE_SL)

    // Genuinely stale ISO date still displays the stale notice
    const opnRow = provSection?.blocks.find((b) => b.id === "prov-MNVP_OPN_NRP")
    expect(opnRow?.tableCells?.[1]).toContain(STALE_DATASET_NOTICE_SL)
  })

  it("renders 'ni podatka' in UI footer when snapshot is absent", () => {
    const footer = formatRegisterAsOfFooterSl({})
    expect(footer).toContain(`GURS KN: ${PROVENANCE_MISSING}`)
    expect(footer).toContain(`ETN: ${PROVENANCE_MISSING}`)
  })
})

describe("J-Alpha-2: computeReportPayloadKey()", () => {
  it("produces identical SHA-256 regardless of object key insertion order", () => {
    const a = canonicalizeJson({ b: 2, a: { z: 1, y: 2 } })
    const b = canonicalizeJson({ a: { y: 2, z: 1 }, b: 2 })
    expect(a).toBe(b)

    const k1 = computeReportPayloadKey({
      subjectKey: "parcel:1",
      regimeIds: ["r-b", "r-a", "r-a"],
      provenance: {
        B: { source_register: "DRSV", datum_stanja: "2026-01-01" },
        A: { source_register: "GURS KN", datum_stanja: "2026-02-01" },
      },
    })
    const k2 = computeReportPayloadKey({
      subjectKey: "parcel:1",
      regimeIds: ["r-a", "r-b"],
      provenance: {
        A: { datum_stanja: "2026-02-01", source_register: "GURS KN" },
        B: { datum_stanja: "2026-01-01", source_register: "DRSV" },
      },
    })
    expect(k1).toBe(k2)
    expect(k1).toMatch(/^[0-9a-f]{64}$/)
  })

  it("invalidates key when a regime ID changes even if regimeCount is unchanged", () => {
    const base = makeMinimalReportInput({
      regimes: [
        {
          id: "regime-a",
          source: "DRSV",
          kind: "poplavno_obmocje",
          tier: null,
          esdId: null,
          nameSl: "Poplavno območje",
          severity: "caution",
          legalRef: "ZV-1",
          asOf: "2026-01-01",
        },
      ],
    })
    const changed = makeMinimalReportInput({
      regimes: [
        {
          id: "regime-b",
          source: "DRSV",
          kind: "poplavno_obmocje",
          tier: null,
          esdId: null,
          nameSl: "Poplavno območje",
          severity: "caution",
          legalRef: "ZV-1",
          asOf: "2026-01-01",
        },
      ],
    })
    expect(base.regimes).toHaveLength(changed.regimes.length)
    expect(computeDataFingerprint(base, "sec-1")).not.toBe(
      computeDataFingerprint(changed, "sec-1")
    )
  })

  it("does NOT invalidate key when only generatedAtIso changes", () => {
    const day1 = makeMinimalReportInput({
      generatedAtIso: "2026-12-28T23:59:59.000Z",
    })
    const day2 = makeMinimalReportInput({
      generatedAtIso: "2026-12-29T00:00:01.000Z",
    })
    expect(computeDataFingerprint(day1, "sec-1")).toBe(
      computeDataFingerprint(day2, "sec-1")
    )
  })
})
