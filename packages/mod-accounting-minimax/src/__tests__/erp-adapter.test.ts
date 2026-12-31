import { describe, expect, it, vi } from "vitest"

import type { AccountingSqlExecutor } from "../db/schema.js"
import {
  assertMinimaxLiveConfig,
  assertNonVatInvoicePayload,
  createAccountingErpAdapter,
  ensureNonVatClauseInNotes,
  MinimaxClient,
  NON_VAT_INVOICE_CLAUSE,
  type NonVatInvoicePayload,
} from "../index.js"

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
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (url.includes("/customers/code(B2C-GENERIC-SI)")) {
        return jsonResponse({ CustomerId: 901 })
      }
      if (url.includes("/currencies/code(EUR)")) {
        return jsonResponse({ CurrencyId: 7 })
      }
      if (url.includes("/vatrates/code(N)")) {
        return jsonResponse({ VatRateId: 30 })
      }
      if (url.includes("/countries/code(SI)")) {
        return jsonResponse({ CountryId: 192 })
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return jsonResponse({
          Rows: [{ PaymentMethodId: 15, Type: "K", Default: "D" }],
        })
      }
      if (url.includes("/items/code(x)")) {
        return jsonResponse({ ItemId: 11 })
      }
      if (url.endsWith("/issuedinvoices")) {
        return jsonResponse({ IssuedInvoiceId: 42, RowVersion: "rv-42" })
      }
      if (url.includes("issueAndGeneratepdf")) {
        return jsonResponse({
          InvoiceNumber: "WEB1-2026-000007",
          ZOI: "ZOI-X",
          EOR: "EOR-Y",
          PdfBytesBase64: pdfB64,
        })
      }

      return jsonResponse({})
    })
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
        MINIMAX_ORG_ID: "118512",
        MINIMAX_REPORT_TEMPLATE_ID_IR: "2203597",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      },
      fetchFn: fetchFn as unknown as typeof fetch,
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
    expect(fetchFn).toHaveBeenCalled()

    const pdf = await adapter.getInvoicePdf("42")
    expect(pdf).not.toBeNull()
    const decoder = new TextDecoder("latin1")
    expect(decoder.decode(pdf!.pdfBytes)).toBe("pdf-bytes")
  })

  it("lookupByExternalRef returns null in sandbox and matches exact [ref:<id>] marker in live mode", async () => {
    const sandboxAdapter = createAccountingErpAdapter({
      env: { MINIMAX_SANDBOX_MODE: "true" },
      fetchFn: vi.fn(),
    })
    expect(await sandboxAdapter.lookupByExternalRef?.(ORDER_ID)).toBeNull()

    const pdfB64 = "JVBERi0xLjQKJSUlRU9G"
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "tok", expires_in: 3600 })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          Rows: [
            {
              IssuedInvoiceId: 999,
              InvoiceNumber: "WEB1-2026-000999",
              Notes: `${NON_VAT_INVOICE_CLAUSE} [ref:${ORDER_ID}9]`,
            },
            {
              IssuedInvoiceId: 77,
              InvoiceNumber: "WEB1-2026-000077",
              ZOI: "ZOI-77",
              EOR: "EOR-77",
              PdfBytesBase64: pdfB64,
              Notes: `${NON_VAT_INVOICE_CLAUSE} [ref:${ORDER_ID}]`,
            },
          ],
        })
      )
    const adapter = createAccountingErpAdapter({
      env: {
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        PAYMENT_MODE: "live",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      },
      fetchFn,
    })

    const found = await adapter.lookupByExternalRef?.(ORDER_ID)
    expect(found).not.toBeNull()
    expect(found?.externalDocumentId).toBe("77")
    expect(found?.documentNumber).toBe("WEB1-2026-000077")
    expect(found?.zoi).toBe("ZOI-77")
    expect(found?.eor).toBe("EOR-77")
    expect(found?.pdfBase64).toBe(pdfB64)
    expect(await adapter.getInvoicePdf("77")).not.toBeNull()
  })

  it("enforces non-VAT seller lines (VATPercent=0, Code='N') and passes buyer subjectToVat=false for non-VAT B2B", async () => {
    const capturedBodies: Record<string, unknown>[] = []
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.body && typeof init.body === "string") {
        capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>)
      }
      if (url.includes("/customers/code(")) {
        return {
          ok: false,
          status: 404,
          text: async (): Promise<string> => "not found",
        } as unknown as Response
      }
      if (url.includes("/countries/code(")) {
        return jsonResponse({ CountryId: 192, Code: "SI" })
      }
      if (url.includes("/currencies/code(")) {
        return jsonResponse({ CurrencyId: 7, Code: "EUR" })
      }
      if (url.includes("/vatrates/code(")) {
        return jsonResponse({ VatRateId: 30, Code: "N" })
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return jsonResponse({
          Rows: [{ PaymentMethodId: 16, Type: "T", Default: "D" }],
        })
      }
      if (url.endsWith("/customers")) {
        return jsonResponse({ CustomerId: 301 })
      }
      if (url.includes("/items/code(")) {
        return jsonResponse({ ItemId: 11 })
      }
      if (url.endsWith("/issuedinvoices")) {
        return jsonResponse({ IssuedInvoiceId: 505, RowVersion: "rv-505" })
      }
      if (url.includes("issueAndGeneratepdf")) {
        return jsonResponse({
          InvoiceNumber: "SEPA-2026-000505",
          ZOI: null,
          EOR: null,
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }

      return jsonResponse({})
    })

    const sql: AccountingSqlExecutor = {
      query: async <T = Record<string, unknown>>(text: string) =>
        text.includes("SELECT next_number")
          ? { rows: [{ next_number: 5 }] as T[] }
          : { rows: [] as T[] },
    }
    const adapter = createAccountingErpAdapter({
      env: {
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        PAYMENT_MODE: "live",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_REPORT_TEMPLATE_ID_IR: "2203597",
        MINIMAX_REPORT_TEMPLATE_ID_UP: "2203598",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      },
      fetchFn: fetchFn as unknown as typeof fetch,
      sql,
    })

    await adapter.issueInvoice({
      externalRef: ORDER_ID,
      paymentMethod: "bank_transfer",
      amountChargedCents: 4900,
      buyer: {
        legalName: "Mali s.p.",
        taxNumber: "12345678",
        subjectToVat: false,
      },
      lines: [
        {
          sku: "geopodatki_order",
          description: "Storitev",
          quantity: 1,
          unitPriceEur: 49,
        },
      ],
    })

    const customerBody = capturedBodies.find((b) => b.Code === "12345678")
    expect(customerBody?.SubjectToVAT).toBe("N")
    expect(customerBody?.VATIdentificationNumber).toBeUndefined()

    const invoiceBody = capturedBodies.find((b) => b.InvoiceType === "R")
    expect(String(invoiceBody?.Notes)).toContain(NON_VAT_INVOICE_CLAUSE)
    expect(String(invoiceBody?.Notes)).toContain(`[ref:${ORDER_ID}]`)
    const rows = invoiceBody?.IssuedInvoiceRows as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    expect(rows[0]?.VATPercent).toBe(0)
    expect(rows[0]?.VatRate).toEqual({ ID: 30 })
    expect(invoiceBody?.IssuedInvoiceReportTemplate).toEqual({ ID: 2203598 })
  })

  it("assertNonVatInvoicePayload rejects non-exempt or non-null vatRate payloads", () => {
    const nowDate = new Date()
    expect(() =>
      assertNonVatInvoicePayload({
        invoiceNumber: "SEPA-2026-000001",
        issuedAt: nowDate.toISOString(),
        customerName: "Test",
        customerTaxNumber: null,
        taxRegime: "vat",
        vatRate: 22,
        taxClause: NON_VAT_INVOICE_CLAUSE,
        totalEur: 49,
        eorCode: null,
        lines: [],
      } as unknown as NonVatInvoicePayload)
    ).toThrow(/Non-VAT guard/)
  })

  it("STAR-130: card payments in draft-only mode succeed without EOR gate error and invoke onExternalDocumentCreated immediately", async () => {
    const onExternalDocumentCreated = vi.fn(async () => {})
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (url.includes("/customers/code(B2C-GENERIC-SI)")) {
        return jsonResponse({ CustomerId: 901 })
      }
      if (url.includes("/report-templates?PageSize=50")) {
        return jsonResponse({
          Rows: [
            { ReportTemplateId: 2203597, DisplayType: "IR", Default: "D" },
          ],
        })
      }
      if (url.includes("/currencies/code(EUR)")) {
        return jsonResponse({ CurrencyId: 7 })
      }
      if (url.includes("/vatrates/code(N)")) {
        return jsonResponse({ VatRateId: 30 })
      }
      if (url.includes("/countries/code(SI)")) {
        return jsonResponse({ CountryId: 192 })
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return jsonResponse({
          Rows: [{ PaymentMethodId: 15, Type: "K", Default: "D" }],
        })
      }
      if (url.includes("/items/code(bundle_pdf_dxf)")) {
        return jsonResponse({ ItemId: 11 })
      }
      if (url.endsWith("/issuedinvoices") && init?.method === "POST") {
        return jsonResponse({ IssuedInvoiceId: 54473037 })
      }
      throw new Error(
        `Unexpected Minimax call in draft mode: ${init?.method} ${url}`
      )
    })

    const adapter = createAccountingErpAdapter({
      env: {
        PAYMENT_MODE: "test",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "test",
        MINIMAX_DRAFT_ONLY: "true",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "246370",
      },
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    const doc = await adapter.issueInvoice({
      externalRef: "99ae52b7-f872-455f-adda-d0551b565975",
      paymentMethod: "card",
      requiresFursFiscalization: true,
      amountChargedCents: 3990,
      isTestMode: true,
      lines: [
        {
          sku: "bundle_pdf_dxf",
          description: "Komplet (PDF + DXF/GPKG)",
          quantity: 1,
          unitPriceEur: 39.9,
        },
      ],
      onExternalDocumentCreated,
    })

    expect(doc.mode).toBe("draft")
    expect(doc.externalDocumentId).toBe("54473037")
    expect(doc.minimaxOrgId).toBe("246370")
    expect(doc.eor).toBeNull()
    expect(onExternalDocumentCreated).toHaveBeenCalledTimes(1)
    expect(onExternalDocumentCreated).toHaveBeenCalledWith({
      externalDocumentId: "54473037",
      minimaxOrgId: "246370",
      documentNumber: doc.documentNumber,
      mode: "draft",
    })
  })

  it("STAR-130: findIssuedInvoiceByExternalRef inspects recent detail rows sequentially when list omits Notes", async () => {
    const ref = "99ae52b7-f872-455f-adda-d0551b565975"
    const calledUrls: string[] = []
    const fetchFn = vi.fn(async (url: string) => {
      calledUrls.push(url)
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (url.includes("/issuedinvoices?PageSize=50")) {
        return jsonResponse({
          Rows: [
            { IssuedInvoiceId: 100, Status: "O", InvoiceNumber: null },
            { IssuedInvoiceId: 200, Status: "O", InvoiceNumber: null },
          ],
        })
      }
      if (url.endsWith("/issuedinvoices/200")) {
        return jsonResponse({
          IssuedInvoiceId: 200,
          Status: "O",
          InvoiceNumber: null,
          Notes: `${NON_VAT_INVOICE_CLAUSE} [ref:${ref}]`,
        })
      }
      if (url.endsWith("/issuedinvoices/100")) {
        throw new Error("Should stop after finding newer match 200")
      }
      throw new Error(`Unexpected URL: ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        PAYMENT_MODE: "test",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "test",
        MINIMAX_DRAFT_ONLY: "true",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "246370",
      }),
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    const found = await client.findIssuedInvoiceByExternalRef(ref)
    expect(found?.invoiceId).toBe(200)
    expect(found?.status).toBe("O")
    expect(calledUrls.some((u) => u.endsWith("/issuedinvoices/200"))).toBe(true)
    expect(calledUrls.some((u) => u.endsWith("/issuedinvoices/100"))).toBe(
      false
    )
  })

  it("STAR-130: retries GET on HTTP 503/429 (max 2 retries) and never retries POST on 503", async () => {
    let getCalls = 0
    let postCalls = 0
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (url.includes("/issuedinvoices/77") && init?.method === "GET") {
        getCalls += 1
        if (getCalls === 1) {
          return new Response("busy", { status: 503 })
        }
        if (getCalls === 2) {
          return new Response("rate limit", { status: 429 })
        }

        return jsonResponse({
          IssuedInvoiceId: 77,
          Status: "I",
          InvoiceNumber: "WEB1-2026-000077",
          RowVersion: "rv-77",
        })
      }
      if (
        url.includes("/issuedinvoices/77/actions/issueAndGeneratepdf") &&
        init?.method === "PUT"
      ) {
        postCalls += 1

        return new Response("busy", { status: 503 })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        MINIMAX_DRAFT_ONLY: "false",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      }),
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    const detail = await client.getIssuedInvoice(77)
    expect(detail?.invoiceNumber).toBe("WEB1-2026-000077")
    expect(getCalls).toBe(3)

    await expect(
      client.issueExistingInvoiceAndFiscalize({
        invoiceId: 77,
        paymentMethod: "card",
      })
    ).rejects.toThrow(/503/)
    expect(postCalls).toBe(1)
  })

  it("STAR-131: PAYMENT_MODE=test blocks issueAndGeneratepdf even when minimaxEnv='live' and draftOnly=false", async () => {
    const fetchFn = vi.fn()
    const client = new MinimaxClient({
      enabled: true,
      config: {
        ...assertMinimaxLiveConfig({
          PAYMENT_MODE: "test",
          MINIMAX_ENABLED: "true",
          MINIMAX_ENV: "live",
          MINIMAX_DRAFT_ONLY: "false",
          MINIMAX_CLIENT_ID: "cid",
          MINIMAX_CLIENT_SECRET: "cs",
          MINIMAX_ORG_ID: "118512",
        }),
        paymentMode: "test",
        minimaxEnv: "live",
        draftOnly: false,
      },
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    await expect(
      client.issueExistingInvoiceAndFiscalize({
        invoiceId: 77,
        paymentMethod: "card",
      })
    ).rejects.toThrow(/PAYMENT_MODE=live/)

    await expect(
      client.copyToCreditNote({
        originalInvoiceId: 77,
        paymentMethod: "bank_transfer",
        isTestMode: false,
      })
    ).rejects.toThrow(/PAYMENT_MODE=live/)

    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("STAR-131: live bank_transfer credit note calls issueAndGeneratepdf without requiring EOR", async () => {
    let issueCalls = 0
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/101")) {
        return jsonResponse({
          IssuedInvoiceId: 101,
          RowVersion: "rv-orig-101",
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/101/actions/copytocreditnote")
      ) {
        return jsonResponse({
          IssuedInvoiceId: 202,
          InvoiceNumber: null,
          RowVersion: "rv-cn-202",
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/202/actions/issueAndGeneratepdf")
      ) {
        issueCalls += 1

        return jsonResponse({
          IssuedInvoiceId: 202,
          InvoiceNumber: "DOP-2026-000202",
          ZOI: null,
          EOR: null,
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        MINIMAX_DRAFT_ONLY: "false",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      }),
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    const res = await client.copyToCreditNote({
      originalInvoiceId: 101,
      paymentMethod: "bank_transfer",
      isTestMode: false,
      isFullRefund: true,
    })

    expect(issueCalls).toBe(1)
    expect(res.mode).toBe("live")
    expect(res.creditNoteInvoiceId).toBe(202)
    expect(res.creditNoteNumber).toBe("DOP-2026-000202")
    expect(res.eor).toBeNull()
    expect(res.pdfBase64).toBe("JVBERi0xLjQKJSUlRU9G")
  })

  it("binds IR/UP/DP report template IDs and forwards updated RowVersion on credit note issueAndGeneratepdf", async () => {
    expect(() =>
      assertMinimaxLiveConfig({
        MINIMAX_REPORT_TEMPLATE_ID_UP: "abc",
      })
    ).toThrow(/reportTemplateIdUp/)
    expect(() =>
      assertMinimaxLiveConfig({
        MINIMAX_REPORT_TEMPLATE_ID_DP: "0",
      })
    ).toThrow(/reportTemplateIdDp/)
    expect(() =>
      assertMinimaxLiveConfig({
        PAYMENT_MODE: "test",
      })
    ).not.toThrow()

    let capturedPutDraft: Record<string, unknown> | null = null
    let issueUrl = ""
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/101")) {
        return jsonResponse({
          IssuedInvoiceId: 101,
          RowVersion: "rv-orig-101",
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/101/actions/copytocreditnote")
      ) {
        return jsonResponse({
          IssuedInvoiceId: 303,
          InvoiceNumber: null,
          RowVersion: "rv-initial",
        })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/303")) {
        return jsonResponse({
          IssuedInvoiceId: 303,
          RowVersion: "rv-initial",
          IssuedInvoiceRows: [
            { ItemName: "Paket Pro", Quantity: -1, Price: 50 },
          ],
          IssuedInvoicePaymentMethods: [
            { PaymentMethod: { ID: 72 }, Amount: 50, AlreadyPaid: "D" },
          ],
        })
      }
      if (init?.method === "PUT" && url.endsWith("/issuedinvoices/303")) {
        capturedPutDraft = JSON.parse(String(init.body)) as Record<
          string,
          unknown
        >

        return jsonResponse({
          IssuedInvoiceId: 303,
          RowVersion: "rv-updated-42",
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/303/actions/issueAndGeneratepdf")
      ) {
        issueUrl = url

        return jsonResponse({
          IssuedInvoiceId: 303,
          InvoiceNumber: "DOP-2026-000303",
          ZOI: null,
          EOR: null,
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        MINIMAX_DRAFT_ONLY: "false",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_REPORT_TEMPLATE_ID_IR: "9101",
        MINIMAX_REPORT_TEMPLATE_ID_UP: "9102",
        MINIMAX_REPORT_TEMPLATE_ID_DP: "9103",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      }),
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    expect(await client.resolveReportTemplateId("IR")).toBe(9101)
    expect(await client.resolveReportTemplateId("UP")).toBe(9102)
    expect(await client.resolveReportTemplateId("DP")).toBe(9103)

    const res = await client.copyToCreditNote({
      originalInvoiceId: 101,
      paymentMethod: "bank_transfer",
      isTestMode: false,
      isFullRefund: true,
    })

    expect(capturedPutDraft).toMatchObject({
      IssuedInvoiceReportTemplate: { ID: 9103 },
    })
    expect(issueUrl).toContain("rowVersion=rv-updated-42")
    expect(res.creditNoteInvoiceId).toBe(303)
    expect(res.creditNoteNumber).toBe("DOP-2026-000303")
  })

  it("refetches credit note RowVersion via fallback GET when PUT omits RowVersion", async () => {
    let getCount = 0
    let issueUrl = ""
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/101")) {
        return jsonResponse({
          IssuedInvoiceId: 101,
          RowVersion: "rv-orig-101",
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/101/actions/copytocreditnote")
      ) {
        return jsonResponse({
          IssuedInvoiceId: 404,
          InvoiceNumber: null,
          RowVersion: "rv-stale-pre-put",
        })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/404")) {
        getCount += 1

        return jsonResponse({
          IssuedInvoiceId: 404,
          RowVersion: getCount === 1 ? "rv-stale-pre-put" : "rv-refreshed-99",
          IssuedInvoiceRows: [
            { ItemName: "Paket Pro", Quantity: -1, Price: 50 },
          ],
          IssuedInvoicePaymentMethods: [
            { PaymentMethod: { ID: 72 }, Amount: 50, AlreadyPaid: "D" },
          ],
        })
      }
      if (init?.method === "PUT" && url.endsWith("/issuedinvoices/404")) {
        return jsonResponse({})
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/404/actions/issueAndGeneratepdf")
      ) {
        issueUrl = url

        return jsonResponse({
          IssuedInvoiceId: 404,
          InvoiceNumber: "DOP-2026-000404",
          ZOI: null,
          EOR: null,
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        PAYMENT_MODE: "live",
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        MINIMAX_DRAFT_ONLY: "false",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_REPORT_TEMPLATE_ID_DP: "9103",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      }),
      fetchFn: fetchFn as unknown as typeof fetch,
      getRetryDelaysMs: [0, 0],
    })

    const res = await client.copyToCreditNote({
      originalInvoiceId: 101,
      paymentMethod: "bank_transfer",
      isTestMode: false,
      isFullRefund: true,
    })

    expect(getCount).toBe(2)
    expect(issueUrl).toContain("rowVersion=rv-refreshed-99")
    expect(issueUrl).not.toContain("rv-stale-pre-put")
    expect(res.creditNoteInvoiceId).toBe(404)
  })

  it("hardens IR/UP/DP payloads with full 94. člen ZDDV-1 clause, no VAT-deduction wording, and exact B2B buyer fields", async () => {
    const capturedCustomerBodies: Record<string, unknown>[] = []
    const capturedInvoiceBodies: Record<string, unknown>[] = []
    const capturedCreditNotePutBodies: Record<string, unknown>[] = []

    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (url.includes("/customers/code(")) {
        return {
          ok: false,
          status: 404,
          text: async (): Promise<string> => "not found",
        } as unknown as Response
      }
      if (url.includes("/countries/code(")) {
        return jsonResponse({ CountryId: 192, Code: "SI" })
      }
      if (url.includes("/currencies/code(")) {
        return jsonResponse({ CurrencyId: 7, Code: "EUR" })
      }
      if (url.includes("/vatrates/code(")) {
        return jsonResponse({ VatRateId: 30, Code: "N" })
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return jsonResponse({
          Rows: [
            { PaymentMethodId: 15, Type: "K", Default: "D" },
            { PaymentMethodId: 16, Type: "T", Default: "D" },
          ],
        })
      }
      if (url.endsWith("/customers") && init?.method === "POST") {
        capturedCustomerBodies.push(
          JSON.parse(String(init.body)) as Record<string, unknown>
        )

        return jsonResponse({ CustomerId: 612 })
      }
      if (url.includes("/items/code(")) {
        return jsonResponse({ ItemId: 11 })
      }
      if (url.endsWith("/issuedinvoices") && init?.method === "POST") {
        capturedInvoiceBodies.push(
          JSON.parse(String(init.body)) as Record<string, unknown>
        )

        return jsonResponse({ IssuedInvoiceId: 700, RowVersion: "rv-700" })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/700/actions/issueAndGeneratepdf")
      ) {
        return jsonResponse({
          InvoiceNumber: "SEPA-2026-000700",
          ZOI: "ZOI-700",
          EOR: "EOR-700",
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/700")) {
        return jsonResponse({ IssuedInvoiceId: 700, RowVersion: "rv-700" })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/700/actions/copytocreditnote")
      ) {
        return jsonResponse({
          IssuedInvoiceId: 701,
          InvoiceNumber: null,
          RowVersion: "rv-701",
        })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/701")) {
        return jsonResponse({
          IssuedInvoiceId: 701,
          RowVersion: "rv-701",
          Notes: `[ref:${ORDER_ID}]`,
          IssuedInvoiceRows: [
            { ItemName: "Paket Pro", Quantity: -1, Price: 120 },
          ],
          IssuedInvoicePaymentMethods: [
            { PaymentMethod: { ID: 16 }, Amount: 120, AlreadyPaid: "D" },
          ],
        })
      }
      if (init?.method === "PUT" && url.endsWith("/issuedinvoices/701")) {
        capturedCreditNotePutBodies.push(
          JSON.parse(String(init.body)) as Record<string, unknown>
        )

        return jsonResponse({ IssuedInvoiceId: 701, RowVersion: "rv-701-v2" })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/701/actions/issueAndGeneratepdf")
      ) {
        return jsonResponse({
          IssuedInvoiceId: 701,
          InvoiceNumber: "DOP-2026-000701",
          ZOI: null,
          EOR: null,
          PdfBytesBase64: "JVBERi0xLjQKJSUlRU9G",
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const sql: AccountingSqlExecutor = {
      query: async <T = Record<string, unknown>>(text: string) =>
        text.includes("SELECT next_number")
          ? { rows: [{ next_number: 7 }] as T[] }
          : { rows: [] as T[] },
    }

    const adapter = createAccountingErpAdapter({
      env: {
        MINIMAX_ENABLED: "true",
        MINIMAX_ENV: "live",
        PAYMENT_MODE: "live",
        MINIMAX_CLIENT_ID: "cid",
        MINIMAX_CLIENT_SECRET: "cs",
        MINIMAX_ORG_ID: "118512",
        MINIMAX_REPORT_TEMPLATE_ID_IR: "9101",
        MINIMAX_REPORT_TEMPLATE_ID_UP: "9102",
        MINIMAX_REPORT_TEMPLATE_ID_DP: "9103",
        MINIMAX_NUMBERING_ID_FISCAL: "10",
        MINIMAX_NUMBERING_ID_SEPA: "20",
        MINIMAX_NUMBERING_ID_CREDIT_FISCAL: "30",
        MINIMAX_NUMBERING_ID_CREDIT_SEPA: "40",
        MINIMAX_BUSINESS_PREMISE_ID: "5",
        MINIMAX_CASH_REGISTER_ID: "6",
        MINIMAX_EMPLOYEE_ID: "7",
      },
      fetchFn: fetchFn as unknown as typeof fetch,
      sql,
    })

    const buyer = {
      legalName: "Geodetski biro Alpska d.o.o.",
      taxNumber: "55443322",
      subjectToVat: true,
      address: "Tržaška cesta 12",
      postalCode: "2000",
      city: "Maribor",
      countryCode: "SI",
    }

    for (const paymentMethod of ["card", "bank_transfer"] as const) {
      await adapter.issueInvoice({
        externalRef: ORDER_ID,
        paymentMethod,
        amountChargedCents: 12000,
        buyer,
        lines: [
          {
            sku: "geopodatki_order",
            description: "Paket Pro",
            quantity: 1,
            unitPriceEur: 120,
          },
        ],
      })
    }

    expect(capturedCustomerBodies[0]).toMatchObject({
      Code: "55443322",
      Name: "Geodetski biro Alpska d.o.o.",
      TaxNumber: "55443322",
      Address: "Tržaška cesta 12",
      PostalCode: "2000",
      City: "Maribor",
      SubjectToVAT: "D",
      VATIdentificationNumber: "SI55443322",
    })

    expect(capturedInvoiceBodies).toHaveLength(2)
    for (const invBody of capturedInvoiceBodies) {
      const notes = String(invBody.Notes ?? "")
      expect(notes).toContain(NON_VAT_INVOICE_CLAUSE)
      expect(notes).toContain(`[ref:${ORDER_ID}]`)
      expect(notes.toLowerCase()).not.toMatch(/odbij|odbitek|vstopn\w*\s+ddv/)
      expect(invBody.PricesOnInvoice).toBe("N")
      expect(invBody.Remarks).toBeUndefined()
      expect(invBody.FooterText).toBeUndefined()
      expect(invBody.InvoiceText).toBeUndefined()
      expect(invBody.AddresseeName).toBe("Geodetski biro Alpska d.o.o.")
      expect(invBody.AddresseeAddress).toBe("Tržaška cesta 12")
      expect(invBody.AddresseePostalCode).toBe("2000")
      expect(invBody.AddresseeCity).toBe("Maribor")
      const rows = invBody.IssuedInvoiceRows as Record<string, unknown>[]
      expect(rows[0]?.VATPercent).toBe(0)
      expect(rows[0]?.VatRate).toEqual({ ID: 30 })
    }

    await adapter.issueCreditNote({
      externalRef: ORDER_ID,
      originalExternalRef: ORDER_ID,
      originalExternalDocumentId: "700",
      paymentMethod: "bank_transfer",
      amountCents: 12000,
      isFullRefund: true,
    })

    expect(capturedCreditNotePutBodies).toHaveLength(1)
    const creditNotePutBody = capturedCreditNotePutBodies[0]!
    expect(creditNotePutBody.IssuedInvoiceReportTemplate).toEqual({
      ID: 9103,
    })
    expect(String(creditNotePutBody.Notes ?? "")).toContain(
      NON_VAT_INVOICE_CLAUSE
    )
    expect(String(creditNotePutBody.Notes ?? "")).toContain(`[ref:${ORDER_ID}]`)
    expect(creditNotePutBody.Remarks).toBeUndefined()
    expect(creditNotePutBody.FooterText).toBeUndefined()
    expect(creditNotePutBody.InvoiceText).toBeUndefined()

    expect(
      ensureNonVatClauseInNotes(`${NON_VAT_INVOICE_CLAUSE} [ref:abc]`).changed
    ).toBe(false)
    expect(ensureNonVatClauseInNotes("[ref:abc]")).toEqual({
      notes: `${NON_VAT_INVOICE_CLAUSE} [ref:abc]`,
      changed: true,
    })
  })
})
