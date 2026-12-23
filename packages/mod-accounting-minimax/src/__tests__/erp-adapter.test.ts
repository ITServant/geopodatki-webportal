import { describe, expect, it, vi } from "vitest"

import type { AccountingSqlExecutor } from "../db/schema.js"
import { createAccountingErpAdapter } from "../index.js"

const ORDER_ID = "12345678-1234-4234-8234-123456789012"

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: async () => body,
  } as unknown as Response
}

describe("AccountingErpAdapter (B5 — decoupled ERP boundary)", () => {
  it("issueInvoice in sandbox returns a deterministic non-fiscalized SEPA ref with zero network calls", async () => {
    const fetchFn = vi.fn()
    const adapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
      fetchFn,
    })
    expect(adapter.providerId).toBe("minimax")
    expect(adapter.sandboxMode).toBe(true)

    const doc = await adapter.issueInvoice({
      externalRef: ORDER_ID,
      paymentMethod: "bank_transfer",
      amountChargedCents: 1990,
      lines: [
        {
          sku: "geopodatki_order",
          description: "geopodatki.si digitalna storitev",
          quantity: 1,
          unitPriceEur: 19.9,
        },
      ],
    })

    const nowDate = new Date()
    const year = nowDate.getFullYear()
    expect(doc.mode).toBe("sandbox_noop")
    expect(doc.documentNumber).toBe(`SEPA-${year}-123456`)
    expect(doc.externalDocumentId).toBe(doc.documentNumber)
    expect(doc.zoi).toBeNull()
    expect(doc.eor).toBeNull()
    expect(doc.pdfBase64).toBeNull()
    expect(doc.routing?.tier).toBe("tier_a_direct")
    expect(doc.routing?.customerCode).toBe("B2C-GENERIC-SI")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("issueInvoice in sandbox uses the fiscal WEB1 series for card payments", async () => {
    const adapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
      fetchFn: vi.fn(),
    })
    const doc = await adapter.issueInvoice({
      externalRef: ORDER_ID,
      paymentMethod: "card",
      requiresFursFiscalization: true,
      amountChargedCents: 2499,
      lines: [
        { sku: "x", description: "storitev", quantity: 1, unitPriceEur: 24.99 },
      ],
    })
    const nowDate = new Date()
    const year = nowDate.getFullYear()
    expect(doc.documentNumber).toBe(`WEB1-${year}-123456`)
    expect(doc.mode).toBe("sandbox_noop")
  })

  it("issueCreditNote in sandbox returns a deterministic DOP ref and is a no-op without live creds", async () => {
    const fetchFn = vi.fn()
    const adapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
      fetchFn,
    })
    const doc = await adapter.issueCreditNote({
      externalRef: ORDER_ID,
      originalExternalRef: ORDER_ID,
      originalInvoiceNumber: "SEPA-2026-000001",
      paymentMethod: "bank_transfer",
      amountCents: 990,
      reason: "Stornacija naročila",
    })
    const nowDate = new Date()
    const year = nowDate.getFullYear()
    expect(doc.mode).toBe("sandbox_noop")
    expect(doc.documentNumber).toBe(`DOP-${year}-123456`)
    expect(doc.providerId).toBe("minimax")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("deferrals without an original ERP invoice id still produce a deterministic ref (sandbox)", async () => {
    const adapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
    })
    const doc = await adapter.issueCreditNote({
      externalRef: ORDER_ID,
      originalExternalRef: ORDER_ID,
      originalInvoiceNumber: null,
      paymentMethod: "bank_transfer",
      amountCents: 990,
    })
    const nowDate = new Date()
    const year = nowDate.getFullYear()
    expect(doc.mode).toBe("sandbox_noop")
    expect(doc.documentNumber).toBe(`DOP-${year}-123456`)
  })

  it("healthCheck in sandbox is ok and explains the dry-run mode", async () => {
    const adapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
    })
    const res = await adapter.healthCheck()
    expect(res.ok).toBe(true)
    expect(res.detail).toContain("no live credentials required")
  })
  it("live issueInvoice round-trips through the Minimax API and caches the PDF for getInvoicePdf", async () => {
    const pdfB64 = "cGRmLWJ5dGVz" // base64("pdf-bytes") — no node Buffer required
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "tok", expires_in: 3600 })
      )
      .mockResolvedValueOnce(jsonResponse({ ItemId: 11 }))
      .mockResolvedValueOnce(jsonResponse({ IssuedInvoiceId: 42 }))
      .mockResolvedValueOnce(
        jsonResponse({
          InvoiceNumber: "WEB1-2026-000007",
          ZOI: "ZOI-X",
          EOR: "EOR-Y",
          PdfBytesBase64: pdfB64,
        })
      )
    const sql: AccountingSqlExecutor = {
      query: async <T = Record<string, unknown>>(
        text: string,
        _params?: unknown[]
      ): Promise<{ rows: T[] }> => {
        if (text.includes("SELECT next_number")) {
          return { rows: [{ next_number: 3 }] as T[] }
        }

        return { rows: [] as T[] }
      },
    }
    const adapter = createAccountingErpAdapter({
      env: {
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        PAYMENT_MODE: "live",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_USERNAME: "u",
        MINIMAX_PASSWORD: "p",
        MINIMAX_ORG_ID: "org1",
        MINIMAX_REPORT_TEMPLATE_ID_IR: "2203597",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
      },
      fetchFn,
      sql,
    })
    expect(adapter.sandboxMode).toBe(false)

    const doc = await adapter.issueInvoice({
      externalRef: ORDER_ID,
      paymentMethod: "card",
      requiresFursFiscalization: true,
      amountChargedCents: 2499,
      lines: [
        { sku: "x", description: "storitev", quantity: 1, unitPriceEur: 24.99 },
      ],
    })

    expect(doc.mode).toBe("live")
    expect(doc.externalDocumentId).toBe("42")
    expect(doc.documentNumber).toBe("WEB1-2026-000007")
    expect(doc.zoi).toBe("ZOI-X")
    expect(doc.eor).toBe("EOR-Y")
    expect(doc.pdfBase64).toBe(pdfB64)
    expect(fetchFn).toHaveBeenCalledTimes(4)

    const pdf = await adapter.getInvoicePdf("42")
    expect(pdf).not.toBeNull()
    const decoder = new TextDecoder("latin1")
    expect(decoder.decode(pdf!.pdfBytes)).toBe("pdf-bytes")
  })
})
