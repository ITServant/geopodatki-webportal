import { describe, expect, it } from "vitest"

import { CREDIT_PACK_RATE_CARD } from "../pricing/catalog.js"
import {
  classifyPlanChange,
  classifyPlanChangeDetails,
  extractStripeSubscriptionPeriod,
  getAllPlanChangeSpecs,
  getPlanChangeSpec,
  isPlanChangeSku,
  resolvePlanChangeSkuFromAmount,
} from "../pricing/subscription-change.js"

describe("subscription-change pricing helpers (STAR-132)", () => {
  it("recognizes all 6 allowed B2B subscription SKUs", () => {
    const specs = getAllPlanChangeSpecs()
    expect(specs).toHaveLength(6)
    for (const spec of specs) {
      expect(isPlanChangeSku(spec.sku)).toBe(true)
      expect(getPlanChangeSpec(spec.sku)?.amountCents).toBeGreaterThan(0)
    }
    expect(isPlanChangeSku("b2b_pro_prepaid_6m")).toBe(false)
    expect(isPlanChangeSku("bundle_pdf_dxf")).toBe(false)
  })

  it("classifies cross-interval switches by BOTH tier rank and cycle amount", () => {
    expect(classifyPlanChange("b2b_pro_monthly", "b2b_pro_plus_monthly")).toBe(
      "upgrade"
    )
    expect(classifyPlanChange("b2b_pro_plus_monthly", "b2b_pro_monthly")).toBe(
      "downgrade"
    )
    expect(classifyPlanChange("b2b_pro_monthly", "b2b_pro_annual")).toBe(
      "upgrade"
    )
    expect(classifyPlanChange("b2b_pro_annual", "b2b_pro_monthly")).toBe(
      "downgrade"
    )
    // Cross-interval tier downgrade MUST be scheduled (never strip mid-cycle)
    expect(
      classifyPlanChangeDetails("b2b_studio_monthly", "b2b_pro_annual")
    ).toEqual({
      direction: "downgrade",
      changeReason: "tier_downgrade",
    })
    expect(
      classifyPlanChangeDetails("b2b_studio_monthly", "b2b_pro_plus_annual")
    ).toEqual({
      direction: "downgrade",
      changeReason: "tier_downgrade",
    })
    // Cross-interval tier upgrade with lower invoice MUST be scheduled with cycle-switch reason
    expect(
      classifyPlanChangeDetails("b2b_pro_annual", "b2b_studio_monthly")
    ).toEqual({
      direction: "downgrade",
      changeReason: "tier_upgrade_cycle_switch",
    })
    expect(
      classifyPlanChangeDetails("b2b_pro_plus_annual", "b2b_studio_monthly")
    ).toEqual({
      direction: "downgrade",
      changeReason: "tier_upgrade_cycle_switch",
    })
    expect(classifyPlanChange("b2b_pro_plus_annual", "b2b_studio_annual")).toBe(
      "upgrade"
    )
    expect(classifyPlanChange("b2b_studio_monthly", "b2b_studio_monthly")).toBe(
      "same"
    )
  })

  it("extracts period timestamps from root or basil items.data[0]", () => {
    expect(
      extractStripeSubscriptionPeriod({
        current_period_start: 100,
        current_period_end: 200,
      })
    ).toEqual({ periodStartSec: 100, periodEndSec: 200 })
    expect(
      extractStripeSubscriptionPeriod({
        items: {
          data: [{ current_period_start: 300, current_period_end: 400 }],
        },
      })
    ).toEqual({ periodStartSec: 300, periodEndSec: 400 })
  })

  it("resolves SKU from Stripe unit_amount + recurring interval", () => {
    expect(resolvePlanChangeSkuFromAmount(9900, "month")).toBe(
      "b2b_pro_plus_monthly"
    )
    expect(resolvePlanChangeSkuFromAmount(95040, "year")).toBe(
      "b2b_pro_plus_annual"
    )
    expect(resolvePlanChangeSkuFromAmount(1234, "month")).toBeNull()
  })

  it("documents 1/2/+1 credit rules transparently on Projektna zaloga packs", () => {
    for (const pack of CREDIT_PACK_RATE_CARD) {
      const joined = pack.featuresSl.join(" ")
      expect(joined).toContain("1 kredit = Celoten paket (PDF, DXF, GPKG)")
      expect(joined).toContain("2 kredita = Celoten paket z globinskim OPN")
      expect(joined).toContain("+1 kredit")
    }
  })
})
