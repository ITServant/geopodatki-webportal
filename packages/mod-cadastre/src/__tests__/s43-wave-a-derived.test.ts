import { describe, expect, it, vi } from "vitest"

import {
  buildParcelReport,
  classifyRadonZone,
  computeWaveADerivedMetrics,
  getOrComputeWaveADerivedMetrics,
  insetPolygonRingD96,
  WAVE_A_ALGO_VERSION,
  type ElaborateV1Input,
  type GeoSqlClient,
} from "../index.js"

const SAMPLE_RECT_RING: [number, number][] = [
  [460000, 100000],
  [460030, 100000],
  [460030, 100020],
  [460000, 100020],
  [460000, 100000],
]

function makeWaveAInput(
  overrides: Partial<ElaborateV1Input> = {}
): ElaborateV1Input {
  return {
    generatedAt: "2026-12-12T08:00:00.000Z",
    snapshotId: "gurs-kn-2026-12",
    eid: "10010000000001",
    koId: 1735,
    koName: "KO-LJUBLJANA",
    parcelNumber: "118/1",
    municipality: "Cerknica",
    areaOfficialM2: 600,
    areaGeomM2: 600,
    centroidD96TM: [460015, 100010],
    boundaryStatus: "UREJENA",
    geometry: {
      maxInscribedRectWM: 30,
      maxInscribedRectHM: 20,
      maxInscribedRectAreaM2: 600,
      rectFillPct: 100,
      elongation: 1.5,
      orientationDeg: 0,
      existingFz: 0.2,
      obstojecFzPct: 20,
    },
    terrain: { elevM: 550, slopeDeg: 2, aspect: "J" },
    utilities: [
      {
        parcelEid: "10010000000001",
        kind: "road",
        nearestDistanceM: 0,
        isUnderground: false,
        operator: "Občina Cerknica",
        opuscenost: false,
      },
    ],
    nrpCode: "SSse",
    nrpLabel: "Splošne stanovanjske površine",
    eupCode: "EUP-1",
    opnRules: [
      {
        ruleId: "r-fz",
        parameter: "FZ max",
        value: "0,40",
        sourceAct: "OPN",
        citationText: "Največji FZ je 0,40.",
        citationLocator: "12. člen",
        confidence: "verbatim",
        sourceUrl: null,
        validFrom: "2020-01-01",
        validTo: null,
      },
      {
        ruleId: "r-fi",
        parameter: "FI max",
        value: "0,80",
        sourceAct: "OPN",
        citationText: "Največji FI je 0,80.",
        citationLocator: "12. člen",
        confidence: "curated",
        sourceUrl: null,
        validFrom: "2020-01-01",
        validTo: null,
      },
    ],
    buildings: [
      {
        stavbaEid: "20010000000001",
        registeredInKn: true,
        yearBuilt: 2001,
        partsCount: 1,
        footprintAreaM2: 120,
        cadastreFootprintAreaM2: 120,
      },
    ],
    cutoffStatus: "enacted",
    dofArchiveEnabled: true,
    arsoHazards: {
      hazardsCompleteness: "complete",
      seismicAgG: 0.25,
      floodHazard: null,
      landslideRisk: null,
      waterProtectionVvo: null,
      natura2000: false,
    },
    urszrHazards: {
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
      sevesoZone: null,
    },
    evrdHeritage: [],
    roadCorridor: null,
    ...overrides,
  }
}

describe("S43.1 Wave A Derived Spatial Intelligence (ADR-0011)", () => {
  it("computes all 9 Wave A metrics including setback-inset LIR, radon zone, and completeness", () => {
    const metrics = computeWaveADerivedMetrics({
      elaborateInput: makeWaveAInput(),
      parcelRingD96: SAMPLE_RECT_RING,
      roadSharedBoundaryM: 30,
      isCornerParcel: false,
      linkedParcelEids: ["10010000000002"],
      neighborhood150m: {
        buildingCount: 14,
        medianFootprintM2: 135,
        medianFloors: 2,
        nrpMix: { SSse: 100 },
      },
    })

    // 0.40 * 600 - 120 = 120
    expect(metrics.fzHeadroomM2).toBe(120)
    // 0.80 * 600 = 480
    expect(metrics.maxBtpM2).toBe(480)
    // 30x20 inset by 4.0 m on each side => 22x12 = 264 m2
    expect(metrics.setbackAppliedM).toBe(4)
    expect(metrics.setbackIsInformative).toBe(true)
    expect(metrics.buildableEnvelopeWM).toBeGreaterThan(8)
    expect(metrics.buildableEnvelopeHM).toBeGreaterThan(8)
    expect(metrics.buildableEnvelopeAreaM2).toBeGreaterThan(200)
    expect(metrics.buildableEnvelopeAreaM2).toBeLessThanOrEqual(264)

    expect(metrics.roadFrontageM).toBe(30)
    expect(metrics.isCornerParcel).toBe(false)
    expect(metrics.landlockedRisk).toBe(false)
    expect(metrics.shapeCompactness).toBeGreaterThan(0.7)
    expect(metrics.radonZone).toBe("high")
    expect(metrics.dataCompletenessPct).toBe(100)
    expect(metrics.neighborhood150m?.buildingCount).toBe(14)
    expect(metrics.multiParcelBuilding).toBe(true)
    expect(metrics.linkedParcelEids).toEqual(["10010000000002"])
  })

  it("classifies high (24), moderate (27), and low radon municipalities", () => {
    expect(classifyRadonZone("Črnomelj")).toBe("high")
    expect(classifyRadonZone("Ljubljana")).toBe("moderate")
    expect(classifyRadonZone("Maribor")).toBe("low")
  })

  it("returns empty ring when polygon is narrower than 2 * setbackM", () => {
    const narrow: [number, number][] = [
      [0, 0],
      [6, 0],
      [6, 20],
      [0, 20],
    ]
    expect(insetPolygonRingD96(narrow, 4)).toEqual([])
  })

  it("persists Wave A metrics lazily in cadastre.parcel_derived_metrics and wires into buildParcelReport", async () => {
    const queries: string[] = []
    const mockSql: GeoSqlClient = {
      query: vi.fn(async (text: string) => {
        queries.push(text)

        return { rows: [] }
      }),
    }

    const derived = await getOrComputeWaveADerivedMetrics(
      "10010000000001",
      {
        elaborateInput: makeWaveAInput(),
        parcelRingD96: SAMPLE_RECT_RING,
        roadSharedBoundaryM: 25,
      },
      mockSql
    )

    expect(derived.fzHeadroomM2).toBe(120)
    expect(
      queries.some((q) =>
        q.includes("INSERT INTO cadastre.parcel_derived_metrics")
      )
    ).toBe(true)
    expect(WAVE_A_ALGO_VERSION).toBe("wave_a_v1")

    const report = await buildParcelReport("10010000000001", {
      data: {
        ...makeWaveAInput(),
        parcelRingD96: SAMPLE_RECT_RING,
        roadSharedBoundaryM: 25,
      },
    })
    expect(report.derivedMetrics?.fzHeadroomM2).toBe(120)
    expect(report.derivedMetrics?.radonZone).toBe("high")
  })
})
