import { readFileSync } from "node:fs"
import path from "node:path"

import { SKU_ARCHETYPE_MATRIX } from "@itservant/mod-cadastre"
import {
  ANNUAL_BUSINESS_RATE_CARD,
  B2B_QUOTA_TIERS,
  BUSINESS_RATE_CARD,
  ENTITLEMENT_MATRIX,
  FEATURE_ENTITLEMENT_SEED,
  getFeatureLimit,
  isFeatureEnabled,
} from "@itservant/mod-ops"
import { describe, expect, it } from "vitest"

import {
  canCreateApiKeys,
  getTierFeatureLimit,
  isTierFeatureEnabled,
} from "../account-entitlements"
import {
  isSkuFeatureAllowed,
  resolveArtifactFeatureKey,
} from "../analiza-export-gate"
import { loadOfferByToken } from "../pricing-loader"

const REPO_ROOT = path.resolve(__dirname, "../../../../..")

describe("feat/j-alpha-1 entitlements, pricing parity & proforma IBAN", () => {
  it("keeps Studio pricing (199 € / 1.910,40 €) and limits (5 seats, 5.000 API req/mo) in sync across matrices and fallback", async () => {
    const studioMonthlyCard = BUSINESS_RATE_CARD.find(
      (p) => p.sku === "b2b_studio_monthly"
    )
    const studioAnnualCard = ANNUAL_BUSINESS_RATE_CARD.find(
      (p) => p.sku === "b2b_studio_annual"
    )

    expect(studioMonthlyCard?.amountEur).toBe(199)
    expect(studioMonthlyCard?.annualMonthlyEur).toBe(159.2)
    expect(studioAnnualCard?.amountEur).toBe(1910.4)
    expect(studioAnnualCard?.annualMonthlyEur).toBe(159.2)

    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_monthly.amountEur).toBe(199)
    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_monthly.annualMonthlyEur).toBe(159.2)
    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_annual.amountEur).toBe(1910.4)
    expect(SKU_ARCHETYPE_MATRIX.b2b_studio_annual.annualMonthlyEur).toBe(159.2)

    expect(ENTITLEMENT_MATRIX.studio.seats).toBe(5)
    expect(ENTITLEMENT_MATRIX.studio.apiReqPerMonth).toBe(5000)
    expect(ENTITLEMENT_MATRIX.studio.monthlyReports).toBe(70)
    expect(ENTITLEMENT_MATRIX.studio.monthlyDxfIncluded).toBe(500)

    expect(B2B_QUOTA_TIERS.b2b_studio_monthly.seats).toBe(5)
    expect(B2B_QUOTA_TIERS.b2b_studio_monthly.monthlyApiRequests).toBe(5000)

    expect(getFeatureLimit("seats", "studio")).toBe(5)
    expect(getFeatureLimit("api_req_per_month", "studio")).toBe(5000)
    expect(getFeatureLimit("pdf_v4_audited", "studio")).toBe(70)
    expect(getFeatureLimit("dxf_gpkg_export", "studio")).toBe(500)

    // Demo fallback in pricing-loader.ts must match live Studio price (199 €) in non-live mode
    // and be disabled when PAYMENT_MODE=live.
    const prevDbUrl = process.env.DATABASE_URL_APP
    const prevPaymentMode = process.env.PAYMENT_MODE
    try {
      delete process.env.DATABASE_URL_APP
      process.env.PAYMENT_MODE = "test"
      const demoOffer = await loadOfferByToken("demo-studio")
      expect(demoOffer?.lines[0]?.sku).toBe("b2b_studio_monthly")
      expect(demoOffer?.lines[0]?.unitAmountEur).toBe(199)

      process.env.PAYMENT_MODE = "live"
      const liveDemoOffer = await loadOfferByToken("demo-studio")
      expect(liveDemoOffer).toBeNull()
    } finally {
      if (prevDbUrl !== undefined) {
        process.env.DATABASE_URL_APP = prevDbUrl
      }
      if (prevPaymentMode !== undefined) {
        process.env.PAYMENT_MODE = prevPaymentMode
      } else {
        delete process.env.PAYMENT_MODE
      }
    }
  })

  it("matches 0021_feature_entitlement.sql seed for Studio and institutional tier with zero prices", () => {
    const sqlPath = path.resolve(
      REPO_ROOT,
      "packages/mod-ops/drizzle/0021_feature_entitlement.sql"
    )
    const sql = readFileSync(sqlPath, "utf8")

    expect(sql).toMatch(/'seats',\s*'studio',\s*true,\s*5\b/)
    expect(sql).toMatch(/'api_req_per_month',\s*'studio',\s*true,\s*20000\b/)
    const m24Path = path.resolve(
      REPO_ROOT,
      "packages/mod-ops/drizzle/0024_api_quotas_and_usage.sql"
    )
    const m24 = readFileSync(m24Path, "utf8")
    expect(m24).toMatch(/'api_req_per_month',\s*'pro',\s*true,\s*500\b/)
    expect(m24).toMatch(/'api_req_per_month',\s*'pro_plus',\s*true,\s*2000\b/)
    expect(m24).toMatch(/'api_req_per_month',\s*'studio',\s*true,\s*5000\b/)
    expect(sql).toMatch(/'pdf_v4_audited',\s*'studio',\s*true,\s*70\b/)
    expect(sql).toMatch(/'dxf_gpkg_export',\s*'studio',\s*true,\s*500\b/)
    expect(sql).toMatch(/'j3a_blockers_preview',\s*'studio',\s*true/)
    expect(sql).toMatch(/'j2_ev_emv_register',\s*'studio',\s*true/)
    expect(sql).toMatch(/'billing_channels',\s*'institutional',\s*true/)
    expect(sql).toContain("ujp_eracun")
    expect(sql).toContain("narocilnica")
    expect(sql).toContain(
      "CREATE TABLE IF NOT EXISTS ops.org_institutional_license"
    )

    // Zero price values in ops.feature_entitlement seed
    const insertStart = sql.indexOf("INSERT INTO ops.feature_entitlement")
    const insertEnd = sql.indexOf("ON CONFLICT (feature_key, tier)")
    const seedBlock = sql.slice(insertStart, insertEnd)
    expect(seedBlock).not.toMatch(/\b199\b|\b189\b|\b1910\.4\b|\bamount_eur\b/)

    // Every seed entry in TS has a corresponding row in SQL
    for (const entry of FEATURE_ENTITLEMENT_SEED) {
      expect(sql).toContain(`'${entry.featureKey}'`)
    }
  })

  it("gates features consistently via server-side helpers", () => {
    expect(isFeatureEnabled("j3a_blockers_preview", "free")).toBe(true)
    expect(isFeatureEnabled("j2_ev_emv_register", "free")).toBe(false)
    expect(isFeatureEnabled("j2_ev_emv_register", "pro")).toBe(true)
    expect(isTierFeatureEnabled("deep_opn_articles", "pro")).toBe(false)
    expect(isTierFeatureEnabled("deep_opn_articles", "studio")).toBe(true)
    expect(getTierFeatureLimit("seats", "studio")).toBe(5)
    expect(getTierFeatureLimit("api_req_per_month", "studio")).toBe(5000)
    expect(canCreateApiKeys("institutional")).toBe(true)
    expect(canCreateApiKeys("free")).toBe(false)
    expect(resolveArtifactFeatureKey("dxf")).toBe("dxf_gpkg_export")
    expect(resolveArtifactFeatureKey("deep_opn")).toBe("deep_opn_articles")
    expect(resolveArtifactFeatureKey("pdf_report")).toBe("pdf_v4_audited")
    expect(
      isSkuFeatureAllowed("b2b_studio_monthly", "branding_white_label")
    ).toBe(true)
    expect(isSkuFeatureAllowed("b2b_pro_monthly", "branding_white_label")).toBe(
      false
    )
  })

  it("ensures proforma/route.ts never references closed NLB IBAN/BIC and uses SEPA_RECIPIENT_* env vars", () => {
    const routePath = path.resolve(
      REPO_ROOT,
      "apps/ui/src/app/api/account/orders/[orderId]/proforma/route.ts"
    )
    const src = readFileSync(routePath, "utf8")

    expect(src).not.toContain("SI56020100253114441")
    expect(src).not.toContain("LJBASI2X")
    expect(src).not.toMatch(/process\.env\.SEPA_IBAN\b/)
    expect(src).not.toMatch(/process\.env\.SEPA_BIC\b/)
    expect(src).toContain("process.env.SEPA_RECIPIENT_IBAN")
    expect(src).toContain("process.env.SEPA_RECIPIENT_BIC")
    expect(src).toContain("ECO_VIVO_SEPA_IBAN")
    expect(src).toContain("ECO_VIVO_SEPA_BIC")
  })
})
