import { readFileSync } from "node:fs"
import path from "node:path"

import { evaluatePreemptionRights } from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import type { GeoParcelFound } from "@/lib/analiza-export-gate"
import { extractZkgjiUtilityDistances } from "@/lib/atlas-snapshots"
import { findMunicipalityDecreeCanonical } from "@/lib/canonical-subject"
import { MAP_OVERLAY_STYLES } from "@/lib/pdf-v4/map-styles"

function makeTinyParcelSummary(
  parcelNumber: string,
  areaOfficialM2: number
): GeoParcelFound {
  // ~8m x 7m rectangle (~56 m²) in EPSG:3794
  const ring: [number, number][] = [
    [461500, 101200],
    [461508, 101200],
    [461508, 101207],
    [461500, 101207],
    [461500, 101200],
  ]

  return {
    kind: "found",
    eid: "100100000214403460",
    koId: 1720,
    koName: "BEŽIGRAD",
    parcelNumber,
    municipality: "MESTNA OBČINA LJUBLJANA",
    areaOfficialM2,
    areaGeomM2: areaOfficialM2,
    areaDeltaPct: 0,
    boundaryStatus: "UREJENA",
    centroidD96X: 461504,
    centroidD96Y: 101203.5,
    existingFz: 0.45,
    elevM: 298,
    slopeDeg: 1.2,
    aspect: "J",
    nrpSplit: [
      { code: "SS", label: "Splošne stanovanjske površine", pct: 100 },
    ],
    utilities: [],
    buildings: [],
    inscribedRect: null,
    parcelRingD96: ring,
    cacheTag: "parcel:100100000214403460",
  }
}

describe("Batch 2 — Data Parity & Integrity (Anže QA #2, #4, #5, #6, #11, #17, #7)", () => {
  describe("#4 Primary parcel preservation across checkout", () => {
    it("checkout route persists normalized primary koId, parcelNumber, and parcelEid in enrichedAcquisition", () => {
      const checkoutSrc = readFileSync(
        path.resolve(process.cwd(), "src/app/api/checkout/route.ts"),
        "utf8"
      )
      expect(checkoutSrc).toContain("raw.split(/[+,]/).map(normalizeParcelNum)")
      expect(checkoutSrc).toContain(
        'const normalizedPrimary = primaryTokens[0] ?? dedupedSubmittedParcels[0] ?? ""'
      )
      expect(checkoutSrc).toContain("koId: bodyKoId ?? null")
      expect(checkoutSrc).toContain(
        "parcelNumber: normalizedPrimaryParcel || null"
      )
      expect(checkoutSrc).toContain("parcelEid: parcelEid?.trim() || null")
    })
  })

  describe("#5 Preemption parity across Profil stavbe, /analiza, and PDF", () => {
    it("resolves identical municipality decrees with or without 'MESTNA OBČINA ' prefix", () => {
      const d1 = findMunicipalityDecreeCanonical("MESTNA OBČINA LJUBLJANA")
      const d2 = findMunicipalityDecreeCanonical("Občina Ljubljana")
      const d3 = findMunicipalityDecreeCanonical("Ljubljana")

      expect(d1?.obcinaName).toBe(d2?.obcinaName)
      expect(d2?.obcinaName).toBe(d3?.obcinaName)

      const res1 = evaluatePreemptionRights({
        archetype: "HISA",
        nrpCodes: ["SS"],
        regimes: [],
        municipalityDecree: d1,
      })
      const res2 = evaluatePreemptionRights({
        archetype: "HISA",
        nrpCodes: ["SS"],
        regimes: [],
        municipalityDecree: d2,
      })

      expect(res1.hasStatutoryPreemption).toBe(res2.hasStatutoryPreemption)
      expect(res1.hits).toEqual(res2.hits)
    })

    it("building profile does not hardcode nrpCodes: ['10110'] for preemption evaluation", () => {
      const src = readFileSync(
        path.resolve(process.cwd(), "src/lib/canonical-subject.ts"),
        "utf8"
      )
      expect(src).toContain("nrpCodes: buildingNrpCodes")
      expect(src).not.toMatch(
        /evaluatePreemptionRights\(\{\s*archetype,\s*nrpCodes: \["10110"\]/
      )
    })
  })

  describe("#6, #11, #17 Unified utility list & legend mapping", () => {
    it("extractZkgjiUtilityDistances includes both district_heating and telecom", () => {
      const summary = makeTinyParcelSummary("19/4", 82)
      const distances = extractZkgjiUtilityDistances(summary, [
        {
          kind: "district_heating",
          coordsD96: [
            [
              [461500, 101203],
              [461508, 101203],
            ],
          ],
        },
        {
          kind: "telecom",
          coordsD96: [
            [
              [461500, 101201],
              [461508, 101201],
            ],
          ],
        },
      ])

      const kinds = distances.map((d) => d.kind)
      expect(kinds).toContain("district_heating")
      expect(kinds).toContain("telecom")
    })

    it("MAP_OVERLAY_STYLES.zkgji defines both district_heating and telecom swatches", () => {
      expect(MAP_OVERLAY_STYLES.zkgji.district_heating.labelSl).toBe(
        "Daljinsko ogrevanje"
      )
      expect(MAP_OVERLAY_STYLES.zkgji.telecom.key).toBe("telecom")
    })
  })

  describe("#7 Karta 4 VVO legend label & Karta 2 DOF025 min span", () => {
    it("uses VVO (DRSV) and never WO (DRSV)", () => {
      expect(MAP_OVERLAY_STYLES.hazards.vvo.labelSl).toBe("VVO (DRSV)")
      expect(MAP_OVERLAY_STYLES.hazards.vvo.labelSl).not.toContain("WO")
    })

    it("enforces minSpanXM in fetchDofParcelSnapshot so small parcels stay above GURS MinScaleDenominator", () => {
      const src = readFileSync(
        path.resolve(process.cwd(), "src/lib/dof-parcel-snapshot.ts"),
        "utf8"
      )
      expect(src).toContain("minSpanXM: 64")
      expect(src).toContain(
        "const effectiveSpanX = Math.max(rawSpanX, cfg.minSpanXM)"
      )
    })
  })
})
