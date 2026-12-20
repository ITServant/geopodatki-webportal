import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockAppQuery = vi.fn()

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => null,
}))

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: {
      query: (...args: unknown[]) => mockAppQuery(...args),
    },
  }),
}))

import { POST as checkoutPost } from "@/app/api/checkout/route"

describe("B2C checkout payload from AnalizaUnlockClient", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgres://test:test@localhost:5432/app"
    delete process.env.STRIPE_SECRET_KEY
    delete process.env.CONSENT_HMAC_SECRET
    process.env.ORDER_TOKEN_SECRET = "test-order-token-secret"
    mockGetSessionSSR.mockResolvedValue(null)
    mockAppQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM pricing.price_version")) {
        return {
          rows: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              amount_eur: 14.9,
              tax_regime: "non_vat",
            },
          ],
        }
      }
      if (sql.includes("ops.payment_reference_seq")) {
        return { rows: [{ seq: "4" }] }
      }

      return { rows: [] }
    })
  })

  it("returns 200 for B2C card checkout payload with zvpot1WaiverAccepted=true", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.10",
        },
        body: JSON.stringify({
          sku: "pdf_report",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "100100000400686199",
          koId: 1720,
          parcelNumber: "19/4",
          parcelNumbers: ["19/4", "19/3"],
          buyerEmail: "mojsluga@gmail.com",
          saveCompanyToBook: false,
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1720/19-4",
        }),
      })
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      orderId?: string
      paymentMethod?: string
      amountEur?: number
    }
    expect(body.orderId).toBeTruthy()
    expect(body.paymentMethod).toBe("card")
    expect(body.amountEur).toBe(14.9)
  })

  it("returns 200 for B2C bank_transfer (SEPA) checkout payload with zvpot1WaiverAccepted=true", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.11",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "bank_transfer",
          billingMode: "personal",
          parcelEid: "100100000400686199",
          koId: 1720,
          parcelNumber: "19/4",
          parcelNumbers: ["19/4", "19/3"],
          buyerEmail: "mojsluga@gmail.com",
          saveCompanyToBook: false,
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1720/19-4",
        }),
      })
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      orderId?: string
      paymentMethod?: string
      paymentState?: string
      upn?: { reference: string }
    }
    expect(body.orderId).toBeTruthy()
    expect(body.paymentMethod).toBe("bank_transfer")
    expect(body.paymentState).toBe("awaiting_bank_transfer")
    expect(body.upn?.reference).toMatch(/^RF\d{2}\d{10}$/)
  })

  it("returns 400 CONSENT_REQUIRED when zvpot1WaiverAccepted is missing", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.12",
        },
        body: JSON.stringify({
          sku: "pdf_report",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "100100000400686199",
          buyerEmail: "mojsluga@gmail.com",
        }),
      })
    )

    expect(res.status).toBe(400)
    const body = (await res.json()) as { code?: string }
    expect(body.code).toBe("CONSENT_REQUIRED")
  })
})
