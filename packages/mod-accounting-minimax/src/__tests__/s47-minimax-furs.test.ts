import { describe, expect, it, vi } from "vitest"

import {
  assertMinimaxLiveConfig,
  evaluateMinimaxRouting,
  MinimaxClient,
  NonVatInvoiceRenderer,
} from "../index.js"

const FULL_LIVE_ENV = {
  PAYMENT_MODE: "live",
  MINIMAX_ENABLED: "true",
  MINIMAX_CLIENT_ID: "cid",
  MINIMAX_CLIENT_SECRET: "csec",
  MINIMAX_ORG_ID: "12345",
  MINIMAX_NUMBERING_ID_FISCAL: "101",
  MINIMAX_NUMBERING_ID_SEPA: "102",
  MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "103",
  MINIMAX_NUMBERING_ID_CREDIT_SEPA: "104",
  MINIMAX_BUSINESS_PREMISE_ID: "1",
  MINIMAX_CASH_REGISTER_ID: "1",
}

describe("S47.4 Minimax API & FURS Dual-Path Fiscalization (ADR-0012)", () => {
  it("enforces fail-closed [F1] when PAYMENT_MODE=live without MINIMAX_ENABLED=true or fiscal IDs", () => {
    expect(() =>
      assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "false",
      })
    ).toThrow(/MINIMAX_ENABLED=true/)

    expect(() =>
      assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "true",
        MINIMAX_CLIENT_ID: "cid",
      })
    ).toThrow(/missing Minimax fiscal config/)

    const safeDefault = assertMinimaxLiveConfig({})
    expect(safeDefault.enabled).toBe(false)
    expect(safeDefault.paymentMode).toBe("test")
  })

  it("skips all Minimax API calls when is_test_mode=true [F4]", async () => {
    const fetchSpy = vi.fn()
    const cfg = assertMinimaxLiveConfig(FULL_LIVE_ENV)
    const client = new MinimaxClient({
      enabled: true,
      config: cfg,
      fetchFn: fetchSpy as unknown as typeof fetch,
    })

    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "TEST-001",
      issuedAt: "2026-12-12T10:00:00Z",
      customerName: "Test kupec",
      lines: [
        {
          sku: "paket",
          description: "Test paket",
          quantity: 1,
          unitPriceEur: 19,
        },
      ],
    })

    const res = await client.addIssuedInvoiceAndFiscalize({
      payload,
      paymentMethod: "card",
      isTestMode: true,
    })

    expect(res.mode).toBe("sandbox_noop")
    expect(res.eor).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()

    const creditRes = await client.copyToCreditNote({
      originalInvoiceId: 99,
      paymentMethod: "card",
      isTestMode: true,
    })
    expect(creditRes.mode).toBe("sandbox_noop")
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("executes OAuth2 token, B2B customer resolution, AddIssuedInvoice, issueAndGeneratepdf, and copytocreditnote", async () => {
    const fetchMock = vi
      .fn()
      // 1. OAuth2 token
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "tok_live", expires_in: 3600 }),
      } as Response)
      // 2. GET /customers/code(41827295)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CustomerId: 777 }),
      } as Response)
      // 3. POST /issuedinvoices
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ IssuedInvoiceId: 5001 }),
      } as Response)
      // 4. POST /issuedinvoices/5001/actions/issueAndGeneratepdf
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          IssuedInvoiceId: 5001,
          InvoiceNumber: "WEB1-2026-0001",
          ZOI: "zoi-abc-123",
          EOR: "eor-xyz-999",
          PdfBytesBase64: "JVBERi0xLjQK",
        }),
      } as Response)
      // 5. POST /issuedinvoices/5001/actions/copytocreditnote
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          IssuedInvoiceId: 5002,
          InvoiceNumber: "CR-WEB1-2026-0001",
        }),
      } as Response)

    const cfg = assertMinimaxLiveConfig(FULL_LIVE_ENV)
    const client = new MinimaxClient({
      enabled: true,
      config: cfg,
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const customer = await client.resolveCustomer({
      taxNumber: "SI41827295",
      customerName: "ECO-VIVO d.o.o.",
    })
    expect(customer).toEqual({ customerId: 777, customerCode: "41827295" })

    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "WEB1-2026-0001",
      issuedAt: "2026-12-12T10:00:00Z",
      customerName: "ECO-VIVO d.o.o.",
      customerTaxNumber: "41827295",
      lines: [
        {
          sku: "paket",
          description: "geopodatki.si analiza",
          quantity: 1,
          unitPriceEur: 29,
        },
      ],
    })

    const issued = await client.addIssuedInvoiceAndFiscalize({
      payload,
      paymentMethod: "card",
      customerId: customer.customerId,
    })
    expect(issued.mode).toBe("live")
    expect(issued.zoi).toBe("zoi-abc-123")
    expect(issued.eor).toBe("eor-xyz-999")
    expect(issued.pdfBase64).toBe("JVBERi0xLjQK")

    const credit = await client.copyToCreditNote({
      originalInvoiceId: 5001,
      paymentMethod: "card",
    })
    expect(credit.mode).toBe("live")
    expect(credit.creditNoteNumber).toBe("CR-WEB1-2026-0001")
    expect(credit.numberingId).toBe("103")
  })

  it("routes fiscal overflow (>=900/24h or >=20000/mo) to fiscal_retry_queue and SEPA overflow to IssuedInvoicePosting", () => {
    expect(
      evaluateMinimaxRouting({ callsLast24h: 100, paymentMethod: "card" })
    ).toBe("tier_a_direct")
    expect(
      evaluateMinimaxRouting({ callsLast24h: 900, paymentMethod: "card" })
    ).toBe("fiscal_retry_queue")
    expect(
      evaluateMinimaxRouting({
        callsLast24h: 900,
        paymentMethod: "bank_transfer",
      })
    ).toBe("tier_b_aggregate_posting")
    expect(
      evaluateMinimaxRouting({
        callsLast24h: 10,
        callsThisMonth: 20_000,
        paymentMethod: "card",
      })
    ).toBe("fiscal_retry_queue")
  })
})
