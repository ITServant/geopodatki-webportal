import { createHash } from "node:crypto"

import { PROVENANCE_MISSING } from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import {
  REPORT_V4_RENDERER_VERSION,
  buildReportV4CacheKey,
  computeDataFingerprint,
  computeReportPayloadKey,
} from "../pdf-v4/report-cache"
import { buildReportV4Sections } from "../pdf-v4/templates"
import type { ReportV4Input } from "../pdf-v4/types"
import { validatePdfBufferWithSha256 } from "../s3-storage"

const FORBIDDEN_J3A_J2_PHRASES = [
  "soglasje ni potrebno",
  "parcelacija je dovoljena",
  "podcenjeno",
  "precenjeno",
] as const

function makeBaseInput(overrides?: Partial<ReportV4Input>): ReportV4Input {
  return {
    subjectKey: "parcel:100100000277540800",
    archetype: "HISA",
    classifierVersion: "1.0.0",
    parcelBundleHash: "",
    municipalityName: "Ljubljana",
    koName: "Bežigrad",
    koId: 1727,
    parcelLabel: "200/7",
    eid: "100100000277540800",
    generatedAtIso: "2026-12-28",
    heroKpis: [],
    provenance: {
      GURS_KN_PARCELE: {
        source: "GURS KN",
        as_of: PROVENANCE_MISSING,
        cadence_days: 7,
        is_stale: true,
        confidence: "low",
      },
      GURS_REN: {
        source: "GURS EV 361",
        as_of: "2025-01-01",
        cadence_days: 365,
        is_stale: false,
        confidence: "high",
      },
    },
    regimes: [],
    mnenjedajalci: [],
    maps: [],
    j3a: {
      consentZones: [
        {
          eidOmejit: "KN155-1",
          stAkta: "AKT-2024-01",
          statementSl:
            "Parcela sega v območje evidentirane omejitve oz. soglasja po KN 155 (akt: AKT-2024-01).",
        },
      ],
      regimeZones: [
        {
          posebniReId: "KN156-9",
          maskaOom: "VVO_II",
          statementSl:
            "Parcela sega v območje posebnega režima po KN 156 (oznaka režima: VVO_II).",
        },
      ],
      bonitete: [
        {
          eidBonite: "KN124-3",
          boniteta: 68,
          povrsinaM2: 450,
          statementSl:
            "Na delu parcele je evidentirana boniteta zemljišča 68 točk po KN 124.",
        },
      ],
      provenance: {
        kn155: {
          sourceRegister: "GURS_KN_155",
          datumStanja: "2026-12-01",
          pipelineRunId: "run-kn155-01",
        },
        kn156: {
          sourceRegister: "GURS_KN_156",
          datumStanja: PROVENANCE_MISSING,
          pipelineRunId: null,
        },
        kn124: {
          sourceRegister: "GURS_KN_124",
          datumStanja: "2026-11-15",
          pipelineRunId: "run-kn124-02",
        },
      },
    },
    j2: {
      ev: {
        matchMethod: "eid",
        eid: "100100000277540800",
        koId: 1727,
        parcelNo: "200/7",
        modelCode: "STA",
        valueLevel: "12",
        generalizedValueEur: 245000,
        valueEurM2: 2450,
        refDate: "2025-01-01",
        subjectType: "parcel",
        provenance: {
          sourceRegister: "GURS_EV_361",
          datumStanja: "2025-01-01",
          pipelineRunId: "run-ev-2025",
        },
      },
      emvZones: [
        {
          modelCode: "STA",
          zoneId: "Z-101",
          zoneName: "Bežigrad center",
          valueLevel: 12,
          validFrom: "2025-01-01",
          refDate: "2025-01-01",
        },
      ],
      provenance: {
        sourceRegister: "GURS_EMV_128",
        datumStanja: "2025-01-01",
        pipelineRunId: "run-emv-2025",
      },
    },
    ...overrides,
  }
}

describe("J-Alpha-4: PDF v4 J3A/J2 blocks, provenance sidecars, payload hash & validation", () => {
  it("invalidates computeReportPayloadKey() on J3A, J2, and rendererVersion changes, NOT on generatedAtIso", () => {
    const base = makeBaseInput({ generatedAtIso: "2026-12-28" })
    const sameDifferentDate = makeBaseInput({ generatedAtIso: "2027-01-15" })

    const baseKey = computeDataFingerprint(base, "sec-hash-1")
    const diffDateKey = computeDataFingerprint(sameDifferentDate, "sec-hash-1")
    expect(diffDateKey).toBe(baseKey)

    // Changing J3A invalidates the key
    const changedJ3a = makeBaseInput({
      j3a: {
        ...base.j3a!,
        bonitete: [
          {
            eidBonite: "KN124-99",
            boniteta: 75,
            povrsinaM2: 450,
            statementSl:
              "Na delu parcele je evidentirana boniteta zemljišča 75 točk po KN 124.",
          },
        ],
      },
    })
    expect(computeDataFingerprint(changedJ3a, "sec-hash-1")).not.toBe(baseKey)

    // Changing J2 invalidates the key
    const changedJ2 = makeBaseInput({
      j2: {
        ...base.j2!,
        ev: {
          ...base.j2!.ev,
          generalizedValueEur: 260000,
        },
      },
    })
    expect(computeDataFingerprint(changedJ2, "sec-hash-1")).not.toBe(baseKey)

    // Changing rendererVersion invalidates the key
    const keyV1 = computeReportPayloadKey({
      subjectKey: base.subjectKey,
      rendererVersion: "pdf-v4-3pass-2.6.1",
    })
    const keyV2 = computeReportPayloadKey({
      subjectKey: base.subjectKey,
      rendererVersion: REPORT_V4_RENDERER_VERSION,
    })
    expect(keyV1).not.toBe(keyV2)
    expect(
      buildReportV4CacheKey(base, ["j3a_register_facts"]).rendererVersion
    ).toBe("pdf-v4-3pass-2.7.0")
  })

  it("renders J3A/J2 blocks with provenance sidecars, ZMVN-1 disclaimer, suppressed stale tag on PROVENANCE_MISSING, and zero forbidden phrases", () => {
    const { sections } = buildReportV4Sections(makeBaseInput())
    const j3aSection = sections.find((s) => s.id === "j3a_register_facts")
    const j2Section = sections.find((s) => s.id === "j2_ev_emv_register")
    const provSection = sections.find((s) => s.id === "dataset_provenance")

    expect(j3aSection).toBeDefined()
    expect(j2Section).toBeDefined()
    expect(provSection).toBeDefined()

    const j3aText = JSON.stringify(j3aSection)
    expect(j3aText).toContain("KN 155")
    expect(j3aText).toContain("KN 156")
    expect(j3aText).toContain("KN 124")
    expect(j3aText).toContain("GURS_KN_155")
    expect(j3aText).toContain("run-kn155-01")
    expect(j3aText).toContain(PROVENANCE_MISSING)

    const j2Text = JSON.stringify(j2Section)
    expect(j2Text).toContain("EV 361")
    expect(j2Text).toContain("EMV 128")
    expect(j2Text).toContain("1. 1. 2025")
    expect(j2Text).toContain("ZMVN-1")
    expect(j2Text).toContain("GURS_EV_361")
    expect(j2Text).toContain("run-ev-2025")

    // Suppresses stale tag when datum_stanja === PROVENANCE_MISSING
    const provJson = JSON.stringify(provSection)
    const missingRow = provSection!.blocks.find(
      (b) => b.id === "prov-GURS_KN_PARCELE"
    )
    expect(missingRow).toBeDefined()
    expect(JSON.stringify(missingRow)).toContain(PROVENANCE_MISSING)
    expect(JSON.stringify(missingRow)).not.toContain("zastarel")
    expect(provJson).toContain("GURS EV 361")

    // Zero forbidden legal conclusions or valuation opinions
    const allLower = `${j3aText}\n${j2Text}`.toLowerCase()
    for (const phrase of FORBIDDEN_J3A_J2_PHRASES) {
      expect(allLower).not.toContain(phrase)
    }
  })

  it("validates cached PDF buffers by %PDF- header, %%EOF trailer, and SHA-256 metadata", () => {
    const validPdf = Buffer.from(
      "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
      "ascii"
    )
    const validSha = createHash("sha256").update(validPdf).digest("hex")

    expect(validatePdfBufferWithSha256(validPdf, validSha)).toEqual({
      valid: true,
      sha256: validSha,
    })

    // Garbage > 100 bytes must be rejected
    const garbage = Buffer.alloc(256, 0x41)
    expect(validatePdfBufferWithSha256(garbage)).toMatchObject({
      valid: false,
      reason: "bad_header",
    })

    // Truncated PDF missing %%EOF must be rejected
    const truncated = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "ascii")
    expect(validatePdfBufferWithSha256(truncated)).toMatchObject({
      valid: false,
      reason: "missing_eof",
    })

    // SHA-256 mismatch must be rejected
    expect(validatePdfBufferWithSha256(validPdf, "0".repeat(64))).toMatchObject(
      {
        valid: false,
        reason: "sha256_mismatch",
      }
    )
  })
})
