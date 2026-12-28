import { createHash, createHmac } from "node:crypto"

export interface InvoicePdfArchiveRequest {
  objectKey: string
  pdfBytes: Uint8Array
  invoiceNumber: string
  orderId: string
}

export interface InvoicePdfArchiveResult {
  archived: boolean
  objectKey: string | null
  sha256: string | null
  reason?: "s3_unconfigured" | "invalid_pdf" | "upload_failed" | "network_error"
  httpStatus?: number
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex")
}

function hmacSha256(
  key: Buffer | string,
  data: string
): Buffer<ArrayBufferLike> {
  return createHmac("sha256", key).update(data, "utf8").digest()
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .map((segment) =>
      encodeURIComponent(segment).replaceAll(/[!'()*]/g, (ch) => {
        const hex = (ch.codePointAt(0) ?? 0).toString(16).toUpperCase()

        return `%${hex}`
      })
    )
    .join("/")
}

function isPdfBuffer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false

  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  )
}

/**
 * Uploads an official Minimax invoice PDF to the configured S3 / RustFS / MinIO
 * bucket using path-style AWS Signature V4 (zero external SDK dependency).
 *
 * Idempotent: always targets the deterministic key `invoices/<yyyy>/<invoiceNumber>.pdf`.
 */
export async function archiveInvoicePdfToS3(
  input: InvoicePdfArchiveRequest,
  options?: {
    env?: Record<string, string | undefined>
    fetchFn?: typeof fetch
    now?: Date
  }
): Promise<InvoicePdfArchiveResult> {
  const env = options?.env ?? process.env
  const fetchFn = options?.fetchFn ?? fetch
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, "")
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim()

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return {
      archived: false,
      objectKey: null,
      sha256: null,
      reason: "s3_unconfigured",
    }
  }

  if (!isPdfBuffer(input.pdfBytes)) {
    return {
      archived: false,
      objectKey: null,
      sha256: null,
      reason: "invalid_pdf",
    }
  }

  const bucket =
    env.S3_EXPORTS_BUCKET?.trim() ||
    env.S3_BUCKET?.trim() ||
    "geopodatki-exports"
  const region = env.S3_REGION?.trim() || "us-east-1"

  const now = options?.now ?? new Date()
  const amzDate = now
    .toISOString()
    .replaceAll(/[:-]/g, "")
    .replace(/\.\d{3}Z$/, "Z")
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = sha256Hex(input.pdfBytes)

  const parsedEndpoint = new URL(endpoint)
  const basePath = parsedEndpoint.pathname.replace(/\/+$/, "")
  const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodeS3Path(input.objectKey)}`
  const uploadUrl = `${parsedEndpoint.origin}${canonicalUri}`
  const host = parsedEndpoint.host

  const headerMap: Record<string, string> = {
    "content-type": "application/pdf",
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    "x-amz-meta-invoice-number": input.invoiceNumber,
    "x-amz-meta-order-id": input.orderId,
    "x-amz-meta-sha256": payloadHash,
  }
  const sortedHeaderNames = Object.keys(headerMap).sort((a, b) =>
    a.localeCompare(b)
  )
  const canonicalHeaders = sortedHeaderNames
    .map((k) => `${k}:${headerMap[k]!.trim()}\n`)
    .join("")
  const signedHeaders = sortedHeaderNames.join(";")

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n")

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n")

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, region)
  const kService = hmacSha256(kRegion, "s3")
  const kSigning = hmacSha256(kService, "aws4_request")
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex")

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  try {
    const res = await fetchFn(uploadUrl, {
      method: "PUT",
      headers: {
        ...headerMap,
        authorization,
      },
      body: Buffer.from(input.pdfBytes),
      signal: AbortSignal.timeout(15_000),
    })

    if (!res.ok) {
      return {
        archived: false,
        objectKey: null,
        sha256: payloadHash,
        reason: "upload_failed",
        httpStatus: res.status,
      }
    }

    return {
      archived: true,
      objectKey: input.objectKey,
      sha256: payloadHash,
    }
  } catch {
    return {
      archived: false,
      objectKey: null,
      sha256: payloadHash,
      reason: "network_error",
    }
  }
}
