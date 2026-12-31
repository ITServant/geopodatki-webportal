import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mockQuery = vi.fn()
const mockGetSessionSSR = vi.fn()
const mockGetObjectBuffer = vi.fn()

vi.mock("@repo/db", () => ({
  getAppDb: () => ({
    $client: { query: mockQuery },
  }),
}))

vi.mock("@/lib/auth", () => ({
  getSessionSSR: (...args: unknown[]) => mockGetSessionSSR(...args),
}))

vi.mock("@/lib/s3-storage", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()

  return {
    ...actual,
    getObjectBuffer: (...args: unknown[]) => mockGetObjectBuffer(...args),
  }
})

import { GET } from "../route"

const VALID_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
const ORDER_ID = "12345678-1234-4234-8234-123456789012"

describe("/api/account/orders/[orderId]/proforma", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL_APP = "postgresql://test:test@localhost:5432/test"
    process.env.PAYMENT_MODE = "live"
    process.env.SEPA_RECIPIENT_IBAN = "SI56000000000000000"
  })

  it("returns 401 when unauthenticated and without valid signed token", async () => {
    mockGetSessionSSR.mockResolvedValueOnce(null)
    const req = new NextRequest(
      `https://geopodatki.si/api/account/orders/${ORDER_ID}/proforma`
    )
    const res = await GET(req, {
      params: Promise.resolve({ orderId: ORDER_ID }),
    })
    expect(res.status).toBe(401)
  })

  it("serves the official archived Minimax PDF from S3 for paid orders", async () => {
    mockGetSessionSSR.mockResolvedValueOnce({
      user: { id: "user-1", email: "buyer@example.com" },
    })
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: ORDER_ID,
            payment_method: "card",
            payment_state: "paid",
            payment_reference_rf: "RF121234",
            amount_charged_cents: 1990,
            unit_amount_cents: 1990,
            billing_snapshot_json: { legalName: "Kupec d.o.o." },
            buyer_email: "buyer@example.com",
            created_at: "2026-12-28T10:00:00.000Z",
            sku: "pdf_report",
            name_sl: "Celoten paket",
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            invoice_number: "WEB1-2026-000042",
            pdf_object_key: "invoices/2026/WEB1-2026-000042.pdf",
          },
        ],
      })
    mockGetObjectBuffer.mockResolvedValueOnce(VALID_PDF)

    const req = new NextRequest(
      `https://geopodatki.si/api/account/orders/${ORDER_ID}/proforma`
    )
    const res = await GET(req, {
      params: Promise.resolve({ orderId: ORDER_ID }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/pdf")
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="racun-WEB1-2026-000042.pdf"'
    )
    expect(mockGetObjectBuffer).toHaveBeenCalledWith(
      "invoices/2026/WEB1-2026-000042.pdf"
    )
  })

  it("returns 503 instead of a silent mock PDF in PAYMENT_MODE=live when archive is missing", async () => {
    mockGetSessionSSR.mockResolvedValueOnce({
      user: { id: "user-1", email: "buyer@example.com" },
    })
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: ORDER_ID,
            payment_method: "bank_transfer",
            payment_state: "paid",
            payment_reference_rf: "RF121234",
            amount_charged_cents: 4900,
            unit_amount_cents: 4900,
            billing_snapshot_json: null,
            buyer_email: "buyer@example.com",
            created_at: "2026-12-28T10:00:00.000Z",
            sku: "b2b_pro_monthly",
            name_sl: "Pro",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      `https://geopodatki.si/api/account/orders/${ORDER_ID}/proforma`
    )
    const res = await GET(req, {
      params: Promise.resolve({ orderId: ORDER_ID }),
    })
    expect(res.status).toBe(503)
    const json = (await res.json()) as { error?: string }
    expect(json.error).toContain("Uradni račun")
  })

  it("returns 202 friendly Slovenian HTML in PAYMENT_MODE=live for browser clicks while invoice is syncing", async () => {
    mockGetSessionSSR.mockResolvedValueOnce({
      user: { id: "user-1", email: "buyer@example.com" },
    })
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            order_id: ORDER_ID,
            payment_method: "bank_transfer",
            payment_state: "paid",
            payment_reference_rf: "RF121234",
            amount_charged_cents: 4900,
            unit_amount_cents: 4900,
            billing_snapshot_json: null,
            buyer_email: "buyer@example.com",
            created_at: "2026-12-28T10:00:00.000Z",
            sku: "b2b_pro_monthly",
            name_sl: "Pro",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })

    const req = new NextRequest(
      `https://geopodatki.si/api/account/orders/${ORDER_ID}/proforma`,
      { headers: { accept: "text/html,application/xhtml+xml" } }
    )
    const res = await GET(req, {
      params: Promise.resolve({ orderId: ORDER_ID }),
    })
    expect(res.status).toBe(202)
    expect(res.headers.get("Content-Type")).toContain("text/html")
    const html = await res.text()
    expect(html).toContain("Uradni račun je še v pripravi")
    expect(html).toContain("Minimax")
  })
})
