const CITY_MUNICIPALITY_NAMES = new Set([
  "ljubljana",
  "maribor",
  "celje",
  "kranj",
  "koper",
  "koper - capodistria",
  "novo mesto",
  "velenje",
  "nova gorica",
  "krsko",
  "ptuj",
  "murska sobota",
  "slovenj gradec",
])

function normMunicipalityKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll("č", "c")
    .replaceAll("š", "s")
    .replaceAll("ž", "z")
    .replaceAll(/\s+/g, " ")
}

export function isMestnaObcinaOpnSupported(
  municipality: string | null | undefined
): boolean {
  const trimmed = municipality?.trim()
  if (!trimmed) return false
  const stripped = trimmed.replace(/^((mestna\s+)?občina\s+)+/i, "").trim()
  if (!stripped) return false

  return CITY_MUNICIPALITY_NAMES.has(normMunicipalityKey(stripped))
}

export function formatMunicipalityDisplay(municipality: string): string {
  const trimmed = municipality.trim()
  if (!trimmed) return "Občina ni znana"

  const stripped = trimmed.replace(/^((mestna\s+)?občina\s+)+/i, "").trim()
  if (!stripped) return "Občina ni znana"

  const norm = normMunicipalityKey(stripped)
  if (CITY_MUNICIPALITY_NAMES.has(norm)) {
    const baseName = norm === "koper - capodistria" ? "Koper" : stripped

    return `Mestna občina ${baseName}`
  }

  if (/^mestna\s+občina\s+/i.test(trimmed)) {
    return `Mestna občina ${stripped}`
  }

  return `Občina ${stripped}`
}

const SI_LOCALE = "sl-SI"

function toValidDate(input: Date | string): Date {
  const date = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date value: ${String(input)}`)
  }

  return date
}

/** Format date as `dd. mm. yyyy` (Slovenian standard). */
export function formatDateSI(input: Date | string): string {
  if (typeof input === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim())
    if (m) {
      return `${m[3]}. ${m[2]}. ${m[1]}`
    }
  }
  const d = toValidDate(input)
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()

  return `${day}. ${month}. ${year}`
}

/** Format date and 24-hour time as `D. M. YYYY ob HH:mm` (Europe/Ljubljana). */
export function formatDateTimeSI(input: Date | string): string {
  const d = toValidDate(input)
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Ljubljana",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  const dateParts = formatter.formatToParts(d)
  const day = dateParts.find((p) => p.type === "day")?.value ?? ""
  const month = dateParts.find((p) => p.type === "month")?.value ?? ""
  const year = dateParts.find((p) => p.type === "year")?.value ?? ""
  const hour = dateParts.find((p) => p.type === "hour")?.value ?? "00"
  const minute = dateParts.find((p) => p.type === "minute")?.value ?? "00"

  return `${day}. ${month}. ${year} ob ${hour}:${minute}`
}

/** Format time in 24-hour `HH:mm` format. */
export function formatTime24(input: Date | string): string {
  const d = toValidDate(input)
  const hours = String(d.getHours()).padStart(2, "0")
  const minutes = String(d.getMinutes()).padStart(2, "0")

  return `${hours}:${minutes}`
}

function formatNumberSI(value: number, maximumFractionDigits = 2): string {
  const safeMax = Math.max(0, Math.min(20, Math.trunc(maximumFractionDigits)))
  const minDigits = safeMax > 0 && !Number.isSafeInteger(value) ? 1 : 0
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: safeMax,
  })

  return formatter.format(value)
}

/** Format decimal number with Slovenian decimal comma. */
export function formatDecimalSI(value: number, fractionDigits = 2): string {
  const safeDigits = Math.max(0, Math.min(20, Math.trunc(fractionDigits)))
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    minimumFractionDigits: safeDigits,
    maximumFractionDigits: safeDigits,
  })

  return formatter.format(value)
}

/** Normalize parcel number slashes (`701/5` -> `701-5`) for safe URL path segments. */
export function formatParcelUrlSlug(parcelNumber: string): string {
  return parcelNumber.trim().replaceAll("/", "-")
}

/** Format area in square meters with Slovenian decimal comma (`m²`). */
export function formatAreaM2(squareMeters: number): string {
  return `${formatNumberSI(squareMeters, 2)} m²`
}

/** Format distance: `< 1000 m` as `m`, `>= 1000 m` as `km` with Slovenian decimal comma. */
export function formatDistanceKm(meters: number): string {
  if (Math.abs(meters) < 1000) {
    return `${formatNumberSI(meters, 0)} m`
  }

  return `${formatNumberSI(meters / 1000, 2)} km`
}

/** Format temperature in degrees Celsius (`°C`) with Slovenian decimal comma. */
export function formatTempC(celsius: number): string {
  return `${formatNumberSI(celsius, 1)} °C`
}

/** Format integer with strict Slovenian thousands separator (including 4-digit numbers). */
export function formatIntSI(value: number): string {
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    maximumFractionDigits: 0,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)

  return formatter.format(value)
}

/** Format decimal number with Slovenian decimal comma and strict thousands separator. */
export function formatDecimalGroupedSI(
  value: number,
  fractionDigits = 1
): string {
  const safeDigits = Math.max(0, Math.min(20, Math.trunc(fractionDigits)))
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    minimumFractionDigits: safeDigits,
    maximumFractionDigits: safeDigits,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)

  return formatter.format(value)
}

/** Format area in square meters with strict Slovenian thousands separator (`m²`). */
export function formatAreaGroupedM2(squareMeters: number): string {
  const hasFraction = !Number.isSafeInteger(squareMeters)
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    minimumFractionDigits: hasFraction ? 1 : 0,
    maximumFractionDigits: 2,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)

  return `${formatter.format(squareMeters)} m²`
}

/**
 * Format area in square meters with strict Slovenian thousands separator
 * and a non-breaking space before `m²` (`1.848\u00a0m²`).
 */
export function formatAreaGroupedNbspM2(squareMeters: number): string {
  return formatAreaGroupedM2(squareMeters).replace(" m²", "\u{A0}m²")
}

/** Format integer EUR amount with strict Slovenian thousands separator (`6.500 €`). */
export function formatEurInt(amount: number): string {
  return `${formatIntSI(amount)} €`
}

/** Format EUR range with strict Slovenian thousands separator (`6.500 € – 16.000 €`). */
export function formatEurRangeSI(minEur: number, maxEur: number): string {
  return `${formatEurInt(minEur)} – ${formatEurInt(maxEur)}`
}

/** Format currency in EUR with Slovenian decimal comma. */
export function formatEur(amount: number): string {
  const formatter = new Intl.NumberFormat(SI_LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions)

  return `${formatter.format(amount)} €`
}

/** Format count with proper Slovenian singular/dual/3-4/5+ declension. */
export function formatCountSl(
  count: number,
  forms: readonly [singular: string, dual: string, few: string, many: string]
): string {
  const abs = Math.abs(Math.trunc(count))
  const mod100 = abs % 100
  const mod10 = abs % 10

  if (mod100 === 1 || (mod10 === 1 && mod100 !== 11)) {
    return `${String(count)} ${forms[0]}`
  }
  if (mod100 === 2 || (mod10 === 2 && mod100 !== 12)) {
    return `${String(count)} ${forms[1]}`
  }
  if (
    mod100 === 3 ||
    mod100 === 4 ||
    ((mod10 === 3 || mod10 === 4) && mod100 !== 13 && mod100 !== 14)
  ) {
    return `${String(count)} ${forms[2]}`
  }

  return `${String(count)} ${forms[3]}`
}

/** Format parcel count with proper Slovenian singular/dual/plural declension. */
export function formatParcelsCountSl(count: number): string {
  return formatCountSl(count, ["parcela", "parceli", "parcele", "parcel"])
}

/** Format building count with proper Slovenian singular/dual/plural declension. */
export function formatBuildingsCountSl(count: number): string {
  return formatCountSl(count, ["stavba", "stavbi", "stavbe", "stavb"])
}

/** Format floor count with proper Slovenian singular/dual/plural declension. */
export function formatFloorsCountSl(count: number): string {
  return formatCountSl(count, ["etaža", "etaži", "etaže", "etaž"])
}
