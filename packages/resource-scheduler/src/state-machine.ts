import type { BookingStatus } from "./types.js"

export const VALID_STATUS_TRANSITIONS: Record<
  BookingStatus,
  readonly BookingStatus[]
> = {
  draft: ["reserved", "cancelled"],
  reserved: ["confirmed", "cancelled", "no_show"],
  confirmed: ["in_progress", "cancelled", "no_show"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  no_show: [],
} as const

export const TERMINAL_STATUSES: readonly BookingStatus[] = [
  "completed",
  "cancelled",
  "no_show",
] as const

export function isTerminalStatus(status: BookingStatus): boolean {
  return TERMINAL_STATUSES.includes(status)
}

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  if (from === to) return true
  const allowed = VALID_STATUS_TRANSITIONS[from]

  return allowed ? allowed.includes(to) : false
}

export class InvalidTransitionError extends Error {
  constructor(
    public readonly from: BookingStatus,
    public readonly to: BookingStatus
  ) {
    super(`Cannot transition booking from status "${from}" to "${to}".`)
    this.name = "InvalidTransitionError"
  }
}

export function assertValidTransition(
  from: BookingStatus,
  to: BookingStatus
): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to)
  }
}
