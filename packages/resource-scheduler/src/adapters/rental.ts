import {
  solveKitAllocation,
  type TimeInterval,
  type UnitAllocationPlan,
} from "../solver.js"
import type {
  Allocation,
  KitMember,
  ResourceUnit,
  ScheduledResource,
} from "../types.js"

export interface RentalBookingRequest {
  tenantId: string
  productionName: string
  contactPerson: string
  kitResourceId: string
  interval: TimeInterval
  insuranceCertificate?: {
    coiVerified: boolean
    expiresAt: Date
  }
}

export class RentalValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RentalValidationError"
  }
}

export function validateInsuranceCertificate(
  request: RentalBookingRequest
): void {
  const coi = request.insuranceCertificate
  if (!coi || !coi.coiVerified) {
    throw new RentalValidationError(
      "Valid Certificate of Insurance (COI) is required before production booking confirmation."
    )
  }

  if (coi.expiresAt.getTime() < request.interval.endsAt.getTime()) {
    throw new RentalValidationError(
      `Certificate of Insurance expires on ${coi.expiresAt.toISOString()}, prior to rental return ${request.interval.endsAt.toISOString()}.`
    )
  }
}

export interface UnitBarcodeRecord {
  unitId: string
  barcode: string
  lastInspectedAt: Date
  conditionStatus: "pristine" | "acceptable" | "damaged"
}

export function verifyBarcodeCheckOut(
  scannedBarcode: string,
  expectedUnit: UnitBarcodeRecord
): boolean {
  if (scannedBarcode !== expectedUnit.barcode) {
    throw new RentalValidationError(
      `Barcode mismatch: scanned ${scannedBarcode}, expected ${expectedUnit.barcode}.`
    )
  }

  if (expectedUnit.conditionStatus === "damaged") {
    throw new RentalValidationError(
      `Cannot check out unit ${expectedUnit.unitId}: condition is damaged.`
    )
  }

  return true
}

export function planCameraCarKitAllocation(
  request: RentalBookingRequest,
  kitResource: ScheduledResource,
  members: KitMember[],
  childResources: Map<string, ScheduledResource>,
  childUnits: Map<string, ResourceUnit[]>,
  existingAllocations: Allocation[]
): UnitAllocationPlan[] {
  // 1. Verify COI
  validateInsuranceCertificate(request)

  // 2. Cascade through kit solver
  return solveKitAllocation(
    kitResource,
    members,
    childResources,
    childUnits,
    existingAllocations,
    request.interval
  )
}

export const RentalAdapter = {
  validateInsuranceCertificate,
  verifyBarcodeCheckOut,
  planCameraCarKitAllocation,
}
