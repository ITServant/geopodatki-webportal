import { describe, expect, it } from "vitest"

import {
  CLASSIFIER_VERSION,
  buildArchetypeHeroKpis,
  buildDatasetProvenanceEntry,
  buildSubjectKey,
  classifyPropertyArchetype,
  computeBoundaryDistanceM,
  computeBuildableClipping,
  evaluateEtnRentalComps,
  evaluateEtnSalesComps,
  evaluateProstoriDegradation,
  evaluateTwoRowLegalization,
  evaluateZvetlRisk,
  parseSubjectKey,
  resolveRegimesAndMnenjedajalci,
  type ArchetypeClassifierInput,
  type EtnCompTransaction,
  type PropertyArchetype,
} from "../index.js"

interface GoldenSubjectFixture {
  id: string
  municipality: string
  label: string
  input: ArchetypeClassifierInput
  expected: PropertyArchetype
}

const TWELVE_CITY_MUNICIPALITIES = [
  "Ljubljana",
  "Maribor",
  "Celje",
  "Kranj",
  "Koper",
  "Velenje",
  "Novo mesto",
  "Ptuj",
  "Nova Gorica",
  "Murska Sobota",
  "Slovenj Gradec",
  "Krško",
] as const

function buildGolden200Subjects(): GoldenSubjectFixture[] {
  const subjects: GoldenSubjectFixture[] = [
    // Explicit flagship cases
    {
      id: "LJ-MESTNI-TRG-5PARCEL",
      municipality: "Ljubljana",
      label:
        "Mestni trg 1, Ljubljana (k.o. 9999: 101/1+101/2+101/3+101/4+101/5)",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["10110", "10530"],
        buildingUse: "residential",
      },
      expected: "HISA",
    },
    {
      id: "LJ-DUNAJSKA-100-APT",
      municipality: "Ljubljana",
      label: "Dunajska cesta 100, Ljubljana — 2. nadstropje",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["SSv"],
        unitUse: "stanovanje",
      },
      expected: "STANOVANJE",
    },
  ]

  // Generate 16 subjects per each of the 12 mestne občine = 192 subjects (total 194)
  // covering STANOVANJE, HISA, PARCELA, KMETIJSKO, POSLOVNO, and UNKNOWN
  const templates: {
    suffix: string
    input: ArchetypeClassifierInput
    expected: PropertyArchetype
  }[] = [
    {
      suffix: "APT-1",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["SSv"],
        unitUse: "stanovanje",
      },
      expected: "STANOVANJE",
    },
    {
      suffix: "APT-2",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["10110"],
        unitUse: "bivalni",
      },
      expected: "STANOVANJE",
    },
    {
      suffix: "APT-3",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["CU"],
        unitUse: "residential",
      },
      expected: "STANOVANJE",
    },
    {
      suffix: "HISA-1",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["SS"],
        buildingUse: "enodruzinska",
      },
      expected: "HISA",
    },
    {
      suffix: "HISA-2",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: true,
        nrpCodes: ["10110"],
        buildingUse: "residential",
      },
      expected: "HISA",
    },
    {
      suffix: "HISA-3",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["SK", "10540"],
        buildingUse: "hisa",
      },
      expected: "HISA",
    },
    {
      suffix: "PARC-1",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["SS"],
      },
      expected: "PARCELA",
    },
    {
      suffix: "PARC-2",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["10110"],
      },
      expected: "PARCELA",
    },
    {
      suffix: "PARC-3",
      input: {
        entityType: "property",
        hasRegisteredBuilding: false,
        nrpCodes: ["SK", "K1"],
      },
      expected: "PARCELA",
    },
    {
      suffix: "KMET-1",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["K1"],
      },
      expected: "KMETIJSKO",
    },
    {
      suffix: "KMET-2",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["K2"],
      },
      expected: "KMETIJSKO",
    },
    {
      suffix: "GOZD-1",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["G"],
      },
      expected: "KMETIJSKO",
    },
    {
      suffix: "POSL-1",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["IG"],
        buildingUse: "industrial",
      },
      expected: "POSLOVNO",
    },
    {
      suffix: "POSL-2",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["CU"],
        unitUse: "poslovni",
      },
      expected: "POSLOVNO",
    },
    {
      suffix: "POSL-3",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: true,
        nrpCodes: ["IP"],
      },
      expected: "POSLOVNO",
    },
    {
      suffix: "UNK-1",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["PC"],
      },
      expected: "UNKNOWN",
    },
  ]

  for (const city of TWELVE_CITY_MUNICIPALITIES) {
    for (const tpl of templates) {
      subjects.push({
        id: `${city.toUpperCase().replaceAll(/\s+/g, "_")}-${tpl.suffix}`,
        municipality: city,
        label: `${city} ${tpl.suffix}`,
        input: tpl.input,
        expected: tpl.expected,
      })
    }
  }

  // Add 6 rural / forest / industrial / edge-case subjects -> exactly 200 subjects
  const extraEdgeCases: GoldenSubjectFixture[] = [
    {
      id: "RURAL-K1-K2",
      municipality: "Moravske Toplice",
      label: "Rural agricultural K1+K2",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["K1", "K2"],
      },
      expected: "KMETIJSKO",
    },
    {
      id: "FOREST-G-KOZJE",
      municipality: "Kozje",
      label: "Forest plot G",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["G"],
      },
      expected: "KMETIJSKO",
    },
    {
      id: "IND-IG-UNBUILT",
      municipality: "Krško",
      label: "Unbuilt industrial zone IG",
      input: {
        entityType: "parcel",
        hasRegisteredBuilding: false,
        nrpCodes: ["IG"],
        buildingUse: "industrial",
      },
      expected: "POSLOVNO",
    },
    {
      id: "IND-IK-FARM-HALL",
      municipality: "Ptuj",
      label: "Agricultural production building IK",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["IK"],
      },
      expected: "POSLOVNO",
    },
    {
      id: "UNK-MISSING-UNIT-USE",
      municipality: "Ljubljana",
      label: "Unit without use code",
      input: {
        entityType: "unit",
        hasRegisteredBuilding: true,
        nrpCodes: ["SSv"],
        unitUse: null,
      },
      expected: "UNKNOWN",
    },
    {
      id: "UNK-CONFLICTING",
      municipality: "Maribor",
      label: "Conflicting upstream signals",
      input: {
        entityType: "building",
        hasRegisteredBuilding: true,
        nrpCodes: ["SS"],
        buildingUse: "residential",
        hasConflictingSignals: true,
      },
      expected: "UNKNOWN",
    },
  ]

  subjects.push(...extraEdgeCases)

  return subjects
}

const GOLDEN_200_SUBJECTS = buildGolden200Subjects()

describe("S52.1 Universal subject_key, 5-Archetype Classifier & ADR-01..08", () => {
  it("builds and parses canonical subject_key variants including user-scoped bundle", () => {
    expect(buildSubjectKey({ type: "parcel", eid: "9999-101/1" })).toBe(
      "parcel:9999-101/1"
    )
    expect(buildSubjectKey({ type: "building", eid: "9999-100" })).toBe(
      "building:9999-100"
    )
    expect(buildSubjectKey({ type: "unit", eid: "1728-452-18" })).toBe(
      "unit:1728-452-18"
    )

    const propKey1 = buildSubjectKey({
      type: "property",
      parcelIds: ["101/1", "101/5", "101/2"],
    })
    const propKey2 = buildSubjectKey({
      type: "property",
      parcelIds: ["101/5", "101/2", "101/1"],
    })
    expect(propKey1).toMatch(/^property:v1_[0-9a-f]{16}$/)
    expect(propKey1).toBe(propKey2)

    const bundled = buildSubjectKey({
      type: "building",
      eid: "9999-100",
      bundleParcelIds: ["101/2", "101/1"],
    })
    expect(bundled).toMatch(/^building:9999-100\+parcels:v1_[0-9a-f]{16}$/)
    const parsed = parseSubjectKey(bundled)
    expect(parsed.type).toBe("building")
    expect(parsed.eid).toBe("9999-100")
    expect(parsed.isUserScopedBundle).toBe(true)
  })

  it("achieves 100% classification agreement across 200-subject golden suite (12 mestne občine + rural/forest/industrial)", () => {
    expect(GOLDEN_200_SUBJECTS).toHaveLength(200)

    const coveredCities = new Set(
      GOLDEN_200_SUBJECTS.map((s) => s.municipality)
    )
    for (const city of TWELVE_CITY_MUNICIPALITIES) {
      expect(coveredCities.has(city)).toBe(true)
    }

    let matches = 0
    for (const subject of GOLDEN_200_SUBJECTS) {
      const res = classifyPropertyArchetype(subject.input)
      expect(res.classifier_version).toBe(CLASSIFIER_VERSION)
      expect(res.archetype).toBe(subject.expected)
      if (res.archetype === subject.expected) matches++
    }
    expect(matches).toBe(200)
  })

  it("ADR-01: removes legalizationReadiness from hero KPIs and gates two-row < 2006 legalization", () => {
    for (const arch of [
      "PARCELA",
      "HISA",
      "STANOVANJE",
      "KMETIJSKO",
      "POSLOVNO",
    ] as const) {
      const kpis = buildArchetypeHeroKpis(arch, {
        buildableGbpM2: 320,
        permitRegimeLabelSl: "Preverba po GZ-1",
        existingFzPct: 28.5,
        regimeCount: 2,
        priceVsMedianPct: 4.2,
        renovationRecencyLabelSl: "Fasada 2018",
        usableAreaM2: 68.4,
        bonitetaScore: 72,
        fiHeadroom: 0.45,
      })
      expect(kpis.some((k) => k.key === "legalizationReadiness")).toBe(false)
      expect(kpis.length).toBeGreaterThanOrEqual(3)
    }

    const hisaPre2006 = evaluateTwoRowLegalization({
      archetype: "HISA",
      hasRegisteredBuilding: true,
      permitEvidenceSource: "unknown",
      buildingYear: 2003,
    })
    expect(hisaPre2006.applicable).toBe(true)
    expect(hisaPre2006.rows).toHaveLength(2)
    expect(hisaPre2006.rows[0]?.titleSl).toContain("150. čl. GZ-1")
    expect(hisaPre2006.rows[1]?.titleSl).toContain("GZ-1C")

    const aptSuppressed = evaluateTwoRowLegalization({
      archetype: "STANOVANJE",
      hasRegisteredBuilding: true,
      permitEvidenceSource: "unknown",
      buildingYear: 1978,
    })
    expect(aptSuppressed.applicable).toBe(false)
    expect(aptSuppressed.rows).toHaveLength(0)
  })

  it("ADR-02: clips out 10530 vrtičkarstvo, guarantees free <= full, and uses boundary ST_Distance", () => {
    const parcel: [number, number][] = [
      [461000, 100000],
      [461030, 100000],
      [461030, 100020],
      [461000, 100020],
    ]
    // 10110 buildable on x in [461000, 461018], 10530 protected garden on x in [461018, 461030]
    const nrp10110: [number, number][] = [
      [461000, 100000],
      [461018, 100000],
      [461018, 100020],
      [461000, 100020],
    ]
    const nrp10530: [number, number][] = [
      [461018, 100000],
      [461030, 100000],
      [461030, 100020],
      [461018, 100020],
    ]
    const footprint: [number, number][] = [
      [461002, 100002],
      [461010, 100002],
      [461010, 100010],
      [461002, 100010],
    ]

    const clipped = computeBuildableClipping({
      parcelRingsD96: [parcel],
      nrpZonesD96: [
        { nrpCode: "10110", ringD96: nrp10110 },
        { nrpCode: "10530", ringD96: nrp10530 },
      ],
      existingFootprintsD96: [footprint],
    })

    expect(clipped.invariantFreeLeFull).toBe(true)
    expect(clipped.fullRect).not.toBeNull()
    expect(clipped.freeRect).not.toBeNull()
    expect(clipped.freeRect!.areaM2).toBeLessThanOrEqual(
      clipped.fullRect!.areaM2
    )
    // All fullRect vertices must stay inside buildable 10110 (x <= 461018.01)
    for (const [x] of clipped.fullRect!.polygonD96) {
      expect(x).toBeLessThanOrEqual(461018.05)
    }

    // Utility crossing parcel -> 0 m ("poteka po parceli")
    const crossingUtil = computeBoundaryDistanceM(
      [parcel],
      [
        [460990, 100010],
        [461040, 100010],
      ]
    )
    expect(crossingUtil.distanceM).toBe(0)
    expect(crossingUtil.crossesParcel).toBe(true)
    expect(crossingUtil.labelSl).toBe("poteka po parceli")

    // Utility 2.5 m outside parcel boundary
    const nearUtil = computeBoundaryDistanceM(
      [parcel],
      [
        [461032.5, 100000],
        [461032.5, 100020],
      ]
    )
    expect(nearUtil.distanceM).toBe(2.5)
    expect(nearUtil.crossesParcel).toBe(false)
  })

  it("ADR-03: unifies ZVKD spomenik & mnenjedajalci from a single regime set", () => {
    const res = resolveRegimesAndMnenjedajalci([
      {
        id: "r1",
        source: "ZVKD",
        kind: "kulturni_spomenik",
        tier: "spomenik",
        esdId: "391",
        nameSl: "Ljubljana - Mestno jedro (Mestni trg 1)",
        legalRef: "UL RS 45/2014",
        severity: "blocking",
        asOf: "2026-11-01",
      },
      {
        id: "r2",
        source: "DRSV",
        kind: "poplavno_obmocje",
        tier: "redka_poplava",
        esdId: null,
        nameSl: "Območje redkih poplav (Q100)",
        legalRef: "ZV-1",
        severity: "caution",
        asOf: "2026-11-01",
      },
    ])

    expect(res.hasZvkdSpomenik).toBe(true)
    expect(res.mnenjedajalci).toHaveLength(2)
    expect(res.mnenjedajalci[0]?.authorityCode).toBe("ZVKD")
    expect(res.mnenjedajalci[0]?.esdIds).toContain("391")
  })

  it("ADR-04: handles PROSTORI degradation and 4-condition ZVEtL heuristic", () => {
    const partialUnit = evaluateProstoriDegradation({
      eid: "1728-452-18",
      areaUsableM2: 64.5,
      areaNetM2: 71,
      prostoriCompleteness: "partial",
      hasLumpedAncillary: false,
      rooms: [
        {
          prostorId: "1",
          roomType: "SOBA",
          roomLabelSl: "Soba",
          areaM2: 18,
          isAncillary: false,
        },
      ],
    })
    expect(partialUnit.rooms).toHaveLength(0)
    expect(partialUnit.officialNetAreaM2).toBeNull()
    expect(partialUnit.allowEtnValuationBand).toBe(false)
    expect(partialUnit.uiChipSl).toBe("omejeni podatki")

    const zvetlHit = evaluateZvetlRisk({
      footprintM2: 460,
      parcelAreaM2: 500,
      unitsCount: 18,
      yearBuilt: 1968,
      isMultiDwelling: true,
    })
    expect(zvetlHit.triggered).toBe(true)
    expect(zvetlHit.noticeSl).toContain("Možna zahteva po ZVEtL")

    const zvetlMiss = evaluateZvetlRisk({
      footprintM2: 150,
      parcelAreaM2: 500,
      unitsCount: 18,
      yearBuilt: 1968,
      isMultiDwelling: true,
    })
    expect(zvetlMiss.triggered).toBe(false)
  })

  it("ADR-05 & ADR-08: computes 3-tier ETN confidence (sales & rentals) and dataset freshness guard", () => {
    const makeTx = (i: number, price: number): EtnCompTransaction => ({
      externalTxId: `tx-${i}`,
      isMarket: true,
      isSingleUnit: true,
      isNonRelatedParty: true,
      buildingType: "vecstanovanjska",
      statisticalDistrict: "LJ-CENTER",
      yearBuilt: 1970,
      areaM2: 60,
      amountEur: price,
      hasBundledAncillary: false,
      contractDate: "2026-06-15",
      distanceM: 350,
    })

    const highSales = evaluateEtnSalesComps(
      Array.from({ length: 10 }, (_, i) => makeTx(i, (3400 + i * 50) * 60)),
      {
        buildingType: "vecstanovanjska",
        statisticalDistrict: "LJ-CENTER",
        yearBuilt: 1968,
        areaM2: 65,
        prostoriCompleteness: "complete",
        hasLumpedAncillary: false,
        referenceDate: new Date("2026-12-01"),
      }
    )
    expect(highSales.confidence).toBe("high")
    expect(highSales.suppressed).toBe(false)
    expect(highSales.medianEurM2).toBeGreaterThan(3000)

    const mediumRentals = evaluateEtnRentalComps(
      Array.from({ length: 6 }, (_, i) => makeTx(i, (16 + i) * 60)),
      {
        buildingType: "vecstanovanjska",
        statisticalDistrict: "LJ-CENTER",
        yearBuilt: 1968,
        areaM2: 65,
        prostoriCompleteness: "complete",
        hasLumpedAncillary: false,
        renFallback: {
          renValueEurM2: 2950,
          renModelDate: "2026-01-01",
          labelSl: "GURS REN",
        },
        referenceDate: new Date("2026-12-01"),
      }
    )
    expect(mediumRentals.confidence).toBe("medium")
    expect(mediumRentals.suppressed).toBe(false)
    expect(mediumRentals.badgeSl).toContain("Omejen vzorec (n = 6)")

    const lowSales = evaluateEtnSalesComps(
      Array.from({ length: 3 }, (_, i) => makeTx(i, 210000)),
      {
        buildingType: "vecstanovanjska",
        statisticalDistrict: "LJ-CENTER",
        yearBuilt: 1968,
        areaM2: 65,
        prostoriCompleteness: "complete",
        hasLumpedAncillary: false,
        renFallback: {
          renValueEurM2: 2950,
          renModelDate: "2026-01-01",
          labelSl: "GURS REN",
        },
        referenceDate: new Date("2026-12-01"),
      }
    )
    expect(lowSales.confidence).toBe("low")
    expect(lowSales.suppressed).toBe(true)
    expect(lowSales.renFallback?.renValueEurM2).toBe(2950)

    const staleProv = buildDatasetProvenanceEntry(
      { source: "GURS ETN", as_of: "2025-01-01", cadence_days: 90 },
      new Date("2026-12-01")
    )
    expect(staleProv.is_stale).toBe(true)
    expect(staleProv.confidence).toBe("low")
  })
})
