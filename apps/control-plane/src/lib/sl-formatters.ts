const SKU_LABELS_SL: Record<string, string> = {
  pdf_report: "Poročilo (PDF)",
  dxf_only: "Geodetska skica (DXF/GPKG)",
  bundle_pdf_dxf: "Komplet (PDF + DXF/GPKG)",
  b2b_pro_monthly: "B2B Pro (mesečni)",
  b2b_pro_annual: "B2B Pro (letni)",
  b2b_pro_plus_monthly: "B2B Pro+ (mesečni)",
  b2b_pro_plus_annual: "B2B Pro+ (letni)",
  b2b_studio_monthly: "B2B Studio (mesečni)",
  b2b_studio_annual: "B2B Studio (letni)",
  b2b_pro_prepaid_6m: "B2B Pro (6-mesečni predplačniški)",
  credits_5: "Zaloga 5 poročil",
  credits_10: "Zaloga 10 poročil",
  credits_20: "Zaloga 20 poročil",
  credits_50: "Zaloga 50 poročil",
  credits_100: "Zaloga 100 poročil",
}

const PAYMENT_METHOD_LABELS_SL: Record<string, string> = {
  card: "Bančna kartica (Stripe)",
  stripe: "Bančna kartica (Stripe)",
  bank_transfer: "SEPA nakazilo na račun podjetja",
  sepa: "SEPA nakazilo na račun podjetja",
  promo: "Promocijska koda",
  promo_100: "Promocijska koda (100 %)",
}

const STATUS_LABELS_SL: Record<string, string> = {
  paid: "Plačano",
  pending: "V obdelavi",
  awaiting_bank_transfer: "Čaka SEPA plačilo",
  refunded: "Povrnjeno",
  failed: "Neuspešno",
  voided: "Stornirano",
  storno: "Stornirano",
  active: "Aktivno",
  trialing: "Preizkusno",
  canceled: "Preklicano",
  cancelled: "Preklicano",
  synced: "Sinhronizirano",
  awaiting_eor: "Čaka EOR",
  dead_letter: "Napaka pošiljanja",
}

export function formatEurSl(amount: number): string {
  return `${amount.toLocaleString("sl-SI", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`
}

type DateInput = string | Date | null | undefined

/**
 * Formats an ISO string or Date to strict Slovenian `dd. mm. yyyy` (e.g. `13. 12. 2026`).
 */
export function formatDateSl(iso: DateInput): string {
  if (!iso) return "—"
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return typeof iso === "string" ? iso : "—"

  const dd = String(d.getDate()).padStart(2, "0")
  const mm = String(d.getMonth() + 1).padStart(2, "0")
  const yyyy = String(d.getFullYear())

  return `${dd}. ${mm}. ${yyyy}`
}

const LJUBLJANA_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("sl-SI", {
  timeZone: "Europe/Ljubljana",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})

/**
 * Formats an ISO string or Date in `Europe/Ljubljana` as `DD. MM. YYYY HH:MM`.
 */
export function formatDateTimeSl(iso: DateInput): string {
  if (!iso) return "—"
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return typeof iso === "string" ? iso : "—"

  const parts = LJUBLJANA_DATE_TIME_FORMATTER.formatToParts(d)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ""

  return `${pick("day")}. ${pick("month")}. ${pick("year")} ${pick("hour")}:${pick("minute")}`
}

/**
 * Formats a concise Slovenian relative hint (e.g. `pred 4 min`, `čez 1 min`).
 */
export function formatRelativeTimeSl(
  iso: DateInput,
  nowMs: number = Date.now()
): string | null {
  if (!iso) return null
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return null

  const diffSec = Math.round((d.getTime() - nowMs) / 1000)
  const absSec = Math.abs(diffSec)

  if (absSec < 45) {
    return diffSec <= 0 ? "ravnokar" : "zdaj"
  }

  const absMin = Math.round(absSec / 60)
  if (absMin < 60) {
    return diffSec < 0 ? `pred ${absMin} min` : `čez ${absMin} min`
  }

  const absHours = Math.round(absMin / 60)
  if (absHours < 24) {
    return diffSec < 0 ? `pred ${absHours} h` : `čez ${absHours} h`
  }

  const absDays = Math.round(absHours / 24)

  return diffSec < 0
    ? `pred ${absDays} ${absDays === 1 ? "dnevom" : "dni"}`
    : `čez ${absDays} ${absDays === 1 ? "dan" : "dni"}`
}

/**
 * Parses a Slovenian date (`dd. mm. yyyy` or `d. m. yyyy`) or ISO `YYYY-MM-DD`
 * into `YYYY-MM-DD`, returning `null` if invalid.
 */
export function parseDateSl(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (isoMatch) {
    return trimmed
  }

  const slMatch = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\.?$/.exec(trimmed)
  if (!slMatch) return null

  const day = Number(slMatch[1])
  const month = Number(slMatch[2])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const year = Number(slMatch[3])
  const d = new Date(Date.UTC(year, month - 1, day))
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return null
  }

  return `${String(year)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function formatSkuLabelSl(sku: string | null | undefined): string {
  if (!sku) return "—"
  const trimmed = sku.trim()

  return SKU_LABELS_SL[trimmed] ?? trimmed
}

export function formatPaymentMethodSl(
  method: string | null | undefined
): string {
  if (!method) return "—"
  const key = method.trim().toLowerCase()

  return PAYMENT_METHOD_LABELS_SL[key] ?? method
}

export function formatOrderStatusSl(status: string | null | undefined): string {
  if (!status) return "—"
  const key = status.trim().toLowerCase()

  return STATUS_LABELS_SL[key] ?? status
}
