/**
 * The ONLY source of "now" inside domain code.
 * Domain functions accept a Clock (or explicit Date), never calling `new Date()` directly.
 */
export interface Clock {
  now: () => Date
}

export type DateInput = Date | string | number

export const systemClock: Clock = {
  now: () => new Date(),
}

export class FixedClock implements Clock {
  private currentTime: Date

  constructor(initial: DateInput) {
    this.currentTime = new Date(initial)
  }

  public now(): Date {
    return new Date(this.currentTime)
  }

  public advance(ms: number): void {
    this.currentTime = new Date(this.currentTime.getTime() + ms)
  }

  public set(time: DateInput): void {
    this.currentTime = new Date(time)
  }
}

export function createFixedClock(fixedDate: DateInput): Clock {
  return new FixedClock(fixedDate)
}

/**
 * Validates a scheduled delivery/takeout instant against opening hours and lead time
 * respecting the tenant IANA timezone and daylight saving time (DST) shifts.
 *
 * Spring-forward (2026-03-29 in Europe/Ljubljana): 02:00 -> 03:00 (1 hour gap)
 * Fall-back (2026-10-25 in Europe/Ljubljana): 03:00 -> 02:00 (1 hour overlap)
 */
export interface SlotValidationParams {
  scheduledForIso: string
  leadTimeMinutes: number
  ianaTimezone?: string
  openingHourLocal?: number // default 10 (10:00)
  closingHourLocal?: number // default 22 (22:00)
  clock?: Clock
}

export interface SlotValidationResult {
  valid: boolean
  reason?: "past_cutoff" | "outside_hours" | "invalid_instant"
  scheduledUtc: string
  localTimeString: string
}

export function validateDeliverySlot(
  params: SlotValidationParams
): SlotValidationResult {
  const clock = params.clock ?? systemClock
  const now = clock.now()
  const scheduledDate = new Date(params.scheduledForIso)

  if (Number.isNaN(scheduledDate.getTime())) {
    return {
      valid: false,
      reason: "invalid_instant",
      scheduledUtc: "",
      localTimeString: "",
    }
  }

  const minAllowedTime = new Date(
    now.getTime() + params.leadTimeMinutes * 60 * 1000
  )
  if (scheduledDate.getTime() < minAllowedTime.getTime()) {
    return {
      valid: false,
      reason: "past_cutoff",
      scheduledUtc: scheduledDate.toISOString(),
      localTimeString: scheduledDate.toISOString(),
    }
  }

  const timeZone = params.ianaTimezone ?? "Europe/Ljubljana"
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  })

  const parts = formatter.formatToParts(scheduledDate)
  const hourPart = parts.find((p) => p.type === "hour")?.value
  const minutePart = parts.find((p) => p.type === "minute")?.value
  const localHour = hourPart ? Number(hourPart) : 0
  const localMinute = minutePart ? Number(minutePart) : 0

  const opening = params.openingHourLocal ?? 10
  const closing = params.closingHourLocal ?? 22

  if (localHour < opening || localHour >= closing) {
    return {
      valid: false,
      reason: "outside_hours",
      scheduledUtc: scheduledDate.toISOString(),
      localTimeString: `${String(localHour).padStart(2, "0")}:${String(localMinute).padStart(2, "0")}`,
    }
  }

  return {
    valid: true,
    scheduledUtc: scheduledDate.toISOString(),
    localTimeString: `${String(localHour).padStart(2, "0")}:${String(localMinute).padStart(2, "0")}`,
  }
}
