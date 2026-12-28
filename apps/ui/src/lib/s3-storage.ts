import { createHash } from "node:crypto"

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"

export const MAX_LOGO_BYTES = 524_288 // 512 KB

export type AllowedLogoMime = "image/png" | "image/jpeg" | "image/webp"

let cachedClient: S3Client | null = null

export function getExportsBucketName(): string {
  return (
    process.env.S3_EXPORTS_BUCKET?.trim() ||
    process.env.S3_BUCKET?.trim() ||
    "geopodatki-exports"
  )
}

export function getS3Client(): S3Client | null {
  const endpoint = process.env.S3_ENDPOINT?.trim()
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim()

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null
  }

  const region = process.env.S3_REGION?.trim() || "us-east-1"

  if (!cachedClient) {
    cachedClient = new S3Client({
      region,
      endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    })
  }

  return cachedClient
}

export function validatePartnerLogoBuffer(
  buf: Uint8Array,
  declaredMime?: string | null
):
  | { ok: true; mime: AllowedLogoMime; ext: "png" | "jpg" | "webp" }
  | { ok: false; error: string } {
  if (buf.byteLength === 0) {
    return { ok: false, error: "Datoteka logotipa je prazna." }
  }
  if (buf.byteLength > MAX_LOGO_BYTES) {
    return {
      ok: false,
      error: "Logotip presega največjo dovoljeno velikost (512 KB).",
    }
  }

  if (declaredMime?.toLowerCase().includes("svg")) {
    return {
      ok: false,
      error: "Format SVG ni dovoljen. Uporabite PNG, JPEG ali WebP.",
    }
  }

  const headText = Buffer.from(buf.subarray(0, 64))
    .toString("utf8")
    .trimStart()
    .toLowerCase()
  if (headText.startsWith("<svg") || headText.startsWith("<?xml")) {
    return {
      ok: false,
      error: "Format SVG ni dovoljen. Uporabite PNG, JPEG ali WebP.",
    }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ok: true, mime: "image/png", ext: "png" }
  }

  // JPEG: FF D8 FF
  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return { ok: true, mime: "image/jpeg", ext: "jpg" }
  }

  // WebP: RIFF....WebP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ok: true, mime: "image/webp", ext: "webp" }
  }

  return {
    ok: false,
    error: "Nepodprt format slike. Dovoljeni so samo PNG, JPEG in WebP.",
  }
}

export async function putObjectBuffer(
  key: string,
  buffer: Uint8Array,
  contentType: string,
  metadata?: Record<string, string>
): Promise<boolean> {
  const client = getS3Client()
  if (!client) return false

  await client.send(
    new PutObjectCommand({
      Bucket: getExportsBucketName(),
      Key: key,
      Body: buffer,
      ContentType: contentType,
      Metadata: metadata,
    })
  )

  return true
}

export async function getObjectBuffer(key: string): Promise<Uint8Array | null> {
  const result = await getObjectWithMetadata(key)

  return result?.bytes ?? null
}

export async function getObjectWithMetadata(key: string): Promise<null | {
  bytes: Uint8Array
  metadata: Record<string, string>
}> {
  const client = getS3Client()
  if (!client) return null

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: getExportsBucketName(),
        Key: key,
      })
    )
    if (!res.Body) return null
    const bytes = await res.Body.transformToByteArray()

    return {
      bytes,
      metadata: res.Metadata ?? {},
    }
  } catch {
    return null
  }
}

export interface PdfCacheValidationResult {
  valid: boolean
  reason?: "empty" | "bad_header" | "missing_eof" | "sha256_mismatch"
  sha256: string
}

/**
 * Validates a cached PDF buffer strictly:
 *  - `%PDF-` magic header
 *  - `%%EOF` trailer in the last 1024 bytes
 *  - optional stored SHA-256 metadata match
 */
export function validatePdfBufferWithSha256(
  bytes: Uint8Array,
  expectedSha256?: string | null
): PdfCacheValidationResult {
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  if (bytes.byteLength < 10) {
    return { valid: false, reason: "empty", sha256 }
  }
  const header = Buffer.from(bytes.subarray(0, 5)).toString("ascii")
  if (header !== "%PDF-") {
    return { valid: false, reason: "bad_header", sha256 }
  }
  const tailStart = Math.max(0, bytes.byteLength - 1024)
  const tail = Buffer.from(bytes.subarray(tailStart)).toString("ascii")
  if (!tail.includes("%%EOF")) {
    return { valid: false, reason: "missing_eof", sha256 }
  }
  const normalizedExpected = expectedSha256?.trim().toLowerCase()
  if (normalizedExpected && sha256 !== normalizedExpected) {
    return { valid: false, reason: "sha256_mismatch", sha256 }
  }

  return { valid: true, sha256 }
}

export async function deleteObjectKey(key: string): Promise<boolean> {
  const client = getS3Client()
  if (!client) return false

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: getExportsBucketName(),
        Key: key,
      })
    )

    return true
  } catch {
    return false
  }
}
