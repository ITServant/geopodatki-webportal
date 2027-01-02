import { createHash, randomUUID } from "node:crypto"

export const MAX_EMAIL_ATTACHMENT_BYTES = 10 * 1024 * 1024 // 10 MB per file
export const MAX_EMAIL_ATTACHMENTS_TOTAL_BYTES = 20 * 1024 * 1024 // 20 MB per email
export const MAX_EMAIL_ATTACHMENTS_COUNT = 10

export const ALLOWED_EMAIL_ATTACHMENT_MIMES = new Set<string>([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/plain",
  "text/csv",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/dxf",
  "image/vnd.dxf",
  "application/geopackage+sqlite3",
])

const ALLOWED_GEO_OCTET_EXTENSIONS = new Set<string>([
  ".dxf",
  ".gpkg",
  ".dwg",
  ".shp",
  ".dbf",
  ".prj",
  ".shx",
  ".kml",
  ".geojson",
])

const BLOCKED_EXTENSIONS = new Set<string>([
  ".svg",
  ".svgz",
  ".html",
  ".htm",
  ".xhtml",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".php",
  ".phtml",
  ".sh",
  ".bash",
  ".zsh",
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".ps1",
  ".msi",
  ".jar",
  ".py",
  ".rb",
  ".pl",
  ".vbs",
  ".scr",
  ".com",
  ".app",
])

const BLOCKED_MIME_SUBSTRINGS = [
  "svg",
  "html",
  "javascript",
  "ecmascript",
  "php",
  "x-sh",
  "x-msdownload",
  "x-executable",
  "x-bat",
  "x-csh",
]

export interface StoredEmailAttachment {
  filename: string
  sizeBytes: number
  contentType: string
  bucket?: string | null
  objectKey?: string | null
  sha256?: string | null
}

export type AttachmentValidationResult =
  | {
      ok: true
      filename: string
      contentType: string
      sizeBytes: number
      sha256: string
    }
  | {
      ok: false
      error: string
    }

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".")
  if (idx <= 0 || idx === filename.length - 1) return ""

  return filename.slice(idx).toLowerCase()
}

function stripControlChars(input: string): string {
  let out = ""
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0x20 && code !== 0x7f) {
      out += ch
    }
  }

  return out
}

function hasControlChars(input: string): boolean {
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) {
      return true
    }
  }

  return false
}

export function sanitizeAttachmentFilename(raw: string): string {
  const leaf = raw.replaceAll("\\", "/").split("/").pop() ?? ""
  const base = stripControlChars(leaf)
    .replaceAll(/\.\.+/g, ".")
    .replaceAll(/[^\w.\-() ]+/g, "_")
    .replaceAll(/\s+/g, " ")
    .trim()

  if (!base || base === "." || base === "..") {
    return "priloga"
  }

  if (base.length <= 140) return base

  const ext = getFileExtension(base)
  const stemLen = Math.max(16, 140 - ext.length)

  return `${base.slice(0, stemLen)}${ext}`
}

export function isBlockedMimeOrExtension(
  filename: string,
  contentType: string | null | undefined
): boolean {
  const ext = getFileExtension(filename)
  if (BLOCKED_EXTENSIONS.has(ext)) return true

  const normalizedMime = (contentType ?? "")
    .split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (!normalizedMime) return false

  return BLOCKED_MIME_SUBSTRINGS.some((needle) =>
    normalizedMime.includes(needle)
  )
}

function sniffDangerousMarkup(bytes: Uint8Array, mime: string): boolean {
  if (
    !mime.startsWith("image/") &&
    !mime.startsWith("text/") &&
    mime !== "application/octet-stream"
  ) {
    return false
  }
  const sample = Buffer.from(bytes.subarray(0, 256))
    .toString("utf8")
    .trimStart()
    .toLowerCase()

  return (
    sample.startsWith("<svg") ||
    sample.startsWith("<?xml") ||
    sample.startsWith("<!doctype html") ||
    sample.startsWith("<html") ||
    sample.startsWith("<script")
  )
}

export function validateEmailAttachment(params: {
  filename: string
  contentType?: string | null
  bytes: Uint8Array
}): AttachmentValidationResult {
  const filename = sanitizeAttachmentFilename(params.filename)
  const sizeBytes = params.bytes.byteLength

  if (sizeBytes === 0) {
    return { ok: false, error: `Priloga "${filename}" je prazna.` }
  }
  if (sizeBytes > MAX_EMAIL_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `Priloga "${filename}" presega največjo dovoljeno velikost (10 MB).`,
    }
  }

  const rawMime = (params.contentType ?? "")
    .split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  const mime = rawMime || "application/octet-stream"

  if (isBlockedMimeOrExtension(filename, mime)) {
    return {
      ok: false,
      error: `Vrsta datoteke za "${filename}" ni dovoljena (SVG, HTML in izvršljive datoteke so blokirane).`,
    }
  }

  const ext = getFileExtension(filename)
  const isAllowedMime =
    ALLOWED_EMAIL_ATTACHMENT_MIMES.has(mime) ||
    (mime === "application/octet-stream" &&
      ALLOWED_GEO_OCTET_EXTENSIONS.has(ext))

  if (!isAllowedMime) {
    return {
      ok: false,
      error: `Nepodprt format datoteke "${filename}" (${mime}).`,
    }
  }

  if (sniffDangerousMarkup(params.bytes, mime)) {
    return {
      ok: false,
      error: `Vsebina datoteke "${filename}" ni dovoljena (zaznana oznaka SVG/HTML/XML).`,
    }
  }

  const sha256 = createHash("sha256").update(params.bytes).digest("hex")

  return {
    ok: true,
    filename,
    contentType: mime,
    sizeBytes,
    sha256,
  }
}

export function buildAttachmentObjectKey(
  direction: "inbound" | "outbound",
  filename: string,
  now: Date = new Date(),
  id: string = randomUUID()
): string {
  const year = String(now.getUTCFullYear())
  const month = String(now.getUTCMonth() + 1).padStart(2, "0")
  const safeName = sanitizeAttachmentFilename(filename)

  return `emails/${direction}/${year}/${month}/${id}/${safeName}`
}

const SAFE_OBJECT_KEY_RE =
  /^emails\/(?:inbound|outbound)\/\d{4}\/\d{2}\/[0-9a-zA-Z_-]+\/[^/\\]+$/

export function isSafeEmailAttachmentKey(
  key: string | null | undefined
): key is string {
  if (!key) return false
  if (key.length > 400) return false
  if (key.includes("..") || key.includes("\\")) return false
  if (hasControlChars(key)) return false

  return SAFE_OBJECT_KEY_RE.test(key)
}

export function normalizeStoredAttachment(
  raw: Record<string, unknown>
): StoredEmailAttachment | null {
  const rawName = raw.filename ?? raw.name
  const filename =
    typeof rawName === "string" && rawName.trim()
      ? sanitizeAttachmentFilename(rawName)
      : ""
  if (!filename) return null

  const rawSize = raw.sizeBytes ?? raw.size_bytes ?? raw.size
  const sizeBytes =
    typeof rawSize === "number" && Number.isFinite(rawSize) && rawSize >= 0
      ? Math.round(rawSize)
      : 0

  const rawType = raw.contentType ?? raw.content_type ?? raw.mimeType
  const contentType =
    typeof rawType === "string" && rawType.trim()
      ? rawType.trim()
      : "application/octet-stream"

  const rawBucket = raw.bucket
  const bucket =
    typeof rawBucket === "string" && rawBucket.trim() ? rawBucket.trim() : null

  const rawKey = raw.objectKey ?? raw.object_key
  const objectKey =
    typeof rawKey === "string" && isSafeEmailAttachmentKey(rawKey.trim())
      ? rawKey.trim()
      : null

  const rawSha = raw.sha256
  const sha256 =
    typeof rawSha === "string" && /^[0-9a-f]{64}$/i.test(rawSha.trim())
      ? rawSha.trim().toLowerCase()
      : null

  return {
    filename,
    sizeBytes,
    contentType,
    ...(bucket ? { bucket } : undefined),
    ...(objectKey ? { objectKey } : undefined),
    ...(sha256 ? { sha256 } : undefined),
  }
}

export function resolveSafeDownloadContentType(
  filename: string,
  declaredMime: string | null | undefined
): string {
  if (isBlockedMimeOrExtension(filename, declaredMime)) {
    return "application/octet-stream"
  }
  const normalized = (declaredMime ?? "").split(";", 1)[0]?.trim().toLowerCase()
  if (normalized && ALLOWED_EMAIL_ATTACHMENT_MIMES.has(normalized)) {
    return normalized
  }

  return "application/octet-stream"
}
