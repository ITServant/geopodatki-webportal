export const MAILBOX_ALIASES = [
  "podpora@geopodatki.si",
  "info@geopodatki.si",
  "racuni@geopodatki.si",
] as const

export type MailboxAlias = (typeof MAILBOX_ALIASES)[number]

export const SIGNATURE_PRESETS = ["team", "andrej", "none"] as const

export type SignaturePreset = (typeof SIGNATURE_PRESETS)[number]

export const DEFAULT_SIGNATURE_PRESET: SignaturePreset = "team"

export const SIGNATURE_PRESET_LABELS: Record<SignaturePreset, string> = {
  team: "Ekipa Geopodatki.si",
  andrej: "Andrej Sluga",
  none: "Brez podpisa",
}

export interface SenderIdentity {
  email: MailboxAlias
  displayName: string
  shortLabel: string
  departmentLabel: string
  departmentSubtitle: string
  hoursNote?: string
  formatted: string
}

export const SENDER_IDENTITIES: Record<MailboxAlias, SenderIdentity> = {
  "podpora@geopodatki.si": {
    email: "podpora@geopodatki.si",
    displayName: "Geopodatki.si Podpora",
    shortLabel: "podpora@",
    departmentLabel: "Podpora",
    departmentSubtitle: "Podpora uporabnikom",
    hoursNote: "Pon–pet, 09:00–16:00",
    formatted: "Geopodatki.si Podpora <podpora@geopodatki.si>",
  },
  "info@geopodatki.si": {
    email: "info@geopodatki.si",
    displayName: "Geopodatki.si Info",
    shortLabel: "info@",
    departmentLabel: "Info",
    departmentSubtitle: "Splošne informacije in poslovne ponudbe",
    formatted: "Geopodatki.si Info <info@geopodatki.si>",
  },
  "racuni@geopodatki.si": {
    email: "racuni@geopodatki.si",
    displayName: "Geopodatki.si Računi",
    shortLabel: "racuni@",
    departmentLabel: "Računi",
    departmentSubtitle: "Obračun in računovodstvo",
    formatted: "Geopodatki.si Računi <racuni@geopodatki.si>",
  },
}

export const DEFAULT_MAILBOX_ALIAS: MailboxAlias = "podpora@geopodatki.si"

export function isAllowedMailboxAlias(value: string): value is MailboxAlias {
  return (MAILBOX_ALIASES as readonly string[]).includes(
    value.trim().toLowerCase()
  )
}

export function resolveSenderIdentity(
  email: string | null | undefined
): SenderIdentity {
  const normalized = (email ?? "").trim().toLowerCase()
  if (isAllowedMailboxAlias(normalized)) {
    return SENDER_IDENTITIES[normalized]
  }

  return SENDER_IDENTITIES[DEFAULT_MAILBOX_ALIAS]
}

/**
 * Extracts and normalizes an email address from a header like
 * `"Name <addr@geopodatki.si>"` or `"addr@geopodatki.si"`.
 */
export function extractEmailAddress(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim()
  const bracketMatch = /<([^>]+)>/.exec(trimmed)
  const candidate = (bracketMatch?.[1] ?? trimmed).trim().toLowerCase()

  return candidate
}

/**
 * Normalizes an inbound `To:` address into `received_on`:
 * preserves `podpora@`, `info@`, `racuni@geopodatki.si`, or any matched
 * `@geopodatki.si` address; falls back to `podpora@geopodatki.si`.
 */
export function normalizeReceivedOn(
  toEmail: string | null | undefined
): string {
  const raw = (toEmail ?? "").toLowerCase()
  for (const alias of MAILBOX_ALIASES) {
    if (raw.includes(alias)) return alias
  }
  const gpMatch = /([a-z0-9._%+-]+@geopodatki\.si)/.exec(raw)
  if (gpMatch?.[1]) {
    return gpMatch[1]
  }

  return DEFAULT_MAILBOX_ALIAS
}

/**
 * Ensures the subject contains `[#GP-<8-hex>]` so inbound replies can thread
 * even when an email client strips `In-Reply-To`/`References`.
 */
export function ensureTicketTag(subject: string, contactId: string): string {
  const tag = `[#GP-${contactId.slice(0, 8).toLowerCase()}]`
  if (subject.toLowerCase().includes(tag.toLowerCase())) {
    return subject.trim()
  }

  return `${subject.trim()} ${tag}`
}

/**
 * Human-readable Slovenian subject fallback map for legacy (pre-0025)
 * `ops.email_delivery_log` rows where `subject` is NULL.
 */
export const EMAIL_TEMPLATE_FALLBACK_SL: Record<string, string> = {
  auth_user_magic_link: "Prijava v Geopodatki.si",
  auth_admin_magic_link: "Prijava v nadzorno ploščo",
  auth_admin_invite: "Povabilo v nadzorno ploščo",
  order_confirmed: "Potrditev naročila",
  order_confirmed_b2c: "Potrditev naročila (Fizična oseba)",
  order_confirmed_b2b: "Potrditev naročila (Podjetje)",
  order_sepa_instructions: "Predračun in navodila za SEPA nakazilo",
  order_sepa_reminder_day3: "Opomnik za SEPA plačilo predračuna",
  order_sepa_paid: "Potrditev prejetega SEPA plačila",
  order_expired: "Naročilo je poteklo",
  order_refunded: "Potrdilo o vračilu plačila",
  invoice_minimax_issued: "Izdani račun (Minimax)",
  credit_note: "Dobropis",
  team_invite: "Povabilo v ekipo podjetja",
  subscription_activated: "Aktivacija naročnine",
  subscription_dunning: "Opomnik za neuspešno plačilo naročnine",
  subscription_canceled: "Preklic naročnine",
  contact_received: "Prejeli smo vaše sporočilo",
  contact_user_receipt: "Potrditev prejema povpraševanja",
  contact_admin_alert: "Novo povpraševanje (admin obvestilo)",
  contact_direct_reply: "Odgovor podpore",
  contact_direct_compose: "Neposredno sporočilo",
  feedback_suggestion_receipt: "Hvala za vaš predlog",
  partner_application_receipt: "Prijava za partnerstvo",
  account_deleted_gdpr: "Potrdilo o izbrisu računa (GDPR)",
  gz1c_decree_alert_confirmation: "Potrditev obveščanja o odloku GZ-1",
  admin_ops_alert: "Sistemsko obvestilo",
  custom_offer_link: "Ponudba po meri",
  b2b_offer: "B2B ponudba",
}

export function resolveEmailDisplaySubject(row: {
  subject?: string | null
  template?: string | null
}): string {
  const realSubject = row.subject?.trim()
  if (realSubject) return realSubject

  const tpl = row.template?.trim() ?? ""
  const fallback = Object.hasOwn(EMAIL_TEMPLATE_FALLBACK_SL, tpl)
    ? EMAIL_TEMPLATE_FALLBACK_SL[tpl]
    : undefined
  if (fallback) {
    return fallback
  }
  if (tpl) {
    return tpl.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase())
  }

  return "Transakcijsko sporočilo"
}

export interface AttachmentMetadata {
  filename: string
  sizeBytes: number | null
  contentType: string | null
  bucket?: string | null
  objectKey?: string | null
  sha256?: string | null
}

/**
 * Extracts attachment metadata (filename, optional size/content-type, and
 * optional RustFS/S3 storage pointer for downloadable attachments).
 */
export function extractAttachmentMetadata(raw: unknown): AttachmentMetadata[] {
  if (!Array.isArray(raw)) return []

  const result: AttachmentMetadata[] = []
  for (const item of raw) {
    if (typeof item === "string") {
      const filename = item.trim()
      if (filename) {
        result.push({ filename, sizeBytes: null, contentType: null })
      }
      continue
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>
      const rawName = rec.filename ?? rec.name
      const filename = typeof rawName === "string" ? rawName.trim() : ""
      if (!filename) continue

      const rawSize = rec.size ?? rec.size_bytes ?? rec.sizeBytes
      const parsedSize =
        typeof rawSize === "number" && Number.isFinite(rawSize) && rawSize >= 0
          ? rawSize
          : null

      const rawType = rec.content_type ?? rec.contentType ?? rec.mimeType
      const contentType =
        typeof rawType === "string" && rawType.trim() ? rawType.trim() : null

      const rawBucket = rec.bucket
      const bucket =
        typeof rawBucket === "string" && rawBucket.trim()
          ? rawBucket.trim()
          : null

      const rawKey = rec.objectKey ?? rec.object_key
      const objectKey =
        typeof rawKey === "string" && rawKey.trim() ? rawKey.trim() : null

      const rawSha = rec.sha256
      const sha256 =
        typeof rawSha === "string" && rawSha.trim() ? rawSha.trim() : null

      result.push({
        filename,
        sizeBytes: parsedSize,
        contentType,
        ...(bucket ? { bucket } : undefined),
        ...(objectKey ? { objectKey } : undefined),
        ...(sha256 ? { sha256 } : undefined),
      })
    }
  }

  return result
}

export function formatAttachmentSize(sizeBytes: number | null): string | null {
  if (sizeBytes === null || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return null
  }
  if (sizeBytes < 1024) return `${Math.round(sizeBytes)} B`
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 1024)} KB`

  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
}

export function resolveEmailTemplateLabel(
  template: string | null | undefined
): string {
  const tpl = template?.trim() ?? ""
  if (!tpl) return "Neznana predloga"
  const mapped = Object.hasOwn(EMAIL_TEMPLATE_FALLBACK_SL, tpl)
    ? EMAIL_TEMPLATE_FALLBACK_SL[tpl]
    : undefined
  if (mapped) return mapped

  return tpl.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase())
}

const CONTACT_SCOPE_RE =
  /^contact_(?:reply|compose):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/**
 * Extracts the CRM contact UUID from `ops.email_delivery_log.dedupe_scope`
 * when the outbound email belongs to a CRM reply or direct compose thread.
 */
export function extractContactIdFromDedupeScope(
  scope: string | null | undefined
): string | null {
  const trimmed = (scope ?? "").trim()
  const match = CONTACT_SCOPE_RE.exec(trimmed)

  return match?.[1]?.toLowerCase() ?? null
}

export function formatTicketId(contactId: string): string {
  return `#GP-${contactId.slice(0, 8).toLowerCase()}`
}

export function truncateDedupeScope(
  scope: string | null | undefined,
  maxLength = 28
): string {
  const trimmed = (scope ?? "").trim()
  if (!trimmed) return "—"
  if (trimmed.length <= maxLength) return trimmed

  return `${trimmed.slice(0, Math.max(8, maxLength - 9))}…${trimmed.slice(-8)}`
}

export function formatShortAlias(email: string | null | undefined): string {
  const addr = extractEmailAddress(email)
  if (!addr) return "podpora@"
  if (addr.endsWith("@geopodatki.si")) {
    return `${addr.split("@", 1)[0]}@`
  }

  return addr
}

const QUOTE_DELIMITER_PATTERNS: readonly RegExp[] = [
  /^On .+ wrote:\s*$/i,
  /^Dne .+ (?:napisal|napisala|wrote).*:\s*$/i,
  /^-{2,}\s*(?:Original Message|Izvirno sporočilo)/i,
]

const WRAPPED_QUOTE_HEAD_PATTERN = /^(?:On|Dne)\s+\S+/i
const WRAPPED_QUOTE_TAIL_PATTERN =
  /^(?:<[^>]+>\s+)?(?:(?:je\s+)?napisal(?:\(-a\)|\/a)?|napisala|wrote)\s*:\s*$/i

function isQuoteDelimiterAt(lines: readonly string[], index: number): boolean {
  const trimmed = (lines[index] ?? "").trim()
  if (!trimmed) return false
  if (QUOTE_DELIMITER_PATTERNS.some((re) => re.test(trimmed))) {
    return true
  }
  if (index + 1 < lines.length && WRAPPED_QUOTE_HEAD_PATTERN.test(trimmed)) {
    const nextTrimmed = (lines[index + 1] ?? "").trim()
    if (WRAPPED_QUOTE_TAIL_PATTERN.test(nextTrimmed)) {
      return true
    }
  }

  return false
}

/**
 * Splits an inbound email body into the new reply (`main`) and any quoted
 * history (`quoted`) without modifying the stored DB message. Never hides the
 * entire message if `main` would be empty.
 */
export function splitQuotedEmailBody(text: string): {
  main: string
  quoted: string | null
} {
  if (!text) return { main: "", quoted: null }

  const lines = text.replaceAll("\r\n", "\n").split("\n")

  // 1. Explicit reply delimiter line (single-line or wrapped 2-line Gmail EN/SL, Outlook / Thunderbird)
  for (let i = 0; i < lines.length; i += 1) {
    if (!isQuoteDelimiterAt(lines, i)) continue
    const main = lines.slice(0, i).join("\n").trimEnd()
    const quoted = lines.slice(i).join("\n").trim()
    if (main.trim().length > 0 && quoted.length > 0) {
      return { main, quoted }
    }

    // If delimiter starts at the very top, do not hide the whole message.
    return { main: text, quoted: null }
  }

  // 2. Trailing `>` quoted block
  let trailingQuoteStart = -1
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = (lines[i] ?? "").trim()
    if (trimmed === "") {
      continue
    }
    if (trimmed.startsWith(">")) {
      trailingQuoteStart = i
    } else {
      break
    }
  }

  if (trailingQuoteStart > 0) {
    const main = lines.slice(0, trailingQuoteStart).join("\n").trimEnd()
    const quoted = lines.slice(trailingQuoteStart).join("\n").trim()
    if (main.trim().length > 0 && quoted.length > 0) {
      return { main, quoted }
    }
  }

  return { main: text, quoted: null }
}
