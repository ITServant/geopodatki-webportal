const SI_TZ = "Europe/Ljubljana"
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function toValidDate(input: Date | string): Date {
  const date = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date value: ${String(input)}`)
  }

  return date
}

/** Format date in Slovenian European format `D. M. YYYY` (e.g. `1. 1. 2005`, `31. 12. 2030`). */
export function formatDateSI(input: Date | string): string {
  if (typeof input === "string") {
    const m = ISO_DATE_ONLY_RE.exec(input.trim())
    if (m) {
      return `${String(Number(m[3]))}. ${String(Number(m[2]))}. ${m[1]}`
    }
  }

  const d = toValidDate(input)
  const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: SI_TZ,
    day: "numeric",
    month: "numeric",
    year: "numeric",
  })
  const parts = dateFormatter.formatToParts(d)
  const day = parts.find((p) => p.type === "day")?.value ?? ""
  const month = parts.find((p) => p.type === "month")?.value ?? ""
  const year = parts.find((p) => p.type === "year")?.value ?? ""

  return `${day}. ${month}. ${year}`
}

/** Format date and 24-hour time in Slovenian format `D. M. YYYY ob HH:mm` (Europe/Ljubljana). */
export function formatDateTimeSI(input: Date | string): string {
  const d = toValidDate(input)
  const datePart = formatDateSI(d)
  const timeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: SI_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  const timeParts = timeFormatter.formatToParts(d)
  const hour = timeParts.find((p) => p.type === "hour")?.value ?? "00"
  const minute = timeParts.find((p) => p.type === "minute")?.value ?? "00"

  return `${datePart} ob ${hour}:${minute}`
}
