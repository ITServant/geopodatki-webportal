import PostalMime from "postal-mime"

export interface Env {
  ADMIN_INGEST_URL: string
  INBOUND_EMAIL_WEBHOOK_SECRET?: string
  BACKUP_FORWARD_TO?: string
  S3_ENDPOINT?: string
  S3_BUCKET?: string
  S3_EXPORTS_BUCKET?: string
  S3_EMAIL_ATTACHMENTS_BUCKET?: string
  S3_ACCESS_KEY_ID?: string
  S3_SECRET_ACCESS_KEY?: string
  S3_REGION?: string
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024 // 10 MB per file
const MAX_TOTAL_ATTACHMENTS_BYTES = 20 * 1024 * 1024 // 20 MB per email

const ALLOWED_ATTACHMENT_MIMES = new Set<string>([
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

const ALLOWED_GEO_OCTET_EXTS = new Set<string>([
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

function sanitizeFilename(raw: string): string {
  const leaf = raw.replaceAll("\\", "/").split("/").pop() ?? ""
  const base = stripControlChars(leaf)
    .replaceAll(/\.\.+/g, ".")
    .replaceAll(/[^\w.\-() ]+/g, "_")
    .replaceAll(/\s+/g, " ")
    .trim()

  if (!base || base === "." || base === "..") return "priloga"
  if (base.length <= 140) return base
  const dotIdx = base.lastIndexOf(".")
  const ext = dotIdx > 0 ? base.slice(dotIdx).toLowerCase() : ""

  return `${base.slice(0, Math.max(16, 140 - ext.length))}${ext}`
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".")
  if (idx <= 0 || idx === filename.length - 1) return ""

  return filename.slice(idx).toLowerCase()
}

function isAllowedInboundAttachment(
  filename: string,
  mimeType: string,
  bytes: Uint8Array
): boolean {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    return false
  }
  const ext = getExtension(filename)
  if (BLOCKED_EXTENSIONS.has(ext)) return false
  const mime = mimeType.split(";", 1)[0]?.trim().toLowerCase() || ""
  if (BLOCKED_MIME_SUBSTRINGS.some((s) => mime.includes(s))) return false
  const mimeOk =
    ALLOWED_ATTACHMENT_MIMES.has(mime) ||
    (mime === "application/octet-stream" && ALLOWED_GEO_OCTET_EXTS.has(ext))
  if (!mimeOk) return false
  if (
    mime.startsWith("image/") ||
    mime.startsWith("text/") ||
    mime === "application/octet-stream"
  ) {
    const decoder = new TextDecoder("utf-8", {
      fatal: false,
      ignoreBOM: false,
    })
    const sample = decoder
      .decode(bytes.subarray(0, 256))
      .trimStart()
      .toLowerCase()
    if (
      sample.startsWith("<svg") ||
      sample.startsWith("<?xml") ||
      sample.startsWith("<!doctype html") ||
      sample.startsWith("<html") ||
      sample.startsWith("<script")
    ) {
      return false
    }
  }

  return true
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

async function sha256HexWeb(data: Uint8Array | string): Promise<string> {
  const encoder = new TextEncoder()
  const bytes =
    typeof data === "string" ? encoder.encode(data) : new Uint8Array(data)

  return toHex(await crypto.subtle.digest("SHA-256", bytes))
}

async function hmacSha256Web(
  key: ArrayBuffer | Uint8Array | string,
  data: string
): Promise<ArrayBuffer> {
  const encoder = new TextEncoder()
  const rawKeyBytes =
    typeof key === "string"
      ? encoder.encode(key)
      : key instanceof Uint8Array
        ? key
        : new Uint8Array(key)
  const keyBytes = new Uint8Array(rawKeyBytes.byteLength)
  keyBytes.set(rawKeyBytes)
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )

  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data))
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

async function uploadAttachmentToRustFs(
  env: Env,
  params: {
    filename: string
    contentType: string
    bytes: Uint8Array
    sha256: string
  }
): Promise<null | { bucket: string; objectKey: string }> {
  const endpoint = env.S3_ENDPOINT?.trim().replace(/\/+$/, "")
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim()
  if (!endpoint || !accessKeyId || !secretAccessKey) return null

  const bucket =
    env.S3_EMAIL_ATTACHMENTS_BUCKET?.trim() ||
    env.S3_BUCKET?.trim() ||
    env.S3_EXPORTS_BUCKET?.trim() ||
    "geopodatki-exports"
  const region = env.S3_REGION?.trim() || "us-east-1"

  const now = new Date()
  const year = String(now.getUTCFullYear())
  const month = String(now.getUTCMonth() + 1).padStart(2, "0")
  const safeName = sanitizeFilename(params.filename)
  const objectKey = `emails/inbound/${year}/${month}/${crypto.randomUUID()}/${safeName}`

  const amzDate = now
    .toISOString()
    .replaceAll(/[:-]/g, "")
    .replace(/\.\d{3}Z$/, "Z")
  const dateStamp = amzDate.slice(0, 8)
  const parsedEndpoint = new URL(endpoint)
  const basePath = parsedEndpoint.pathname.replace(/\/+$/, "")
  const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodeS3Path(objectKey)}`
  const uploadUrl = `${parsedEndpoint.origin}${canonicalUri}`

  const headerMap: Record<string, string> = {
    "content-type": params.contentType,
    host: parsedEndpoint.host,
    "x-amz-content-sha256": params.sha256,
    "x-amz-date": amzDate,
    "x-amz-meta-filename": encodeURIComponent(safeName),
    "x-amz-meta-sha256": params.sha256,
  }
  const sortedNames = Object.keys(headerMap).sort((a, b) => a.localeCompare(b))
  const canonicalHeaders = sortedNames
    .map((k) => `${k}:${headerMap[k]!.trim()}\n`)
    .join("")
  const signedHeaders = sortedNames.join(";")
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    params.sha256,
  ].join("\n")

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256HexWeb(canonicalRequest),
  ].join("\n")

  const kDate = await hmacSha256Web(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = await hmacSha256Web(kDate, region)
  const kService = await hmacSha256Web(kRegion, "s3")
  const kSigning = await hmacSha256Web(kService, "aws4_request")
  const signature = toHex(await hmacSha256Web(kSigning, stringToSign))
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  try {
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: { ...headerMap, authorization },
      body: new Uint8Array(params.bytes),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      console.warn(
        `[email-router] RustFS upload failed HTTP ${res.status} for ${safeName}`
      )

      return null
    }

    return { bucket, objectKey }
  } catch (err) {
    console.warn("[email-router] RustFS upload error", err)

    return null
  }
}

interface ForwardableEmailMessage {
  readonly from: string
  readonly to: string
  readonly raw: ReadableStream<Uint8Array>
  readonly headers: Headers
  forward: (rcptTo: string, headers?: Headers) => Promise<void>
}

interface ExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void
}

async function readStreamToArrayBuffer(
  stream: ReadableStream<Uint8Array>
): Promise<ArrayBuffer> {
  const response = new Response(stream)

  return response.arrayBuffer()
}

function getHeader(
  headers: { key: string; value: string }[],
  name: string
): string | null {
  const lower = name.toLowerCase()
  const found = headers.find((h) => h.key.toLowerCase() === lower)

  return found?.value?.trim() || null
}

function extractBareEmail(raw: string | null | undefined): string {
  if (!raw) return ""
  const match = /<([^>]+)>/.exec(raw)

  return (match?.[1] ?? raw).trim().toLowerCase()
}

function getSkipReason(params: {
  messageFrom: string
  fromEmail: string
  returnPath: string | null
  autoSubmitted: string | null
  xAutoResponseSuppress: string | null
  precedence: string | null
}): string | null {
  const envelopeFrom = params.messageFrom.trim()
  const rp = params.returnPath?.trim() ?? ""
  if (!envelopeFrom || envelopeFrom === "<>" || rp === "<>") {
    return "null_return_path"
  }

  const addr = extractBareEmail(params.fromEmail || envelopeFrom)
  const atIdx = addr.lastIndexOf("@")
  if (atIdx !== -1) {
    const localPart = addr.slice(0, atIdx)
    if (localPart === "mailer-daemon" || localPart === "postmaster") {
      return `bounce_sender:${localPart}`
    }
    const domain = addr.slice(atIdx + 1)
    if (domain === "geopodatki.si") {
      return "internal_self_sender"
    }
  }

  const autoSub = params.autoSubmitted?.trim().toLowerCase()
  if (autoSub && autoSub !== "no") {
    return `auto_submitted:${autoSub}`
  }

  if (params.xAutoResponseSuppress?.trim()) {
    return "x_auto_response_suppress"
  }

  const prec = params.precedence?.trim().toLowerCase()
  if (prec && ["auto_reply", "bulk", "junk", "list"].includes(prec)) {
    return `precedence:${prec}`
  }

  return null
}

async function forwardToAdminWebhook(
  message: ForwardableEmailMessage,
  env: Env
): Promise<void> {
  const secret = env.INBOUND_EMAIL_WEBHOOK_SECRET?.trim()
  const url = env.ADMIN_INGEST_URL?.trim()
  if (!secret || !url) {
    console.warn(
      "[email-router] Missing INBOUND_EMAIL_WEBHOOK_SECRET or ADMIN_INGEST_URL; skipping webhook"
    )

    return
  }

  try {
    const rawBuffer = await readStreamToArrayBuffer(message.raw)
    const parsed = await PostalMime.parse(rawBuffer)

    const messageId =
      parsed.messageId?.trim() ||
      getHeader(parsed.headers, "message-id") ||
      message.headers.get("message-id") ||
      null
    const inReplyTo =
      parsed.inReplyTo?.trim() ||
      getHeader(parsed.headers, "in-reply-to") ||
      message.headers.get("in-reply-to") ||
      null
    const references =
      parsed.references?.trim() ||
      getHeader(parsed.headers, "references") ||
      message.headers.get("references") ||
      null
    const autoSubmitted =
      getHeader(parsed.headers, "auto-submitted") ||
      message.headers.get("auto-submitted") ||
      null
    const xAutoResponseSuppress =
      getHeader(parsed.headers, "x-auto-response-suppress") ||
      message.headers.get("x-auto-response-suppress") ||
      null
    const precedence =
      getHeader(parsed.headers, "precedence") ||
      message.headers.get("precedence") ||
      null
    const returnPath =
      getHeader(parsed.headers, "return-path") ||
      message.headers.get("return-path") ||
      message.from ||
      null

    const fromEmail = parsed.from?.address || message.from
    const skipReason = getSkipReason({
      messageFrom: message.from,
      fromEmail,
      returnPath,
      autoSubmitted,
      xAutoResponseSuppress,
      precedence,
    })

    if (skipReason) {
      console.info(
        JSON.stringify({
          event: "email_router.ingest.skipped",
          reason: skipReason,
          to: message.to,
        })
      )

      return
    }

    let totalAttachmentBytes = 0
    const attachments: {
      filename: string
      contentType: string
      size: number
      sizeBytes: number
      bucket?: string
      objectKey?: string
      sha256?: string
    }[] = []

    for (const att of parsed.attachments ?? []) {
      const filename = sanitizeFilename(att.filename || "priloga")
      const contentType =
        (att.mimeType || "application/octet-stream")
          .split(";", 1)[0]
          ?.trim()
          .toLowerCase() || "application/octet-stream"
      const encoder = new TextEncoder()
      const bytes =
        typeof att.content === "string"
          ? encoder.encode(att.content)
          : att.content instanceof ArrayBuffer
            ? new Uint8Array(att.content)
            : new Uint8Array(att.content ?? new ArrayBuffer(0))
      const sizeBytes = bytes.byteLength

      const metaEntry: {
        filename: string
        contentType: string
        size: number
        sizeBytes: number
        bucket?: string
        objectKey?: string
        sha256?: string
      } = {
        filename,
        contentType,
        size: sizeBytes,
        sizeBytes,
      }

      if (
        totalAttachmentBytes + sizeBytes <= MAX_TOTAL_ATTACHMENTS_BYTES &&
        isAllowedInboundAttachment(filename, contentType, bytes)
      ) {
        totalAttachmentBytes += sizeBytes
        const sha256 = await sha256HexWeb(bytes)
        const uploaded = await uploadAttachmentToRustFs(env, {
          filename,
          contentType,
          bytes,
          sha256,
        })
        if (uploaded) {
          metaEntry.bucket = uploaded.bucket
          metaEntry.objectKey = uploaded.objectKey
          metaEntry.sha256 = sha256
        }
      }

      attachments.push(metaEntry)
    }

    const payload = {
      messageId,
      inReplyTo,
      references,
      fromEmail,
      fromName: parsed.from?.name || null,
      toEmail: message.to,
      subject: parsed.subject || "(brez zadeve)",
      text: parsed.text || "",
      html: parsed.html || null,
      returnPath,
      autoSubmitted,
      xAutoResponseSuppress,
      precedence,
      attachments,
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    })

    if (!res.ok) {
      console.error(`[email-router] Ingest webhook returned HTTP ${res.status}`)
    }
  } catch (err) {
    console.error("[email-router] Failed to ingest email into admin", err)
  }
}

const worker = {
  async email(
    message: ForwardableEmailMessage,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    // Always forward backup mail FIRST so delivery is guaranteed and never double-buffers with PostalMime
    const backupTo = env.BACKUP_FORWARD_TO?.trim()
    if (backupTo) {
      await message.forward(backupTo)
    }

    ctx.waitUntil(forwardToAdminWebhook(message, env))
  },
}

export default worker
