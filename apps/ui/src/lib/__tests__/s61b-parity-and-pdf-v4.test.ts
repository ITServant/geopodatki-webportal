import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  CLASSIFIER_VERSION,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  type DatasetKey,
  type DatasetProvenanceMap,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import { formatRegimeCountSl } from "@/lib/canonical-subject"
import { formatUtilityOperatorLabel } from "@/lib/gurs-wfs"
import { decodeBase64Bytes } from "@/lib/pdf-v4/typography"
import {
  S55_SYNCING_NOTICE_SL,
  buildHonestS55Perks,
} from "@/lib/s55-perks-guard"
import { buildReportPdfV4, type ReportV4Input } from "@/lib/unicode-analiza-pdf"

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAADklEQVR4nGP4z4AEGJG5AD3vAv8X4b0AAAAAAElFTkSuQmCC"
const SAMPLE_PNG_BYTES = decodeBase64Bytes(SAMPLE_PNG_BASE64)

function makeProvenance(): DatasetProvenanceMap {
  const ref = new Date("2026-12-14")
  const entries: [DatasetKey, string, string, number][] = [
    ["GURS_KN_PARCELE", "GURS KN (CC BY 4.0)", "2026-12-01", 30],
    ["GURS_KN_STAVBE", "GURS KN (CC BY 4.0)", "2026-12-01", 30],
    ["GURS_KN_DELI_STAVB", "GURS KN — deli stavb", "2026-12-01", 30],
    ["GURS_KN_PROSTORI", "GURS KN — prostori", "2026-12-01", 30],
    ["MNVP_OPN_NRP", "MNVP OPN", "2026-11-15", 90],
    [
      "ZVKD_EVRD_RNPD",
      "MK / ZVKD — kulturna dediščina (eVRD)",
      "2026-11-20",
      30,
    ],
    ["DRSV_POPLAVE_VODE", "DRSV", "2026-11-10", 90],
    ["ARSO_POTRES_NARAVA", "ARSO", "2026-11-01", 180],
    ["GURS_ZKGJI", "GURS ZKGJI", "2026-12-01", 30],
    ["GURS_DMR", "GURS DMR", "2026-11-01", 365],
    ["GURS_ETN_SALES", "GURS ETN", "2026-10-15", 90],
    ["GURS_REN", "GURS REN", "2026-01-01", 365],
  ]
  const map: DatasetProvenanceMap = {}
  for (const [k, src, asOf, cad] of entries) {
    map[k] = buildDatasetProvenanceEntry(
      { source: src, as_of: asOf, cadence_days: cad },
      ref
    )
  }

  return map
}

function make7PageInput(): ReportV4Input {
  const bbox = { minX: 460000, minY: 100000, maxX: 460100, maxY: 100080 }
  const ring: [number, number][] = [
    [460020, 100020],
    [460070, 100020],
    [460070, 100060],
    [460020, 100060],
  ]

  return {
    subjectKey: buildSubjectKey({ type: "parcel", eid: "9999-201-1" }),
    archetype: "HISA",
    classifierVersion: CLASSIFIER_VERSION,
    parcelBundleHash: "test-hash",
    municipalityName: "Občina Test",
    koName: "TESTNA K.O.",
    koId: 9999,
    parcelLabel: "201/1 + 201/2",
    eid: "9999-201-1",
    generatedAtIso: "2026-12-14",
    heroKpis: buildArchetypeHeroKpis("HISA", {
      buildableGbpM2: 320,
      existingFzPct: 24.5,
      regimeCount: 2,
      permitRegimeLabelSl: "Preverba po GZ-1",
    }),
    provenance: makeProvenance(),
    regimes: [
      {
        id: "r1",
        source: "DRSV",
        kind: "vodovarstveno_obmocje",
        tier: "varstveno_obmocje",
        esdId: null,
        nameSl: "VVO III",
        legalRef: "Uredba VVO",
        severity: "caution",
        asOf: "2026-12-01",
      },
      {
        id: "r2",
        source: "DRSV",
        kind: "poplavno_obmocje",
        tier: null,
        esdId: null,
        nameSl: "Razred majhne poplavne nevarnosti",
        legalRef: "DRSV",
        severity: "caution",
        asOf: "2026-12-01",
      },
    ],
    mnenjedajalci: [],
    maps: [
      {
        purpose: "buildability",
        titleSl: "Karta 1: Zazidljivost in včrtani pravokotnik",
        subtitleSl: "NRP izrez + GURS KN",
        contentHash: "m1",
        cornerPillText: "k.o. TESTNA (9999) · 201/1 + 201/2",
        datasetKey: "MNVP_OPN_NRP",
        rasterBytes: SAMPLE_PNG_BYTES,
        bbox,
        parcelRingsD96: [ring],
      },
      {
        purpose: "situation",
        titleSl: "Karta 2: Katastrska situacija",
        subtitleSl: "DOF025 + katastrske meje",
        contentHash: "m2",
        cornerPillText: "201/1 + 201/2",
        datasetKey: "GURS_KN_PARCELE",
        rasterBytes: SAMPLE_PNG_BYTES,
        bbox,
        parcelRingsD96: [ring],
        isPhotoBase: true,
      },
      {
        purpose: "utilities",
        titleSl: "Karta 3: Gospodarska javna infrastruktura",
        subtitleSl: "ZKGJI vodi (razdalja od meje)",
        contentHash: "m3",
        cornerPillText: "Odmiki od meje parcele (ZKGJI)",
        datasetKey: "GURS_ZKGJI",
        rasterBytes: SAMPLE_PNG_BYTES,
        bbox,
        parcelRingsD96: [ring],
      },
      {
        purpose: "heritage",
        titleSl: "Karta 4: Varstveni režimi in omejitve",
        subtitleSl: "ZVKD / DRSV / ARSO / ZCes-2",
        contentHash: "m4",
        cornerPillText: formatRegimeCountSl(2),
        datasetKey: "ZVKD_EVRD_RNPD",
        rasterBytes: SAMPLE_PNG_BYTES,
        bbox,
        parcelRingsD96: [ring],
      },
    ],
    buildableRectAreaM2: 320,
    freeRectAreaM2: 110,
    buildableAreaM2: 650,
    parcelAreaM2: 650,
    nrpSplit: [{ code: "SSse", labelSl: "Stanovanjske površine", pct: 100 }],
    fzPct: 24.5,
    zkgjiDistances: [
      { labelSl: "road", distanceLabelSl: "poteka po parceli" },
      { labelSl: "water", distanceLabelSl: "16,0 m od meje parcele" },
    ],
    buildings: [
      {
        stStavbe: "101",
        typeLabelSl: "Stanovanjska stavba",
        yearBuilt: 1992,
        floors: 2,
        footprintM2: 120,
      },
    ],
    s55Perks: buildHonestS55Perks({
      perks: null,
      availability: {
        mopeEizPopulated: false,
        zces2Populated: false,
        arsoNoisePopulated: false,
      },
      pvgisFallback: {
        annualKwhPerKwp: 1185,
        optimalSlopeDeg: 35,
        optimalAzimuthDeg: 0,
        horizonUsed: true,
      },
    }),
  }
}

describe("S61b Cross-Surface Parity, Honest Guards & 7-Page PDF v4", () => {
  it("masks colon-delimited utility operator IDs and formats Slovenian regime counts", () => {
    expect(formatUtilityOperatorLabel("T2:24352")).toBe("T-2")
    expect(formatUtilityOperatorLabel("TELEKOM:9981")).toBe("Telekom Slovenije")
    expect(formatUtilityOperatorLabel("7900")).toBe("Javni upravljavec")

    expect(formatRegimeCountSl(1)).toBe("1 zaznan režim")
    expect(formatRegimeCountSl(2)).toBe("2 zaznana režima")
    expect(formatRegimeCountSl(3)).toBe("3 zaznani režimi")
    expect(formatRegimeCountSl(5)).toBe("5 zaznanih režimov")
  })

  it("emits honest syncing notice instead of false negatives when S55 tables have 0 rows", () => {
    const perks = buildHonestS55Perks({
      perks: null,
      availability: {
        mopeEizPopulated: false,
        zces2Populated: false,
        arsoNoisePopulated: false,
      },
    })

    expect(perks.eiz.summarySl).toContain(S55_SYNCING_NOTICE_SL)
    expect(perks.zces2.summarySl).toContain(S55_SYNCING_NOTICE_SL)
    expect(perks.arsoNoise.summarySl).toContain(S55_SYNCING_NOTICE_SL)

    expect(perks.eiz.summarySl).not.toContain("ni zabeležena")
    expect(perks.zces2.summarySl).not.toContain("ne sega v varovalni pas")
    expect(perks.arsoNoise.summarySl).not.toContain("Izven kartiranega območja")
  })

  it("renders real two-zone Paid PDF v4 with unnumbered Cover/TOC and Zone B Stran 1..7 od 7 (including digits 3 and 5) via pdftotext", async () => {
    const res = await buildReportPdfV4(make7PageInput())
    expect(res.pageCount).toBe(9)

    const tmpPdf = path.join(
      os.tmpdir(),
      `s61b-verify-${String(Date.now())}.pdf`
    )
    fs.writeFileSync(tmpPdf, res.pdfBytes)
    try {
      const txt = execFileSync("/usr/bin/pdftotext", [tmpPdf, "-"], {
        encoding: "utf8",
      })
      const pages = txt.split("\f").slice(0, 9)
      expect(pages).toHaveLength(9)

      // Zone A: PDF pages 1 (Cover) and 2 (TOC/Notices) have NO "Stran X od N"
      expect(pages[0]).not.toMatch(/Stran\s+\d+\s+od\s+\d+/)
      expect(pages[1]).not.toMatch(/Stran\s+\d+\s+od\s+\d+/)

      // Zone B: PDF pages 3..9 carry Stran 1..7 od 7
      for (let i = 0; i < 7; i++) {
        expect(pages[i + 2]).toContain(`Stran ${String(i + 1)} od 7`)
      }

      // Chapter 1 (Zone B page 1 = PDF page 3) ZKGJI meter distances
      expect(pages[2]).toContain("poteka po parceli")
      expect(pages[2]).toContain("16,0 m od meje parcele")

      // S55 honest notices + PVGIS appear cleanly before Viri in osveževanje podatkov in Zone B
      const bodyTxt = pages.slice(2).join("\f")
      const s55Idx = bodyTxt.indexOf(S55_SYNCING_NOTICE_SL)
      const pvgisIdx = bodyTxt.indexOf("1.185 kWh/kWp")
      const viriIdx = bodyTxt.indexOf("Viri in osveževanje podatkov")
      expect(s55Idx).toBeGreaterThan(-1)
      expect(pvgisIdx).toBeGreaterThan(-1)
      expect(viriIdx).toBeGreaterThan(-1)
      expect(s55Idx).toBeLessThan(viriIdx)
      expect(pvgisIdx).toBeLessThan(viriIdx)

      // Map pages (Zone B pages 3..6 = PDF pages 5..8) single map chrome (N↑ at most once per page)
      for (let i = 4; i < 8; i++) {
        const northMatches = pages[i]!.match(/N↑/g) ?? []
        expect(northMatches.length).toBeLessThanOrEqual(1)
      }
    } finally {
      fs.unlinkSync(tmpPdf)
    }
  })
})
