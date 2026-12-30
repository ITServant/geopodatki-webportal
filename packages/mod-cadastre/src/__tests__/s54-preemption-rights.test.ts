import { describe, expect, it } from "vitest"

import {
  PREEMPTION_ADVISORY_NOTE_SL,
  SLOVENIAN_MUNICIPALITIES_212,
  evaluatePreemptionRights,
  findMunicipalityBySlugOrName,
} from "../index.js"

describe("S54.1 Statutory Pre-Emption Rights & 212 Municipalities", () => {
  it("contains all 212 Slovenian municipalities with detailed decrees for 12 mestne občine", () => {
    expect(SLOVENIAN_MUNICIPALITIES_212).toHaveLength(212)
    const mestne = SLOVENIAN_MUNICIPALITIES_212.filter((m) => m.isMestna)
    expect(mestne).toHaveLength(12)
    for (const m of mestne) {
      expect(m.hasDecree).toBe(true)
    }
    const verifiedMestne = mestne.filter(
      (m) => m.reviewedBy !== "pending_verification"
    )
    expect(verifiedMestne.length).toBeGreaterThanOrEqual(11)
    for (const m of verifiedMestne) {
      expect(m.uradniListRef).toBeTruthy()
    }
    const krsko = mestne.find((m) => m.obcinaSifra === "054")
    expect(krsko?.reviewedBy).toBe("pending_verification")
    expect(krsko?.uradniListRef).toBeNull()
    expect(findMunicipalityBySlugOrName("ljubljana")?.obcinaSifra).toBe("061")
    expect(findMunicipalityBySlugOrName("ankaran")?.obcinaSifra).toBe("213")
  })

  it("detects ZUreP-3 municipal + ZVKD-1 spomenik pre-emption on HISA and exempts STANOVANJE", () => {
    const lj = findMunicipalityBySlugOrName("Ljubljana")!
    const hisaRes = evaluatePreemptionRights({
      archetype: "HISA",
      nrpCodes: ["10110"],
      municipalityDecree: lj,
      regimes: [
        {
          id: "r1",
          source: "ZVKD",
          kind: "kulturni_spomenik",
          tier: "spomenik",
          esdId: "391",
          nameSl: "Ljubljana - Mestni trg 1",
          legalRef: "UL RS 45/2014",
          severity: "blocking",
          asOf: "2026-12-14",
        },
      ],
    })
    expect(hisaRes.hasStatutoryPreemption).toBe(true)
    expect(hisaRes.hits.map((h) => h.holderCode)).toEqual([
      "OBCINA_ZUREP3",
      "ZVKD1_62",
    ])
    expect(hisaRes.advisoryNoteSl).toBe(PREEMPTION_ADVISORY_NOTE_SL)

    const aptRes = evaluatePreemptionRights({
      archetype: "STANOVANJE",
      nrpCodes: ["SSv"],
      municipalityDecree: lj,
      regimes: [],
    })
    expect(aptRes.hasStatutoryPreemption).toBe(false)
    expect(aptRes.hits[0]?.applies).toBe(false)
    expect(aptRes.hits[0]?.exemptedReasonSl).toContain("Etažna lastnina")
  })

  it("detects ZKZ (K1/K2), ZG (forest >= 5 ha), ZON, and ZV-1 water pre-emption", () => {
    const agRes = evaluatePreemptionRights({
      archetype: "KMETIJSKO",
      nrpCodes: ["K1", "G", "V"],
      forestAreaM2: 65_000,
      isProtectedNatureArea: true,
      regimes: [],
    })
    expect(agRes.hasStatutoryPreemption).toBe(true)
    expect(agRes.hits.map((h) => h.holderCode)).toEqual([
      "ZKZ_23",
      "ZGS_47",
      "ZON_87",
      "ZV1_16",
    ])
  })
})
