import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

import {
  CLASSIFIER_VERSION,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  evaluateTwoRowLegalization,
  type DatasetProvenanceMap,
} from "@itservant/mod-cadastre"
import sharp from "sharp"
import { describe, expect, it } from "vitest"

import { buildAnalizaGpkg } from "@/lib/analiza-cad-export"
import type { GeoParcelFound } from "@/lib/analiza-export-gate"
import { getHostOnlyCookieConfig } from "@/lib/auth-handoff"
import { enforceClusterContiguity } from "@/lib/geo-summary"
import {
  BlankMapRasterError,
  assertMapContainerDimensions,
  assertRasterNonBlank,
  capMapRasterAt200Dpi,
  computeScaleBarForExtent,
} from "@/lib/pdf-v4/map-renderer"
import { buildReportPdfV4, type ReportV4Input } from "@/lib/unicode-analiza-pdf"
import {
  buildUnicodeSummaryPdf,
  formatFloorsSl,
} from "@/lib/unicode-summary-pdf"

function makeProv(): DatasetProvenanceMap {
  const ref = new Date("2026-12-10")

  return {
    GURS_KN_PARCELE: buildDatasetProvenanceEntry(
      { source: "GURS KN", as_of: "2026-12-01", cadence_days: 30 },
      ref
    ),
    GURS_KN_STAVBE: buildDatasetProvenanceEntry(
      { source: "GURS KN", as_of: "2026-12-01", cadence_days: 30 },
      ref
    ),
    MNVP_OPN_NRP: buildDatasetProvenanceEntry(
      { source: "MNVP OPN", as_of: "2026-11-15", cadence_days: 90 },
      ref
    ),
    ZVKD_EVRD_RNPD: buildDatasetProvenanceEntry(
      { source: "ZVKD eVRD", as_of: "2026-11-20", cadence_days: 30 },
      ref
    ),
    GURS_ZKGJI: buildDatasetProvenanceEntry(
      { source: "GURS ZKGJI", as_of: "2026-12-01", cadence_days: 30 },
      ref
    ),
    GURS_DMR: buildDatasetProvenanceEntry(
      { source: "GURS DMR", as_of: "2026-11-01", cadence_days: 180 },
      ref
    ),
    ARSO_POTRES_NARAVA: buildDatasetProvenanceEntry(
      { source: "ARSO", as_of: "2026-11-01", cadence_days: 180 },
      ref
    ),
  }
}

async function makeFlatPng(): Promise<Uint8Array> {
  const buf = await sharp({
    create: {
      width: 256,
      height: 256,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .png()
    .toBuffer()

  return new Uint8Array(buf)
}

async function makeTexturedPng(w = 600, h = 480): Promise<Uint8Array> {
  const raw = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3
      raw[idx] = (x * 3 + y) % 256
      raw[idx + 1] = (y * 5) % 256
      raw[idx + 2] = ((x ^ y) * 7) % 256
    }
  }
  const buf = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer()

  return new Uint8Array(buf)
}

describe("S56 PDF v4, Free PDF, GPKG, Contiguity & Host-Only Cookies", () => {
  it("rejects zero container dimensions and flat/blank map rasters, and caps at 200 DPI", async () => {
    expect(() => assertMapContainerDimensions(0, 400, "test")).toThrow()
    expect(() => assertMapContainerDimensions(400, -10, "test")).toThrow()

    const flat = await makeFlatPng()
    await expect(assertRasterNonBlank(flat, "Karta 1")).rejects.toThrow(
      BlankMapRasterError
    )

    const textured = await makeTexturedPng(2400, 1800)
    const stats = await assertRasterNonBlank(textured, "Karta 1")
    expect(stats.isBlank).toBe(false)

    const capped = await capMapRasterAt200Dpi(textured, 511.28, 440)
    const meta = await sharp(capped).metadata()
    expect(meta.width ?? 9999).toBeLessThanOrEqual(1425)

    const s1 = computeScaleBarForExtent(
      { minX: 461000, minY: 100000, maxX: 461100, maxY: 100080 },
      500
    )
    const s2 = computeScaleBarForExtent(
      { minX: 461000, minY: 100000, maxX: 462000, maxY: 100800 },
      500
    )
    expect(s1.meters).not.toBe(s2.meters)
  })

  it("renders Paid PDF v4 with HIŠA diacritic, NRP code, zero raw DB tokens, S55 perks, and non-blank maps", async () => {
    const textured = await makeTexturedPng(512, 400)
    const input: ReportV4Input = {
      subjectKey: buildSubjectKey({ type: "parcel", eid: "999900010001" }),
      archetype: "HISA",
      classifierVersion: CLASSIFIER_VERSION,
      parcelBundleHash: "",
      municipalityName: "Mestna občina Ljubljana",
      koName: "Testna k. o.",
      koId: 9999,
      parcelLabel: "100/1",
      eid: "999900010001",
      generatedAtIso: "2026-12-10",
      heroKpis: buildArchetypeHeroKpis("HISA", {
        buildableGbpM2: 180,
        existingFzPct: 24.5,
        regimeCount: 1,
        permitRegimeLabelSl: "150. čl. GZ-1",
      }),
      provenance: makeProv(),
      regimes: [
        {
          id: "r1",
          source: "ZVKD",
          kind: "kulturna_dediscina",
          tier: "vplivno_obmocje",
          esdId: "1234",
          nameSl: "Vplivno območje testnega območja",
          legalRef: "ZVKD-1",
          severity: "caution",
          asOf: "2026-12-01",
        },
      ],
      mnenjedajalci: [],
      maps: [
        {
          purpose: "buildability",
          titleSl: "Karta 1: Zazidljivost",
          subtitleSl: "NRP izrez",
          contentHash: "h1",
          cornerPillText: "100/1",
          datasetKey: "MNVP_OPN_NRP",
          rasterBytes: textured,
          bbox: { minX: 461400, minY: 100200, maxX: 461480, maxY: 100264 },
        },
        {
          purpose: "situation",
          titleSl: "Karta 2: Situacija",
          subtitleSl: "DOF025",
          contentHash: "h2",
          cornerPillText: "100/1",
          datasetKey: "GURS_KN_PARCELE",
          rasterBytes: textured,
          bbox: { minX: 461350, minY: 100150, maxX: 461550, maxY: 100310 },
          isPhotoBase: true,
        },
        {
          purpose: "utilities",
          titleSl: "Karta 3: Komunalni vodi",
          subtitleSl: "GURS ZKGJI",
          contentHash: "h3",
          cornerPillText: "100/1",
          datasetKey: "GURS_ZKGJI",
          rasterBytes: textured,
          bbox: { minX: 461350, minY: 100150, maxX: 461550, maxY: 100310 },
        },
        {
          purpose: "heritage",
          titleSl: "Karta 4: Varovalni režimi",
          subtitleSl: "ZVKD / ARSO",
          contentHash: "h4",
          cornerPillText: "100/1",
          datasetKey: "ZVKD_EVRD_RNPD",
          rasterBytes: textured,
          bbox: { minX: 461350, minY: 100150, maxX: 461550, maxY: 100310 },
        },
      ],
      parcelAreaM2: 494,
      buildableAreaM2: 494,
      nrpSplit: [{ code: "10110", labelSl: "stanovanjske površine", pct: 100 }],
      zkgjiDistances: [{ labelSl: "water", distanceLabelSl: "3,2 m od meje" }],
      twoRowLegalization: evaluateTwoRowLegalization({
        archetype: "HISA",
        hasRegisteredBuilding: true,
        permitEvidenceSource: "unknown",
        buildingYear: 1995,
      }),
      s55Perks: {
        eiz: {
          matched: true,
          energyClass: "C",
          summarySl: "Energijski razred C (58,4 kWh/m²a).",
        },
        zces2: {
          affected: false,
          summarySl: "Parcela ne sega v varovalni pas državnih cest.",
        },
        pvgis: {
          annualKwhPerKwp: 1150,
          optimalSlopeDeg: 34,
          horizonUsed: true,
        },
        arsoNoise: {
          inCoverage: false,
          summarySl: "Izven kartiranega območja",
        },
      },
    }

    const built = await buildReportPdfV4(input)
    expect(built.extractedText).toContain("POROČILO · HIŠA")
    expect(built.extractedText).toContain("10110 – stanovanjske površine")
    expect(built.extractedText).toContain("Energijski razred C")
    expect(built.extractedText).toContain("1.150 kWh/kWp")
    expect(built.extractedText).toContain("Izven kartiranega območja")
    expect(built.extractedText).not.toContain("GURS_KN_PARCELE")
    expect(built.extractedText).not.toContain("[vplivno_obmocje]")
    expect(built.extractedText).not.toContain("(caution)")
    expect(built.extractedText).not.toContain("pred letom 2006")
    expect(built.extractedText).not.toContain("pred 2006")
    expect(built.extractedText).not.toContain("parcel:999900010001")
    expect(built.pageCount).toBe(9)
    for (const k of ["Karta 1", "Karta 2", "Karta 3", "Karta 4"]) {
      expect(built.extractedText).toContain(k)
    }
    const contentPages = built.pageCount - 2
    for (let p = 1; p <= contentPages; p++) {
      expect(built.extractedText).toContain(
        `Stran ${String(p)} od ${String(contentPages)}`
      )
    }
  })

  it("formats Slovenian floor pluralization and builds Free 1-page PDF without =699,686,700 artifact", async () => {
    expect(formatFloorsSl(1)).toBe("1 etaža")
    expect(formatFloorsSl(2)).toBe("2 etaži")
    expect(formatFloorsSl(3)).toBe("3 etaže")
    expect(formatFloorsSl(5)).toBe("5 etaž")

    const pdfBytes = await buildUnicodeSummaryPdf({
      eid: "999900010001",
      koId: 9999,
      koName: "Testna k. o.",
      parcelNumber: "100/1",
      municipality: "Ljubljana",
      areaOfficialM2: 500,
      areaGeomM2: 500,
      areaDeltaPct: 0,
      boundaryStatus: "UREJENA",
      existingFz: 0.25,
      elevM: 300,
      slopeDeg: 2.1,
      aspect: "J",
      nrpSplit: [{ code: "10110", label: "stanovanjske površine", pct: 100 }],
      utilities: [
        {
          kind: "water",
          nearestDistanceM: null,
          operator: null,
          opuscenost: false,
        },
      ],
      generatedDateSl: "14. 12. 2026",
      buildings: [
        {
          stStavbe: "1",
          typeLabel: null,
          yearBuilt: 1990,
          floors: 2,
          areaM2: 120,
        },
        {
          stStavbe: "2",
          typeLabel: null,
          yearBuilt: 2001,
          floors: 1,
          areaM2: 45,
        },
      ],
      linkedParcels: [
        { parcelNumber: "100/1", areaOfficialM2: 300, ringD96: [] },
        { parcelNumber: "100/2", areaOfficialM2: 200, ringD96: [] },
      ],
    })
    expect(pdfBytes.byteLength).toBeGreaterThan(1000)
    const text = Buffer.from(pdfBytes).toString("latin1")
    expect(text).not.toContain("?parcels=")
  })

  it("exports GPKG with non-NULL utility distances and zces2_corridors layer", async () => {
    const ring: [number, number][] = [
      [461400, 100200],
      [461420, 100200],
      [461420, 100225],
      [461400, 100225],
    ]
    const summary: GeoParcelFound = {
      kind: "found",
      cacheTag: "test",
      eid: "999900010001",
      koId: 9999,
      koName: "Testna",
      parcelNumber: "100/1",
      municipality: "Ljubljana",
      areaOfficialM2: 500,
      areaGeomM2: 500,
      areaDeltaPct: 0,
      boundaryStatus: "UREJENA",
      existingFz: 0.2,
      elevM: 300,
      slopeDeg: 1.5,
      aspect: "J",
      centroidD96X: 461410,
      centroidD96Y: 100212,
      nrpSplit: [{ code: "10110", label: "stanovanjske površine", pct: 100 }],
      utilities: [
        { kind: "water", nearestDistanceM: null, operator: null },
        { kind: "road", nearestDistanceM: 0, operator: "Občina" },
      ],
      parcelRingD96: ring,
      buildingRingsD96: [],
      buildings: [],
      inscribedRect: null,
    }

    const buf = await buildAnalizaGpkg(
      summary,
      {
        generatedAt: "2026-12-14T10:00:00Z",
        parcel: {
          eid: "999900010001",
          koId: 9999,
          koName: "Testna",
          parcelNumber: "100/1",
          municipality: "Ljubljana",
          areaOfficialM2: 500,
          boundaryStatus: "UREJENA",
        },
        zoning: { nrpCode: "10110" },
        buildings: [],
        utilities: [
          {
            kind: "water",
            nearestDistanceM: null,
            isUnderground: null,
            operator: null,
          },
          {
            kind: "road",
            nearestDistanceM: 0,
            isUnderground: false,
            operator: "Občina",
          },
        ],
      } as unknown as Parameters<typeof buildAnalizaGpkg>[1],
      null,
      [
        {
          corridor_id: "c1",
          road_category: "G1_G2",
          road_code: "G1-1",
          road_name: "Testna cesta",
          operator: "DRSI",
          corridor_width_m: 15,
          overlaps_parcel: true,
          distance_m: 0,
        },
      ]
    )

    const tmpPath = path.join(os.tmpdir(), `s56-test-${Date.now()}.gpkg`)
    await fs.writeFile(tmpPath, buf)
    try {
      const db = new DatabaseSync(tmpPath)
      const utilRows = db
        .prepare(
          "SELECT kind, nearest_distance_m, shared_boundary_m, is_underground FROM utilities"
        )
        .all() as {
        kind: string
        nearest_distance_m: number | null
        shared_boundary_m: number | null
        is_underground: number | null
      }[]
      expect(utilRows.length).toBeGreaterThanOrEqual(2)
      const waterRow = utilRows.find((r) => r.kind === "water")
      const roadRow = utilRows.find((r) => r.kind === "road")
      expect(waterRow?.nearest_distance_m).toBeNull()
      expect(roadRow?.nearest_distance_m).toBe(0)
      for (const r of utilRows) {
        expect(r.shared_boundary_m).not.toBeNull()
        expect(r.is_underground).not.toBeNull()
      }
      const zcesRows = db
        .prepare("SELECT geom, corridor_id, operator FROM zces2_corridors")
        .all() as {
        geom: Uint8Array | null
        corridor_id: string
        operator: string
      }[]
      expect(zcesRows).toEqual([
        { geom: null, corridor_id: "c1", operator: "DRSI" },
      ])
      db.close()
    } finally {
      try {
        await fs.unlink(tmpPath)
      } catch {
        // Ignore cleanup error
      }
    }
  })

  it("enforces ST_Touches contiguity <= 2km on multi-parcel clusters and host-only cookies without Domain=.geopodatki.si", () => {
    const p1 = {
      parcelRingD96: [
        [461000, 100000],
        [461020, 100000],
        [461020, 100020],
        [461000, 100020],
      ] as [number, number][],
    }
    const p2Touching = {
      parcelRingD96: [
        [461020, 100000],
        [461040, 100000],
        [461040, 100020],
        [461020, 100020],
      ] as [number, number][],
    }
    const p3Far = {
      parcelRingD96: [
        [465000, 105000],
        [465020, 105000],
        [465020, 105020],
        [465000, 105020],
      ] as [number, number][],
    }
    expect(
      enforceClusterContiguity([p1, p2Touching, p3Far], 2000)
    ).toHaveLength(2)

    const uiCookie = getHostOnlyCookieConfig(true, "geopodatki")
    expect(JSON.stringify(uiCookie)).not.toContain(".geopodatki.si")
    expect(
      (uiCookie.defaultCookieAttributes as Record<string, unknown>).domain
    ).toBeUndefined()
  })
})
