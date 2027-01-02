export const MAILBOX_ALIASES = [
  "podpora@geopodatki.si",
  "info@geopodatki.si",
  "racuni@geopodatki.si",
] as const

export type MailboxAlias = (typeof MAILBOX_ALIASES)[number]

export interface SenderIdentity {
  email: MailboxAlias
  displayName: string
  shortLabel: string
  formatted: string
}

export const SENDER_IDENTITIES: Record<MailboxAlias, SenderIdentity> = {
  "podpora@geopodatki.si": {
    email: "podpora@geopodatki.si",
    displayName: "Geopodatki.si Podpora",
    shortLabel: "podpora@",
    formatted: "Geopodatki.si Podpora <podpora@geopodatki.si>",
  },
  "info@geopodatki.si": {
    email: "info@geopodatki.si",
    displayName: "Geopodatki.si Info",
    shortLabel: "info@",
    formatted: "Geopodatki.si Info <info@geopodatki.si>",
  },
  "racuni@geopodatki.si": {
    email: "racuni@geopodatki.si",
    displayName: "Geopodatki.si Računi",
    shortLabel: "racuni@",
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

export function formatShortAlias(email: string | null | undefined): string {
  const addr = extractEmailAddress(email)
  if (!addr) return "podpora@"
  if (addr.endsWith("@geopodatki.si")) {
    return `${addr.split("@", 1)[0]}@`
  }

  return addr
}
