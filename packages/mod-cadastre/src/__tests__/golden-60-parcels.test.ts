import { describe, expect, it } from "vitest"

import {
  assertNoPiiColumns,
  buildElaborateV1,
  ElaborateV1Schema,
  type ElaborateV1Input,
} from "../index.js"

type GoldenArchetype =
  | "urban"
  | "rural"
  | "coastal"
  | "heritage"
  | "flood_prone"
  | "unregistered"

const ARCHETYPES: GoldenArchetype[] = [
  "urban",
  "rural",
  "coastal",
  "heritage",
  "flood_prone",
  "unregistered",
]

function makeGoldenInput(
  idx: number,
  archetype: GoldenArchetype
): ElaborateV1Input {
  const koId = 1700 + idx
  const parcelNumber = `${String(100 + idx)}/${String((idx % 5) + 1)}`
  const isUnregistered = archetype === "unregistered"

  return {
    generatedAt: "2026-12-06T12:00:00.000Z",
    snapshotId: "gurs-kn-2026-12",
    eid: `10010000${String(idx).padStart(6, "0")}`,
    koId,
    koName: `KO-${archetype}-${String(idx)}`,
    parcelNumber,
    municipality:
      archetype === "coastal"
        ? "Koper"
        : archetype === "rural"
          ? "Kočevje"
          : "Ljubljana",
    areaOfficialM2: 500 + idx * 10,
    areaGeomM2: 502 + idx * 10,
    centroidD96TM: [460_000 + idx * 100, 100_000 + idx * 100],
    boundaryStatus: archetype === "rural" ? "NEUREJENA" : "UREJENA",
    geometry: {
      maxInscribedRectWM: 16,
      maxInscribedRectHM: 12,
      maxInscribedRectAreaM2: 192,
      rectFillPct: 38,
      elongation: 1.33,
      orientationDeg: 10,
      existingFz: 0.25,
      obstojecFzPct: 25,
    },
    terrain: {
      elevM: archetype === "coastal" ? 4 : 300,
      slopeDeg: archetype === "rural" ? 8.5 : 1.2,
      aspect: "J",
    },
    utilities: [
      {
        parcelEid: `10010000${String(idx).padStart(6, "0")}`,
        kind: "road",
        nearestDistanceM: 3,
        isUnderground: false,
        operator: "Občina",
        opuscenost: false,
      },
    ],
    nrpCode: archetype === "rural" ? "K1" : "SSse",
    nrpLabel:
      archetype === "rural"
        ? "Najboljša kmetijska zemljišča"
        : "Splošne stanovanjske površine",
    eupCode: `EUP-${String(idx)}`,
    opnRules: [
      {
        ruleId: `rule-${String(idx)}`,
        parameter: "FZ max",
        value: "0.40",
        sourceAct: "OPN",
        citationText: "Največji faktor zazidanosti je 0,40.",
        citationLocator: "35. člen",
        confidence: "curated",
        sourceUrl: "https://www.uradni-list.si/example",
        validFrom: "2020-01-01",
        validTo: null,
      },
    ],
    buildings: [
      {
        stavbaEid: `20010000${String(idx).padStart(6, "0")}`,
        registeredInKn: !isUnregistered,
        yearBuilt: isUnregistered ? null : 1998,
        partsCount: isUnregistered ? 0 : 1,
        footprintAreaM2: 120,
        cadastreFootprintAreaM2: isUnregistered ? null : 120,
      },
    ],
    cutoffStatus: "proposed",
    dofArchiveEnabled: false,
    arsoHazards: {
      hazardsCompleteness: "partial",
      seismicAgG: 0.25,
      floodHazard: archetype === "flood_prone" ? "HQ100" : null,
      landslideRisk: null,
      waterProtectionVvo: null,
      natura2000: archetype === "coastal",
    },
    urszrHazards: {
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
      sevesoZone: null,
    },
    evrdHeritage: archetype === "heritage" ? ["EŠD 1234"] : [],
    roadCorridor: null,
  }
}

describe("60-Parcel Golden Fixture Suite (ElaborateV1)", () => {
  const suite = Array.from({ length: 60 }, (_, idx) => {
    const archetype = ARCHETYPES[idx % ARCHETYPES.length] ?? "urban"

    return {
      archetype,
      input: makeGoldenInput(idx + 1, archetype),
    }
  })

  it("validates all 60 golden parcels against ElaborateV1Schema with Class B fallback and zero PII", () => {
    expect(suite).toHaveLength(60)

    for (const item of suite) {
      const result = buildElaborateV1(item.input)
      const parsed = ElaborateV1Schema.safeParse(result)
      expect(parsed.success).toBe(true)

      expect(
        result.legalizationReadiness.mnenjedajalci.some(
          (m) => m.agency === "OBCINA"
        )
      ).toBe(true)

      if (item.archetype !== "unregistered") {
        expect(result.legalizationReadiness.evidenceClass).toBe("B")
      } else {
        expect(result.legalizationReadiness.evidenceClass).toBe("D")
      }

      const serialized = JSON.stringify(result)
      expect(serialized).not.toMatch(/elaborat|izvod/i)
      assertNoPiiColumns(Object.keys(result.parcel))
    }
  })
})
