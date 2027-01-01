import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { sendOrderPaidUmamiEvent } from "../lib/umami-revenue.js"

describe("sendOrderPaidUmamiEvent", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    process.env.UMAMI_INTERNAL_URL = "http://stats-umami:3000"
    process.env.UMAMI_WEBSITE_ID = "00000000-0000-0000-0000-000000000001"
  })

  afterEach(() => {
    delete process.env.UMAMI_INTERNAL_URL
    delete process.env.UMAMI_WEBSITE_ID
  })

  it("sends authoritative zero-PII order_paid_confirmed revenue payload", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }))

    const ok = await sendOrderPaidUmamiEvent({
      amountCents: 2990,
      paymentMethod: "card",
      sku: "bundle_pdf_dxf",
      flow: "b2c",
      promoUsed: true,
    })

    expect(ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("http://stats-umami:3000/api/send")
    const headers = init?.headers as Record<string, string> | undefined
    expect(headers?.["User-Agent"]).toMatch(/Mozilla\/5\.0/)
    expect(headers?.["User-Agent"]).not.toMatch(/node|undici|bot/i)
    const body = JSON.parse(String(init?.body)) as {
      type: string
      payload: {
        website: string
        hostname: string
        name: string
        url: string
        data: Record<string, unknown>
      }
    }
    expect(body.type).toBe("event")
    expect(body.payload.hostname).toBe("geopodatki.si")
    expect(body.payload.name).toBe("order_paid_confirmed")
    expect(body.payload.url).toBe("/analiza/:ko/:st")
    expect(body.payload.data).toEqual({
      revenue: 29.9,
      currency: "EUR",
      method: "card",
      sku: "bundle_pdf_dxf",
      flow: "b2c",
      promo_used: true,
    })
  })

  it("skips test-mode orders and returns false cleanly when network fails", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("ECONNREFUSED"))

    const skipped = await sendOrderPaidUmamiEvent({
      amountCents: 1990,
      paymentMethod: "bank_transfer",
      sku: "pdf_report",
      flow: "b2c",
      isTestMode: true,
    })
    expect(skipped).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()

    const failed = await sendOrderPaidUmamiEvent({
      amountCents: 4900,
      paymentMethod: "bank_transfer",
      sku: "b2b_pro_plus_monthly",
      flow: "b2b",
    })
    expect(failed).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
