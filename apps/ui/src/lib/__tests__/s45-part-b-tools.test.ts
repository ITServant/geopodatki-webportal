import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => null,
}))

import { GET as getOpenApi } from "@/app/api/openapi.json/route"
import { GET as getCriteriaSearch } from "@/app/api/search/criteria/route"
import {
  calculateIzracun,
  computeMaxPermissibleBtpM2,
} from "@/lib/izracun-math"

describe("S45.2 Advanced Tools Overhaul", () => {
  it("computes max permissible BTP from area and FI and separates net sellable area (82%)", () => {
    expect(computeMaxPermissibleBtpM2(648, 0.45)).toBe(292)
    expect(computeMaxPermissibleBtpM2(648, null)).toBeNull()

    const res = calculateIzracun({
      landPriceEur: 120_000,
      areaM2: 648,
      fi: 0.45,
      btpM2: 292,
      netFactorPct: 82,
      buildCostPerM2: 1850,
      utilityContributionEur: 14_000,
      designSupervisionEur: 18_000,
      salePricePerM2: 3200,
      vatRatePct: 9.5,
    })

    expect(res.maxPermissibleBtpM2).toBe(292)
    expect(res.exceedsMaxBtp).toBe(false)
    expect(res.netSellableM2).toBeCloseTo(292 * 0.82, 4)
    expect(res.constructionCostEur).toBe(292 * 1850)
    expect(res.totalCostEur).toBe(120_000 + 292 * 1850 + 14_000 + 18_000)
    expect(res.vatAmountEur).toBeCloseTo(res.netRevenueEur * 0.095, 2)
    expect(res.grossRevenueWithVatEur).toBeCloseTo(
      res.netRevenueEur + res.vatAmountEur,
      2
    )
  })

  it("flags when planned BTP exceeds max permissible BTP by FI", () => {
    const res = calculateIzracun({
      landPriceEur: 100_000,
      areaM2: 500,
      fi: 0.4,
      btpM2: 250,
      netFactorPct: 82,
      buildCostPerM2: 1800,
      utilityContributionEur: 10_000,
      designSupervisionEur: 15_000,
      salePricePerM2: 3000,
      vatRatePct: 22,
    })

    expect(res.maxPermissibleBtpM2).toBe(200)
    expect(res.exceedsMaxBtp).toBe(true)
  })

  it("filters /api/search/criteria by location (municipality/k.o.) and returns NRP + slope", async () => {
    const req = new NextRequest(
      "https://geopodatki.si/api/search/criteria?location=Ljubljana"
    )
    const response = await getCriteriaSearch(req)
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      results: {
        municipality: string
        nrp_code: string | null
        nrp_label: string | null
        avg_slope_pct: number | null
      }[]
    }

    expect(body.results.length).toBeGreaterThanOrEqual(1)
    expect(body.results[0]?.municipality).toBe("Ljubljana")
    expect(body.results[0]?.nrp_code).toBe("SSse")
    expect(body.results[0]?.nrp_label).toBeTruthy()
    expect(typeof body.results[0]?.avg_slope_pct).toBe("number")
  })

  it("exposes OpenAPI 3.1 real public GIS paths and ApiKeyAuth security scheme", async () => {
    const response = await getOpenApi()
    expect(response.status).toBe(200)
    const spec = (await response.json()) as {
      openapi: string
      components?: { securitySchemes?: Record<string, unknown> }
      paths: Record<string, unknown>
    }

    expect(spec.openapi).toBe("3.1.0")
    expect(spec.components?.securitySchemes?.ApiKeyAuth).toBeDefined()
    expect(spec.paths["/api/search/suggest"]).toBeDefined()
    expect(spec.paths["/api/search/criteria"]).toBeDefined()
    expect(spec.paths["/api/parcels/lookup"]).toBeDefined()
    expect(spec.paths["/api/legalizacija/precheck"]).toBeDefined()
    expect(spec.paths["/api/parcels/{eid}"]).toBeUndefined()
    expect(spec.paths["/api/exports"]).toBeUndefined()
    expect(spec.paths["/api/exports/{id}"]).toBeUndefined()
    expect(spec.paths["/api/checkout"]).toBeUndefined()
    expect(spec.paths["/api/crm/leads"]).toBeUndefined()
  })
})
