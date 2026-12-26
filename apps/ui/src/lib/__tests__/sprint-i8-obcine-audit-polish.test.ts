import fs from "node:fs"
import path from "node:path"

import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
} from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

import {
  buildMunicipalityFaqItems,
  formatEtnDisplay,
  formatIntSI,
} from "@/lib/obcine-stats"

const UI_ROOT = path.resolve(import.meta.dirname, "..", "..", "..")

describe("Sprint I8 — /obcine legal citations, deadlines & formatting", () => {
  it("updates Ljubljana pre-emption citation to 75/23 and defaults all 212 municipalities to 30 dni (ZUreP-3C)", () => {
    const lj = findMunicipalityBySlugOrName("ljubljana")
    expect(lj).not.toBeNull()
    expect(lj?.uradniListRef).toBe("Uradni list RS, št. 75/23")
    expect(lj?.responseDays).toBe(30)

    const stale15 = SLOVENIAN_MUNICIPALITIES_212.filter(
      (m) => m.responseDays !== 30
    )
    expect(stale15).toEqual([])
  })

  it("uses correct Slovenian grammar ('zavezujoče potrdilo') and 30 dni in municipality FAQ", () => {
    const faq = buildMunicipalityFaqItems(
      {
        obcinaName: "Ljubljana",
        isMestna: true,
        hasDecree: true,
        uradniListRef: "Uradni list RS, št. 75/23",
        responseDays: 30,
      },
      {
        dbAvailable: true,
        etnMedianEurM2: 3820,
        etnSampleCount: 1234,
        etnNationalPricedCount: 1234,
      }
    )
    const preemptionFaq = faq[0]?.answer ?? ""
    expect(preemptionFaq).toContain("Za pravno zavezujoče potrdilo")
    expect(preemptionFaq).not.toContain("zavezujočo potrdilo")
    expect(preemptionFaq).toContain("30 dni")

    const etnFaq = faq[1]?.answer ?? ""
    expect(etnFaq).toContain("3.820 €/m²")
    expect(etnFaq).toContain("n = 1.234")
  })

  it("formats counts and ETN prices with sl-SI thousands separators", () => {
    expect(formatIntSI(8012)).toBe("8.012")
    const etn = formatEtnDisplay({
      dbAvailable: true,
      etnMedianEurM2: 3820,
      etnSampleCount: 1234,
      etnNationalPricedCount: 1234,
    })
    expect(etn.primary).toBe("3.820 €/m²")
    expect(etn.detail).toContain("n = 1.234 primerljivih poslov")
  })

  it("diversifies sample parcels across distinct k.o. and labels indexed scope honestly", () => {
    const statsSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/lib/obcine-stats.ts"),
      "utf8"
    )
    expect(statsSrc).toContain("ROW_NUMBER() OVER (PARTITION BY ko_id")

    const detailSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"),
      "utf8"
    )
    expect(detailSrc).toContain("formatIntSI(stats.eupCount)")
    expect(detailSrc).toContain("Primeri parcel za hiter vpogled")
    expect(detailSrc).not.toContain("trenutno indeksirano v bazi")
  })
})

describe("Sprint I8 — full-width alignment, internal links & restrained --gp-* polish", () => {
  it("aligns /obcine and /obcine/[slug] to max-w-[1440px]", () => {
    const indexSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/page.tsx"),
      "utf8"
    )
    const detailSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"),
      "utf8"
    )
    expect(indexSrc).toContain("max-w-[1440px]")
    expect(detailSrc).toContain("max-w-[1440px]")
  })

  it("links /obcine from MarcomFooter (not MarcomHeader) and from povzetek + legalizacija", () => {
    const footerSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/components/elementary/MarcomFooter.tsx"),
      "utf8"
    )
    const headerSrc = fs.readFileSync(
      path.join(UI_ROOT, "src/components/elementary/MarcomHeader.tsx"),
      "utf8"
    )
    const povzetekSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/povzetek/[ko]/[st]/page.tsx"
      ),
      "utf8"
    )
    const wizardSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/LegalizacijaWizard.tsx"
      ),
      "utf8"
    )

    expect(footerSrc).toContain('href: "/obcine"')
    expect(footerSrc).toContain('label: "Občine (212)"')
    expect(headerSrc).not.toContain("/obcine")
    expect(povzetekSrc).toContain("/obcine/${resolvedMuni.slug}")
    expect(wizardSrc).toContain("/obcine/${resolvedMuni.slug}")
  })

  it("polishes Gz1cAlertForm, LegalizacijaWizard, InteractiveParcelXray, and guide copy", () => {
    const alertSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/legalizacija/_components/Gz1cAlertForm.tsx"
      ),
      "utf8"
    )
    expect(alertSrc).toContain("bg-[var(--gp-surface-muted)]")
    expect(alertSrc).toContain("border-l-2")
    expect(alertSrc).toContain('placeholder="ime.priimek@primer.si"')

    const xraySrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "src/app/[locale]/(marcom)/kako-deluje/_components/InteractiveParcelXray.tsx"
      ),
      "utf8"
    )
    expect(xraySrc).toContain("lg:sticky lg:top-24")
    expect(xraySrc).toContain("bg-[var(--gp-surface-muted)]")
    expect(xraySrc).toContain("border-l-2")
    expect(xraySrc).toContain("border-l-[var(--gp-accent)]")

    const guideSrc = fs.readFileSync(
      path.join(
        UI_ROOT,
        "content/vodnik/gradnja-prenova-in-predkupna-pravica-zvkd-evrd.mdx"
      ),
      "utf8"
    )
    expect(guideSrc).toContain("Enoten vir za Karto 4")
    expect(guideSrc).toContain("30 dni")
    expect(guideSrc).toContain("ZUreP-3C")
  })
})
