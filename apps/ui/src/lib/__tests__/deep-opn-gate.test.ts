import { describe, expect, it } from "vitest"

import {
  getAllowedSkusForArtifact,
  SKU_ENTITLEMENTS,
} from "@/lib/analiza-export-gate"

describe("Deep OPN package entitlement gating", () => {
  it("does NOT grant deep_opn for bundle_pdf_dxf (19,90 EUR), but grants it for bundle_deep_opn (39,90 EUR)", () => {
    expect(SKU_ENTITLEMENTS.bundle_pdf_dxf).toContain("analiza_web")
    expect(SKU_ENTITLEMENTS.bundle_pdf_dxf).not.toContain("deep_opn")

    expect(SKU_ENTITLEMENTS.bundle_deep_opn).toContain("analiza_web")
    expect(SKU_ENTITLEMENTS.bundle_deep_opn).toContain("deep_opn")

    const allowedForDeepOpn = getAllowedSkusForArtifact("deep_opn")
    expect(allowedForDeepOpn).not.toContain("bundle_pdf_dxf")
    expect(allowedForDeepOpn).not.toContain("pdf_report")
    expect(allowedForDeepOpn).toContain("bundle_deep_opn")
  })
})
