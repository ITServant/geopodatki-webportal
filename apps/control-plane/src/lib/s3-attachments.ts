import { createHash, createHmac } from "node:crypto"

import {
  buildAttachmentObjectKey,
  isSafeEmailAttachmentKey,
  MAX_EMAIL_ATTACHMENTS_COUNT,
  MAX_EMAIL_ATTACHMENTS_TOTAL_BYTES,
  sanitizeAttachmentFilename,
  validateEmailAttachment,
  type StoredEmailAttachment,
} from "@/lib/email-attachments"

export interface S3EnvConfig {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

export interface PutAttachmentResult {
  stored: boolean
  bucket: string | null
  objectKey: string | null
  sha256: string | null
  reason?: "s3_unconfigured" | "invalid_key" | "upload_failed" | "network_error"
  httpStatus?: number
}

export interface GetAttachmentResult {
  bytes: Uint8Array
  contentType: string | null
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex")
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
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

export function getS3EmailAttachmentConfig(
  env: Record<string, string | undefined> = process.env
): S3EnvConfig | null {
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, "")
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim()

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null
  }

  const bucket =
    env.S3_EMAIL_ATTACHMENTS_BUCKET?.trim() ||
    env.S3_BUCKET?.trim() ||
    env.S3_EXPORTS_BUCKET?.trim() ||
    "geopodatki-exports"
  const region = env.S3_REGION?.trim() || "us-east-1"

  return { endpoint, bucket, region, accessKeyId, secretAccessKey }
}

function buildSigV4Headers(params: {
  method: "GET" | "PUT"
  config: S3EnvConfig
  bucket: string
  objectKey: string
  payloadHash: string
  extraHeaders?: Record<string, string>
  now?: Date
}): { url: string; headers: Record<string, string> } {
  const now = params.now ?? new Date()
  const amzDate = now
    .toISOString()
    .replaceAll(/[:-]/g, "")
    .replace(/\.\d{3}Z$/, "Z")
  const dateStamp = amzDate.slice(0, 8)

  const parsedEndpoint = new URL(params.config.endpoint)
  const basePath = parsedEndpoint.pathname.replace(/\/+$/, "")
  const canonicalUri = `${basePath}/${encodeURIComponent(params.bucket)}/${encodeS3Path(params.objectKey)}`
  const url = `${parsedEndpoint.origin}${canonicalUri}`

  const headerMap: Record<string, string> = {
    host: parsedEndpoint.host,
    "x-amz-content-sha256": params.payloadHash,
    "x-amz-date": amzDate,
    ...params.extraHeaders,
  }

  const sortedNames = Object.keys(headerMap).sort((a, b) => a.localeCompare(b))
  const canonicalHeaders = sortedNames
    .map((k) => `${k}:${headerMap[k]!.trim()}\n`)
    .join("")
  const signedHeaders = sortedNames.join(";")

  const canonicalRequest = [
    params.method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n")

  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n")

  const kDate = hmacSha256(`AWS4${params.config.secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, params.config.region)
  const kService = hmacSha256(kRegion, "s3")
  const kSigning = hmacSha256(kService, "aws4_request")
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex")

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  return {
    url,
    headers: {
      ...headerMap,
      authorization,
    },
  }
}

export async function putEmailAttachmentToS3(
  input: {
    objectKey: string
    bytes: Uint8Array
    contentType: string
    filename: string
    sha256?: string
  },
  options?: {
    env?: Record<string, string | undefined>
    fetchFn?: typeof fetch
    now?: Date
  }
): Promise<PutAttachmentResult> {
  const config = getS3EmailAttachmentConfig(options?.env)
  if (!config) {
    return {
      stored: false,
      bucket: null,
      objectKey: null,
      sha256: null,
      reason: "s3_unconfigured",
    }
  }

  if (!isSafeEmailAttachmentKey(input.objectKey)) {
    return {
      stored: false,
      bucket: null,
      objectKey: null,
      sha256: null,
      reason: "invalid_key",
    }
  }

  const payloadHash = input.sha256 ?? sha256Hex(input.bytes)
  const { url, headers } = buildSigV4Headers({
    method: "PUT",
    config,
    bucket: config.bucket,
    objectKey: input.objectKey,
    payloadHash,
    extraHeaders: {
      "content-type": input.contentType,
      "x-amz-meta-filename": encodeURIComponent(
        sanitizeAttachmentFilename(input.filename)
      ),
      "x-amz-meta-sha256": payloadHash,
    },
    now: options?.now,
  })

  const fetchFn = options?.fetchFn ?? fetch
  try {
    const res = await fetchFn(url, {
      method: "PUT",
      headers,
      body: Buffer.from(input.bytes),
      signal: AbortSignal.timeout(15_000),
    })

    if (!res.ok) {
      return {
        stored: false,
        bucket: config.bucket,
        objectKey: null,
        sha256: payloadHash,
        reason: "upload_failed",
        httpStatus: res.status,
      }
    }

    return {
      stored: true,
      bucket: config.bucket,
      objectKey: input.objectKey,
      sha256: payloadHash,
    }
  } catch {
    return {
      stored: false,
      bucket: config.bucket,
      objectKey: null,
      sha256: payloadHash,
      reason: "network_error",
    }
  }
}

export async function getEmailAttachmentFromS3(
  input: {
    bucket?: string | null
    objectKey: string
  },
  options?: {
    env?: Record<string, string | undefined>
    fetchFn?: typeof fetch
    now?: Date
  }
): Promise<GetAttachmentResult | null> {
  const config = getS3EmailAttachmentConfig(options?.env)
  if (!config) return null
  if (!isSafeEmailAttachmentKey(input.objectKey)) return null

  const targetBucket = input.bucket?.trim() || config.bucket
  const emptyHash = sha256Hex("")
  const { url, headers } = buildSigV4Headers({
    method: "GET",
    config,
    bucket: targetBucket,
    objectKey: input.objectKey,
    payloadHash: emptyHash,
    now: options?.now,
  })

  const fetchFn = options?.fetchFn ?? fetch
  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return null
    const arrayBuf = await res.arrayBuffer()

    return {
      bytes: new Uint8Array(arrayBuf),
      contentType: res.headers.get("content-type"),
    }
  } catch {
    return null
  }
}

export interface OutboundAttachmentInput {
  filename: string
  contentType?: string | null
  contentBase64: string
}

export interface ResendAttachmentPayload {
  filename: string
  content: string
  content_type?: string
}

export async function prepareOutboundAttachments(
  inputs: OutboundAttachmentInput[] | undefined,
  options?: {
    env?: Record<string, string | undefined>
    fetchFn?: typeof fetch
    now?: Date
  }
): Promise<
  | {
      ok: true
      metadata: StoredEmailAttachment[]
      resendAttachments: ResendAttachmentPayload[]
    }
  | { ok: false; error: string }
> {
  if (!inputs || inputs.length === 0) {
    return { ok: true, metadata: [], resendAttachments: [] }
  }
  if (inputs.length > MAX_EMAIL_ATTACHMENTS_COUNT) {
    return {
      ok: false,
      error: `Največje dovoljeno število prilog na sporočilo je ${MAX_EMAIL_ATTACHMENTS_COUNT}.`,
    }
  }

  let totalBytes = 0
  const metadata: StoredEmailAttachment[] = []
  const resendAttachments: ResendAttachmentPayload[] = []

  for (const item of inputs) {
    const cleanedB64 = item.contentBase64.includes(",")
      ? (item.contentBase64.split(",").pop() ?? "")
      : item.contentBase64
    let bytes: Uint8Array
    try {
      // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target is ES2022
      bytes = Buffer.from(cleanedB64.trim(), "base64")
    } catch {
      return {
        ok: false,
        error: `Neveljavna vsebina priloge "${item.filename}".`,
      }
    }

    const validated = validateEmailAttachment({
      filename: item.filename,
      contentType: item.contentType,
      bytes,
    })
    if (!validated.ok) {
      return { ok: false, error: validated.error }
    }

    totalBytes += validated.sizeBytes
    if (totalBytes > MAX_EMAIL_ATTACHMENTS_TOTAL_BYTES) {
      return {
        ok: false,
        error: "Skupna velikost prilog presega 20 MB.",
      }
    }

    const objectKey = buildAttachmentObjectKey(
      "outbound",
      validated.filename,
      options?.now
    )
    const upload = await putEmailAttachmentToS3(
      {
        objectKey,
        bytes,
        contentType: validated.contentType,
        filename: validated.filename,
        sha256: validated.sha256,
      },
      options
    )

    metadata.push({
      filename: validated.filename,
      sizeBytes: validated.sizeBytes,
      contentType: validated.contentType,
      ...(upload.stored && upload.bucket && upload.objectKey
        ? {
            bucket: upload.bucket,
            objectKey: upload.objectKey,
            sha256: upload.sha256 ?? validated.sha256,
          }
        : undefined),
    })

    resendAttachments.push({
      filename: validated.filename,
      // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib target is ES2022
      content: Buffer.from(bytes).toString("base64"),
      content_type: validated.contentType,
    })
  }

  return { ok: true, metadata, resendAttachments }
}
