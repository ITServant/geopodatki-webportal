import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  resolveParcelEntitlement,
  type DrizzleSessionClient,
} from "../analiza-export-gate"
import {
  parseOrderAccessToken,
  signOrderAccessToken,
  verifyOrderAccessToken,
} from "../order-access-token"

const REPO_ROOT = path.resolve(__dirname, "../../../../..")

describe("Sprint F1 — P0 Closeout regressions", () => {
  it("parseOrderAccessToken extracts orderId and parcelEid without needing ?order=", () => {
    const orderId = "11111111-1111-4111-8111-111111111111"
    const parcelEid = "100100001234567890"
    const token = signOrderAccessToken(orderId, parcelEid)

    expect(parseOrderAccessToken(token)).toEqual({ orderId, parcelEid })
    expect(verifyOrderAccessToken(token, orderId, parcelEid)).toBe(true)
    expect(parseOrderAccessToken(`${token}x`)).toBeNull()
    expect(parseOrderAccessToken(null)).toBeNull()
  })

  it("resolveParcelEntitlement supports personal B2B quota path when company_id IS NULL", async () => {
    const queries: string[] = []
    const client: DrizzleSessionClient = {
      query: async (sql: string) => {
        queries.push(sql)
        if (sql.includes("pv.sku = ANY($2)") && sql.includes("366 days")) {
          return {
            rows: [
              {
                order_id: "ord-personal-b2b",
                company_id: null,
                sku: "b2b_pro_monthly",
              },
            ],
          }
        }
        if (sql.includes("FROM ops.company_member")) {
          return { rows: [] }
        }
        if (sql.includes("FROM ops.parcel_unlock") && sql.includes("COUNT")) {
          return { rows: [{ used: 2 }] }
        }
        if (sql.includes("FROM ops.parcel_unlock")) {
          return { rows: [] }
        }
        if (
          sql.includes("pv.sku = ANY($2)") &&
          sql.includes("deep_opn_covered_eids")
        ) {
          return { rows: [] }
        }

        return { rows: [] }
      },
    }

    const res = await resolveParcelEntitlement({
      client,
      sessionUserId: "user-personal-1",
      candidateEids: ["eid-1"],
      allowedSkus: ["pdf_report", "b2b_pro_monthly"],
      parcelEid: "eid-1",
      consumeQuota: true,
    })

    expect(res.unlocked).toBe(true)
    expect(
      queries.some((q) => q.includes("INSERT INTO ops.parcel_unlock"))
    ).toBe(true)
    expect(queries.some((q) => q.includes("deep_opn_covered_eids"))).toBe(true)
  })

  it("resolveParcelEntitlement idempotently upserts owner ops.company_member when company_id IS NOT NULL", async () => {
    const queries: string[] = []
    const client: DrizzleSessionClient = {
      query: async (sql: string) => {
        queries.push(sql)
        if (sql.includes("366 days")) {
          return {
            rows: [
              {
                order_id: "ord-company-b2b",
                company_id: "comp-123",
                sku: "b2b_pro_monthly",
              },
            ],
          }
        }
        if (sql.includes("FROM ops.company_member")) {
          return { rows: [] }
        }
        if (sql.includes("FROM ops.parcel_unlock")) {
          return { rows: [] }
        }
        if (sql.includes("deep_opn_covered_eids")) {
          return { rows: [] }
        }
        if (sql.includes("FROM ops.b2b_usage_monthly")) {
          return { rows: [{ reports_used: 0 }] }
        }

        return { rows: [] }
      },
    }

    const res = await resolveParcelEntitlement({
      client,
      sessionUserId: "user-owner-1",
      sessionEmail: "owner@example.com",
      sessionEmailVerified: true,
      candidateEids: ["eid-2"],
      allowedSkus: ["pdf_report", "b2b_pro_monthly"],
      parcelEid: "eid-2",
      consumeQuota: false,
    })

    expect(res.unlocked).toBe(true)
    expect(
      queries.some((q) => q.includes("INSERT INTO ops.company_member"))
    ).toBe(true)
  })

  it("artifact routes redirect HTML browsers with 303 + access_error instead of raw JSON", () => {
    for (const relPath of [
      "apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/dokument.pdf/route.ts",
      "apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/skica.dxf/route.ts",
      "apps/ui/src/app/[locale]/(marcom)/analiza/[ko]/[st]/skica.gpkg/route.ts",
    ]) {
      const src = readFileSync(path.resolve(REPO_ROOT, relPath), "utf8")
      expect(src).toContain('includes("text/html")')
      expect(src).toContain("NextResponse.redirect(dest, 303)")
      expect(src).toContain("access_error")
      expect(src).toContain("alternateParcelEids: targetEids")
    }
  })

  it("prijava/potrditev uses --gp-* tokens, single error block, and redirects signed-in users", () => {
    const src = readFileSync(
      path.resolve(
        REPO_ROOT,
        "apps/ui/src/app/[locale]/(marcom)/prijava/potrditev/page.tsx"
      ),
      "utf8"
    )
    expect(src).not.toContain("text-stone-")
    expect(src).not.toContain("text-red-")
    expect(src).not.toContain("bg-amber-")
    expect(src).toContain("var(--gp-ink)")
    expect(src).toContain("var(--gp-ink-muted)")
    expect(src).toContain("var(--gp-status-danger)")
    expect(src).toContain("getSessionSSR")
    expect(src).toContain("redirect(safeCallback)")
    expect(
      src.match(/Prijavna povezava ni veljavna ali je potekla/g)?.length
    ).toBe(1)
  })

  it("api-keys route logs structured errors and checks personal order_ext before company_member", () => {
    const src = readFileSync(
      path.resolve(REPO_ROOT, "apps/ui/src/app/api/account/api-keys/route.ts"),
      "utf8"
    )
    expect(src).toContain("logApiKeyError")
    expect(src).toContain("personalSubRes")
    expect(src).toContain("companySubRes")
    expect(src.indexOf("personalSubRes")).toBeLessThan(
      src.indexOf("companySubRes")
    )
  })

  it("migrations 0018 and 0019 exist and are idempotent", () => {
    const m18 = readFileSync(
      path.resolve(
        REPO_ROOT,
        "packages/mod-ops/drizzle/0018_grant_ops_pricing_to_runtime_role.sql"
      ),
      "utf8"
    )
    expect(m18).toContain(
      "GRANT USAGE ON SCHEMA ops, pricing TO geopodatki_app;"
    )
    expect(m18).toContain(
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ops"
    )
    expect(m18).toContain(
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pricing"
    )

    const m19 = readFileSync(
      path.resolve(
        REPO_ROOT,
        "packages/mod-ops/drizzle/0019_unique_active_subscription.sql"
      ),
      "utf8"
    )
    expect(m19).toContain("uq_ops_subscription_active_user")
    expect(m19).toContain("uq_ops_subscription_active_company")
    expect(m19).toContain("status IN ('active', 'trialing', 'past_due')")
  })

  it("worker appends ?order= to analizaMagicUrl", () => {
    const workerSrc = readFileSync(
      path.resolve(REPO_ROOT, "apps/worker/src/index.ts"),
      "utf8"
    )
    expect(workerSrc).toContain("?order=${encodeURIComponent(orderId)}")
  })
})
