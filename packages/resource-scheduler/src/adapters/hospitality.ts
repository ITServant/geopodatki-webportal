import {
  solveDiscreteAllocation,
  solvePooledAllocation,
  type TimeInterval,
  type UnitAllocationPlan,
} from "../solver.js"
import type { Allocation, ResourceUnit, ScheduledResource } from "../types.js"

export type HospitalityBillingModality =
  | "gotovina"
  | "kartica"
  | "dobavnica"
  | "pisi_neplacano"

export interface HospitalityBookingRequest {
  tenantId: string
  customerName: string
  customerPhone: string
  roomResourceId: string
  partySize: number
  interval: TimeInterval
  exclusiveBuyout?: boolean
  childSeatsCount?: number
  upstairsInformed?: boolean
  billingModality: HospitalityBillingModality
  b2bDetails?: {
    companyName: string
    taxId: string
  }
}

export class HospitalityValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "HospitalityValidationError"
  }
}

export function validateHospitalityBooking(
  request: HospitalityBookingRequest
): void {
  // 1. Upstairs notice enforcement
  if (
    (request.roomResourceId === "room-2" || request.partySize >= 15) &&
    !request.upstairsInformed
  ) {
    throw new HospitalityValidationError(
      "Zgornja soba or party size >= 15 requires upstairsInformed acknowledgment."
    )
  }

  // 2. Child seats limits
  if (
    request.childSeatsCount !== undefined &&
    (request.childSeatsCount < 0 || request.childSeatsCount > 4)
  ) {
    throw new HospitalityValidationError(
      "Child seats count must be between 0 and 4."
    )
  }

  // 3. B2B Statutory billing validation
  if (
    (request.billingModality === "dobavnica" ||
      request.billingModality === "pisi_neplacano") &&
    (!request.b2bDetails?.companyName || !request.b2bDetails?.taxId)
  ) {
    throw new HospitalityValidationError(
      `B2B modality "${request.billingModality}" requires companyName and taxId.`
    )
  }
}

export function planHospitalityAllocations(
  request: HospitalityBookingRequest,
  roomResource: ScheduledResource,
  roomUnits: ResourceUnit[],
  childSeatResource: ScheduledResource | null,
  existingAllocations: Allocation[]
): UnitAllocationPlan[] {
  validateHospitalityBooking(request)

  const plans: UnitAllocationPlan[] = []

  // Room allocation
  if (request.exclusiveBuyout) {
    // Lock all active units in the room
    const allRoomPlans = solveDiscreteAllocation(
      roomResource,
      roomUnits,
      existingAllocations,
      request.interval,
      roomUnits.filter((u) => u.isActive).length
    )
    plans.push(...allRoomPlans)
  } else {
    // Find sufficient table capacity
    // For standard allocation, allocate minimum 1 table unit
    const tablePlan = solveDiscreteAllocation(
      roomResource,
      roomUnits,
      existingAllocations,
      request.interval,
      1
    )
    plans.push(...tablePlan)
  }

  // Child seat pool allocation
  if (request.childSeatsCount && request.childSeatsCount > 0) {
    if (!childSeatResource) {
      throw new HospitalityValidationError(
        "Child seats resource is not configured."
      )
    }
    const seatPlan = solvePooledAllocation(
      childSeatResource,
      existingAllocations,
      request.interval,
      request.childSeatsCount
    )
    plans.push(...seatPlan)
  }

  return plans
}

export const HospitalityAdapter = {
  validateHospitalityBooking,
  planHospitalityAllocations,
}
