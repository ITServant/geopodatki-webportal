import { createHash, createHmac } from "node:crypto"

/**
 * Matches `REPORT_V4_RENDERER_VERSION` in `apps/ui/src/lib/pdf-v4/report-cache.ts`.
 * Overridable via `PDF_RENDERER_VERSION` env var during canary/rollout testing.
 */
export const CURRENT_PDF_RENDERER_VERSION = "pdf-v4-3pass-2.7.0"

export interface ExportPdfJobPayload {
  jobId?: string
  payloadKey?: string
  s3CacheKey?: string
  rendererVersion?: string
  koId?: number
  parcelNumber?: string
  parcelsParam?: string | null
  subjectKey?: string
  elaborate?: unknown
  prewarm?: boolean
  orderId?: string
  exporterVersion?: string
  generatedDateSl?: string
}

export type RendererVersionGuardResult =
  | { ok: true; activeVersion: string }
  | {
      ok: false
      reason: "renderer_version_mismatch"
      expectedVersion: string
      activeVersion: string
    }

/**
 * Guards `export-pdf` workers against rendering a job produced by a newer
 * UI deployment during Coolify rollouts.
 */
export function checkPdfRendererVersion(
  requestedVersion: string | undefined | null,
  activeVersion: string = process.env.PDF_RENDERER_VERSION?.trim() ||
    CURRENT_PDF_RENDERER_VERSION
): RendererVersionGuardResult {
  const normalizedRequested = requestedVersion?.trim()
  if (!normalizedRequested || normalizedRequested === activeVersion) {
    return { ok: true, activeVersion }
  }

  return {
    ok: false,
    reason: "renderer_version_mismatch",
    expectedVersion: normalizedRequested,
    activeVersion,
  }
}

export class PdfRendererVersionMismatchError extends Error {
  readonly expectedVersion: string
  readonly activeVersion: string

  constructor(expectedVersion: string, activeVersion: string) {
    super(
      `PDF rendererVersion mismatch: job expects ${expectedVersion}, worker has ${activeVersion}; requeueing.`
    )
    this.name = "PdfRendererVersionMismatchError"
    this.expectedVersion = expectedVersion
    this.activeVersion = activeVersion
  }
}

export function isValidPdfBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 10) return false
  const header = Buffer.from(bytes.subarray(0, 5)).toString("ascii")
  if (header !== "%PDF-") return false
  const tailStart = Math.max(0, bytes.byteLength - 1024)
  const tail = Buffer.from(bytes.subarray(tailStart)).toString("ascii")

  return tail.includes("%%EOF")
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest()
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex")
}

export interface PutObjectRequest {
  url: string
  headers: Record<string, string>
  body: Uint8Array
}

export type PdfObjectUploader = (req: PutObjectRequest) => Promise<void>

/**
 * Zero-dependency S3 SigV4 path-style PUT request builder.
 */
function buildSigV4PutRequest(params: {
  endpoint: string
  region: string
  bucket: string
  key: string
  accessKeyId: string
  secretAccessKey: string
  body: Uint8Array
  sha256: string
  rendererVersion: string
  now?: Date
}): PutObjectRequest {
  const baseUrl = params.endpoint.replace(/\/+$/, "")
  const encodedKey = params.key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/")
  const urlObj = new URL(`${baseUrl}/${params.bucket}/${encodedKey}`)
  const now = params.now ?? new Date()
  const amzDate = now.toISOString().replaceAll(/[:-]|\.\d{3}/g, "")
  const dateStamp = amzDate.slice(0, 8)
  const host = urlObj.host
  const contentType = "application/pdf"
  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${params.sha256}\n` +
    `x-amz-date:${amzDate}\n` +
    `x-amz-meta-renderer_version:${params.rendererVersion}\n` +
    `x-amz-meta-sha256:${params.sha256}\n`
  const signedHeaders =
    "content-type;host;x-amz-content-sha256;x-amz-date;x-amz-meta-renderer_version;x-amz-meta-sha256"
  const canonicalRequest = [
    "PUT",
    urlObj.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    params.sha256,
  ].join("\n")
  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n")

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, params.region)
  const kService = hmacSha256(kRegion, "s3")
  const kSigning = hmacSha256(kService, "aws4_request")
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex")

  return {
    url: urlObj.href,
    body: params.body,
    headers: {
      "Content-Type": contentType,
      Host: host,
      "x-amz-content-sha256": params.sha256,
      "x-amz-date": amzDate,
      "x-amz-meta-sha256": params.sha256,
      "x-amz-meta-renderer_version": params.rendererVersion,
      Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  }
}

/**
 * Atomically writes a fully rendered PDF to S3 with SHA-256 and
 * `renderer_version` object metadata. Rejects truncated/invalid PDFs.
 */
export async function putCompletedPdfToS3(
  s3CacheKey: string,
  pdfBytes: Uint8Array,
  rendererVersion: string = CURRENT_PDF_RENDERER_VERSION,
  uploader?: PdfObjectUploader | null
): Promise<{ uploaded: boolean; sha256: string }> {
  if (!isValidPdfBytes(pdfBytes)) {
    throw new Error("Refusing to write invalid or truncated PDF to S3 cache.")
  }
  const sha256 = sha256Hex(pdfBytes)

  if (uploader === null) {
    return { uploaded: false, sha256 }
  }

  const endpoint = process.env.S3_ENDPOINT?.trim()
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim()

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return { uploaded: false, sha256 }
  }

  const region = process.env.S3_REGION?.trim() || "us-east-1"
  const bucket =
    process.env.S3_EXPORTS_BUCKET?.trim() ||
    process.env.S3_BUCKET?.trim() ||
    "geopodatki-exports"

  const req = buildSigV4PutRequest({
    endpoint,
    region,
    bucket,
    key: s3CacheKey,
    accessKeyId,
    secretAccessKey,
    body: pdfBytes,
    sha256,
    rendererVersion,
  })

  if (uploader) {
    await uploader(req)

    return { uploaded: true, sha256 }
  }

  const res = await fetch(req.url, {
    method: "PUT",
    headers: req.headers,
    body: Buffer.from(req.body),
  })
  if (!res.ok) {
    throw new Error(`S3 PUT failed with status ${String(res.status)}`)
  }

  return { uploaded: true, sha256 }
}
