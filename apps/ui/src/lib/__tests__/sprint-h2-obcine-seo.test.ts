import fs from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

import { generateMetadata as generateKoMetadata } from "@/app/[locale]/(marcom)/k.o./[slug]/page"
import ObcinaRedirectPage from "@/app/[locale]/(marcom)/obcina/[slug]/page"
import type { GeoQueryClient } from "@/lib/geo-db"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import {
  ETN_INSUFFICIENT_DATA_LABEL,
  RELATED_VODNIK_LINKS,
  buildMunicipalityFaqItems,
  formatEtnDisplay,
  loadMunicipalityCadastreStats,
} from "@/lib/obcine-stats"

const { permanentRedirectMock, notFoundMock } = vi.hoisted(() => ({
  permanentRedirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
  notFoundMock: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))

vi.mock("next/navigation", () => ({
  permanentRedirect: permanentRedirectMock,
  notFound: notFoundMock,
}))

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
}))

vi.mock("@/lib/navigation", () => ({
  Link: () => null,
}))

vi.mock("@/components/elementary/MarcomHeader", () => ({
  MarcomHeader: () => null,
}))

vi.mock("@/components/elementary/MarcomFooter", () => ({
  MarcomFooter: () => null,
}))

const UI_ROOT = path.resolve(import.meta.dirname, "..", "..", "..")

describe("Sprint H2 — /obcine/[slug] ETN scoping & real stats", () => {
  it("filters cadastre.etn_sales strictly by municipality ko_id values", async () => {
    const queries: { text: string; params?: unknown[] }[] = []
    const mockPool: GeoQueryClient = {
      query: async <T>(text: string, params?: unknown[]) => {
        queries.push({ text, params })
        if (text.includes("cadastre.opn_eup_zones")) {
          return { rows: [{ cnt: 42 }] as T[] }
        }
        if (text.includes("GROUP BY ko_id")) {
          return {
            rows: [
              { ko_id: 1736, ko_name: "Center", parcel_count: 120 },
              { ko_id: 1728, ko_name: "Šiška", parcel_count: 95 },
            ] as T[],
          }
        }
        if (text.includes("cadastre.zoning_nrp")) {
          return {
            rows: [
              {
                buildable_weight: 60,
                agro_forest_weight: 30,
                total_weight: 100,
              },
            ] as T[],
          }
        }
        if (text.includes("LIMIT 8")) {
          return {
            rows: [
              {
                eid: "E1",
                ko_id: 1736,
                ko_name: "Center",
                parcel_number: "412/3",
                area_official_m2: 650,
              },
            ] as T[],
          }
        }
        if (text.includes("avg(area_official_m2)")) {
          return {
            rows: [
              { parcel_count: 215, avg_area_m2: 720.4, median_area_m2: 510.2 },
            ] as T[],
          }
        }
        if (text.includes("cadastre.dataset_snapshot")) {
          return { rows: [{ as_of: "2026-12-01" }] as T[] }
        }
        if (
          text.includes("cadastre.etn_sales") &&
          !text.includes("ko_id = ANY")
        ) {
          return { rows: [{ cnt: 650 }] as T[] }
        }
        if (text.includes("cadastre.etn_sales")) {
          return { rows: [{ cnt: 12, med: "245" }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }

    const stats = await loadMunicipalityCadastreStats(mockPool, {
      obcinaSifra: "061",
      obcinaName: "Ljubljana",
    })

    const etnQuery = queries.find(
      (q) =>
        q.text.includes("cadastre.etn_sales") &&
        q.text.includes("statistical_district")
    )
    expect(etnQuery).toBeDefined()
    expect(etnQuery?.text).toContain("ko_id = ANY($2::int[])")
    expect(etnQuery?.params).toEqual([
      ["ljubljana", "občina ljubljana", "mestna občina ljubljana"],
      [1736, 1728],
    ])

    expect(stats.dbAvailable).toBe(true)
    expect(stats.eupCount).toBe(42)
    expect(stats.parcelCount).toBe(215)
    expect(stats.avgAreaM2).toBe(720)
    expect(stats.medianAreaM2).toBe(510)
    expect(stats.nrpShares).toEqual({ buildablePct: 60, agroForestPct: 30 })
    expect(stats.etnNationalPricedCount).toBe(650)
    expect(stats.etnDatasetAsOf).toBe("2026-12-01")
    expect(stats.etnSampleCount).toBe(12)
    expect(stats.etnMedianEurM2).toBe(245)
    expect(formatEtnDisplay(stats)).toEqual({
      primary: "245 €/m²",
      detail:
        "n = 12 primerljivih poslov (zadnjih 24 mesecev · tržni posli · GURS ETN, stanje 2026-12-01)",
    })
  })

  it("never runs an unfiltered ETN query when municipality has no ko_ids", async () => {
    const queries: string[] = []
    const mockPool: GeoQueryClient = {
      query: async <T>(text: string) => {
        queries.push(text)

        return { rows: [] as T[] }
      },
    }

    const stats = await loadMunicipalityCadastreStats(mockPool, {
      obcinaSifra: "999",
      obcinaName: "Testna",
    })

    const scopedQueries = queries.filter(
      (q) => q.includes("cadastre.etn_sales") && q.includes("percentile_cont")
    )
    expect(scopedQueries.length).toBeGreaterThanOrEqual(1)
    for (const q of scopedQueries) {
      expect(q).toContain("statistical_district")
      expect(q).toContain("cardinality($2::int[]) > 0")
    }
    expect(stats.etnSampleCount).toBe(0)
    expect(stats.etnMedianEurM2).toBeNull()
  })

  it("suppresses ETN median when n < 5 and shows required label", async () => {
    const mockPool: GeoQueryClient = {
      query: async <T>(text: string) => {
        if (text.includes("GROUP BY ko_id")) {
          return {
            rows: [{ ko_id: 1001, ko_name: "Test", parcel_count: 10 }] as T[],
          }
        }
        if (
          text.includes("cadastre.etn_sales") &&
          !text.includes("ko_id = ANY")
        ) {
          return { rows: [{ cnt: 600 }] as T[] }
        }
        if (text.includes("cadastre.etn_sales")) {
          return { rows: [{ cnt: 3, med: "999" }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }

    const stats = await loadMunicipalityCadastreStats(mockPool, {
      obcinaSifra: "001",
      obcinaName: "Ajdovščina",
    })

    expect(stats.etnSampleCount).toBe(3)
    expect(stats.etnMedianEurM2).toBeNull()
    expect(formatEtnDisplay(stats).primary).toBe(ETN_INSUFFICIENT_DATA_LABEL)
    expect(formatEtnDisplay(stats).detail).toContain(
      "vsaj 5 primerljivih tržnih poslov"
    )
  })
})

describe("Sprint H2 — /obcina redirect, sitemap, canonical, FAQ & vodnik links", () => {
  it("permanently redirects /obcina/[slug] to /obcine/[slug]", async () => {
    permanentRedirectMock.mockClear()
    await expect(
      ObcinaRedirectPage({ params: Promise.resolve({ slug: "Ljubljana" }) })
    ).rejects.toThrow("NEXT_REDIRECT:/obcine/ljubljana")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/obcine/ljubljana")
  })

  it("returns 404 for unknown /obcina/[slug]", async () => {
    notFoundMock.mockClear()
    await expect(
      ObcinaRedirectPage({
        params: Promise.resolve({ slug: "neobstojeca-obcina-xyz" }),
      })
    ).rejects.toThrow("NEXT_NOT_FOUND")
    expect(notFoundMock).toHaveBeenCalled()
  })

  it("adds alternates.canonical to /k.o./[slug] metadata", async () => {
    const meta = await generateKoMetadata({
      params: Promise.resolve({ locale: "sl", slug: "1736" }),
    })
    expect(meta.alternates?.canonical).toBe("https://geopodatki.si/k.o./1736")
  })

  it("removes /obcina/Ljubljana from sitemap.ts", () => {
    const sitemapSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/sitemap.ts"),
      "utf8"
    )
    expect(sitemapSource).not.toContain("/obcina/Ljubljana")
  })

  it("keeps visible FAQ Q&As derived from the same source as FAQPage JSON-LD and reuses gz1c-notice", () => {
    const pageSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/obcine/[slug]/page.tsx"),
      "utf8"
    )
    expect(pageSource).toContain("faqItems.map((item) => ({")
    expect(pageSource).toContain("faqItems.map((item) => (")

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
        etnMedianEurM2: null,
        etnSampleCount: 2,
        etnNationalPricedCount: 600,
      }
    )
    expect(
      faq.some((item) => item.answer === GZ1C_LEGISLATIVE_STATUS_NOTICE_SL)
    ).toBe(true)
    expect(
      faq.some((item) => item.answer.includes(ETN_INSUFFICIENT_DATA_LABEL))
    ).toBe(true)
  })

  it("links only to verified /vodnik/... slugs", () => {
    const vodnikSource = fs.readFileSync(
      path.join(UI_ROOT, "src/app/[locale]/(marcom)/vodnik/[slug]/page.tsx"),
      "utf8"
    )
    expect(RELATED_VODNIK_LINKS).toHaveLength(3)
    for (const guide of RELATED_VODNIK_LINKS) {
      expect(vodnikSource).toContain(`slug: "${guide.slug}"`)
      expect(guide.href).toBe(`/vodnik/${guide.slug}`)
    }
  })
})
