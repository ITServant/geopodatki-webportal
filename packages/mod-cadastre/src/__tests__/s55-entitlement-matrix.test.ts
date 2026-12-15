import { describe, expect, it } from "vitest"

import {
  ALL_ARCHETYPES,
  ALL_ENTITLEMENT_ARTIFACTS,
  ForbiddenArchetype,
  SKU_ARCHETYPE_MATRIX,
  assertSkuAllowedForArchetype,
  assertSkuArtifactArchetypeAllowed,
  getAllowedSkusForArtifactAndArchetype,
  isArtifactAllowedForArchetype,
  type CanonicalSku,
} from "../index.js"

describe("S55 Single-Source Package Config & SKU × Archetype × Artifact Matrix", () => {
  it("enforces canonical pricing & B2B credit quotas (Pro 49/7, Pro+ 99/25, Studio 189/70, -20% annual)", () => {
    expect(SKU_ARCHETYPE_MATRIX.summary_free.amountEur).toBe(0)
    expect(SKU_ARCHETYPE_MATRIX.dxf_only.amountEur).toBe(9.9)
    expect(SKU_ARCHETYPE_MATRIX.pdf_report.amountEur).toBe(14.9)
    expect(SKU_ARCHETYPE_MATRIX.bundle_pdf_dxf.amountEur).toBe(19.9)
    expect(SKU_ARCHETYPE_MATRIX.pdf_report_investor.amountEur).toBe(19.9)
    expect(SKU_ARCHETYPE_MATRIX.pdf_report_investor.priceLookupSku).toBe(
      "bundle_pdf_dxf"
    )
    expect(SKU_ARCHETYPE_MATRIX.bundle_deep_opn.amountEur).toBe(39.9)

    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_monthly.amountEur).toBe(49)
    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_monthly.monthlyCredits).toBe(7)
    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_annual.amountEur).toBe(470.4)

    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_plus_monthly.amountEur).toBe(99)
    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_plus_monthly.monthlyCredits).toBe(25)
    expect(SKU_ARCHETYPE_MATRIX.b2b_pro_plus_annual.amountEur).toBe(950.4)

    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_monthly.amountEur).toBe(189)
    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_monthly.monthlyCredits).toBe(70)
    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_annual.amountEur).toBe(1814.4)
  })

  it("validates all sku × archetype × artifact combinations (630 cases) and throws ForbiddenArchetype (403) on forbidden ones", () => {
    const skus = Object.keys(SKU_ARCHETYPE_MATRIX) as CanonicalSku[]
    let checkedCombinations = 0

    for (const sku of skus) {
      const entry = SKU_ARCHETYPE_MATRIX[sku]
      for (const archetype of ALL_ARCHETYPES) {
        const skuAllowed = entry.allowedArchetypes.includes(archetype)
        if (skuAllowed) {
          expect(() =>
            assertSkuAllowedForArchetype(sku, archetype)
          ).not.toThrow()
        } else {
          expect(() =>
            assertSkuAllowedForArchetype(sku, archetype)
          ).toThrowError(ForbiddenArchetype)
          try {
            assertSkuAllowedForArchetype(sku, archetype)
          } catch (err) {
            expect(err).toBeInstanceOf(ForbiddenArchetype)
            expect((err as ForbiddenArchetype).status).toBe(403)
            expect((err as ForbiddenArchetype).code).toBe("ForbiddenArchetype")
          }
        }

        for (const artifact of ALL_ENTITLEMENT_ARTIFACTS) {
          checkedCombinations++
          const expectedAllowed =
            skuAllowed &&
            entry.allowedArtifacts.includes(artifact) &&
            isArtifactAllowedForArchetype(artifact, archetype)

          if (expectedAllowed) {
            expect(() =>
              assertSkuArtifactArchetypeAllowed(sku, artifact, archetype)
            ).not.toThrow()
          } else {
            expect(() =>
              assertSkuArtifactArchetypeAllowed(sku, artifact, archetype)
            ).toThrowError(ForbiddenArchetype)
          }
        }
      }
    }

    expect(checkedCombinations).toBeGreaterThanOrEqual(75)
    expect(checkedCombinations).toBe(
      skus.length * ALL_ARCHETYPES.length * ALL_ENTITLEMENT_ARTIFACTS.length
    )
  })

  it("forbids STANOVANJE from CAD/deep_opn and non-STANOVANJE from pdf_report_investor", () => {
    expect(getAllowedSkusForArtifactAndArchetype("dxf", "STANOVANJE")).toEqual(
      []
    )
    expect(getAllowedSkusForArtifactAndArchetype("gpkg", "STANOVANJE")).toEqual(
      []
    )
    expect(
      getAllowedSkusForArtifactAndArchetype("deep_opn", "STANOVANJE")
    ).toEqual([])
    expect(
      getAllowedSkusForArtifactAndArchetype("pdf_report_investor", "STANOVANJE")
    ).toContain("pdf_report_investor")
    expect(
      getAllowedSkusForArtifactAndArchetype("pdf_report_investor", "PARCELA")
    ).toEqual([])
  })
})
