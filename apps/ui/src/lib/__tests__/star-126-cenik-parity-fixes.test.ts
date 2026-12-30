import fs from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  computePdfInvestorMetrics,
  resolveAllowedPartnerBrandMode,
} from "../pdf-v4/entitlement-helpers"

describe("STAR-126 cenik parity fixes", () => {
  describe("resolveAllowedPartnerBrandMode", () => {
    it("blocks both co_brand and white_label for Pro and lower tiers", () => {
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_monthly", "co_brand")
      ).toBe("standard")
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_annual", "white_label")
      ).toBe("standard")
      expect(resolveAllowedPartnerBrandMode("pdf_report", "white_label")).toBe(
        "standard"
      )
      expect(resolveAllowedPartnerBrandMode(null, "co_brand")).toBe("standard")
    })

    it("clamps Pro+ branding to co_brand only (never white_label)", () => {
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_plus_monthly", "co_brand")
      ).toBe("co_brand")
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_plus_monthly", "white_label")
      ).toBe("co_brand")
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_plus_annual", "white_label")
      ).toBe("co_brand")
      expect(
        resolveAllowedPartnerBrandMode("b2b_pro_plus_monthly", "standard")
      ).toBe("standard")
    })

    it("allows both co_brand and white_label for Studio", () => {
      expect(
        resolveAllowedPartnerBrandMode("b2b_studio_monthly", "co_brand")
      ).toBe("co_brand")
      expect(
        resolveAllowedPartnerBrandMode("b2b_studio_monthly", "white_label")
      ).toBe("white_label")
      expect(
        resolveAllowedPartnerBrandMode("b2b_studio_annual", "white_label")
      ).toBe("white_label")
    })
  })

  describe("computePdfInvestorMetrics", () => {
    const sampleSales = {
      suppressed: false,
      medianEurM2: 3600,
      p25EurM2: 3240,
      p75EurM2: 3960,
      sampleCount: 12,
    }
    const sampleRentals = {
      suppressed: false,
      medianEurM2: 15,
      sampleCount: 8,
    }

    it("populates investorMetrics for unlocked STANOVANJE reports", () => {
      const res = computePdfInvestorMetrics({
        investorUnlocked: true,
        archetype: "STANOVANJE",
        etnSales: sampleSales,
        etnRentals: sampleRentals,
        pricePercentileInKo: 64,
      })

      expect(res).toEqual({
        grossRentalYieldPct: 5,
        paybackYears: 20,
        pricePercentileInKo: 64,
        iqrMedianDispersionPct: 20,
        sampleCount: 12,
      })
    })

    it("returns null when investor SKU is not unlocked or archetype is not STANOVANJE", () => {
      expect(
        computePdfInvestorMetrics({
          investorUnlocked: false,
          archetype: "STANOVANJE",
          etnSales: sampleSales,
          etnRentals: sampleRentals,
        })
      ).toBeNull()

      expect(
        computePdfInvestorMetrics({
          investorUnlocked: true,
          archetype: "HISA",
          etnSales: sampleSales,
          etnRentals: sampleRentals,
        })
      ).toBeNull()
    })

    it("returns neutral null yield/payback when rental comps are missing or suppressed", () => {
      const missingRent = computePdfInvestorMetrics({
        investorUnlocked: true,
        archetype: "STANOVANJE",
        etnSales: sampleSales,
        etnRentals: null,
      })
      expect(missingRent).toEqual({
        grossRentalYieldPct: null,
        paybackYears: null,
        pricePercentileInKo: null,
        iqrMedianDispersionPct: 20,
        sampleCount: 12,
      })

      const suppressedRent = computePdfInvestorMetrics({
        investorUnlocked: true,
        archetype: "STANOVANJE",
        etnSales: sampleSales,
        etnRentals: { suppressed: true, medianEurM2: 15, sampleCount: 3 },
      })
      expect(suppressedRent?.grossRentalYieldPct).toBeNull()
      expect(suppressedRent?.paybackYears).toBeNull()
    })
  })

  it("qualifies EIz on B2C Poročilo card and wires helpers in dokument.pdf route", () => {
    const cenikSrc = fs.readFileSync(
      path.resolve(__dirname, "../../components/cenik/CenikTabbedView.tsx"),
      "utf8"
    )
    expect(cenikSrc).toContain("EIz (v pripravi / ob uvozu)")

    const routeSrc = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts"
      ),
      "utf8"
    )
    expect(routeSrc).toContain("resolveAllowedPartnerBrandMode(")
    expect(routeSrc).toContain("computePdfInvestorMetrics(")
    expect(routeSrc).toContain('"pdf_report_investor"')
  })
})
