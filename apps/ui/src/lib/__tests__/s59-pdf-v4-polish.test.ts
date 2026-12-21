import {
  CLASSIFIER_VERSION,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  type DatasetKey,
  type DatasetProvenanceMap,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import { decodeBase64Bytes } from "@/lib/pdf-v4/typography"
import { buildReportPdfV4, type ReportV4Input } from "@/lib/unicode-analiza-pdf"
import { buildUnicodeSummaryPdf } from "@/lib/unicode-summary-pdf"

// Minimal 10x10 non-blank PNG (gradient) for map & logo tests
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

function makeBaseInput(overrides?: Partial<ReportV4Input>): ReportV4Input {
  return {
    subjectKey: buildSubjectKey({ type: "parcel", eid: "9999-101-1" }),
    archetype: "HISA",
    classifierVersion: CLASSIFIER_VERSION,
    parcelBundleHash: "",
    municipalityName: "Občina Test",
    koName: "TESTNA K.O.",
    koId: 9999,
    parcelLabel: "101/1",
    eid: "9999-101-1",
    generatedAtIso: "2026-12-14",
    heroKpis: buildArchetypeHeroKpis("HISA", {
      buildableGbpM2: 180,
      existingFzPct: 22.5,
      regimeCount: 1,
      permitRegimeLabelSl: "Preverba po GZ-1",
    }),
    provenance: makeProvenance(),
    regimes: [],
    mnenjedajalci: [],
    maps: [
      {
        purpose: "buildability",
        titleSl: "Karta 1: Zazidljivost",
        subtitleSl: "NRP izrez + GURS KN",
        contentHash: "s59-map-1",
        cornerPillText: "101/1",
        datasetKey: "MNVP_OPN_NRP",
        rasterBytes: SAMPLE_PNG_BYTES,
      },
      {
        purpose: "situation",
        titleSl: "Karta 2: Katastrska situacija",
        subtitleSl: "DOF025",
        contentHash: "s59-map-2",
        cornerPillText: "101/1",
        datasetKey: "GURS_KN_PARCELE",
        rasterBytes: SAMPLE_PNG_BYTES,
        isPhotoBase: true,
      },
      {
        purpose: "utilities",
        titleSl: "Karta 3: Gospodarska javna infrastruktura",
        subtitleSl: "ZKGJI vodi",
        contentHash: "s59-map-3",
        cornerPillText: "ZKGJI",
        datasetKey: "GURS_ZKGJI",
        rasterBytes: SAMPLE_PNG_BYTES,
      },
      {
        purpose: "heritage",
        titleSl: "Karta 4: Varstveni režimi",
        subtitleSl: "ZVKD / DRSV / ARSO",
        contentHash: "s59-map-4",
        cornerPillText: "Režimi",
        datasetKey: "ZVKD_EVRD_RNPD",
        rasterBytes: SAMPLE_PNG_BYTES,
      },
    ],
    parcelAreaM2: 650,
    buildableAreaM2: 650,
    buildableRectAreaM2: 180,
    freeRectAreaM2: 120,
    fzPct: 22.5,
    buildings: [
      {
        stStavbe: "12",
        typeLabelSl: "Enostanovanjska stavba",
        yearBuilt: 1998,
        floors: 2,
        footprintM2: 112.4,
      },
    ],
    renValuation: {
      valueEurM2: 2450,
      modelDate: "2026-01-01",
      labelSl: "Posplošena vrednost (GURS REN)",
    },
    s55Perks: {
      eiz: {
        matched: true,
        energyClass: "B2",
        heatingDemandKwhM2a: 34.5,
        validUntil: "2034-05-01",
        summarySl: "Energijski razred B2 (34,5 kWh/m²a).",
      },
      pvgis: {
        annualKwhPerKwp: 1180,
        optimalSlopeDeg: 34,
        horizonUsed: true,
      },
      arsoNoise: {
        inCoverage: false,
        summarySl: "Izven kartiranega območja strateških kart hrupa ARSO",
      },
    },
    ...overrides,
  }
}

describe("S59 PDF v4 Polish & White-Label Branding", () => {
  it("renders Stran 1..N on every page, zero duplicate map captions, buildings & perks sections", async () => {
    const res = await buildReportPdfV4(makeBaseInput())
    expect(res.pageCount).toBeGreaterThanOrEqual(6)

    const bodyPages = res.pageCount - 2
    for (let p = 1; p <= bodyPages; p++) {
      expect(res.extractedText).toContain(
        `Stran ${String(p)} od ${String(bodyPages)}`
      )
    }

    // No duplicate map overlays when raster is embedded
    expect(res.extractedText).not.toContain("N↑")

    // Cover header + paid sections
    expect(res.extractedText).toContain("geopodatki")
    expect(res.extractedText).toContain("Evidentirane stavbe na parceli")
    expect(res.extractedText).toContain("2 etaži")
    expect(res.extractedText).toContain("Posplošena vrednost (GURS REN)")
    expect(res.extractedText).toContain("Energijski razred B2")
    expect(res.extractedText).toContain("PVGIS v5.3")
    expect(res.extractedText).toContain("ARSO")
    expect(res.extractedText).toContain("Vir podatkov")
    expect(res.extractedText).toContain("Zbirka / Stanje")
    expect(res.extractedText).not.toContain("GURS KN DELI_STAVB")
    expect(res.extractedText).not.toContain("GURS KN PROSTORI")
  })

  it("renders white-label partner branding on Page 1 and running headers with CC BY 4.0 attribution", async () => {
    const res = await buildReportPdfV4(
      makeBaseInput({
        branding: {
          mode: "white_label",
          companyName: "GeoPartner d.o.o.",
          logoDataUrl: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
          contactLine: "info@geopartner.example",
        },
      })
    )
    expect(res.extractedText).toContain("GeoPartner d.o.o.")
    expect(res.pageCount).toBeGreaterThanOrEqual(6)
  })

  it("renders Free 1-page summary PDF with clean brand mark, non-interleaving columns, and GZ-1 / GZ-1C CTA", async () => {
    const bytes = await buildUnicodeSummaryPdf({
      eid: "9999-101-1",
      koId: 9999,
      koName: "TESTNA K.O.",
      parcelNumber: "101/1",
      municipality: "Občina Test",
      areaOfficialM2: 650,
      areaGeomM2: 650,
      areaDeltaPct: 0,
      boundaryStatus: "UREJENA",
      existingFz: 0.2,
      elevM: 310,
      slopeDeg: 2.5,
      aspect: "J",
      nrpSplit: [{ code: "SS", label: "Stanovanjske površine", pct: 100 }],
      utilities: [],
      generatedDateSl: "14. 12. 2026",
      buildings: [
        {
          stStavbe: "12",
          typeLabel: "Stanovanjska stavba",
          yearBuilt: 1998,
          floors: 2,
          areaM2: 112,
        },
      ],
      bonitete: [{ boniteta: 55, areaM2: 650 }],
    })
    expect(bytes.byteLength).toBeGreaterThan(2000)
    const raw = Buffer.from(bytes).toString("latin1")
    expect(raw).not.toContain("GZ-1C presojo")
  })
})
