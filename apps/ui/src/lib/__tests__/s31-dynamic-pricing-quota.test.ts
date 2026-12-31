import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockAppQuery = vi.fn()
const mockGeoQuery = vi.fn()

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => ({
    query: (...args: unknown[]) => mockGeoQuery(...args),
  }),
}))

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: (...args: unknown[]) => mockAppQuery(...args),
      connect: async () => ({
        query: (...args: unknown[]) => mockAppQuery(...args),
        release: () => {},
      }),
    },
  }),
}))

import { POST as checkoutPost } from "@/app/api/checkout/route"
import {
  recordB2bParcelUnlock,
  type DrizzleSessionClient,
} from "@/lib/analiza-export-gate"

describe("Sprint S31 dynamic pricing & atomic B2B quotas", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
    delete process.env.STRIPE_SECRET_KEY
  })

  it("rejects topup_studio_single with 403 for unauthenticated users and non-Studio subscribers", async () => {
    mockGetSessionSSR.mockResolvedValue(null)
    const anonRes = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.1",
        },
        body: JSON.stringify({
          sku: "topup_studio_single",
          paymentMethod: "bank_transfer",
          parcelEid: "100100000277540800",
        }),
      })
    )
    expect(anonRes.status).toBe(403)

    mockGetSessionSSR.mockResolvedValue({ user: { id: "user-pro-only" } })
    mockAppQuery.mockResolvedValueOnce({ rows: [] })

    const nonSubRes = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.2",
        },
        body: JSON.stringify({
          sku: "topup_studio_single",
          paymentMethod: "bank_transfer",
          parcelEid: "100100000277540800",
        }),
      })
    )
    expect(nonSubRes.status).toBe(403)
  })

  it("enforces Deep OPN 39,90 EUR eligibility server-side and returns 400 outside covered mestne občine", async () => {
    mockGetSessionSSR.mockResolvedValue(null)
    mockGeoQuery.mockResolvedValueOnce({
      rows: [
        {
          parcel_eid: "100100000999999999",
          status: "ineligible",
          reason_codes: ["NON_CITY_MUNI"],
          primary_eup_code: null,
          eup_codes: [],
          coverage_share: 0,
          verbatim_articles: 0,
        },
      ],
    })

    const invalidUrbanRes = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.3",
        },
        body: JSON.stringify({
          sku: "bundle_deep_opn",
          paymentMethod: "bank_transfer",
          parcelEid: "100100000999999999",
          zvpot1WaiverAccepted: true,
        }),
      })
    )
    expect(invalidUrbanRes.status).toBe(400)

    mockGeoQuery.mockResolvedValueOnce({
      rows: [
        {
          parcel_eid: "100100000277540800",
          status: "eligible",
          reason_codes: [],
          primary_eup_code: "TR-133",
          eup_codes: ["TR-133"],
          coverage_share: 1,
          verbatim_articles: 3,
        },
      ],
    })

    mockAppQuery
      .mockResolvedValueOnce({
        rows: [{ id: "pv-deep-3990", amount_eur: 39.9, tax_regime: "non_vat" }],
      })
      .mockResolvedValue({ rows: [] })

    const validUrbanRes = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.4",
        },
        body: JSON.stringify({
          sku: "bundle_deep_opn",
          paymentMethod: "bank_transfer",
          parcelEid: "100100000277540800",
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
        }),
      })
    )
    expect(validUrbanRes.status).toBe(200)
    const json = (await validUrbanRes.json()) as { amountEur: number }
    expect(json.amountEur).toBe(39.9)
  })

  it("deducts monthly B2B quota strictly once per parcel per month via recordB2bParcelUnlock", async () => {
    const unlockedLog = new Set<string>()
    let reportsUsed = 0

    const fakeClient: DrizzleSessionClient = {
      query: vi.fn(async (text: string, params?: unknown[]) => {
        if (text.includes("INSERT INTO ops.b2b_usage_parcel_log")) {
          const key = `${String(params?.[0])}:${String(params?.[1])}:${String(params?.[2])}`
          if (unlockedLog.has(key)) {
            return { rows: [] }
          }
          unlockedLog.add(key)

          return { rows: [{ parcel_eid: params?.[2] }] }
        }
        if (text.includes("INSERT INTO ops.b2b_usage_monthly")) {
          const limit = Number(params?.[2] ?? 0)
          if (reportsUsed + 1 > limit) {
            return { rows: [] }
          }
          reportsUsed += 1

          return { rows: [{ reports_used: reportsUsed }] }
        }
        if (text.includes("SELECT reports_used FROM ops.b2b_usage_monthly")) {
          return { rows: [{ reports_used: reportsUsed }] }
        }

        return { rows: [] }
      }),
    }

    const first = await recordB2bParcelUnlock(fakeClient, {
      companyId: "comp-1",
      userId: "user-1",
      parcelEid: "100100000277540800",
      monthlyLimit: 10,
      periodYm: "2026-12",
    })
    expect(first.allowed).toBe(true)
    expect(first.alreadyUnlocked).toBe(false)
    expect(first.used).toBe(1)

    const second = await recordB2bParcelUnlock(fakeClient, {
      companyId: "comp-1",
      userId: "user-1",
      parcelEid: "100100000277540800",
      monthlyLimit: 10,
      periodYm: "2026-12",
    })
    expect(second.allowed).toBe(true)
    expect(second.alreadyUnlocked).toBe(true)
    expect(second.used).toBe(1)
    expect(reportsUsed).toBe(1)
  })
})
