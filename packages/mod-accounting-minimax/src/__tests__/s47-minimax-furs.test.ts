import { describe, expect, it, vi } from "vitest"

import {
  assertMinimaxLiveConfig,
  evaluateMinimaxRouting,
  MinimaxClient,
  NonVatInvoiceRenderer,
  normalizeMinimaxApiBaseUrl,
  normalizeMinimaxInvoiceLine,
  normalizeVatIdentificationNumber,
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
  MINIMAX_EMPLOYEE_ID: "77",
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

    expect(() =>
      assertMinimaxLiveConfig({
        ...FULL_LIVE_ENV,
        MINIMAX_NUMBERING_ID_FISCAL: "GEO-1",
      })
    ).toThrow(/positive numeric Minimax IDs: numberingIdFiscal/)

    expect(() =>
      assertMinimaxLiveConfig({
        ...FULL_LIVE_ENV,
        MINIMAX_ORG_ID: "org1",
      })
    ).toThrow(/positive numeric Minimax IDs: orgId/)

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
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/oauth20/token")) {
        return {
          ok: true,
          json: async () => ({ access_token: "tok_live", expires_in: 3600 }),
        } as Response
      }
      if (url.includes("/customers/code(41827295)")) {
        return {
          ok: true,
          json: async () => ({ CustomerId: 777 }),
        } as Response
      }
      if (url.includes("/report-templates?PageSize=50")) {
        return {
          ok: true,
          json: async () => ({
            Rows: [
              { ReportTemplateId: 2203597, DisplayType: "IR", Default: "D" },
            ],
          }),
        } as Response
      }
      if (url.includes("/currencies/code(EUR)")) {
        return {
          ok: true,
          json: async () => ({ CurrencyId: 7 }),
        } as Response
      }
      if (url.includes("/vatrates/code(N)")) {
        return {
          ok: true,
          json: async () => ({ VatRateId: 30 }),
        } as Response
      }
      if (url.includes("/countries/code(SI)")) {
        return {
          ok: true,
          json: async () => ({ CountryId: 192 }),
        } as Response
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return {
          ok: true,
          json: async () => ({
            Rows: [
              { PaymentMethodId: 11, Type: "K", Default: "D" },
              { PaymentMethodId: 12, Type: "T", Default: "D" },
            ],
          }),
        } as Response
      }
      if (url.includes("/items/code(paket)")) {
        return {
          ok: true,
          json: async () => ({ ItemId: 12113314 }),
        } as Response
      }
      if (url.endsWith("/issuedinvoices")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 5001,
            RowVersion: "rv-inv-5001",
          }),
        } as Response
      }
      if (url.includes("/issuedinvoices/5001/actions/issueAndGeneratepdf")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 5001,
            InvoiceNumber: "WEB1-2026-0001",
            ZOI: "zoi-abc-123",
            EOR: "eor-xyz-999",
            PdfBytesBase64: "JVBERi0xLjQK",
          }),
        } as Response
      }
      if (url.endsWith("/issuedinvoices/5001")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 5001,
            RowVersion: "rv-inv-5001",
          }),
        } as Response
      }
      if (url.includes("/issuedinvoices/5001/actions/copytocreditnote")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 5002,
            InvoiceNumber: "CR-WEB1-2026-0001",
            RowVersion: "rv-cn-5002",
          }),
        } as Response
      }
      if (url.includes("/issuedinvoices/5002/actions/issueAndGeneratepdf")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 5002,
            InvoiceNumber: "CR-WEB1-2026-0001",
            ZOI: "zoi-credit-123",
            EOR: "eor-credit-999",
            PdfBytesBase64: "JVBERi0xLjQKQ1JFRElU",
          }),
        } as Response
      }

      throw new Error(`Unexpected URL in test mock: ${url}`)
    })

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

    const createCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/issuedinvoices")
    ) as [string, RequestInit] | undefined
    const createBody = JSON.parse(String(createCall?.[1].body ?? "{}"))
    expect(createBody).not.toHaveProperty("BusinessPremise")
    expect(createBody).not.toHaveProperty("CashRegister")
    expect(createBody.Employee).toEqual({ ID: 77 })
    expect(createBody.DocumentNumbering).toEqual({ ID: 101 })

    const issueActionCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/issuedinvoices/5001/actions/issueAndGeneratepdf")
    ) as [string, RequestInit] | undefined
    expect(issueActionCall?.[1].method).toBe("PUT")
    expect(String(issueActionCall?.[0])).toContain("?rowVersion=rv-inv-5001")

    const credit = await client.copyToCreditNote({
      originalInvoiceId: 5001,
      paymentMethod: "card",
    })
    expect(credit.mode).toBe("live")
    expect(credit.creditNoteNumber).toBe("CR-WEB1-2026-0001")
    expect(credit.numberingId).toBe("103")
    expect(credit.zoi).toBe("zoi-credit-123")
    expect(credit.eor).toBe("eor-credit-999")
    expect(credit.pdfBase64).toBe("JVBERi0xLjQKQ1JFRElU")

    const copyActionCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/issuedinvoices/5001/actions/copytocreditnote")
    ) as [string, RequestInit] | undefined
    expect(copyActionCall?.[1].method).toBe("PUT")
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

  it("supports MINIMAX_TOKEN_URL fallback and normalizes MINIMAX_API_BASE_URL without double /api", () => {
    expect(normalizeMinimaxApiBaseUrl("https://moj.minimax.si/SI/API")).toBe(
      "https://moj.minimax.si/SI/API/api"
    )
    expect(
      normalizeMinimaxApiBaseUrl("https://moj.minimax.si/SI/API/api/")
    ).toBe("https://moj.minimax.si/SI/API/api")
    expect(normalizeMinimaxApiBaseUrl("https://moj.minimax.si/SI/API///")).toBe(
      "https://moj.minimax.si/SI/API/api"
    )

    const withTokenUrl = assertMinimaxLiveConfig({
      MINIMAX_TOKEN_URL: "https://token.example/oauth",
      MINIMAX_AUTH_URL: "https://auth.example/oauth",
      MINIMAX_API_BASE_URL: "https://moj.minimax.si/SI/API",
    })
    expect(withTokenUrl.authUrl).toBe("https://token.example/oauth")
    expect(withTokenUrl.baseUrl).toBe("https://moj.minimax.si/SI/API/api")

    const withAuthFallback = assertMinimaxLiveConfig({
      MINIMAX_AUTH_URL: "https://auth.example/oauth",
    })
    expect(withAuthFallback.authUrl).toBe("https://auth.example/oauth")
  })

  it("sends SI-prefixed VATIdentificationNumber for B2B customers and rejects SubjectToVAT='D' without it", async () => {
    expect(normalizeVatIdentificationNumber("12345679")).toBe("SI12345679")
    expect(normalizeVatIdentificationNumber("si12345679")).toBe("SI12345679")

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "tok", expires_in: 3600 }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CountryId: 192, Code: "SI" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CurrencyId: 7, Code: "EUR" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CustomerId: 901 }),
      } as Response)

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig(FULL_LIVE_ENV),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    await expect(
      client.resolveCustomer({
        subjectToVat: "D",
        customerName: "Missing VAT d.o.o.",
      })
    ).rejects.toThrow(/VATIdentificationNumber/)

    const res = await client.resolveCustomer({
      taxNumber: "12345679",
      subjectToVat: "D",
      customerName: "Test d.o.o.",
      countryCode: "SI",
    })
    expect(res).toEqual({ customerId: 901, customerCode: "12345679" })

    const postCall = fetchMock.mock.calls[4] as [string, RequestInit]
    const postBody = JSON.parse(String(postCall[1].body)) as Record<
      string,
      unknown
    >
    expect(postBody.SubjectToVAT).toBe("D")
    expect(postBody.TaxNumber).toBe("12345679")
    expect(postBody.VATIdentificationNumber).toBe("SI12345679")
    expect(postBody.Country).toEqual({ ID: 192 })
    expect(postBody.Currency).toEqual({ ID: 7 })
  })

  it("creates missing service items using Name (not Title) and resolved Currency ID", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "tok", expires_in: 3600 }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CurrencyId: 7, Code: "EUR" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ItemId: 555 }),
      } as Response)

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig(FULL_LIVE_ENV),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const item = await client.resolveItem({
      code: "GEO-PDF",
      name: "Geopodatki – PDF analiza",
      priceEur: 29,
      vatRateId: 36,
    })
    expect(item).toEqual({ itemId: 555, code: "GEO-PDF" })

    const postCall = fetchMock.mock.calls[3] as [string, RequestInit]
    const postBody = JSON.parse(String(postCall[1].body)) as Record<
      string,
      unknown
    >
    expect(postBody.Name).toBe("Geopodatki – PDF analiza")
    expect(postBody.Title).toBeUndefined()
    expect(postBody.ItemType).toBe("S")
    expect(postBody.Currency).toEqual({ ID: 7 })
    expect(postBody.VatRate).toEqual({ ID: 36 })
  })

  it("resolveItem resolves and caches Currency EUR (ID 7) and VatRate N (ID 30) when vatRateId is omitted", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "tok", expires_in: 3600 }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CurrencyId: 7, Code: "EUR" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ VatRateId: 30, Code: "N" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ItemId: 556 }),
      } as Response)
      // Second item should reuse cached Currency and VatRate IDs
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ItemId: 557 }),
      } as Response)

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig(FULL_LIVE_ENV),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const item = await client.resolveItem({
      code: "geopodatki_order",
      name: "geopodatki.si digitalna storitev",
      priceEur: 19.9,
    })
    expect(item).toEqual({ itemId: 556, code: "geopodatki_order" })

    const postCall = fetchMock.mock.calls[4] as [string, RequestInit]
    const postBody = JSON.parse(String(postCall[1].body)) as Record<
      string,
      unknown
    >
    expect(postBody.Currency).toEqual({ ID: 7 })
    expect(postBody.VatRate).toEqual({ ID: 30 })

    const item2 = await client.resolveItem({
      code: "geopodatki_order_2",
      name: "geopodatki.si digitalna storitev 2",
      priceEur: 29.9,
    })
    expect(item2).toEqual({ itemId: 557, code: "geopodatki_order_2" })
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })

  it("resolveItem fails loudly when Currency, VatRate code, or vatRateId is explicitly invalid or missing in org", async () => {
    const fetchMock = vi
      .fn()
      // 0: token
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "tok", expires_in: 3600 }),
      } as Response)
      // 1: GEO-BAD-CUR -> GET /items/code 404 (throws on empty currency)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      // 2: GEO-BAD-VAT-CODE -> GET /items/code 404
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      // 3: GEO-BAD-VAT-CODE -> GET /currencies/code(EUR) 200 (throws on empty vatRateCode)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ CurrencyId: 7, Code: "EUR" }),
      } as Response)
      // 4: GEO-BAD-VAT-ID -> GET /items/code 404 (uses cached EUR, throws on vatRateId=0)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      // 5: GEO-MISSING-CUR -> GET /items/code 404
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "not found",
      } as Response)
      // 6: GEO-MISSING-CUR -> GET /currencies/code(ZZZ) returns empty object
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      } as Response)

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig(FULL_LIVE_ENV),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    await expect(
      client.resolveItem({
        code: "GEO-BAD-CUR",
        name: "Test item",
        priceEur: 19.9,
        currencyCode: " ".repeat(3),
      })
    ).rejects.toThrow(/Currency code/)

    await expect(
      client.resolveItem({
        code: "GEO-BAD-VAT-CODE",
        name: "Test item",
        priceEur: 19.9,
        vatRateCode: "",
      })
    ).rejects.toThrow(/VatRate code/)

    await expect(
      client.resolveItem({
        code: "GEO-BAD-VAT-ID",
        name: "Test item",
        priceEur: 19.9,
        vatRateId: 0,
      })
    ).rejects.toThrow(/vatRateId/)

    await expect(
      client.resolveItem({
        code: "GEO-MISSING-CUR",
        name: "Test item",
        priceEur: 19.9,
        currencyCode: "ZZZ",
      })
    ).rejects.toThrow(/currency 'ZZZ'/)
  })

  it("normalizes negative proration lines to negative Quantity + positive Price and includes InvoiceType/ReportTemplate/Item", async () => {
    expect(
      normalizeMinimaxInvoiceLine({ quantity: 1, unitPriceEur: -20 })
    ).toEqual({ quantity: -1, price: 20 })
    expect(
      normalizeMinimaxInvoiceLine({ quantity: -2, unitPriceEur: 15 })
    ).toEqual({ quantity: -2, price: 15 })
    expect(
      normalizeMinimaxInvoiceLine({ quantity: 1, unitPriceEur: 50 })
    ).toEqual({ quantity: 1, price: 50 })

    let capturedInvoiceBody: null | {
      DateIssued: string
      DateTransaction: string
      DateDue: string
      AddresseeName: string
      AddresseeAddress: string
      AddresseePostalCode: string
      AddresseeCity: string
      AddresseeCountry: { ID: number }
      Currency: { ID: number }
      PricesOnInvoice: string
      InvoiceType: string
      IssuedInvoiceReportTemplate: { ID: number }
      IssuedInvoicePaymentMethods?: {
        PaymentMethod: { ID: number }
        Amount: number
      }[]
      IssuedInvoiceRows: {
        Item: { ID: number }
        Quantity: number
        UnitOfMeasurement: string
        Price: number
        VatRate: { ID: number }
      }[]
    } = null

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return {
          ok: true,
          json: async () => ({ access_token: "tok", expires_in: 3600 }),
        } as Response
      }
      if (url.includes("/currencies/code(EUR)")) {
        return { ok: true, json: async () => ({ CurrencyId: 9 }) } as Response
      }
      if (url.includes("/vatrates/code(N)")) {
        return { ok: true, json: async () => ({ VatRateId: 33 }) } as Response
      }
      if (url.includes("/countries/code(SI)")) {
        return { ok: true, json: async () => ({ CountryId: 200 }) } as Response
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return {
          ok: true,
          json: async () => ({
            Rows: [
              { PaymentMethodId: 71, Type: "K", Default: "D" },
              { PaymentMethodId: 72, Type: "T", Default: "D" },
            ],
          }),
        } as Response
      }
      if (url.includes("/items/code(GEO-UPG-PROPLUS)")) {
        return { ok: true, json: async () => ({ ItemId: 101 }) } as Response
      }
      if (url.includes("/items/code(GEO-CR-PRO)")) {
        return { ok: true, json: async () => ({ ItemId: 102 }) } as Response
      }
      if (url.endsWith("/issuedinvoices")) {
        capturedInvoiceBody = JSON.parse(
          String(init?.body)
        ) as typeof capturedInvoiceBody

        return {
          ok: true,
          json: async () => ({ IssuedInvoiceId: 7001, RowVersion: "rv-7001" }),
        } as Response
      }
      if (url.includes("issueAndGeneratepdf")) {
        return {
          ok: true,
          json: async () => ({
            IssuedInvoiceId: 7001,
            InvoiceNumber: "SEPA-2026-0001",
          }),
        } as Response
      }
      throw new Error(`Unexpected URL: ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        ...FULL_LIVE_ENV,
        MINIMAX_REPORT_TEMPLATE_ID_IR: "2203597",
        MINIMAX_REPORT_TEMPLATE_ID_UP: "2203598",
      }),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    await client.addIssuedInvoiceAndFiscalize({
      paymentMethod: "bank_transfer",
      customerId: 777,
      payload: {
        invoiceNumber: "SEPA-2026-0001",
        issuedAt: "2026-12-22T10:00:00Z",
        customerName: "Test d.o.o.",
        customerTaxNumber: "12345679",
        taxRegime: "non_vat",
        vatRate: null,
        taxClause: "DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1.",
        totalEur: 30,
        eorCode: null,
        lines: [
          {
            sku: "GEO-UPG-PROPLUS",
            description: "Nadgradnja: Pro+ (sorazmerni del)",
            quantity: 1,
            unitPriceEur: 50,
            lineTotalEur: 50,
          },
          {
            sku: "GEO-CR-PRO",
            description: "Dobropis: neizkoriščeni del Pro",
            quantity: 1,
            unitPriceEur: -20,
            lineTotalEur: -20,
          },
        ],
      },
    })

    expect(capturedInvoiceBody).not.toBeNull()
    const invoiceBody = capturedInvoiceBody!
    expect(invoiceBody.InvoiceType).toBe("R")
    expect(invoiceBody.DateIssued).toBe("2026-12-22")
    expect(invoiceBody.DateTransaction).toBe("2026-12-22")
    expect(invoiceBody.DateDue).toBe("2026-12-22")
    expect(invoiceBody.AddresseeName).toBe("Test d.o.o.")
    expect(invoiceBody.AddresseeAddress).toBe("Neznan")
    expect(invoiceBody.AddresseePostalCode).toBe("1000")
    expect(invoiceBody.AddresseeCity).toBe("Ljubljana")
    expect(invoiceBody.AddresseeCountry).toEqual({ ID: 200 })
    expect(invoiceBody.Currency).toEqual({ ID: 9 })
    expect(invoiceBody.PricesOnInvoice).toBe("N")
    expect(invoiceBody.IssuedInvoiceReportTemplate).toEqual({ ID: 2203598 })
    expect(invoiceBody.IssuedInvoicePaymentMethods).toEqual([
      { PaymentMethod: { ID: 72 }, Amount: 30, AlreadyPaid: "D" },
    ])
    expect(invoiceBody.IssuedInvoiceRows[0]).toMatchObject({
      Item: { ID: 101 },
      Quantity: 1,
      UnitOfMeasurement: "kos",
      Price: 50,
      VatRate: { ID: 33 },
    })
    expect(invoiceBody.IssuedInvoiceRows[1]).toMatchObject({
      Item: { ID: 102 },
      Quantity: -1,
      UnitOfMeasurement: "kos",
      Price: 20,
      VatRate: { ID: 33 },
    })
  })

  it("parses 201 Created Location header with empty body, auto-creates B2C-GENERIC-SI, and preserves long error messages", async () => {
    let createdB2cBody: Record<string, unknown> | null = null
    let createdDraftBody: Record<string, unknown> | null = null

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return Response.json(
          { access_token: "tok", expires_in: 3600 },
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      if (url.includes("/customers/code(B2C-GENERIC-SI)")) {
        return new Response("not found", { status: 404 })
      }
      if (url.includes("/countries/code(SI)")) {
        return Response.json({ CountryId: 199 }, { status: 200 })
      }
      if (url.includes("/currencies/code(EUR)")) {
        return Response.json({ CurrencyId: 8 }, { status: 200 })
      }
      if (url.includes("/vatrates/code(N)")) {
        return Response.json({ VatRateId: 35 }, { status: 200 })
      }
      if (url.includes("/report-templates?PageSize=50")) {
        return Response.json(
          {
            Rows: [
              { ReportTemplateId: 9001, DisplayType: "IR", Default: "D" },
              { ReportTemplateId: 9002, DisplayType: "PR", Default: "D" },
              { ReportTemplateId: 9003, DisplayType: "DP", Default: "D" },
            ],
          },
          { status: 200 }
        )
      }
      if (url.includes("/paymentMethods?PageSize=50")) {
        return Response.json(
          {
            Rows: [
              { PaymentMethodId: 81, Type: "K", Default: "D" },
              { PaymentMethodId: 82, Type: "T", Default: "D" },
            ],
          },
          { status: 200 }
        )
      }
      if (url.endsWith("/customers") && init?.method === "POST") {
        createdB2cBody = JSON.parse(String(init.body)) as Record<
          string,
          unknown
        >

        return new Response("", {
          status: 201,
          headers: {
            location:
              "https://moj.minimax.si/SI/API/api/orgs/12345/customers/553199",
          },
        })
      }
      if (url.includes("/items/code(pdf_report)")) {
        return new Response("not found", { status: 404 })
      }
      if (url.endsWith("/items") && init?.method === "POST") {
        return new Response("", {
          status: 201,
          headers: {
            location:
              "https://moj.minimax.si/SI/API/api/orgs/12345/items/88801",
          },
        })
      }
      if (url.endsWith("/issuedinvoices") && init?.method === "POST") {
        createdDraftBody = JSON.parse(String(init.body)) as Record<
          string,
          unknown
        >

        return new Response("", {
          status: 201,
          headers: {
            location:
              "https://moj.minimax.si/SI/API/api/orgs/12345/issuedinvoices/44402",
          },
        })
      }
      if (url.includes("/report-templates") && url.includes("fail")) {
        return new Response("E".repeat(600), { status: 400 })
      }
      throw new Error(`Unexpected URL: ${url}`)
    })

    const client = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig({
        ...FULL_LIVE_ENV,
        MINIMAX_DRAFT_ONLY: "true",
      }),
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "WEB1-2026-DRAFT",
      issuedAt: "2026-12-30T10:00:00Z",
      customerName: "Končni kupec",
      lines: [
        {
          sku: "pdf_report",
          description: "PDF poročilo",
          quantity: 1,
          unitPriceEur: 14.9,
        },
      ],
    })

    const draft = await client.addDraftIssuedInvoice({
      payload,
      paymentMethod: "card",
      externalRef: "order-201-test",
    })
    expect(draft.invoiceId).toBe(44402)
    expect(draft.customerCode).toBe("B2C-GENERIC-SI")
    expect(createdB2cBody).toMatchObject({
      Code: "B2C-GENERIC-SI",
      Name: "Končni kupec",
      Address: "Neznan",
      PostalCode: "1000",
      City: "Ljubljana",
      Country: { ID: 199 },
      Currency: { ID: 8 },
      SubjectToVAT: "N",
      Usage: "D",
    })
    expect(createdDraftBody).toMatchObject({
      Customer: { ID: 553199 },
      DateIssued: "2026-12-30",
      DateTransaction: "2026-12-30",
      DateDue: "2026-12-30",
      AddresseeName: "Končni kupec",
      AddresseeAddress: "Neznan",
      AddresseePostalCode: "1000",
      AddresseeCity: "Ljubljana",
      AddresseeCountry: { ID: 199 },
      Currency: { ID: 8 },
      InvoiceType: "R",
      IssuedInvoiceReportTemplate: { ID: 9001 },
      PricesOnInvoice: "N",
      IssuedInvoicePaymentMethods: [
        { PaymentMethod: { ID: 81 }, Amount: 14.9, AlreadyPaid: "D" },
      ],
    })

    expect(await client.resolveReportTemplateId("PR")).toBe(9002)
    expect(await client.resolveReportTemplateId("DP")).toBe(9003)

    // Verify error snippet truncation preserves > 240 chars (up to 1000 chars)
    const longErr = "X".repeat(600)
    const errClient = new MinimaxClient({
      enabled: true,
      config: assertMinimaxLiveConfig(FULL_LIVE_ENV),
      fetchFn: vi.fn(async (url: string) => {
        if (url.includes("/oauth20/token")) {
          return Response.json(
            { access_token: "tok", expires_in: 3600 },
            { status: 200 }
          )
        }

        return new Response(longErr, { status: 400 })
      }) as unknown as typeof fetch,
    })
    await expect(errClient.ping()).resolves.toMatchObject({
      ok: false,
      detail: expect.stringContaining(longErr),
    })
  })
})
