import { describe, expect, it } from "vitest"

import {
  assertNoPiiColumns,
  cadastreMeta,
  cadastreStgTables,
  cadastreTables,
  ElaborateV1Schema,
  FeatureFlaggedDofEpochProvider,
  hasPiiColumnName,
  legalizationCutoff,
  opnRule,
  parcelChangeLog,
  parcelPublicView,
  parcelRedirect,
  PartialHazardAdapter,
  selectEvidenceClass,
  snapshotRegistry,
  wgs84ToD96tm,
  d96tmToWgs84,
} from "../index.js"

describe("mod-cadastre Phase 1a core", () => {
  it("validates a canonical ElaborateV1 payload", () => {
    const valid = {
      schemaVersion: "1.0" as const,
      generatedAt: "2026-12-06T12:00:00.000Z",
      snapshotId: "gurs-kn-2026-12",
      parcel: {
        eid: "1001000001",
        koId: 1722,
        koName: "Bežigrad",
        parcelNumber: "123/4",
        municipality: "Ljubljana",
        areaOfficialM2: 642,
        areaGeomM2: 641.2,
        areaDeltaPct: -0.12,
        centroidD96TM: [462510.1, 102340.5] as [number, number],
        boundaryStatus: "UREJENA" as const,
      },
      geometry: {
        maxInscribedRectWM: 18.4,
        maxInscribedRectHM: 14.2,
        maxInscribedRectAreaM2: 261.28,
        rectFillPct: 40.7,
        elongation: 1.3,
        orientationDeg: 15,
        existingFz: 0.24,
        obstojecFzPct: 24,
      },
      terrain: {
        elevM: 298.5,
        slopeDeg: 1.2,
        aspect: "J",
      },
      utilities: [
        {
          kind: "road" as const,
          nearestDistanceM: 4.5,
          isUnderground: false,
          operator: "MOL",
        },
      ],
      zoning: {
        nrpCode: "SSse",
        nrpLabel: "Splošne stanovanjske površine",
        eupCode: "BE-102",
        opnRules: [
          {
            ruleId: "mol-ssse-fz",
            parameter: "FZ max",
            value: "0.40",
            sourceAct: "OPN MOL",
            citationText: "Faktor zazidanosti znaša največ 0,40.",
            citationLocator: "42. člen",
            confidence: "verbatim" as const,
            sourceUrl: "https://www.uradni-list.si/example",
            validFrom: "2020-01-01",
            validTo: null,
          },
        ],
      },
      openQuestions: [],
      buildings: [
        {
          stavbaEid: "2001000001",
          registrationStatus: "REGISTERED" as const,
          footprintAreaM2: 154,
          footprintDeltaPct: 0.5,
          extensionSuspected: false,
          partsCount: 1,
        },
      ],
      legalizationReadiness: {
        cutoffStatus: "proposed" as const,
        existenceTest2005: "PASS_LIKELY" as const,
        permitPresumption2006: "PASS_LIKELY" as const,
        filingHorizon: "2030-12-31",
        evidenceClass: "B" as const,
        evidence: [
          {
            kind: "dof_photo" as const,
            label: "Arhivski DOF (1997–2001)",
            year: 2000,
            strength: "none" as const,
            available: false,
            note: "ni na voljo",
          },
        ],
        mnenjedajalci: [
          {
            agency: "OBCINA" as const,
            basis: "Skladnost z OPN",
            severity: "info" as const,
          },
        ],
        potentialBlockers: [],
        recommendedNextSteps: [
          {
            step: "Naročite geodetsko preveritev",
            providerType: "geodet" as const,
            leadHook: "geodet_precheck",
            legalBasis: "GZ-1C Art. 146.a",
          },
        ],
        costWarnings: ["Komunalni prispevek", "Degradacija in uzurpacija"],
        safeHarborNoticeSl:
          "Informativni prostorski prikaz, ne nadomešča uradne odločbe.",
      },
      hazardsAndCivilProtection: {
        hazardsCompleteness: "partial" as const,
        seismicAgG: null,
        floodHazard: null,
        landslideRisk: null,
        waterProtectionVvo: null,
        natura2000: false,
        evrdHeritage: [],
        sevesoZone: null,
        roadCorridor: null,
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
      },
      attribution: {
        license: "CC BY 4.0" as const,
        sources: ["GURS KN", "MNVP PIS"],
      },
    }

    expect(() => ElaborateV1Schema.parse(valid)).not.toThrow()
  })

  it("enforces the PII tripwire regex while allowing davcna_stopnja", () => {
    const forbidden = [
      "ime",
      "lastnik_naziv",
      "emso",
      "davcna_stevilka",
      "maticna_st",
      "datum_rojstva",
    ]
    for (const col of forbidden) {
      expect(hasPiiColumnName(col)).toBe(true)
    }

    expect(() => assertNoPiiColumns(forbidden)).toThrow(/PII tripwire/)

    const allowed = ["eid", "ko_id", "parcel_number", "davcna_stopnja"]
    expect(hasPiiColumnName("davcna_stopnja")).toBe(false)
    expect(() => assertNoPiiColumns(allowed)).not.toThrow()
  })

  it("handles feature-flagged DOF epochs and selects Evidence Class B when archive is disabled", async () => {
    const provider = new FeatureFlaggedDofEpochProvider({
      archiveEnabled: false,
    })
    const epochs = await provider.listEpochs("1001000001")

    const dof1997 = epochs.find((e) => e.epoch === "1997_2001")
    const dof2006 = epochs.find((e) => e.epoch === "2006")
    const dof2023 = epochs.find((e) => e.epoch === "2021_2023")

    expect(dof1997).toMatchObject({ available: false, note: "ni na voljo" })
    expect(dof2006).toMatchObject({ available: false, note: "ni na voljo" })
    expect(dof2023).toMatchObject({ available: true })

    const evidenceClass = selectEvidenceClass({
      knYearBuilt: 1998,
      cutoffYear: 2005,
      hasPartsRegistered: true,
      preCutoffDofAvailable: dof1997?.available ?? false,
      extensionSuspected: false,
    })
    expect(evidenceClass).toBe("B")
  })

  it("returns partial hazards from PartialHazardAdapter", async () => {
    const adapter = new PartialHazardAdapter()
    const res = await adapter.lookupByParcel("1001000001")

    expect(res).toEqual({
      hazardsCompleteness: "partial",
      seismicAgG: null,
      floodHazard: null,
      landslideRisk: null,
      waterProtectionVvo: null,
      natura2000: false,
    })
  })

  it("exports geo-plane Drizzle schemas and tables", () => {
    expect(cadastreMeta).toBeDefined()
    expect(snapshotRegistry).toBeDefined()
    expect(parcelRedirect).toBeDefined()
    expect(parcelChangeLog).toBeDefined()
    expect(legalizationCutoff).toBeDefined()
    expect(opnRule).toBeDefined()
    expect(cadastreTables.parcels).toBeDefined()
    expect(cadastreStgTables.parcels).toBeDefined()
    expect(parcelPublicView).toBeDefined()
  })

  it("round-trips WGS84 <-> EPSG:3794 (D96/TM) within < 0.05 m across Slovenia", () => {
    const points: [string, number, number][] = [
      ["Ljubljana", 14.505751, 46.056946],
      ["Koper", 13.7302, 45.5481],
      ["Maribor", 15.6459, 46.5547],
      ["Murska Sobota", 16.1667, 46.6611],
      ["Kranj", 14.3556, 46.2389],
    ]
    for (const [, lon, lat] of points) {
      const [e1, n1] = wgs84ToD96tm(lon, lat)
      const [lon2, lat2] = d96tmToWgs84(e1, n1)
      const [e2, n2] = wgs84ToD96tm(lon2, lat2)
      const distM = Math.hypot(e1 - e2, n1 - n2)
      expect(distM).toBeLessThan(0.05)
      expect(Math.abs(lon - lon2)).toBeLessThan(1e-6)
      expect(Math.abs(lat - lat2)).toBeLessThan(1e-6)
    }
  })
})
