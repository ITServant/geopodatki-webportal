import { describe, expect, it } from "vitest"

import {
  AUTHORITY_LABELS,
  buildLegalizationPrecheck,
  DEFAULT_GZ1C_STATUS_NOTICE_SL,
  DEFAULT_LEGALIZATION_REGIMES,
  KAT_DISCLAIMER_SL,
} from "../index.js"

describe("buildLegalizationPrecheck", () => {
  it("resolves registered buildings, mnenjedajalci from AUTHORITY_LABELS, and hazard flags", () => {
    const res = buildLegalizationPrecheck({
      koId: 1736,
      koName: "Bežigrad",
      parcelNumber: "412/3",
      municipality: "Ljubljana",
      areaOfficialM2: 650,
      buildings: [
        {
          stavbaEid: "1001",
          stStavbe: "123",
          yearBuilt: 1998,
          floors: 2,
          footprintAreaM2: 110,
          partsCount: 2,
          registeredInKn: true,
        },
      ],
      protectionRegimes: [
        {
          id: "r1",
          source: "ZVKD",
          kind: "heritage",
          tier: "spomenik",
          esdId: "1234",
          nameSl: "Zgodovinsko jedro",
          legalRef: "ZVKD-1",
          severity: "blocking",
          asOf: "2026-12-01",
        },
        {
          id: "r2",
          source: "DRSV",
          kind: "flood",
          tier: "srednja",
          esdId: null,
          nameSl: "Poplavno območje",
          legalRef: "ZV-1",
          severity: "caution",
          asOf: "2026-12-01",
        },
      ],
      answers: {
        era: "1995_2005",
        finished: true,
        inspectionActive: false,
      },
    })

    expect(res.cadastreStatus.registeredBuildingCount).toBe(1)
    expect(res.cadastreStatus.totalPartsCount).toBe(2)
    expect(res.cadastreStatus.statusCode).toBe("REGISTERED_WITH_PARTS")
    expect(res.cadastreStatus.katasterDisclaimerSl).toBe(KAT_DISCLAIMER_SL)
    expect(res.cadastreStatus.buildings[0]?.gz1Outcome).toBe("PASS_LIKELY")

    expect(res.mnenjedajalci).toHaveLength(2)
    expect(res.mnenjedajalci[0]?.authorityNameSl).toBe(AUTHORITY_LABELS.ZVKD)
    expect(res.mnenjedajalci[1]?.authorityNameSl).toBe(AUTHORITY_LABELS.DRSV)
    expect(res.hazardFlags.hasHeritageSpomenik).toBe(true)
    expect(res.hazardFlags.hasFloodOrWater).toBe(true)

    expect(res.activeTrack.trackCode).toBe("GZ1_ART_150_LIKELY")
    expect(res.activeTrack.filingDeadlineSl).toBe("31. 12. 2030")
    expect(res.gz1cInformationalNoteSl).toBe(DEFAULT_GZ1C_STATUS_NOTICE_SL)
    expect(res.nextStepChecklist.map((c) => c.role)).toEqual([
      "lastnik",
      "geodet",
      "projektant",
    ])
  })

  it("warns on unregistered parcel with zero-evidence safety", () => {
    const res = buildLegalizationPrecheck({
      koId: 1736,
      koName: "Bežigrad",
      parcelNumber: "500/1",
      municipality: "Ljubljana",
      areaOfficialM2: 400,
      buildings: [],
      protectionRegimes: [],
      answers: {
        era: "pre_1995",
        finished: true,
        inspectionActive: false,
      },
    })

    expect(res.cadastreStatus.statusCode).toBe("NO_REGISTERED_BUILDING")
    expect(res.cadastreStatus.katasterDisclaimerSl).toContain(
      "še ne pomeni legalizacije"
    )
    expect(res.activeTrack.summarySl).toContain("Brez uradnih dokazil")
    expect(res.nextStepChecklist[1]?.titleSl).toContain("vpis stavbe")
  })

  it("never yields PASS_LIKELY when registered building lacks yearBuilt evidence", () => {
    const res = buildLegalizationPrecheck({
      koId: 1736,
      koName: "Bežigrad",
      parcelNumber: "501/2",
      municipality: "Ljubljana",
      areaOfficialM2: 450,
      buildings: [
        {
          stavbaEid: "2002",
          stStavbe: "45",
          yearBuilt: null,
          floors: 1,
          footprintAreaM2: 80,
          partsCount: 1,
          registeredInKn: true,
        },
      ],
      protectionRegimes: [],
      answers: {
        era: "unknown",
        finished: true,
        inspectionActive: false,
      },
    })

    expect(res.cadastreStatus.buildings[0]?.gz1Outcome).toBe("UNCERTAIN")
    expect(res.cadastreStatus.buildings[0]?.gz1bOutcome).toBe("UNCERTAIN")
  })

  it("prioritizes inspection track when inspectionActive is true and keeps proposed GZ-1C constant untouched", () => {
    const res = buildLegalizationPrecheck({
      koId: 1736,
      koName: "Bežigrad",
      parcelNumber: "502/1",
      municipality: "Ljubljana",
      areaOfficialM2: 500,
      buildings: [],
      protectionRegimes: [],
      answers: {
        era: "2006_2017",
        finished: true,
        inspectionActive: true,
      },
    })

    expect(res.activeTrack.trackCode).toBe("INSPECTION_PRIORITY")
    const gz1c = DEFAULT_LEGALIZATION_REGIMES.find(
      (r) => r.id === "gz1c-predlog-2026-12-03"
    )
    expect(gz1c?.cutoffDate).toBe("1995-01-01")
    expect(gz1c?.status).toBe("proposed")
  })

  it("never emits contradictory NOT_APPLICABLE label for 1995-2005 buildings next to GZ-1C notice", () => {
    const res = buildLegalizationPrecheck({
      koId: 1736,
      koName: "Bežigrad",
      parcelNumber: "503/1",
      municipality: "Ljubljana",
      areaOfficialM2: 600,
      buildings: [
        {
          stavbaEid: "3003",
          stStavbe: "77",
          yearBuilt: 2000,
          floors: 2,
          footprintAreaM2: 120,
          partsCount: 1,
          registeredInKn: true,
        },
      ],
      protectionRegimes: [],
      answers: {
        era: "1995_2005",
        finished: true,
        inspectionActive: false,
      },
    })

    const serialized = JSON.stringify(res)
    expect(serialized).not.toContain("NOT_APPLICABLE")
    expect(res.activeTrack.effectiveRuleSet).toBe("GZ-1 / GZ-1B")
    expect(res.activeTrack.filingDeadlineSl).toBe("31. 12. 2030")
    expect(res.gz1cInformationalNoteSl).toContain("22. 12. 2026")
    expect(res.gz1cInformationalNoteSl).toContain("pred 1. 1. 2006")
  })
})
