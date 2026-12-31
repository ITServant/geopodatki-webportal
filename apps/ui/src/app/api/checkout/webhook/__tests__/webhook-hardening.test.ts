import { createHmac } from "node:crypto"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: () => ({ $client: { query: mockQuery } }),
}))

import { POST } from "../route"

const TEST_WEBHOOK_KEY = ["whsec", "unit", "test", "star132"].join("_")

function makeSignedRequest(payload: Record<string, unknown>): NextRequest {
  const rawBody = JSON.stringify(payload)
  const ts = Math.floor(Date.now() / 1000)
  const sig = createHmac("sha256", TEST_WEBHOOK_KEY)
    .update(`${String(ts)}.${rawBody}`, "utf8")
    .digest("hex")

  return new NextRequest("https://geopodatki.si/api/checkout/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${String(ts)},v1=${sig}`,
    },
    body: rawBody,
  })
}

describe("Stripe webhook edge-case hardening (STAR-132)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_KEY
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost/test"
    process.env.PAYMENT_MODE = "test"
  })

  it("ignores stale customer.subscription.updated using stripe_subscription_id", async () => {
    mockQuery
      // dedupe insert
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      // newer event check
      .mockResolvedValueOnce({ rows: [{ cnt: 1 }] })
      // mark processed
      .mockResolvedValueOnce({ rows: [] })

    const req = makeSignedRequest({
      id: "evt_sub_stale",
      type: "customer.subscription.updated",
      livemode: false,
      created: 1700000000,
      data: {
        object: {
          id: "sub_abc",
          status: "past_due",
        },
      },
    })
    const res = await POST(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.ignoredStaleSubscriptionEvent).toBe("sub_abc")
    expect(mockQuery.mock.calls[1]?.[0]).toContain(
      "e.stripe_subscription_id = $1"
    )
    expect(mockQuery.mock.calls[1]?.[0]).not.toContain(
      "o.order_id = e.order_id"
    )
  })

  it("never enqueues a 0.00 EUR Minimax invoice on invoice.paid", async () => {
    mockQuery
      // dedupe insert
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      // parent order lookup
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "00000000-0000-4000-8000-000000000001",
            price_version_id: "pv-old",
            user_id: "user-1",
            claimed_user_id: null,
            company_id: "comp-1",
            billing_company_id: "comp-1",
            billing_snapshot_json: null,
            buyer_email_normalized: "a@b.si",
            tax_regime: "non_vat",
            amount_charged_cents: 4900,
            is_test_mode: true,
          },
        ],
      })
      // update order_ext
      .mockResolvedValueOnce({ rows: [] })
      // update subscription
      .mockResolvedValueOnce({ rows: [] })
      // mark processed
      .mockResolvedValueOnce({ rows: [] })

    const req = makeSignedRequest({
      id: "evt_inv_zero",
      type: "invoice.paid",
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "in_zero",
          subscription: "sub_abc",
          billing_reason: "subscription_update",
          amount_paid: 0,
        },
      },
    })
    const res = await POST(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.skippedZeroAmountInvoice).toBe(true)
    const allSql = mockQuery.mock.calls.map((c) => String(c[0])).join("\n")
    expect(allSql).not.toContain("INSERT INTO ops.accounting_outbox")
  })

  it("enqueues only the incremental refund delta on sequential partial refunds", async () => {
    mockQuery
      // dedupe insert
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      // resolveOrderIdByPaymentIntent (payment_event)
      .mockResolvedValueOnce({
        rows: [{ order_id: "00000000-0000-4000-8000-000000000002" }],
      })
      // update order_ext
      .mockResolvedValueOnce({ rows: [] })
      // previous refunded sum (1000 cents already credited)
      .mockResolvedValueOnce({ rows: [{ prev_cents: 1000 }] })
      // insert credit note job
      .mockResolvedValueOnce({ rows: [] })
      // mark processed
      .mockResolvedValueOnce({ rows: [] })

    const req = makeSignedRequest({
      id: "evt_ref_2",
      type: "charge.refunded",
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "ch_1",
          payment_intent: "pi_1",
          amount: 4900,
          amount_refunded: 2500,
          refunded: false,
        },
      },
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const insertCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("INSERT INTO core.job_queue")
    )
    expect(insertCall).toBeDefined()
    const payload = JSON.parse(String(insertCall?.[1]?.[1])) as {
      refundAmountCents: number
      cumulativeRefundCents: number
    }
    expect(payload.refundAmountCents).toBe(1500)
    expect(payload.cumulativeRefundCents).toBe(2500)
    const prevLookupCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("AS prev_cents")
    )
    expect(String(prevLookupCall?.[0])).toContain("core.job_archive")
    expect(String(prevLookupCall?.[0])).toContain("UNION ALL")
    expect(String(prevLookupCall?.[0])).toContain("outcome = 'done'")
    expect(String(prevLookupCall?.[0])).toContain("payload->>'orderId' = $2")
  })

  it("resolves NEW plan SKU from positive invoice line and subscription_details.metadata on invoice.paid race", async () => {
    mockQuery
      // dedupe insert
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      // parent order lookup
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: "00000000-0000-4000-8000-000000000001",
            price_version_id: "pv-old-pro",
            user_id: "user-1",
            claimed_user_id: null,
            company_id: "comp-1",
            billing_company_id: "comp-1",
            billing_snapshot_json: null,
            buyer_email_normalized: "a@b.si",
            tax_regime: "non_vat",
            amount_charged_cents: 4900,
            is_test_mode: true,
          },
        ],
      })
      // update order_ext
      .mockResolvedValueOnce({ rows: [] })
      // update subscription
      .mockResolvedValueOnce({ rows: [] })
      // price_version lookup for NEW plan
      .mockResolvedValueOnce({ rows: [{ id: "pv-new-pro-plus" }] })
      // insert renewal order
      .mockResolvedValueOnce({ rows: [{ order_id: "ord-renewal-1" }] })
      // insert accounting_outbox
      .mockResolvedValueOnce({ rows: [] })
      // mark processed
      .mockResolvedValueOnce({ rows: [] })

    const req = makeSignedRequest({
      id: "evt_inv_upgrade_race",
      type: "invoice.paid",
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "in_upgrade",
          subscription: "sub_abc",
          billing_reason: "subscription_update",
          amount_paid: 5000,
          subscription_details: {
            metadata: { target_sku: "b2b_pro_plus_monthly" },
          },
          lines: {
            data: [
              // Line 0 is negative proration credit for old plan
              {
                amount: -2450,
                price: {
                  unit_amount: 4900,
                  recurring: { interval: "month" },
                },
              },
              // Line 1 is positive charge for new plan
              {
                amount: 7450,
                price: {
                  unit_amount: 9900,
                  recurring: { interval: "month" },
                },
              },
            ],
          },
        },
      },
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const renewalInsert = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("INSERT INTO ops.order_ext")
    )
    expect(String(renewalInsert?.[0])).toContain("order_id")
    expect(String(renewalInsert?.[1]?.[0])).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    )
    expect(renewalInsert?.[1]?.[1]).toBe("00000000-0000-4000-8000-000000000001")
    expect(renewalInsert?.[1]?.[2]).toBe("pv-new-pro-plus")
  })

  it("prefers actual Stripe item price over stale metadata.target_sku", async () => {
    mockQuery
      // dedupe insert
      .mockResolvedValueOnce({ rows: [{ status: "received" }] })
      // newer event check
      .mockResolvedValueOnce({ rows: [{ cnt: 0 }] })
      // price_version lookup
      .mockResolvedValueOnce({ rows: [{ id: "pv-pro-49" }] })
      // update order_ext
      .mockResolvedValueOnce({ rows: [] })
      // update subscription
      .mockResolvedValueOnce({ rows: [] })
      // mark processed
      .mockResolvedValueOnce({ rows: [] })

    const req = makeSignedRequest({
      id: "evt_sub_stale_meta",
      type: "customer.subscription.updated",
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: "sub_meta",
          status: "active",
          items: {
            data: [
              {
                price: {
                  unit_amount: 4900,
                  recurring: { interval: "month" },
                },
              },
            ],
          },
          metadata: {
            target_sku: "b2b_studio_monthly",
            change_type: "upgrade",
          },
        },
      },
    })
    const res = await POST(req)
    const data = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(200)
    expect(data.sku).toBe("b2b_pro_monthly")
    const subUpdateCall = mockQuery.mock.calls.find((c) =>
      String(c[0]).includes("UPDATE ops.subscription")
    )
    // Stale upgrade metadata must NOT falsely clear pending_sku
    expect(subUpdateCall?.[1]?.[5]).toBe(false)
  })
})
