import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockGetSessionSSR = vi.fn()
const mockAppQuery = vi.fn()
const mockLookupParcelByKoSt = vi.fn()

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/geo-db", () => ({
  getGeoPool: () => null,
}))

vi.mock("@/lib/gurs-wfs", () => ({
  lookupParcelByKoSt: (...args: unknown[]) => mockLookupParcelByKoSt(...args),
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

  it("allows optional buyerEmail for card/wallet checkout (Sprint H1 safety gate)", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.13",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "100100000400686199",
          koId: 1720,
          parcelNumber: "19/4",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1720/19-4",
        }),
      })
    )

    expect(res.status).toBe(200)
    const body = (await res.json()) as { orderId?: string }
    expect(body.orderId).toBeTruthy()
  })

  it("strictly requires buyerEmail for bank_transfer (SEPA) checkout", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.14",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "bank_transfer",
          billingMode: "personal",
          parcelEid: "100100000400686199",
          koId: 1720,
          parcelNumber: "19/4",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1720/19-4",
        }),
      })
    )

    expect(res.status).toBe(400)
    const body = (await res.json()) as { code?: string }
    expect(body.code).toBe("VALIDATION_ERROR")
  })
})

describe("Safeguard A: multi-parcel checkout cap", () => {
  const STAVBISCE_11_NUMS = [
    "200/7",
    "210",
    "200/9",
    "201",
    "206",
    "200/8",
    "202/4",
    "208",
    "212/3",
    "212/2",
    "213/1",
  ]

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
              id: "22222222-2222-4222-8222-222222222222",
              amount_eur: 19.9,
              tax_regime: "non_vat",
            },
          ],
        }
      }
      if (sql.includes("ops.payment_reference_seq")) {
        return { rows: [{ seq: "5" }] }
      }

      return { rows: [] }
    })
    mockLookupParcelByKoSt.mockResolvedValue({
      parcel: {
        eid: "10010000017272007",
        koId: 1727,
        koName: "Šiška",
        parcelNumber: "200/7",
        municipality: "Ljubljana",
        areaOfficialM2: 1327,
      },
      linkedParcels: STAVBISCE_11_NUMS.map((pn, i) => ({
        eid: `1001000001727${String(i).padStart(4, "0")}`,
        koId: 1727,
        koName: "Šiška",
        parcelNumber: pn,
        areaOfficialM2: 400,
      })),
    })
  })

  it("allows 11-parcel auto-linked stavbišče (card and SEPA) using normalized lookupParcelByKoSt", async () => {
    for (const paymentMethod of ["card", "bank_transfer"] as const) {
      const res = await checkoutPost(
        new NextRequest("http://localhost/api/checkout", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": `198.51.100.${paymentMethod === "card" ? "20" : "21"}`,
          },
          body: JSON.stringify({
            sku: "bundle_pdf_dxf",
            paymentMethod,
            billingMode: "personal",
            parcelEid: "10010000017272007",
            koId: 1727,
            parcelNumber: "200-7",
            parcelNumbers: STAVBISCE_11_NUMS,
            buyerEmail: "kupec@example.com",
            zvpot1WaiverAccepted: true,
            returnPath: "/analiza/1727/200-7",
          }),
        })
      )

      expect(res.status).toBe(200)
      const body = (await res.json()) as { code?: string; orderId?: string }
      expect(body.code).not.toBe("MANUAL_PARCEL_LIMIT_EXCEEDED")
      expect(body.orderId).toBeTruthy()
    }
    expect(mockLookupParcelByKoSt).toHaveBeenCalledWith(1727, "200/7")
  })

  it("rejects 6-parcel manual unrelated list with HTTP 400 MANUAL_PARCEL_LIMIT_EXCEEDED", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.22",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "10010000017272007",
          koId: 1727,
          parcelNumber: "200/7",
          parcelNumbers: ["200/7", "999/1", "999/2", "999/3", "999/4", "999/5"],
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1727/200-7",
        }),
      })
    )

    expect(res.status).toBe(400)
    const body = (await res.json()) as { code?: string }
    expect(body.code).toBe("MANUAL_PARCEL_LIMIT_EXCEEDED")
  })

  it("allows <= 5 manual parcels without invoking stavbišče cap", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.23",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "10010000017272007",
          koId: 1727,
          parcelNumber: "200/7",
          parcelNumbers: ["200/7", "999/1", "999/2", "999/3", "999/4"],
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1727/200-7",
        }),
      })
    )

    expect(res.status).toBe(200)
    expect(mockLookupParcelByKoSt).not.toHaveBeenCalled()
  })

  it("allows 5 manually merged parcels when parcelNumber is a combined '+' display string", async () => {
    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.24",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "100100000400686196",
          koId: 1720,
          parcelNumber: "19/6 + 19/5 + 19/4 + 19/1 + 19/3",
          parcelNumbers: ["19/6", "19/5", "19/4", "19/1", "19/3"],
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1720/19-6",
        }),
      })
    )

    expect(res.status).toBe(200)
    expect(mockLookupParcelByKoSt).not.toHaveBeenCalled()
    const body = (await res.json()) as {
      orderId?: string
      stripeMetadata?: { acquisition?: string }
    }
    expect(body.orderId).toBeTruthy()
    const acq = JSON.parse(body.stripeMetadata?.acquisition ?? "{}") as {
      parcelNumber?: string
      parcelNumbers?: string[]
    }
    expect(acq.parcelNumber).toBe("19/6")
    expect(acq.parcelNumbers).toEqual(["19/6", "19/5", "19/4", "19/1", "19/3"])
  })

  it("allows 11-parcel auto-linked complex when combined parcelNumber exceeds 64 chars", async () => {
    const combinedParcelNumber = STAVBISCE_11_NUMS.join(" + ")
    expect(combinedParcelNumber.length).toBeGreaterThan(64)

    const res = await checkoutPost(
      new NextRequest("http://localhost/api/checkout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.25",
        },
        body: JSON.stringify({
          sku: "bundle_pdf_dxf",
          paymentMethod: "card",
          billingMode: "personal",
          parcelEid: "10010000017272007",
          koId: 1727,
          parcelNumber: combinedParcelNumber,
          parcelNumbers: STAVBISCE_11_NUMS,
          buyerEmail: "kupec@example.com",
          zvpot1WaiverAccepted: true,
          returnPath: "/analiza/1727/200-7",
        }),
      })
    )

    expect(res.status).toBe(200)
    expect(mockLookupParcelByKoSt).toHaveBeenCalledWith(1727, "200/7")
    const body = (await res.json()) as {
      orderId?: string
      stripeMetadata?: { acquisition?: string }
    }
    expect(body.orderId).toBeTruthy()
    const acq = JSON.parse(body.stripeMetadata?.acquisition ?? "{}") as {
      parcelNumber?: string
      parcelNumbers?: string[]
    }
    expect(acq.parcelNumber).toBe("200/7")
    expect(acq.parcelNumbers).toEqual(STAVBISCE_11_NUMS)
  })
})
