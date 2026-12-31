import { describe, expect, it } from "vitest"

import {
  acquireMinimaxTokenSingleFlight,
  allocateNextInvoiceNumber,
  assertZdavprEorGate,
  MinimaxClient,
  NON_VAT_INVOICE_CLAUSE,
  NonVatInvoiceRenderer,
  runNightlySequenceReconciliation,
} from "../index.js"

describe("mod-accounting-minimax non-VAT, circuit breaker & sequence", () => {
  it("allocates gap-free invoice numbers via SELECT ... FOR UPDATE", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("FOR UPDATE")) {
          return { rows: [{ next_number: 42 } as T] }
        }

        return { rows: [] }
      },
    }

    const num = await allocateNextInvoiceNumber(mockSql, "GP", 2026)
    expect(num).toBe("GP-2026-000042")
    expect(queries.some((q) => q.includes("FOR UPDATE"))).toBe(true)
  })

  it("renders non-VAT invoice payload with zero VAT breakdown and required clause", () => {
    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000042",
      customerName: "Geo Studio d.o.o.",
      customerTaxNumber: "12345678",
      lines: [
        {
          sku: "bundle_pdf_dxf",
          description: "Poročilo o nepremičnini + DXF",
          quantity: 1,
          unitPriceEur: 19.9,
        },
      ],
    })

    expect(payload.taxRegime).toBe("non_vat")
    expect(payload.vatRate).toBeNull()
    expect(payload.taxClause).toBe(NON_VAT_INVOICE_CLAUSE)
    expect(payload.totalEur).toBe(19.9)
  })

  it("enforces ZDavPR EOR gate on card payments and switches Tier A -> Tier B at 900 calls", async () => {
    const client = new MinimaxClient({ enabled: false })
    const renderer = new NonVatInvoiceRenderer()

    const cardNoEor = renderer.render({
      invoiceNumber: "GP-2026-000042",
      customerName: "Ana Novak",
      lines: [
        {
          sku: "pdf_report",
          description: "Poročilo",
          quantity: 1,
          unitPriceEur: 14.9,
        },
      ],
    })
    expect(() =>
      assertZdavprEorGate({
        paymentMethod: "card",
        eorCode: cardNoEor.eorCode,
      })
    ).toThrow("ZDavPR EOR gate")

    const cardWithEor = { ...cardNoEor, eorCode: "FURS-EOR-123456" }
    const tierA = await client.issueInvoice(cardWithEor, {
      paymentMethod: "card",
      callsLast24h: 120,
    })
    expect(tierA).toEqual({
      mode: "sandbox_noop",
      tier: "tier_a_direct",
      apiCallsPlanned: 2,
      invoiceNumber: "GP-2026-000042",
      synced: false,
      postingKind: "IssuedInvoice",
    })

    const tierB = await client.issueInvoice(cardWithEor, {
      paymentMethod: "card",
      callsLast24h: 900,
    })
    expect(tierB).toEqual({
      mode: "sandbox_noop",
      tier: "tier_b_aggregate_posting",
      apiCallsPlanned: 1,
      invoiceNumber: "GP-2026-000042",
      synced: false,
      postingKind: "IssuedInvoicePosting",
    })
  })

  it("protects OAuth2 token refresh with pg_try_advisory_lock and detects sequence gaps", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("pg_try_advisory_lock")) {
          return { rows: [{ locked: true } as T] }
        }
        if (text.includes("FOR UPDATE")) {
          return { rows: [{ next_number: 5 } as T] }
        }

        return { rows: [] }
      },
    }

    const tokenRes = await acquireMinimaxTokenSingleFlight(
      mockSql,
      async () => ({
        accessToken: "tok-123",
        expiresInSec: 3600,
      })
    )
    expect(tokenRes).toEqual({ acquiredLock: true, accessToken: "tok-123" })
    expect(queries.some((q) => q.includes("pg_advisory_unlock"))).toBe(true)

    const recon = await runNightlySequenceReconciliation(
      mockSql,
      "GP",
      [1, 2, 4]
    )
    expect(recon.ok).toBe(false)
    expect(recon.missingNumbers).toEqual([3])
  })

  it("renders partial-discount promo invoice with negative discount line and cent-exact non-negative total", () => {
    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000099",
      customerName: "Marko Kovač",
      lines: [
        {
          sku: "bundle_pdf_dxf",
          description: "Paket PDF + DXF",
          quantity: 1,
          unitPriceEur: 19.9,
        },
        {
          sku: "promo_TEST20",
          description: "Popust (TEST20 - 20 %)",
          quantity: 1,
          unitPriceEur: -3.98,
        },
      ],
    })

    expect(payload.taxRegime).toBe("non_vat")
    expect(payload.vatRate).toBeNull()
    expect(payload.lines[1]?.unitPriceEur).toBe(-3.98)
    expect(payload.lines[1]?.lineTotalEur).toBe(-3.98)
    expect(payload.totalEur).toBe(15.92)

    expect(() =>
      renderer.render({
        invoiceNumber: "GP-2026-000100",
        customerName: "Marko Kovač",
        lines: [
          {
            sku: "bundle_pdf_dxf",
            description: "Paket PDF + DXF",
            quantity: 1,
            unitPriceEur: 19.9,
          },
          {
            sku: "promo_OVER",
            description: "Prevelik popust",
            quantity: 1,
            unitPriceEur: -25,
          },
        ],
      })
    ).toThrow()
  })

  it("fetches GET /issuedinvoices/{id} for RowVersion when POST /issuedinvoices returns 201 with an empty body", async () => {
    const calls: { method: string; url: string }[] = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      const method = init?.method ?? "GET"
      calls.push({ method, url })

      if (url.includes("/AUT/oauth20/token")) {
        return Response.json({ access_token: "tok-test", expires_in: 3600 })
      }
      if (method === "GET" && url.includes("/customers/code(")) {
        return Response.json({ CustomerId: 1001 })
      }
      if (method === "GET" && url.includes("/currencies/code(")) {
        return Response.json({ CurrencyId: 1 })
      }
      if (method === "GET" && url.includes("/vatrates/code(")) {
        return Response.json({ VatRateId: 2 })
      }
      if (method === "GET" && url.includes("/countries/code(")) {
        return Response.json({ CountryId: 3 })
      }
      if (method === "GET" && url.includes("/paymentMethods?PageSize=50")) {
        return Response.json({
          Rows: [{ PaymentMethodId: 4, Type: "K", Default: "D" }],
        })
      }
      if (method === "GET" && url.includes("/items/code(")) {
        return Response.json({ ItemId: 50 })
      }
      if (method === "POST" && url.endsWith("/issuedinvoices")) {
        return new Response("", {
          status: 201,
          headers: {
            location:
              "https://moj.minimax.si/SI/API/api/orgs/118512/issuedinvoices/54485099",
          },
        })
      }
      if (method === "GET" && url.endsWith("/issuedinvoices/54485099")) {
        return Response.json({
          IssuedInvoiceId: 54485099,
          RowVersion: "rv-abc/123==",
        })
      }
      if (
        method === "PUT" &&
        url.includes("/issuedinvoices/54485099/actions/issueAndGeneratepdf")
      ) {
        expect(url).toContain("?rowVersion=rv-abc%2F123%3D%3D")

        return Response.json({
          IssuedInvoiceId: 54485099,
          InvoiceNumber: "IR-1-2026",
          ZOI: "zoi-test",
          EOR: "eor-test",
          PdfBytesBase64: "JVBERi0xLjQK",
        })
      }

      return new Response("Not found", { status: 404 })
    }

    const client = new MinimaxClient({
      enabled: true,
      fetchFn: mockFetch,
      getRetryDelaysMs: [0],
      config: {
        enabled: true,
        paymentMode: "live",
        minimaxEnv: "live",
        draftOnly: false,
        baseUrl: "https://moj.minimax.si/SI/API/api",
        authUrl: "https://moj.minimax.si/SI/AUT/oauth20/token",
        clientId: "cid",
        clientSecret: "csecret",
        username: "user",
        password: "pwd",
        orgId: "118512",
        reportTemplateIdIr: "2207147",
        reportTemplateIdUp: "",
        reportTemplateIdDp: "2207149",
        numberingIdFiscal: "65262",
        numberingIdSepa: "65263",
        numberingIdCreditFiscal: "65400",
        numberingIdCreditSepa: "65401",
        businessPremiseId: "",
        cashRegisterId: "",
        employeeId: "63414",
      },
    })

    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000101",
      customerName: "Test Kupec",
      lines: [
        {
          sku: "smoke_test",
          description: "TEHNICNI TEST - STORNO",
          quantity: 1,
          unitPriceEur: 0.01,
        },
      ],
    })

    const result = await client.addIssuedInvoiceAndFiscalize({
      payload,
      paymentMethod: "card",
    })

    expect(result.invoiceId).toBe(54485099)
    expect(result.invoiceNumber).toBe("IR-1-2026")
    expect(result.zoi).toBe("zoi-test")
    expect(result.eor).toBe("eor-test")

    const postIdx = calls.findIndex(
      (c) => c.method === "POST" && c.url.endsWith("/issuedinvoices")
    )
    const getIdx = calls.findIndex(
      (c) => c.method === "GET" && c.url.endsWith("/issuedinvoices/54485099")
    )
    const putIdx = calls.findIndex(
      (c) =>
        c.method === "PUT" &&
        c.url.includes("/issuedinvoices/54485099/actions/issueAndGeneratepdf")
    )
    expect(postIdx).toBeGreaterThanOrEqual(0)
    expect(getIdx).toBeGreaterThan(postIdx)
    expect(putIdx).toBeGreaterThan(getIdx)
  })

  it("unwraps { Data, ValidationMessages } envelopes, accepts Status='I' without JSON EOR, and clears payment methods on 409", async () => {
    let dpIssueAttempts = 0
    let clearedPaymentMethods = false

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()

      if (url.includes("/AUT/oauth20/token")) {
        return Response.json({ access_token: "tok-test", expires_in: 3600 })
      }
      const method = init?.method ?? "GET"
      if (method === "GET" && url.endsWith("/issuedinvoices/54485044")) {
        return Response.json({
          IssuedInvoiceId: 54485044,
          Status: "I",
          InvoiceNumber: 1,
          RowVersion: "rv-ir-1",
        })
      }
      if (
        method === "PUT" &&
        url.includes("/issuedinvoices/54485044/actions/copytocreditnote")
      ) {
        return Response.json({
          ValidationMessages: [],
          Data: {
            IssuedInvoiceId: 54485064,
            RowVersion: "rv-dp-1",
          },
        })
      }
      if (method === "GET" && url.endsWith("/issuedinvoices/54485064")) {
        return Response.json({
          IssuedInvoiceId: 54485064,
          Status: "O",
          RowVersion: clearedPaymentMethods ? "rv-dp-3" : "rv-dp-1",
          IssuedInvoicePaymentMethods: clearedPaymentMethods
            ? []
            : [{ PaymentMethod: { ID: 121076 }, Amount: -0.01 }],
        })
      }
      if (method === "PUT" && url.endsWith("/issuedinvoices/54485064")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          IssuedInvoicePaymentMethods?: unknown[]
        }
        if (
          Array.isArray(body.IssuedInvoicePaymentMethods) &&
          body.IssuedInvoicePaymentMethods.length === 0
        ) {
          clearedPaymentMethods = true
        }

        return Response.json({
          ValidationMessages: [],
          Data: {
            RowVersion: clearedPaymentMethods ? "rv-dp-3" : "rv-dp-2",
          },
        })
      }
      if (
        method === "PUT" &&
        url.includes("/issuedinvoices/54485064/actions/issueAndGeneratepdf")
      ) {
        dpIssueAttempts += 1
        if (dpIssueAttempts === 1) {
          return Response.json(
            {
              ValidationMessages: [
                {
                  Message:
                    "Izbran način plačila je lahko določen le, če je izbrano številčenje, ki omogoča davčno potrjevanje",
                },
              ],
              Data: null,
            },
            { status: 409 }
          )
        }

        return Response.json({
          ValidationMessages: [],
          Data: {
            IssuedInvoiceId: 54485064,
            Status: "I",
            InvoiceNumber: 1,
            AttachmentData: "JVBERi0xLjQ=",
          },
        })
      }
      if (
        method === "PUT" &&
        url.includes("/issuedinvoices/54485044/actions/generatepdf")
      ) {
        return Response.json({
          ValidationMessages: [],
          data: {
            attachmentData: "JVBERi0xLjQ=",
          },
        })
      }

      return new Response("Not found", { status: 404 })
    }

    const client = new MinimaxClient({
      enabled: true,
      fetchFn: mockFetch,
      getRetryDelaysMs: [0],
      config: {
        enabled: true,
        paymentMode: "live",
        minimaxEnv: "live",
        draftOnly: false,
        baseUrl: "https://moj.minimax.si/SI/API/api",
        authUrl: "https://moj.minimax.si/SI/AUT/oauth20/token",
        clientId: "cid",
        clientSecret: "csecret",
        username: "user",
        password: "pwd",
        orgId: "118512",
        reportTemplateIdIr: "2207147",
        reportTemplateIdUp: "",
        reportTemplateIdDp: "2207149",
        numberingIdFiscal: "65262",
        numberingIdSepa: "65398",
        numberingIdCreditFiscal: "65400",
        numberingIdCreditSepa: "65399",
        businessPremiseId: "",
        cashRegisterId: "",
        employeeId: "63414",
      },
    })

    const creditNote = await client.copyToCreditNote({
      originalInvoiceId: 54485044,
      paymentMethod: "card",
      isFullRefund: true,
    })

    expect(dpIssueAttempts).toBe(2)
    expect(clearedPaymentMethods).toBe(true)
    expect(creditNote.creditNoteInvoiceId).toBe(54485064)
    expect(creditNote.creditNoteNumber).toBe("1")
    expect(creditNote.pdfBase64).toBe("JVBERi0xLjQ=")

    const irPdf = await client.generateIssuedInvoicePdf(54485044, "rv-ir-1")
    expect(irPdf).toBe("JVBERi0xLjQ=")
  })

  it("still enforces ZDavPR EOR gate when card invoice is not Status='I' and lacks EOR", async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()

      if (url.includes("/AUT/oauth20/token")) {
        return Response.json({ access_token: "tok-test", expires_in: 3600 })
      }
      const method = init?.method ?? "GET"
      if (method === "GET" && url.endsWith("/issuedinvoices/999")) {
        return Response.json({
          IssuedInvoiceId: 999,
          Status: "O",
          RowVersion: "rv-draft",
        })
      }
      if (
        method === "PUT" &&
        url.includes("/issuedinvoices/999/actions/issueAndGeneratepdf")
      ) {
        return Response.json({
          ValidationMessages: [],
          Data: {
            IssuedInvoiceId: 999,
            Status: "O",
            EOR: null,
          },
        })
      }

      return new Response("Not found", { status: 404 })
    }

    const client = new MinimaxClient({
      enabled: true,
      fetchFn: mockFetch,
      getRetryDelaysMs: [0],
      config: {
        enabled: true,
        paymentMode: "live",
        minimaxEnv: "live",
        draftOnly: false,
        baseUrl: "https://moj.minimax.si/SI/API/api",
        authUrl: "https://moj.minimax.si/SI/AUT/oauth20/token",
        clientId: "cid",
        clientSecret: "csecret",
        username: "user",
        password: "pwd",
        orgId: "118512",
        reportTemplateIdIr: "2207147",
        reportTemplateIdUp: "",
        reportTemplateIdDp: "2207149",
        numberingIdFiscal: "65262",
        numberingIdSepa: "65398",
        numberingIdCreditFiscal: "65400",
        numberingIdCreditSepa: "65399",
        businessPremiseId: "",
        cashRegisterId: "",
        employeeId: "63414",
      },
    })

    await expect(
      client.issueExistingInvoiceAndFiscalize({
        invoiceId: 999,
        paymentMethod: "card",
        rowVersion: "rv-draft",
      })
    ).rejects.toThrow("ZDavPR EOR gate")
  })
})
