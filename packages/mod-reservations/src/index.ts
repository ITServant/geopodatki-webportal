import type { AvailabilityPort, BrandId, TstzRange } from "@repo/types"

export type ReservationStatus =
  | "requested"
  | "tentative"
  | "confirmed"
  | "dispatched"
  | "returned"
  | "returned_damaged"
  | "no_show"
  | "expired"
  | "cancelled"

export const VALID_RESERVATION_TRANSITIONS: Readonly<
  Record<ReservationStatus, readonly ReservationStatus[]>
> = {
  requested: ["tentative", "confirmed", "cancelled", "expired"],
  tentative: ["confirmed", "cancelled", "expired"],
  confirmed: ["dispatched", "no_show", "cancelled"],
  dispatched: ["returned", "returned_damaged"],
  returned: [],
  returned_damaged: [],
  no_show: [],
  expired: [],
  cancelled: [],
}

const RELEASED_STATUSES = new Set<ReservationStatus>([
  "cancelled",
  "expired",
  "no_show",
])

export function isReleasedStatus(status: ReservationStatus): boolean {
  return RELEASED_STATUSES.has(status)
}

export function assertValidReservationTransition(
  from: ReservationStatus,
  to: ReservationStatus
): void {
  const allowed = VALID_RESERVATION_TRANSITIONS[from]
  if (!allowed.includes(to)) {
    throw new Error(`Invalid reservation transition: ${from} -> ${to}`)
  }
}

export interface AllocationRecord {
  readonly id: string
  readonly brandId: BrandId
  readonly assetId: string
  readonly source: "RENTAL" | "SET" | "SERVICE" | "HOLD"
  readonly status: ReservationStatus
  readonly period: TstzRange
  readonly expiresAt: Date | null
  readonly releasedAt: Date | null
}

/**
 * Immutable release predicate: active allocations have `releasedAt === null`.
 * Cancelling/expiring stamps `releasedAt` (and optionally truncates `period`)
 * rather than relying on mutable `status <> 'cancelled'` in GiST `EXCLUDE`.
 */
export function releaseAllocation(
  allocation: AllocationRecord,
  nextStatus: "cancelled" | "expired" | "no_show",
  releasedAt: Date
): AllocationRecord {
  assertValidReservationTransition(allocation.status, nextStatus)

  return {
    ...allocation,
    status: nextStatus,
    releasedAt,
  }
}

export function createServiceBlackoutAllocation(params: {
  id: string
  brandId: BrandId
  assetId: string
  period: TstzRange
}): AllocationRecord {
  return {
    id: params.id,
    brandId: params.brandId,
    assetId: params.assetId,
    source: "SERVICE",
    status: "confirmed",
    period: params.period,
    expiresAt: null,
    releasedAt: null,
  }
}

/**
 * TTL sweeper contract for `tentative` / `requested` holds whose `expiresAt <= now`.
 */
export function sweepExpiredAllocations(
  allocations: readonly AllocationRecord[],
  now: Date
): AllocationRecord[] {
  return allocations
    .filter(
      (a) =>
        a.releasedAt === null &&
        (a.status === "tentative" || a.status === "requested") &&
        a.expiresAt !== null &&
        a.expiresAt.getTime() <= now.getTime()
    )
    .map((a) => releaseAllocation(a, "expired", now))
}

export interface DriverCredentialSnapshot {
  readonly userId: string
  readonly categories: readonly string[]
  readonly licenseExpiresAt: Date
  readonly medicalExpiresAt?: Date | null
  readonly precisionCertExpiresAt?: Date | null
}

/**
 * Dispatch gate: blocks dispatching a vehicle/set to a driver with missing
 * license categories or expired license/medical/precision credentials.
 */
export function assertDriverEligibleForDispatch(params: {
  driver: DriverCredentialSnapshot
  requiredCategories: readonly string[]
  dispatchEnd: Date
  requirePrecisionCert?: boolean
}): void {
  const { driver, requiredCategories, dispatchEnd, requirePrecisionCert } =
    params

  for (const cat of requiredCategories) {
    if (!driver.categories.includes(cat)) {
      throw new Error(
        `Driver ${driver.userId} missing required license category: ${cat}`
      )
    }
  }

  if (driver.licenseExpiresAt.getTime() < dispatchEnd.getTime()) {
    throw new Error(
      `Driver ${driver.userId} license expires before dispatch end`
    )
  }

  if (
    driver.medicalExpiresAt &&
    driver.medicalExpiresAt.getTime() < dispatchEnd.getTime()
  ) {
    throw new Error(
      `Driver ${driver.userId} medical certificate expires before dispatch end`
    )
  }

  if (
    requirePrecisionCert &&
    (!driver.precisionCertExpiresAt ||
      driver.precisionCertExpiresAt.getTime() < dispatchEnd.getTime())
  ) {
    throw new Error(
      `Driver ${driver.userId} lacks valid precision-driving certificate`
    )
  }
}

export class ReservationAvailabilityService implements AvailabilityPort {
  constructor(
    private readonly listActiveFn: (
      brandId: BrandId,
      assetId: string
    ) => Promise<readonly AllocationRecord[]>
  ) {}

  async checkAvailable(input: {
    brandId: BrandId
    assetId: string
    period: TstzRange
  }): Promise<boolean> {
    const active = await this.listActiveFn(input.brandId, input.assetId)

    return active.every(
      (a) =>
        !(
          a.releasedAt === null &&
          a.period.start.getTime() < input.period.end.getTime() &&
          a.period.end.getTime() > input.period.start.getTime()
        )
    )
  }
}

export * from "./telemetry-and-outbox.js"
