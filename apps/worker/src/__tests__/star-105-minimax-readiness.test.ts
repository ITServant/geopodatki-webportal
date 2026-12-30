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
    process.env.MINIMAX_ORG_ID = "org1"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"

    const orderId = "22222222-2222-4222-8222-222222222222"
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "GET" && url.includes("searchString=")) {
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
    process.env.MINIMAX_ORG_ID = "org1"
    process.env.MINIMAX_NUMBERING_ID_FISCAL = "10"
    process.env.MINIMAX_NUMBERING_ID_SEPA = "20"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_FISCAL = "30"
    process.env.MINIMAX_NUMBERING_ID_CREDIT_SEPA = "40"
    process.env.MINIMAX_BUSINESS_PREMISE_ID = "5"
    process.env.MINIMAX_CASH_REGISTER_ID = "6"
    process.env.MINIMAX_EMPLOYEE_ID = "7"

    const orderId = "33333333-3333-4333-8333-333333333333"
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth20/token")) {
        return jsonResponse({ access_token: "tok", expires_in: 3600 })
      }
      if (init?.method === "GET" && url.includes("searchString=")) {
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
})
