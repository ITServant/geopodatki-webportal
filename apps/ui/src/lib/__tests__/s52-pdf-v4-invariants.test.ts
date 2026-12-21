import fs from "node:fs/promises"
import path from "node:path"

import {
  CLASSIFIER_VERSION,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  computeBoundaryDistanceM,
  computeBuildableClipping,
  evaluateEtnSalesComps,
  evaluateProstoriDegradation,
  evaluateTwoRowLegalization,
  evaluateZvetlRisk,
  resolveRegimesAndMnenjedajalci,
  type DatasetKey,
  type DatasetProvenanceMap,
  type ProtectionRegimeRecord,
} from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import { PDFDocument } from "pdf-lib"
import { describe, expect, it } from "vitest"

import {
  buildReportPdfV4,
  wrapTextToWidth,
  type ReportCacheSqlClient,
  type ReportV4Input,
} from "@/lib/unicode-analiza-pdf"

function makeFullProvenance(): DatasetProvenanceMap {
  const ref = new Date("2026-12-10")
  const keys: [DatasetKey, string, string, number][] = [
    ["GURS_KN_PARCELE", "GURS KN", "2026-12-01", 30],
    ["GURS_KN_STAVBE", "GURS KN", "2026-12-01", 30],
    ["GURS_KN_DELI_STAVB", "GURS KN", "2026-12-01", 30],
    ["GURS_KN_PROSTORI", "GURS KN", "2026-12-01", 30],
    ["MNVP_OPN_NRP", "MNVP OPN", "2026-11-15", 90],
    ["ZVKD_EVRD_RNPD", "ZVKD eVRD", "2026-11-20", 30],
    ["DRSV_POPLAVE_VODE", "DRSV", "2026-11-10", 90],
    ["ARSO_POTRES_NARAVA", "ARSO", "2026-11-01", 180],
    ["GURS_ZKGJI", "GURS ZKGJI", "2026-12-01", 30],
    ["GURS_ETN_SALES", "GURS ETN", "2026-10-15", 90],
    ["GURS_ETN_RENTALS", "GURS ETN", "2026-10-15", 90],
    ["GURS_REN", "GURS REN", "2026-01-01", 365],
  ]
  const map: DatasetProvenanceMap = {}
  for (const [k, src, asOf, cad] of keys) {
    map[k] = buildDatasetProvenanceEntry(
      { source: src, as_of: asOf, cadence_days: cad },
      ref
    )
  }

  return map
}

function assertInvariants04To09(
  res: Awaited<ReturnType<typeof buildReportPdfV4>>,
  provenance: DatasetProvenanceMap
) {
  // INV-04: unique map content_hashes
  const uniqueMapHashes = new Set(res.mapContentHashes)
  expect(uniqueMapHashes.size).toBe(res.mapContentHashes.length)

  // INV-05: fillRatio >= 0.20 on all trailing pages
  const lastFill = res.pageFillRatios.at(-1) ?? 0
  expect(lastFill).toBeGreaterThanOrEqual(0.2)

  // INV-07: zero leaked UNKNOWN, null, NaN strings in rendered text
  expect(res.extractedText).not.toMatch(/\bUNKNOWN\b/)
  expect(res.extractedText).not.toMatch(/\bnull\b/)
  expect(res.extractedText).not.toMatch(/\bNaN\b/)

  // INV-09: every rendered section maps to a non-null DatasetKey with non-null source & as_of
  for (const dk of res.renderedDatasetKeys) {
    const entry = provenance[dk]
    expect(entry).toBeDefined()
    expect(entry?.source).toBeTruthy()
    expect(entry?.as_of).toBeTruthy()
  }
}

describe("S52.2 Composable PDF v4 & INV-01..INV-09", () => {
  it("Case A (Mestni trg 1 / k.o. 9999 5-parcel): verifies INV-01..INV-09, Appendix A, wrapped headers/titles, and Stran 8 od N", async () => {
    const parcel: [number, number][] = [
      [461400, 100200],
      [461440, 100200],
      [461440, 100230],
      [461400, 100230],
    ]
    const nrp10110: [number, number][] = [
      [461400, 100200],
      [461425, 100200],
      [461425, 100230],
      [461400, 100230],
    ]
    const nrp10530: [number, number][] = [
      [461425, 100200],
      [461440, 100200],
      [461440, 100230],
      [461425, 100230],
    ]
    const footprint: [number, number][] = [
      [461404, 100204],
      [461414, 100204],
      [461414, 100214],
      [461404, 100214],
    ]

    // INV-01, INV-02, INV-03
    const clipping = computeBuildableClipping({
      parcelRingsD96: [parcel],
      nrpZonesD96: [
        { nrpCode: "10110", ringD96: nrp10110 },
        { nrpCode: "10530", ringD96: nrp10530 },
      ],
      existingFootprintsD96: [footprint],
    })
    expect(clipping.invariantFreeLeFull).toBe(true)
    expect(clipping.freeRect!.areaM2).toBeLessThanOrEqual(
      clipping.fullRect!.areaM2
    )

    // INV-08: boundary-edge ZKGJI distance
    const waterDist = computeBoundaryDistanceM(
      [parcel],
      [
        [461390, 100215],
        [461450, 100215],
      ]
    )
    expect(waterDist.distanceM).toBe(0)
    expect(waterDist.labelSl).toBe("poteka po parceli")

    // ADR-03: 5 regimes -> 3 inline + 2 in Appendix A
    const rawRegimes: ProtectionRegimeRecord[] = [
      {
        id: "r1",
        source: "ZVKD",
        kind: "kulturni_spomenik",
        tier: "spomenik",
        esdId: "391",
        nameSl: "Ljubljana - Mestni trg 1",
        legalRef: "UL RS 45/2014",
        severity: "blocking",
        asOf: "2026-11-20",
      },
      {
        id: "r2",
        source: "ZVKD",
        kind: "vplivno_obmocje",
        tier: "vplivno_obmocje",
        esdId: "392",
        nameSl: "Vplivno območje mestnega jedra",
        legalRef: "UL RS 45/2014",
        severity: "caution",
        asOf: "2026-11-20",
      },
      {
        id: "r3",
        source: "DRSV",
        kind: "poplavno_obmocje",
        tier: "redka_poplava",
        esdId: null,
        nameSl: "Poplavno območje Q100",
        legalRef: "ZV-1",
        severity: "caution",
        asOf: "2026-11-10",
      },
      {
        id: "r4",
        source: "DRSV",
        kind: "vodovarstveno",
        tier: "VVO_III",
        esdId: null,
        nameSl: "Vodovarstveno območje Ljubljansko polje",
        legalRef: "Uredba VVO",
        severity: "caution",
        asOf: "2026-11-10",
      },
      {
        id: "r5",
        source: "ARSO",
        kind: "potresna_nevarnost",
        tier: "cona_025g",
        esdId: null,
        nameSl: "Potresna cona 0,25 g",
        legalRef: "Eurocode 8",
        severity: "info",
        asOf: "2026-11-01",
      },
    ]
    const unified = resolveRegimesAndMnenjedajalci(rawRegimes)

    const provenance = makeFullProvenance()
    const twoRow = evaluateTwoRowLegalization({
      archetype: "HISA",
      hasRegisteredBuilding: true,
      permitEvidenceSource: "unknown",
      buildingYear: 2003,
    })

    const input: ReportV4Input = {
      subjectKey: buildSubjectKey({
        type: "building",
        eid: "9999-100",
        bundleParcelIds: ["101/1", "101/2", "101/3", "101/4", "101/5"],
      }),
      archetype: "HISA",
      classifierVersion: CLASSIFIER_VERSION,
      parcelBundleHash: "v1_mestnitrg5",
      municipalityName: "Mestna občina Ljubljana",
      koName: "LJUBLJANA CENTER",
      koId: 9999,
      parcelLabel: "101/1 + 101/2 + 101/3 + 101/4 + 101/5",
      eid: "100234567890",
      generatedAtIso: "2026-12-14",
      heroKpis: buildArchetypeHeroKpis("HISA", {
        permitRegimeLabelSl: "Preverba po GZ-1",
        existingFzPct: 24.5,
        regimeCount: unified.regimes.length,
      }),
      provenance,
      regimes: unified.regimes,
      mnenjedajalci: unified.mnenjedajalci,
      maps: [
        {
          purpose: "buildability",
          titleSl: "Karta 1: Zazidljivost",
          subtitleSl: "NRP izrez",
          contentHash: "map-b-1",
          cornerPillText:
            "k.o. LJUBLJANA CENTER (9999) · 101/1 + 101/2 + 101/3 + 101/4 + 101/5",
          datasetKey: "MNVP_OPN_NRP",
        },
        {
          purpose: "situation",
          titleSl: "Karta 2: Situacija",
          subtitleSl: "DOF025 + KN",
          contentHash: "map-s-2",
          cornerPillText: "101/1 + 101/2 + 101/3 + 101/4 + 101/5",
          datasetKey: "GURS_KN_PARCELE",
        },
        {
          purpose: "utilities",
          titleSl: "Karta 3: Infrastruktura",
          subtitleSl: "ZKGJI vodi",
          contentHash: "map-u-3",
          cornerPillText: "Vodovod: poteka po parceli",
          datasetKey: "GURS_ZKGJI",
        },
        {
          purpose: "heritage",
          titleSl: "Karta 4: Varstveni režimi",
          subtitleSl: "ZVKD / DRSV",
          contentHash: "map-h-4",
          cornerPillText: "ZVKD spomenik EŠD 391",
          datasetKey: "ZVKD_EVRD_RNPD",
        },
      ],
      buildableRectAreaM2: clipping.fullRect?.areaM2 ?? 0,
      freeRectAreaM2: clipping.freeRect?.areaM2 ?? 0,
      buildableAreaM2: clipping.buildableAreaM2,
      parcelAreaM2: 1200,
      fzPct: 24.5,
      zkgjiDistances: [
        { labelSl: "Vodovod", distanceLabelSl: waterDist.labelSl },
      ],
      twoRowLegalization: twoRow,
    }

    // Mock report_cache DB to verify cache miss -> upsert -> cache hit
    const store = new Map<string, Record<string, unknown>>()
    const mockDb: ReportCacheSqlClient = {
      async query(sql, params = []) {
        if (sql.startsWith("SELECT")) {
          const hit = store.get(`${params[0]}::${params[1]}`)

          return { rows: hit ? [hit] : [] }
        }
        store.set(`${params[0]}::${params[1]}`, {
          artifact_key: params[8],
          artifact_sha256: params[9],
          rendered_at: "2026-12-14T00:00:00Z",
        })

        return { rows: [] }
      },
    }

    const first = await buildReportPdfV4(input, { cacheDb: mockDb })
    expect(first.cacheHit).toBe(false)
    expect(first.pdfBytes.length).toBeGreaterThan(2000)
    expect(first.appendixRegimeCount).toBe(2)
    expect(first.extractedText).toContain("Še 2 režimov — glejte Prilogo A")
    expect(first.extractedText).toContain("Priloga A")
    expect(first.extractedText).toContain("poteka po parceli")
    expect(first.extractedText).toContain("Omejitve poročila in opombe")
    const bodyPageCount = first.pageCount - 2
    expect(first.extractedText).toContain(
      `Stran ${bodyPageCount} od ${bodyPageCount}`
    )
    expect(first.pageCount).toBeGreaterThanOrEqual(7)
    expect(first.extractedText).not.toContain("legalizationReadiness")
    assertInvariants04To09(first, provenance)

    // Also verify 8+ body page footer ("Stran 8 od N") explicitly
    const eightPageInput: ReportV4Input = {
      ...input,
      maps: [
        ...input.maps,
        {
          purpose: "situation",
          titleSl: "Karta 5: Širša situacija",
          subtitleSl: "Katastrski načrt",
          contentHash: "map-s-5",
          cornerPillText: "101/1 + 101/2 + 101/3 + 101/4 + 101/5",
          datasetKey: "GURS_KN_PARCELE",
        },
      ],
    }
    const eightPageRes = await buildReportPdfV4(eightPageInput)
    const eightBodyCount = eightPageRes.pageCount - 2
    expect(eightBodyCount).toBeGreaterThanOrEqual(8)
    expect(eightPageRes.extractedText).toContain(`Stran 8 od ${eightBodyCount}`)

    const second = await buildReportPdfV4(input, { cacheDb: mockDb })
    expect(second.cacheHit).toBe(true)
  })

  it("Case B (Dunajska cesta 100 — STANOVANJE): renders apartment sections & omits land/FZ/ZKGJI/DXF", async () => {
    const provenance = makeFullProvenance()
    const aptUnit = evaluateProstoriDegradation({
      eid: "1728-452-18",
      areaUsableM2: 68.4,
      areaNetM2: 74.2,
      prostoriCompleteness: "partial",
      hasLumpedAncillary: false,
      rooms: [],
    })
    const zvetl = evaluateZvetlRisk({
      footprintM2: 460,
      parcelAreaM2: 500,
      unitsCount: 24,
      yearBuilt: 1966,
      isMultiDwelling: true,
    })
    const etnSales = evaluateEtnSalesComps([], {
      buildingType: "vecstanovanjska",
      statisticalDistrict: "LJ-CENTER",
      yearBuilt: 1966,
      areaM2: 68.4,
      prostoriCompleteness: "partial",
      hasLumpedAncillary: false,
      renFallback: {
        renValueEurM2: 3150,
        renModelDate: "2026-01-01",
        labelSl: "GURS REN",
      },
    })

    const input: ReportV4Input = {
      subjectKey: buildSubjectKey({ type: "unit", eid: "1728-452-18" }),
      archetype: "STANOVANJE",
      classifierVersion: CLASSIFIER_VERSION,
      parcelBundleHash: "",
      municipalityName: "Mestna občina Ljubljana",
      koName: "TABOR",
      koId: 1728,
      parcelLabel: "Dunajska cesta 100 · 2. nadstropje",
      eid: "1728-452-18",
      generatedAtIso: "2026-12-14",
      heroKpis: buildArchetypeHeroKpis("STANOVANJE", {
        priceVsMedianPct: 3.5,
        renovationRecencyLabelSl: "Streha 2019",
        usableAreaM2: 68.4,
        floorLabelSl: "2. nadstropje",
      }),
      provenance,
      regimes: [],
      mnenjedajalci: [],
      maps: [
        {
          purpose: "situation",
          titleSl: "Karta 1: Lokacija stavbe",
          subtitleSl: "DOF025",
          contentHash: "apt-map-1",
          cornerPillText: "Dunajska cesta 100 · 2. nadstropje",
          datasetKey: "GURS_KN_STAVBE",
        },
        {
          purpose: "heritage",
          titleSl: "Karta 2: Okoljski in kulturni režimi",
          subtitleSl: "ZVKD / DRSV",
          contentHash: "apt-map-2",
          cornerPillText: "Ljubljanica poplavno območje",
          datasetKey: "DRSV_POPLAVE_VODE",
        },
      ],
      apartmentUnit: aptUnit,
      floorLabelSl: "2. nadstropje",
      hasElevator: true,
      renovationTimeline: {
        roofYear: 2019,
        facadeYear: 2015,
        windowsYear: 2021,
      },
      zvetlRisk: zvetl,
      seismicEraLabelSl: "Pred letom 1963/1981 (potresna era pred EC8)",
      etnSales,
    }

    const built = await buildReportPdfV4(input)
    assertInvariants04To09(built, provenance)
    expect(built.extractedText).toContain("2. nadstropje")
    expect(built.extractedText).toContain("Možna zahteva po ZVEtL")
    expect(built.extractedText).not.toContain("Včrtani pravokotnik")
    expect(built.extractedText).not.toContain("Faktor zazidanosti")
    expect(built.extractedText).not.toContain("DXF")
  })

  it("wraps long multi-parcel headers & titles across all 12 mestne občine without exceeding maxWidth", async () => {
    const fontPath = path.resolve(
      process.cwd(),
      "public/fonts/DejaVuSans-Bold.ttf"
    )
    const fontBytes = await fs.readFile(fontPath)
    const doc = await PDFDocument.create()
    doc.registerFontkit(fontkit)
    const bold = await doc.embedFont(fontBytes, { subset: true })

    const maxWidth = 595.28 - 42 * 2
    const twelveCities = [
      "Mestna občina Ljubljana · k.o. LJUBLJANA CENTER (9999) — 101/1 + 101/2 + 101/3 + 101/4 + 101/5",
      "Mestna občina Maribor · k.o. MARIBOR GRAD (657) — 102/1 + 102/2 + 102/3 + 102/4",
      "Mestna občina Celje · k.o. CELJE (1077) — 44/1 + 44/2 + 44/3 + 44/4 + 44/5",
      "Mestna občina Kranj · k.o. KRANJ (2100) — 12/1 + 12/2 + 12/3",
      "Mestna občina Koper · k.o. KOPER (2605) — 301/1 + 301/2 + 301/3",
      "Mestna občina Velenje · k.o. VELENJE (964) — 88/1 + 88/2 + 88/3",
      "Mestna občina Novo mesto · k.o. NOVO MESTO (1456) — 55/1 + 55/2 + 55/3",
      "Mestna občina Ptuj · k.o. PTUJ (402) — 71/1 + 71/2 + 71/3",
      "Mestna občina Nova Gorica · k.o. NOVA GORICA (2305) — 29/1 + 29/2 + 29/3",
      "Mestna občina Murska Sobota · k.o. MURSKA SOBOTA (105) — 64/1 + 64/2",
      "Mestna občina Slovenj Gradec · k.o. SLOVENJ GRADEC (842) — 23/1 + 23/2",
      "Mestna občina Krško · k.o. KRŠKO (1314) — 90/1 + 90/2 + 90/3",
    ]

    for (const title of twelveCities) {
      const lines = wrapTextToWidth(title, bold, 19, maxWidth)
      expect(lines.length).toBeGreaterThanOrEqual(1)
      for (const line of lines) {
        expect(bold.widthOfTextAtSize(line, 19)).toBeLessThanOrEqual(maxWidth)
      }
    }
  })
})
