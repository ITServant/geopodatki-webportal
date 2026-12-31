import { afterEach, describe, expect, it, vi } from "vitest"

import { processMinimaxAccountingOutbox } from "../minimax-outbox-worker.js"
import { archiveInvoicePdfToS3 } from "../s3-invoice-archive.js"

const ORIGINAL_ENV = { ...process.env }

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!Object.hasOwn(ORIGINAL_ENV, key)) {
      delete process.env[key]
    }
  }
  Object.assign(process.env, ORIGINAL_ENV)
}

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: async () => body,
  } as unknown as Response
}

const VALID_PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
// eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target lacks Uint8Array.prototype.toBase64
const VALID_PDF_BASE64 = VALID_PDF_BYTES.toString("base64")

describe("STAR-105 — Minimax live readiness (S3 archival & lookupByExternalRef)", () => {
  afterEach(() => {
    restoreEnv()
  })

  it("archiveInvoicePdfToS3 returns s3_unconfigured when credentials are missing", async () => {
    const res = await archiveInvoicePdfToS3(
      {
        objectKey: "invoices/2026/WEB1-2026-000001.pdf",
        pdfBytes: VALID_PDF_BYTES,
        invoiceNumber: "WEB1-2026-000001",
        orderId: "11111111-1111-4111-8111-111111111111",
      },
      { env: {} }
    )
    expect(res.archived).toBe(false)
    expect(res.reason).toBe("s3_unconfigured")
    expect(res.objectKey).toBeNull()
  })

  it("archiveInvoicePdfToS3 rejects non-PDF buffers before uploading", async () => {
    const fetchFn = vi.fn()
    const res = await archiveInvoicePdfToS3(
      {
        objectKey: "invoices/2026/WEB1-2026-000001.pdf",
        pdfBytes: Buffer.from("not-a-pdf"),
        invoiceNumber: "WEB1-2026-000001",
        orderId: "11111111-1111-4111-8111-111111111111",
      },
      {
        env: {
          S3_ENDPOINT: "https://s3.example.test",
          S3_ACCESS_KEY_ID: "ak",
          S3_SECRET_ACCESS_KEY: "sk",
        },
        fetchFn,
      }
    )
    expect(res.archived).toBe(false)
    expect(res.reason).toBe("invalid_pdf")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("archiveInvoicePdfToS3 uploads with SigV4 headers to deterministic bucket/key path", async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200 }) as Response)
    const res = await archiveInvoicePdfToS3(
      {
        objectKey: "invoices/2026/WEB1-2026-000001.pdf",
        pdfBytes: VALID_PDF_BYTES,
        invoiceNumber: "WEB1-2026-000001",
        orderId: "11111111-1111-4111-8111-111111111111",
      },
      {
        env: {
          S3_ENDPOINT: "https://s3.example.test",
          S3_REGION: "eu-central-1",
          S3_EXPORTS_BUCKET: "geopodatki-exports",
          S3_ACCESS_KEY_ID: "ak-test",
          S3_SECRET_ACCESS_KEY: "sk-test",
        },
        fetchFn: fetchFn as unknown as typeof fetch,
        now: new Date("2026-12-28T10:00:00.000Z"),
      }
    )
    expect(res.archived).toBe(true)
    expect(res.objectKey).toBe("invoices/2026/WEB1-2026-000001.pdf")
    expect(res.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(url).toBe(
      "https://s3.example.test/geopodatki-exports/invoices/2026/WEB1-2026-000001.pdf"
    )
    expect(init.method).toBe("PUT")
    const headers = init.headers as Record<string, string>
    expect(headers["content-type"]).toBe("application/pdf")
    expect(headers.authorization).toContain(
      "AWS4-HMAC-SHA256 Credential=ak-test/"
    )
    expect(headers["x-amz-content-sha256"]).toBe(res.sha256)
  })

  it("processMinimaxAccountingOutbox reuses existing invoice via lookupByExternalRef on retry and stores pdf_object_key only when archived", async () => {
    process.env.PAYMENT_MODE = "live"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "live"
    process.env.MINIMAX_DRAFT_ONLY = "false"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "118512"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"
    process.env.INVOICE_LINK_SECRET = "test-invoice-link-secret-32-chars"

    const orderId = "22222222-2222-4222-8222-222222222222"
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (
        init?.method === "GET" &&
        url.toLowerCase().includes("searchstring=")
      ) {
        return jsonResponse({
          Rows: [
            {
              IssuedInvoiceId: 88,
              InvoiceNumber: "WEB1-2026-000088",
              ZOI: "ZOI-88",
              EOR: "EOR-88",
              PdfBytesBase64: VALID_PDF_BASE64,
              Notes: `DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1. [ref:${orderId}]`,
            },
          ],
        })
      }
      throw new Error(
        `Unexpected call (double-issue guard): ${init?.method} ${url}`
      )
    })

    const queries: { sql: string; params: readonly unknown[] }[] = []
    const sql = vi.fn(async (text: string, params: readonly unknown[] = []) => {
      if (text.includes("SELECT ab.id")) {
        return [
          {
            id: "outbox-retry-1",
            order_id: orderId,
            idempotency_key: "idem-retry-1",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "19.90",
            eor_code: "EOR-88",
            zois_code: "ZOI-88",
            attempts: 1,
            is_test_mode: false,
            external_ref: orderId,
            external_request_started_at: "2026-12-28T09:00:00.000Z",
            billing_snapshot_json: { legalName: "Kupec d.o.o." },
            buyer_email: "kupec@example.com",
          },
        ]
      }
      queries.push({ sql: text, params })

      return []
    })

    const archivePdf = vi.fn(async () => ({
      archived: false,
      objectKey: null,
      sha256: null,
      reason: "upload_failed" as const,
      httpStatus: 500,
    }))
    const warn = vi.fn()

    const result = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      archivePdf,
      logger: { info: vi.fn(), warn },
    })

    expect(result.synced).toBe(1)
    expect(result.failed).toBe(0)
    expect(archivePdf).toHaveBeenCalledTimes(1)
    const insert = queries.find((q) =>
      q.sql.includes("INSERT INTO accounting.issued_invoice")
    )
    expect(insert).toBeDefined()
    // Must store NULL rather than a dangling S3 key when archival failed
    expect(insert?.params[6]).toBeNull()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Failed to durably archive Minimax invoice PDF"),
      expect.objectContaining({ reason: "upload_failed", httpStatus: 500 })
    )
  })

  it("processMinimaxAccountingOutbox fetches PDF bytes and backfills pdf_object_key on retry when lookup omits PdfBytesBase64", async () => {
    process.env.PAYMENT_MODE = "live"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "live"
    process.env.MINIMAX_DRAFT_ONLY = "false"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "118512"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"
    process.env.INVOICE_LINK_SECRET = "test-invoice-link-secret-32-chars"

    const orderId = "33333333-3333-4333-8333-333333333333"
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (
        init?.method === "GET" &&
        url.toLowerCase().includes("searchstring=")
      ) {
        return jsonResponse({
          Rows: [
            {
              IssuedInvoiceId: 99,
              InvoiceNumber: "WEB1-2026-000099",
              ZOI: "ZOI-99",
              EOR: "EOR-99",
              PdfBytesBase64: null,
              Notes: `DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1. [ref:${orderId}]`,
            },
          ],
        })
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/99")) {
        return jsonResponse({
          IssuedInvoiceId: 99,
          InvoiceNumber: "WEB1-2026-000099",
          PdfBytesBase64: VALID_PDF_BASE64,
        })
      }
      throw new Error(
        `Unexpected call (double-issue guard): ${init?.method} ${url}`
      )
    })

    const queries: { sql: string; params: readonly unknown[] }[] = []
    const sql = vi.fn(async (text: string, params: readonly unknown[] = []) => {
      if (text.includes("SELECT ab.id")) {
        return [
          {
            id: "outbox-retry-2",
            order_id: orderId,
            idempotency_key: "idem-retry-2",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "19.90",
            eor_code: "EOR-99",
            zois_code: "ZOI-99",
            attempts: 1,
            is_test_mode: false,
            external_ref: orderId,
            external_request_started_at: "2026-12-28T09:00:00.000Z",
            billing_snapshot_json: { legalName: "Kupec d.o.o." },
            buyer_email: "kupec@example.com",
          },
        ]
      }
      if (text.includes("SELECT pdf_object_key")) {
        return [{ pdf_object_key: null }]
      }
      queries.push({ sql: text, params })

      return []
    })

    const archivePdf = vi.fn(async (req) => ({
      archived: true,
      objectKey: req.objectKey,
      sha256: "abc123",
    }))

    const result = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      archivePdf,
      logger: { info: vi.fn(), warn: vi.fn() },
    })

    expect(result.synced).toBe(1)
    expect(archivePdf).toHaveBeenCalledTimes(1)
    const insert = queries.find((q) =>
      q.sql.includes("INSERT INTO accounting.issued_invoice")
    )
    expect(insert).toBeDefined()
    expect(insert?.params[6]).toMatch(
      /^invoices\/\d{4}\/WEB1-2026-000099\.pdf$/
    )
  })

  it("STAR-130: retry after a post-creation failure persists minimax_external_id immediately and reuses existing [ref:<orderId>] invoice without calling POST /issuedinvoices again", async () => {
    process.env.PAYMENT_MODE = "test"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "test"
    process.env.MINIMAX_DRAFT_ONLY = "true"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "246370"

    const orderId = "99ae52b7-f872-455f-adda-d0551b565975"
    let postCount = 0
    let failDraftFinalizeOnce = true
    let persistedExternalId: string | null = null
    let persistedOrgId: string | null = null
    let currentAttempts = 0

    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (
        init?.method === "GET" &&
        url.toLowerCase().includes("searchstring=")
      ) {
        if (postCount === 0) {
          return jsonResponse({ Rows: [] })
        }

        return jsonResponse({
          Rows: [
            {
              IssuedInvoiceId: 54473037,
              InvoiceNumber: "WEB1-2026-99AE52",
              Notes: `DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1. [ref:${orderId}]`,
            },
          ],
        })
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
        postCount += 1

        return jsonResponse({ IssuedInvoiceId: 54473037 })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const sql = vi.fn(async (text: string, params: readonly unknown[] = []) => {
      if (text.includes("SELECT ab.id")) {
        return [
          {
            id: "94be0678-a849-4f58-be87-022ed7a5ea74",
            order_id: orderId,
            idempotency_key: "idem-99ae52b7",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "39.90",
            eor_code: null,
            zois_code: null,
            attempts: currentAttempts,
            is_test_mode: true,
            external_ref: orderId,
            external_request_started_at: null,
            minimax_external_id: persistedExternalId,
            minimax_org_id: persistedOrgId,
            billing_snapshot_json: { legalName: "Končni kupec" },
            sku: "bundle_pdf_dxf",
            product_name_sl: "Komplet (PDF + DXF/GPKG)",
          },
        ]
      }
      if (text.includes("SET minimax_external_id = COALESCE")) {
        persistedExternalId = String(params[1])
        persistedOrgId = params[2] ? String(params[2]) : null

        return []
      }
      if (
        text.includes("SET status = 'draft_created'") &&
        failDraftFinalizeOnce
      ) {
        failDraftFinalizeOnce = false
        currentAttempts += 1
        throw new Error(
          "Simulated transient DB failure after POST /issuedinvoices"
        )
      }

      return []
    })

    // First attempt: creates draft, persists minimax_external_id immediately, then fails post-creation.
    const first = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      logger: { info: vi.fn(), warn: vi.fn() },
    })
    expect(first.failed).toBe(1)
    expect(postCount).toBe(1)
    expect(persistedExternalId).toBe("54473037")
    expect(persistedOrgId).toBe("246370")

    // Second attempt: reuses persisted minimax_external_id without calling POST /issuedinvoices again.
    const second = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      logger: { info: vi.fn(), warn: vi.fn() },
    })
    expect(second.draftCreated).toBe(1)
    expect(second.failed).toBe(0)
    expect(postCount).toBe(1)

    // Third attempt (simulating missing DB minimax_external_id): adopts existing [ref:<orderId>] draft via SearchString.
    persistedExternalId = null
    persistedOrgId = null
    const third = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      logger: { info: vi.fn(), warn: vi.fn() },
    })
    expect(third.draftCreated).toBe(1)
    expect(third.failed).toBe(0)
    expect(postCount).toBe(1)
    expect(persistedExternalId).toBe("54473037")
    expect(persistedOrgId).toBe("246370")
  })

  it("STAR-130: live-mode retry resumes issueAndGeneratepdf on existing minimax_external_id (Status='O') without calling POST /issuedinvoices again", async () => {
    process.env.PAYMENT_MODE = "live"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "live"
    process.env.MINIMAX_DRAFT_ONLY = "false"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "118512"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"
    process.env.INVOICE_LINK_SECRET = "test-invoice-link-secret-32-chars"

    const orderId = "44444444-4444-4444-8444-444444444444"
    let createPostCount = 0
    let issuePostCount = 0

    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "POST" && url.endsWith("/issuedinvoices")) {
        createPostCount += 1
        throw new Error("Must NOT create a second invoice when resuming")
      }
      if (init?.method === "GET" && url.endsWith("/issuedinvoices/555123")) {
        return jsonResponse({
          IssuedInvoiceId: 555123,
          Status: "O",
          RowVersion: "rv-555123",
          InvoiceNumber: null,
          ZOI: null,
          EOR: null,
          PdfBytesBase64: null,
          Notes: `DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1. [ref:${orderId}]`,
        })
      }
      if (
        init?.method === "PUT" &&
        url.includes("/issuedinvoices/555123/actions/issueAndGeneratepdf")
      ) {
        issuePostCount += 1

        return jsonResponse({
          IssuedInvoiceId: 555123,
          InvoiceNumber: "WEB1-2026-000555",
          ZOI: "ZOI-555",
          EOR: "EOR-555",
          PdfBytesBase64: VALID_PDF_BASE64,
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    const queries: { sql: string; params: readonly unknown[] }[] = []
    const sql = vi.fn(async (text: string, params: readonly unknown[] = []) => {
      if (text.includes("SELECT ab.id")) {
        return [
          {
            id: "outbox-live-resume-1",
            order_id: orderId,
            idempotency_key: "idem-live-resume-1",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "39.90",
            eor_code: null,
            zois_code: null,
            attempts: 1,
            is_test_mode: false,
            external_ref: orderId,
            external_request_started_at: "2026-12-30T18:00:00.000Z",
            minimax_external_id: "555123",
            minimax_org_id: "org1",
            billing_snapshot_json: { legalName: "Kupec d.o.o." },
            buyer_email: "kupec@example.com",
          },
        ]
      }
      queries.push({ sql: text, params })

      return []
    })

    const archivePdf = vi.fn(async (req) => ({
      archived: true,
      objectKey: req.objectKey,
      sha256: "deadbeef",
    }))

    const result = await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      archivePdf,
      logger: { info: vi.fn(), warn: vi.fn() },
    })

    expect(result.synced).toBe(1)
    expect(result.failed).toBe(0)
    expect(createPostCount).toBe(0)
    expect(issuePostCount).toBe(1)
    expect(archivePdf).toHaveBeenCalledTimes(1)

    const insert = queries.find((q) =>
      q.sql.includes("INSERT INTO accounting.issued_invoice")
    )
    expect(insert?.params[1]).toBe("WEB1-2026-000555")
    expect(insert?.params[3]).toBe("ZOI-555")
    expect(insert?.params[4]).toBe("EOR-555")
    expect(insert?.params[5]).toBe("555123")
  })

  it("STAR-131: uses atomic UPDATE ... RETURNING claim honoring next_attempt_at and 10-min stale processing recovery", async () => {
    process.env.PAYMENT_MODE = "test"
    process.env.MINIMAX_ENABLED = "false"

    let claimSql = ""
    const sql = vi.fn(async (text: string) => {
      claimSql = text

      return []
    })

    await processMinimaxAccountingOutbox({
      sql: sql as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      logger: { info: vi.fn(), warn: vi.fn() },
    })

    expect(claimSql).toContain("UPDATE ops.accounting_outbox")
    expect(claimSql).toContain("SET status = 'processing'")
    expect(claimSql).toContain("next_attempt_at <= now()")
    expect(claimSql).toContain("status = 'processing'")
    expect(claimSql).toContain("interval '10 minutes'")
    expect(claimSql).toContain("FOR UPDATE SKIP LOCKED")
    expect(claimSql).toContain("RETURNING *")
  })

  it("STAR-131: Guard (b) runs when attempts===0 and external_request_started_at is set (post-Ponovi), and skips when both are empty", async () => {
    process.env.PAYMENT_MODE = "live"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "live"
    process.env.MINIMAX_DRAFT_ONLY = "false"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "118512"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"
    process.env.INVOICE_LINK_SECRET = "test-invoice-link-secret-32-chars"

    const orderId = "55555555-5555-4555-8555-555555555555"
    let searchCalls = 0
    let createPostCalls = 0

    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (
        init?.method === "GET" &&
        url.toLowerCase().includes("searchstring=")
      ) {
        searchCalls += 1

        return jsonResponse({
          Rows: [
            {
              IssuedInvoiceId: 777,
              InvoiceNumber: "WEB1-2026-000777",
              Status: "I",
              ZOI: "ZOI-777",
              EOR: "EOR-777",
              PdfBytesBase64: VALID_PDF_BASE64,
              Notes: `DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1. [ref:${orderId}]`,
            },
          ],
        })
      }
      if (init?.method === "POST" && url.endsWith("/issuedinvoices")) {
        createPostCalls += 1

        return jsonResponse({ IssuedInvoiceId: 778, RowVersion: "rv-778" })
      }
      if (url.includes("/customers/code(")) {
        return jsonResponse({ CustomerId: 901 })
      }
      if (url.includes("/report-templates?PageSize=50")) {
        return jsonResponse({
          Rows: [{ ReportTemplateId: 1, DisplayType: "IR", Default: "D" }],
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
      if (url.includes("/items/code(")) {
        return jsonResponse({ ItemId: 11 })
      }
      if (url.includes("/actions/issueAndGeneratepdf")) {
        return jsonResponse({
          IssuedInvoiceId: 778,
          InvoiceNumber: "WEB1-2026-000778",
          ZOI: "ZOI-778",
          EOR: "EOR-778",
          PdfBytesBase64: VALID_PDF_BASE64,
        })
      }
      throw new Error(`Unexpected call: ${init?.method} ${url}`)
    })

    // Case 1: attempts === 0 AND external_request_started_at is set -> Guard (b) MUST run
    const sqlRetry = vi.fn(async (text: string) => {
      if (
        text.includes("UPDATE ops.accounting_outbox") &&
        text.includes("RETURNING *")
      ) {
        return [
          {
            id: "outbox-ponovi-1",
            order_id: orderId,
            idempotency_key: "idem-ponovi-1",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "19.90",
            eor_code: "EOR-777",
            zois_code: "ZOI-777",
            attempts: 0,
            is_test_mode: false,
            external_ref: orderId,
            external_request_started_at: "2026-12-30T19:00:00.000Z",
            minimax_external_id: null,
            billing_snapshot_json: { legalName: "Končni kupec" },
          },
        ]
      }

      return []
    })

    const retryRes = await processMinimaxAccountingOutbox({
      sql: sqlRetry as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      archivePdf: vi.fn(async (req) => ({
        archived: true,
        objectKey: req.objectKey,
        sha256: "abc",
      })),
      logger: { info: vi.fn(), warn: vi.fn() },
    })
    expect(retryRes.synced).toBe(1)
    expect(searchCalls).toBe(1)
    expect(createPostCalls).toBe(0)

    // Case 2: attempts === 0 AND external_request_started_at is null -> Guard (b) MUST skip
    searchCalls = 0
    const sqlFresh = vi.fn(async (text: string) => {
      if (
        text.includes("UPDATE ops.accounting_outbox") &&
        text.includes("RETURNING *")
      ) {
        return [
          {
            id: "outbox-fresh-1",
            order_id: "66666666-6666-4666-8666-666666666666",
            idempotency_key: "idem-fresh-1",
            invoice_number: null,
            payment_method: "card",
            tax_regime: "non_vat",
            amount_eur: "19.90",
            eor_code: null,
            zois_code: null,
            attempts: 0,
            is_test_mode: false,
            external_ref: "66666666-6666-4666-8666-666666666666",
            external_request_started_at: null,
            minimax_external_id: null,
            billing_snapshot_json: { legalName: "Končni kupec" },
          },
        ]
      }
      if (text.includes("SELECT next_number")) {
        return [{ next_number: 1 }]
      }

      return []
    })

    const freshRes = await processMinimaxAccountingOutbox({
      sql: sqlFresh as unknown as Parameters<
        typeof processMinimaxAccountingOutbox
      >[0]["sql"],
      fetchFn: fetchFn as unknown as typeof fetch,
      archivePdf: vi.fn(async (req) => ({
        archived: true,
        objectKey: req.objectKey,
        sha256: "abc",
      })),
      logger: { info: vi.fn(), warn: vi.fn() },
    })
    expect(freshRes.synced).toBe(1)
    expect(searchCalls).toBe(0)
    expect(createPostCalls).toBe(1)
  })

  it("STAR-136: fails closed in live mode when neither INVOICE_LINK_SECRET nor BETTER_AUTH_SECRET is set", async () => {
    process.env.PAYMENT_MODE = "live"
    process.env.MINIMAX_ENABLED = "true"
    process.env.MINIMAX_ENV = "live"
    process.env.MINIMAX_DRAFT_ONLY = "false"
    process.env.MINIMAX_SANDBOX_MODE = "false"
    process.env.MINIMAX_CLIENT_ID = "cid"
    process.env.MINIMAX_CLIENT_SECRET = "cs"
    process.env.MINIMAX_ORG_ID = "118512"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"
    delete process.env.INVOICE_LINK_SECRET
    delete process.env.BETTER_AUTH_SECRET

    const sql = vi.fn(async () => [])
    await expect(
      processMinimaxAccountingOutbox({
        sql: sql as unknown as Parameters<
          typeof processMinimaxAccountingOutbox
        >[0]["sql"],
      })
    ).rejects.toThrow(/INVOICE_LINK_SECRET/)
    expect(sql).not.toHaveBeenCalled()
  })
})
