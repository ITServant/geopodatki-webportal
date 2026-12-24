import {
  findMunicipalityBySlugOrName,
  getMunicipalityNeighborSlugs,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import {
  computeDataFingerprint,
  REPORT_V4_RENDERER_VERSION,
} from "../pdf-v4/report-cache"
import type { ReportV4Input } from "../pdf-v4/types"
import { sanitizePdfV4Text } from "../pdf-v4/typography"

function minimalReportInput(
  branding?: ReportV4Input["branding"]
): ReportV4Input {
  return {
    subjectKey: "parcel:12345678",
    archetype: "PARCELA",
    classifierVersion: "v1",
    parcelBundleHash: "hash1",
    municipalityName: "Ljubljana",
    koName: "Bežigrad",
    koId: 1722,
    parcelLabel: "100/1",
    eid: "12345678",
    generatedAtIso: "2026-12-25T00:00:00Z",
    heroKpis: [],
    provenance: {},
    regimes: [],
    mnenjedajalci: [],
    maps: [],
    branding: branding ?? null,
  }
}

describe("Sprint G2 regressions", () => {
  it("strips stray markup artifacts like <<< and </> from PDF v4 text", () => {
    expect(sanitizePdfV4Text("SS - stanovanjske površine<<<")).toBe(
      "SS - stanovanjske površine"
    )
    expect(sanitizePdfV4Text("<strong>Test</strong> >>>")).toBe("Test")
    expect(sanitizePdfV4Text("<<<Uvodni tekst</>")).toBe("Uvodni tekst")
  })

  it("bumps REPORT_V4_RENDERER_VERSION and hashes branding.subtitle in fingerprint", () => {
    expect(REPORT_V4_RENDERER_VERSION).toBe("pdf-v4-3pass-2.6.1")

    const a = computeDataFingerprint(
      minimalReportInput({
        mode: "co_brand",
        companyName: "Studio Test d.o.o.",
        subtitle: "Arhitektura",
        accentHex: "#61EAC8",
      }),
      "sec1"
    )
    const b = computeDataFingerprint(
      minimalReportInput({
        mode: "co_brand",
        companyName: "Studio Test d.o.o.",
        subtitle: "Urbanizem in svetovanje",
        accentHex: "#61EAC8",
      }),
      "sec1"
    )
    expect(a).not.toBe(b)
  })

  it("resolves real geographic neighbors for major Slovenian municipalities", () => {
    const ljNeighbors = getMunicipalityNeighborSlugs("ljubljana")
    expect(ljNeighbors).toBeTruthy()
    expect(ljNeighbors).toContain("domzale")
    expect(ljNeighbors).toContain("medvode")
    for (const slug of ljNeighbors ?? []) {
      expect(findMunicipalityBySlugOrName(slug)).not.toBeNull()
    }

    const mbNeighbors = getMunicipalityNeighborSlugs("maribor")
    expect(mbNeighbors).toContain("pesnica")
    expect(mbNeighbors).toContain("hoce-slivnica")
  })
})
