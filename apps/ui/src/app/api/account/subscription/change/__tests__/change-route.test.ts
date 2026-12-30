import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()
const mockGetSessionSSR = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: () => ({ $client: { query: mockQuery } }),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

import { POST as cancelPost } from "../../cancel/route"
import { POST as changePost } from "../route"

describe("POST /api/account/subscription/change (STAR-132)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost/test"
    process.env.APP_PUBLIC_URL = "https://geopodatki.si"
    delete process.env.STRIPE_SECRET_KEY
    mockGetSessionSSR.mockResolvedValue({ user: { id: "user-1" } })
  })

  it("rejects cross-origin requests with 403", async () => {
    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_plus_monthly" }),
      }
    )
    const res = await changePost(req)
    expect(res.status).toBe(403)
  })

  it("rejects non-owner company members with 403", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ company_id: "comp-1", role: "member" }],
    })
    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_plus_monthly" }),
      }
    )
    const res = await changePost(req)
    expect(res.status).toBe(403)
  })

  it("rejects invalid targetSku with 400", async () => {
    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "invalid_sku" }),
      }
    )
    const res = await changePost(req)
    expect(res.status).toBe(400)
  })

  it("schedules period-end downgrade on ops.subscription without proration", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ company_id: "comp-1", role: "owner" }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "ord-1",
            stripe_subscription_id: "sub_123",
            current_period_end: "2027-01-30T00:00:00.000Z",
            order_sku: "b2b_pro_plus_monthly",
            sub_sku: "b2b_pro_plus_monthly",
            sub_period_end: "2027-01-30T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_monthly" }),
      }
    )
    const res = await changePost(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.changeType).toBe("downgrade")
    expect(data.immediate).toBe(false)
    expect(data.pendingSku).toBe("b2b_pro_monthly")
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("SET pending_sku = $2"),
      ["sub_123", "b2b_pro_monthly", "2027-01-30T00:00:00.000Z"]
    )
  })

  it("creates a Stripe Subscription Schedule with end_behavior=release on downgrade", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          {
            schedule: null,
            current_period_start: 1_767_139_200,
            current_period_end: 1_769_817_600,
            items: {
              data: [
                {
                  id: "si_1",
                  price: { id: "price_pro_plus", product: "prod_geo" },
                },
              ],
            },
          },
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        Response.json({ id: "sub_sched_1" }, { status: 200 })
      )
      .mockResolvedValueOnce(
        Response.json({ id: "sub_sched_1" }, { status: 200 })
      )
      .mockResolvedValueOnce(Response.json({ id: "sub_123" }, { status: 200 }))

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ company_id: "comp-1", role: "owner" }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "ord-1",
            stripe_subscription_id: "sub_123",
            current_period_end: "2027-01-30T00:00:00.000Z",
            order_sku: "b2b_pro_plus_monthly",
            sub_sku: "b2b_pro_plus_monthly",
            sub_period_end: "2027-01-30T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_monthly" }),
      }
    )
    const res = await changePost(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.scheduleId).toBe("sub_sched_1")
    const schedCall = fetchSpy.mock.calls.find((c) =>
      String(c[0]).includes("/v1/subscription_schedules/sub_sched_1")
    )
    const schedBody = String(schedCall?.[1]?.body ?? "")
    expect(schedBody).toContain("end_behavior=release")
    expect(schedBody).toContain("phases%5B1%5D%5Bproration_behavior%5D=none")
    expect(schedBody).toContain("unit_amount%5D=4900")
    fetchSpy.mockRestore()
  })

  it("releases existing schedule on upgrade and leaves DB untouched if Stripe fails", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          {
            schedule: "sub_sched_old",
            current_period_end: 1_769_817_600,
            items: {
              data: [
                {
                  id: "si_1",
                  price: { id: "price_pro", product: "prod_geo" },
                },
              ],
            },
          },
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("card_declined", { status: 402 }))

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ company_id: "comp-1", role: "owner" }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "ord-1",
            stripe_subscription_id: "sub_123",
            current_period_end: "2027-01-30T00:00:00.000Z",
            order_sku: "b2b_pro_monthly",
            sub_sku: "b2b_pro_monthly",
            sub_period_end: "2027-01-30T00:00:00.000Z",
          },
        ],
      })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_plus_monthly" }),
      }
    )
    const res = await changePost(req)
    expect(res.status).toBe(502)
    expect(
      fetchSpy.mock.calls.some((c) =>
        String(c[0]).includes(
          "/v1/subscription_schedules/sub_sched_old/release"
        )
      )
    ).toBe(true)
    const allSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n")
    expect(allSql).not.toContain("UPDATE ops.subscription")
    expect(allSql).not.toContain("UPDATE ops.order_ext")
    fetchSpy.mockRestore()
  })

  it("updates ops.subscription.cancel_at_period_end and clears pending_sku on cancel", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: "owner" }] })
      .mockResolvedValueOnce({
        rows: [{ order_id: "ord-1", stripe_subscription_id: "sub_123" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/cancel",
      { method: "POST" }
    )
    const res = await cancelPost(req)
    expect(res.status).toBe(200)
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("pending_sku = NULL"),
      ["sub_123"]
    )
  })

  it("releases an active Stripe Subscription Schedule before canceling", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ schedule: { id: "sub_sched_9" } }, { status: 200 })
      )
      .mockResolvedValueOnce(Response.json({}, { status: 200 }))
      .mockResolvedValueOnce(
        Response.json({ cancel_at_period_end: true }, { status: 200 })
      )

    mockQuery
      .mockResolvedValueOnce({ rows: [{ role: "owner" }] })
      .mockResolvedValueOnce({
        rows: [{ order_id: "ord-1", stripe_subscription_id: "sub_123" }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/cancel",
      { method: "POST" }
    )
    const res = await cancelPost(req)
    expect(res.status).toBe(200)
    expect(
      fetchSpy.mock.calls.some((c) =>
        String(c[0]).includes("/v1/subscription_schedules/sub_sched_9/release")
      )
    ).toBe(true)
    expect(
      fetchSpy.mock.calls.some(
        (c) =>
          String(c[0]).includes("/v1/subscriptions/sub_123") &&
          String(c[1]?.body ?? "").includes("cancel_at_period_end=true")
      )
    ).toBe(true)
    fetchSpy.mockRestore()
  })

  it("supports Stripe basil items.data[0] period timestamps on Studio monthly -> Pro annual schedule", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          {
            schedule: null,
            items: {
              data: [
                {
                  id: "si_1",
                  current_period_start: 1_767_139_200,
                  current_period_end: 1_769_817_600,
                  price: { id: "price_studio", product: "prod_geo" },
                },
              ],
            },
          },
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        Response.json({ id: "sub_sched_basil" }, { status: 200 })
      )
      .mockResolvedValueOnce(
        Response.json({ id: "sub_sched_basil" }, { status: 200 })
      )
      .mockResolvedValueOnce(Response.json({ id: "sub_123" }, { status: 200 }))

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ company_id: "comp-1", role: "owner" }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "ord-1",
            stripe_subscription_id: "sub_123",
            current_period_end: "2027-01-30T00:00:00.000Z",
            order_sku: "b2b_studio_monthly",
            sub_sku: "b2b_studio_monthly",
            sub_pending_sku: null,
            sub_period_end: "2027-01-30T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_annual" }),
      }
    )
    const res = await changePost(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.changeType).toBe("downgrade")
    expect(data.changeReason).toBe("tier_downgrade")
    expect(data.immediate).toBe(false)
    expect(data.scheduleId).toBe("sub_sched_basil")
    fetchSpy.mockRestore()
  })

  it("cancels a scheduled downgrade when selecting the current SKU while pending_sku is set", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock"
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ schedule: "sub_sched_pending" }, { status: 200 })
      )
      .mockResolvedValueOnce(Response.json({}, { status: 200 }))

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ company_id: "comp-1", role: "owner" }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "ord-1",
            stripe_subscription_id: "sub_123",
            current_period_end: "2027-01-30T00:00:00.000Z",
            order_sku: "b2b_pro_plus_monthly",
            sub_sku: "b2b_pro_plus_monthly",
            sub_pending_sku: "b2b_pro_monthly",
            sub_period_end: "2027-01-30T00:00:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      "https://geopodatki.si/api/account/subscription/change",
      {
        method: "POST",
        headers: {
          origin: "https://geopodatki.si",
          "content-type": "application/json",
        },
        body: JSON.stringify({ targetSku: "b2b_pro_plus_monthly" }),
      }
    )
    const res = await changePost(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.changeType).toBe("cancel_scheduled")
    expect(data.pendingSku).toBeNull()
    expect(
      fetchSpy.mock.calls.some((c) =>
        String(c[0]).includes(
          "/v1/subscription_schedules/sub_sched_pending/release"
        )
      )
    ).toBe(true)
    fetchSpy.mockRestore()
  })
})
