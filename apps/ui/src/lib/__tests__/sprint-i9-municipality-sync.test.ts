import fs from "node:fs"
import path from "node:path"

import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import {
  KRSKO_PENDING_VERIFICATION_NOTICE_SL,
  UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL,
  buildMunicipalityFaqItems,
} from "@/lib/obcine-stats"

const UI_ROOT = path.resolve(import.meta.dirname, "..", "..", "..")
const REPO_ROOT = path.resolve(UI_ROOT, "..", "..")
const TS_DATASET_PATH = path.join(
  REPO_ROOT,
  "packages/mod-cadastre/src/data/slovenian-municipalities-212.ts"
)
const MIGRATION_0014_PATH = path.join(
  REPO_ROOT,
  "packages/mod-cadastre/drizzle/0014_sync_municipality_preemption_zurep3c.sql"
)

const VERIFIED_11: Record<string, string> = {
  "011": "Uradni list RS, št. 45/03",
  "050": "Uradne objave, št. 17/03",
  "052": "Uradni list RS, št. 95/14",
  "061": "Uradni list RS, št. 75/23",
  "070":
    "Medobčinski uradni vestnik, št. 1/04, 28/05, 17/06, 28/06, 11/08, 30/21",
  "080": "Uradni list RS, št. 18/16",
  "084": "Uradne objave časopisa OKO, št. 4/2003 in Uradni list RS, št. 9/2013",
  "085": "Dolenjski uradni list, št. 14/26",
  "096": "Uradni vestnik Mestne občine Ptuj, št. 5/03, 5/06",
  "110": "Uradni list RS, št. 50/18 in 96/22",
  "133": "Uradni vestnik MOV, št. 13/22",
}

const SYNTHETIC_CITATIONS = [
  "68/2018",
  "102/2021",
  "41/2019",
  "55/2020",
  "25/2019",
  "14/2019",
  "74/2020",
  "33/2020",
  "51/2019",
  "28/2020",
  "61/2019",
  "49/2020",
]

describe("Sprint I9 — municipality pre-emption single source of truth & drift guard", () => {
  it("sets responseDays === 30 across all 212 municipalities with zero 15-day text in scopeSummarySl", () => {
    expect(SLOVENIAN_MUNICIPALITIES_212).toHaveLength(212)
    const wrongDays = SLOVENIAN_MUNICIPALITIES_212.filter(
      (m) => m.responseDays !== 30
    )
    expect(wrongDays).toEqual([])

    const staleProse = SLOVENIAN_MUNICIPALITIES_212.filter(
      (m) =>
        m.scopeSummarySl.includes("15 dni") ||
        m.scopeSummarySl.includes("15-dnevni")
    )
    expect(staleProse).toEqual([])
  })

  it("removes all synthetic citations from both TS dataset and migration 0014", () => {
    const tsSrc = fs.readFileSync(TS_DATASET_PATH, "utf8")
    const sqlSrc = fs.readFileSync(MIGRATION_0014_PATH, "utf8")

    for (const ref of SYNTHETIC_CITATIONS) {
      expect(tsSrc, `synthetic ref ${ref} found in TS dataset`).not.toContain(
        ref
      )
      expect(
        sqlSrc,
        `synthetic ref ${ref} found in migration 0014`
      ).not.toContain(ref)
    }
  })

  it("maintains exact parity for all 11 verified mestne občine, Krško pending, and 200 unverified_seed", () => {
    const sqlSrc = fs.readFileSync(MIGRATION_0014_PATH, "utf8")

    for (const [sifra, expectedRef] of Object.entries(VERIFIED_11)) {
      const muni = SLOVENIAN_MUNICIPALITIES_212.find(
        (m) => m.obcinaSifra === sifra
      )
      expect(muni, `missing municipality ${sifra}`).toBeDefined()
      expect(muni?.uradniListRef).toBe(expectedRef)
      expect(muni?.reviewedBy).toBe("verified_2026-12-25")
      expect(sqlSrc).toContain(`('${sifra}', '${expectedRef}')`)
    }

    const krsko = findMunicipalityBySlugOrName("krsko")
    expect(krsko?.obcinaSifra).toBe("054")
    expect(krsko?.uradniListRef).toBeNull()
    expect(krsko?.reviewedBy).toBe("pending_verification")
    expect(krsko?.scopeSummarySl).toContain("krsko.si")
    expect(krsko?.scopeSummarySl).toContain("PISRS")
    expect(krsko?.scopeSummarySl).toContain("30 dni")
    expect(KRSKO_PENDING_VERIFICATION_NOTICE_SL).toContain("30 dni")
    expect(sqlSrc).toContain("uradni_list_ref = NULL")
    expect(sqlSrc).toContain("reviewed_by = 'pending_verification'")

    const unverified = SLOVENIAN_MUNICIPALITIES_212.filter(
      (m) => m.reviewedBy === "unverified_seed"
    )
    expect(unverified).toHaveLength(200)
    expect(sqlSrc).toContain("SET reviewed_by = 'unverified_seed'")
  })

  it("uses honest unverified copy and never claims a municipality has no decree", () => {
    const unverifiedFaq = buildMunicipalityFaqItems(
      {
        obcinaName: "Ajdovščina",
        isMestna: false,
        hasDecree: false,
        uradniListRef: null,
        responseDays: 30,
        reviewedBy: "unverified_seed",
      },
      { etnMedianEurM2: null, etnSampleCount: 0 }
    )
    expect(unverifiedFaq[0]?.answer).toBe(
      UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL
    )
    expect(unverifiedFaq[0]?.answer.toLowerCase()).not.toContain("nima odloka")

    const krskoFaq = buildMunicipalityFaqItems(
      {
        obcinaName: "Krško",
        isMestna: true,
        hasDecree: true,
        uradniListRef: null,
        responseDays: 30,
        reviewedBy: "pending_verification",
      },
      { etnMedianEurM2: null, etnSampleCount: 0 }
    )
    expect(krskoFaq[0]?.answer).toBe(KRSKO_PENDING_VERIFICATION_NOTICE_SL)
    expect(krskoFaq[0]?.answer).not.toContain("55/2020")
  })

  it("wires /obcine/[slug] and /povzetek/[ko]/[st] through resolveMunicipalityPreemptionDecree", () => {
    const obcinePageSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"),
      "utf8"
    )
    const povzetekPageSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx"
      ),
      "utf8"
    )
    expect(obcinePageSrc).toContain("resolveMunicipalityPreemptionDecree")
    expect(obcinePageSrc).not.toContain(
      "Brez zaznanega posebnega odloka v bazi"
    )
    expect(obcinePageSrc).not.toContain("nima odloka")
    expect(povzetekPageSrc).toContain("resolveMunicipalityPreemptionDecree")
  })
})
