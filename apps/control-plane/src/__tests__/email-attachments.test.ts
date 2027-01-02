import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { GET as downloadAttachmentGet } from "@/app/api/ops/emails/attachments/route"
import {
  MAX_EMAIL_ATTACHMENT_BYTES,
  buildAttachmentObjectKey,
  isSafeEmailAttachmentKey,
  normalizeStoredAttachment,
  resolveSafeDownloadContentType,
  sanitizeAttachmentFilename,
  validateEmailAttachment,
} from "@/lib/email-attachments"
import {
  getEmailAttachmentFromS3,
  prepareOutboundAttachments,
  putEmailAttachmentToS3,
} from "@/lib/s3-attachments"

const mockAuth = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuth(...args),
}))

describe("email-attachments: validation, keys, and metadata", () => {
  it("allows valid PDF, PNG, and geo octet-stream files", () => {
    const pdfBytes = Buffer.from("%PDF-1.7\nhello\n%%EOF")
    const pdfRes = validateEmailAttachment({
      filename: "porocilo.pdf",
      contentType: "application/pdf",
      bytes: pdfBytes,
    })
    expect(pdfRes.ok).toBe(true)
    if (pdfRes.ok) {
      expect(pdfRes.contentType).toBe("application/pdf")
      expect(pdfRes.sizeBytes).toBe(pdfBytes.byteLength)
      expect(pdfRes.sha256).toMatch(/^[0-9a-f]{64}$/)
    }

    const dxfRes = validateEmailAttachment({
      filename: "nacrt.dxf",
      contentType: "application/octet-stream",
      bytes: Buffer.from("0\nSECTION\n"),
    })
    expect(dxfRes.ok).toBe(true)
  })

  it("blocks SVG, HTML, scripts, executables, and sniffed markup", () => {
    expect(
      validateEmailAttachment({
        filename: "logo.svg",
        contentType: "image/svg+xml",
        bytes: Buffer.from("<svg></svg>"),
      }).ok
    ).toBe(false)

    expect(
      validateEmailAttachment({
        filename: "fake.png",
        contentType: "image/png",
        bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
      }).ok
    ).toBe(false)

    expect(
      validateEmailAttachment({
        filename: "page.html",
        contentType: "text/html",
        bytes: Buffer.from("<html><body>xss</body></html>"),
      }).ok
    ).toBe(false)

    expect(
      validateEmailAttachment({
        filename: "payload.exe",
        contentType: "application/octet-stream",
        bytes: Buffer.from("MZ"),
      }).ok
    ).toBe(false)
  })

  it("rejects empty files and files exceeding 10 MB", () => {
    expect(
      validateEmailAttachment({
        filename: "empty.pdf",
        contentType: "application/pdf",
        bytes: new Uint8Array(0),
      }).ok
    ).toBe(false)

    expect(
      validateEmailAttachment({
        filename: "big.pdf",
        contentType: "application/pdf",
        bytes: new Uint8Array(MAX_EMAIL_ATTACHMENT_BYTES + 1),
      }).ok
    ).toBe(false)
  })

  it("sanitizes filenames and validates safe object keys", () => {
    expect(sanitizeAttachmentFilename("../../etc/passwd")).toBe("passwd")
    expect(sanitizeAttachmentFilename("moje poročilo?.pdf")).toBe(
      "moje poro_ilo_.pdf"
    )

    const key = buildAttachmentObjectKey(
      "inbound",
      "racun.pdf",
      new Date("2027-01-02T12:00:00Z"),
      "uuid-123"
    )
    expect(key).toBe("emails/inbound/2027/01/uuid-123/racun.pdf")
    expect(isSafeEmailAttachmentKey(key)).toBe(true)
    expect(isSafeEmailAttachmentKey("emails/outbound/2027/01/abc/a.pdf")).toBe(
      true
    )
    expect(isSafeEmailAttachmentKey("emails/inbound/../secret")).toBe(false)
    expect(isSafeEmailAttachmentKey("invoices/2027/racun.pdf")).toBe(false)
  })

  it("normalizes attachment metadata and drops unsafe object keys", () => {
    const valid = normalizeStoredAttachment({
      filename: "izpisek.pdf",
      sizeBytes: 1234,
      contentType: "application/pdf",
      bucket: "geopodatki-exports",
      objectKey: "emails/inbound/2027/01/id-1/izpisek.pdf",
      sha256: "a".repeat(64),
    })
    expect(valid).toEqual({
      filename: "izpisek.pdf",
      sizeBytes: 1234,
      contentType: "application/pdf",
      bucket: "geopodatki-exports",
      objectKey: "emails/inbound/2027/01/id-1/izpisek.pdf",
      sha256: "a".repeat(64),
    })

    const stripped = normalizeStoredAttachment({
      filename: "legacy.pdf",
      size: 500,
      objectKey: "../evil/key.pdf",
    })
    expect(stripped?.objectKey).toBeUndefined()
  })

  it("never serves SVG or HTML content types inline on download", () => {
    expect(resolveSafeDownloadContentType("x.svg", "image/svg+xml")).toBe(
      "application/octet-stream"
    )
    expect(resolveSafeDownloadContentType("x.html", "text/html")).toBe(
      "application/octet-stream"
    )
    expect(resolveSafeDownloadContentType("a.pdf", "application/pdf")).toBe(
      "application/pdf"
    )
  })
})

describe("s3-attachments & download proxy route", () => {
  const s3Env = {
    S3_ENDPOINT: "https://rustfs.local:9000",
    S3_BUCKET: "geopodatki-exports",
    S3_ACCESS_KEY_ID: "test-key",
    S3_SECRET_ACCESS_KEY: "test-secret",
    S3_REGION: "us-east-1",
  }

  beforeEach(() => {
    mockAuth.mockReset()
    vi.restoreAllMocks()
  })

  it("gracefully falls back when S3 is unconfigured", async () => {
    const res = await putEmailAttachmentToS3(
      {
        objectKey: "emails/outbound/2027/01/id-1/test.pdf",
        bytes: Buffer.from("%PDF-1.4"),
        contentType: "application/pdf",
        filename: "test.pdf",
      },
      { env: {} }
    )
    expect(res.stored).toBe(false)
    expect(res.reason).toBe("s3_unconfigured")
  })

  it("uploads and prepares outbound attachments with metadata and Resend payload", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }))
    const bytes = Buffer.from("%PDF-1.7\ncontent\n%%EOF")

    const prepared = await prepareOutboundAttachments(
      [
        {
          filename: "ponudba.pdf",
          contentType: "application/pdf",
          // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target is ES2022
          contentBase64: bytes.toString("base64"),
        },
      ],
      { env: s3Env, fetchFn: fetchMock, now: new Date("2027-01-02T12:00:00Z") }
    )

    expect(prepared.ok).toBe(true)
    if (prepared.ok) {
      expect(prepared.metadata).toHaveLength(1)
      expect(prepared.metadata[0]?.objectKey).toMatch(
        /^emails\/outbound\/2027\/01\/.+\/ponudba\.pdf$/
      )
      expect(prepared.resendAttachments).toHaveLength(1)
      expect(prepared.resendAttachments[0]?.filename).toBe("ponudba.pdf")
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("downloads stored objects via SigV4 GET", async () => {
    const body = Buffer.from("hello-pdf")
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: { "content-type": "application/pdf" },
      })
    )
    const file = await getEmailAttachmentFromS3(
      { objectKey: "emails/inbound/2027/01/id-1/a.pdf" },
      { env: s3Env, fetchFn: fetchMock }
    )
    expect(file?.contentType).toBe("application/pdf")
    expect(Buffer.from(file!.bytes).toString("utf8")).toBe("hello-pdf")
  })

  it("download route rejects unauthenticated requests and invalid keys, and sets nosniff + attachment headers", async () => {
    mockAuth.mockResolvedValueOnce({
      authorized: false,
      status: 401,
      error: "Unauthorized",
    })
    const unauthReq = new NextRequest(
      "https://admin.geopodatki.si/api/ops/emails/attachments?key=emails/inbound/2027/01/id-1/a.pdf"
    )
    const unauthRes = await downloadAttachmentGet(unauthReq)
    expect(unauthRes.status).toBe(401)

    mockAuth.mockResolvedValueOnce({ authorized: true, actor: "admin" })
    const badKeyReq = new NextRequest(
      "https://admin.geopodatki.si/api/ops/emails/attachments?key=../secret.txt"
    )
    const badKeyRes = await downloadAttachmentGet(badKeyReq)
    expect(badKeyRes.status).toBe(400)

    const prevEndpoint = process.env.S3_ENDPOINT
    const prevKey = process.env.S3_ACCESS_KEY_ID
    const prevSecret = process.env.S3_SECRET_ACCESS_KEY
    process.env.S3_ENDPOINT = s3Env.S3_ENDPOINT
    process.env.S3_ACCESS_KEY_ID = s3Env.S3_ACCESS_KEY_ID
    process.env.S3_SECRET_ACCESS_KEY = s3Env.S3_SECRET_ACCESS_KEY

    try {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(Buffer.from("<html>xss</html>"), {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      )
      mockAuth.mockResolvedValueOnce({ authorized: true, actor: "admin" })
      const okReq = new NextRequest(
        "https://admin.geopodatki.si/api/ops/emails/attachments?key=emails/inbound/2027/01/id-1/bad.html&filename=bad.html"
      )
      const okRes = await downloadAttachmentGet(okReq)
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get("Content-Type")).toBe("application/octet-stream")
      expect(okRes.headers.get("Content-Disposition")).toContain("attachment;")
      expect(okRes.headers.get("X-Content-Type-Options")).toBe("nosniff")
    } finally {
      process.env.S3_ENDPOINT = prevEndpoint
      process.env.S3_ACCESS_KEY_ID = prevKey
      process.env.S3_SECRET_ACCESS_KEY = prevSecret
    }
  })
})
