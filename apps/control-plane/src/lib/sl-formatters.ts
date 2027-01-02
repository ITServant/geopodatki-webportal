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

const ARCHETYPE_LABELS_SL: Record<string, string> = {
  hisa: "Hiša",
  stanovanje: "Stanovanje",
  stavba: "Stavba",
  kmetijsko: "Kmetijsko",
  gozd: "Gozd",
  zazidljivo: "Zazidljivo",
  parcela: "Parcela",
  poslovni: "Poslovni prostor",
  industrija: "Industrijski objekt",
  none: "Brez",
  unknown: "Neznano",
}

const HEALTH_STATUS_LABELS_SL: Record<string, string> = {
  healthy: "Zdravo",
  ok: "V redu",
  degraded: "Oslabljeno",
  warning: "Opozorilo",
  stale: "Zastarelo",
  down: "Nedosegljivo",
  unhealthy: "Nedosegljivo",
  error: "Napaka",
  unknown: "Neznano",
}

const MODULE_LABELS_SL: Record<string, string> = {
  consent: "Soglasja",
  forms: "Obrazci",
  billing: "Zaračunavanje",
  cadastre: "Kataster",
  reports: "Poročila",
  analytics: "Analitika",
  email: "E-pošta",
  emails: "E-pošta",
  crm: "CRM",
  api: "API",
  auth: "Prijava",
  ops: "Operacije",
  seo: "SEO",
  search: "Iskanje",
  maps: "Zemljevidi",
  admin: "Administracija",
  payments: "Plačila",
}

const JOB_STATUS_LABELS_SL: Record<string, string> = {
  pending: "V vrsti",
  queued: "V vrsti",
  processing: "V teku",
  running: "V teku",
  retrying: "Ponovni poskus",
  dead_letter: "Trajna napaka",
  failed: "Napaka",
  aborted_drop: "Prekinjeno",
  swapped: "Uspešno",
  completed: "Dokončano",
  ok: "Uspešno",
}

const ENTITLEMENT_MODE_LABELS_SL: Record<string, string> = {
  enforced: "Uveljavljeno",
  observe: "Opazovanje",
  shadow: "Senčni način",
  permissive: "Dovolilno",
  trial: "Preizkusno",
}

const DB_TABLE_LABELS_SL: Record<string, string> = {
  "ops.email_delivery_log": "Dnevnik dostave e-pošte",
  "ops.email_suppressions": "Seznam zavrnitev e-pošte",
  "ops.org_institutional_license": "B2B/B2G licence po meri",
  "core.cron_state": "Stanje urnikov",
  "core.job_queue": "Čakalna vrsta opravil",
  "cadastre.dataset_snapshot": "Posnetki registrov",
  "cadastre.report_cache": "Predpomnilnik poročil",
  "cadastre.opn_eup_zones": "Cone OPN/EUP",
  "cadastre.etn_sales": "Transakcije ETN",
  "cadastre.nrp_class": "Šifrant NRP",
  "cadastre.municipality_preemption": "Občinski odloki o predkupni pravici",
  "cadastre.pipeline_run": "Zagoni ETL",
  opn_eup_zones: "Cone OPN/EUP",
  parcel_public_view: "Parcele (javni pogled)",
}

const PISRS_ALERT_LABELS_SL: Record<string, string> = {
  none: "Brez sprememb",
  not_configured: "Ni nastavljeno",
  fetch_error: "Napaka prenosa",
  law_changed: "Sprememba predpisa",
}

/**
 * Formats a cadastre archetype code (e.g. `HISA`) into Slovenian sentence case (`Hiša`).
 */
export function formatArchetypeLabelSl(
  archetype: string | null | undefined
): string {
  if (!archetype) return "—"
  const trimmed = archetype.trim()
  if (!trimmed) return "—"

  return ARCHETYPE_LABELS_SL[trimmed.toLowerCase()] ?? trimmed
}

/**
 * Formats a tenant/service health status into Slovenian.
 */
export function formatHealthStatusSl(
  status: string | null | undefined
): string {
  if (!status) return "Neznano"
  const key = status.trim().toLowerCase()

  return HEALTH_STATUS_LABELS_SL[key] ?? status
}

/**
 * Formats a lowercase module tag (e.g. `consent`, `forms`) into Slovenian.
 */
export function formatModuleLabelSl(mod: string | null | undefined): string {
  if (!mod) return "—"
  const trimmed = mod.trim()
  if (!trimmed) return "—"

  return MODULE_LABELS_SL[trimmed.toLowerCase()] ?? trimmed
}

/**
 * Formats a job queue or ETL pipeline status into Slovenian.
 */
export function formatJobStatusSl(status: string | null | undefined): string {
  if (!status) return "—"
  const key = status.trim().toLowerCase()

  return JOB_STATUS_LABELS_SL[key] ?? status
}

/**
 * Formats an entitlement mode string into Slovenian.
 */
export function formatEntitlementModeSl(
  mode: string | null | undefined
): string {
  if (!mode) return "—"
  const key = mode.trim().toLowerCase()

  return ENTITLEMENT_MODE_LABELS_SL[key] ?? mode
}

/**
 * Translates raw DB table identifiers into readable Slovenian labels.
 */
export function formatDbTableLabelSl(
  tableName: string | null | undefined
): string {
  if (!tableName) return "—"
  const trimmed = tableName.trim()

  return DB_TABLE_LABELS_SL[trimmed] ?? trimmed
}

/**
 * Formats a PISRS alert classification (e.g. `NONE`) into Slovenian.
 */
export function formatPisrsAlertLabelSl(
  kind: string | null | undefined
): string {
  if (!kind) return "Brez sprememb"
  const key = kind.trim().toLowerCase()

  return PISRS_ALERT_LABELS_SL[key] ?? kind
}

/**
 * Shortens long UUID-like strings for compact display with copy buttons.
 */
export function shortenUuid(
  id: string | null | undefined,
  head = 8,
  tail = 4
): string {
  if (!id) return "—"
  const trimmed = id.trim()
  if (trimmed.length <= head + tail + 1) return trimmed

  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`
}
