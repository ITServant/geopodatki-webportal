export type ResourceType = "space" | "equipment" | "vehicle" | "person" | "kit"

export type AllocationStrategy = "discrete" | "pooled" | "composite_kit"

export type BookingStatus =
  | "draft"
  | "reserved"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show"

export interface ScheduledResource {
  id: string
  tenantId: string
  name: string
  type: ResourceType
  allocationStrategy: AllocationStrategy
  capacity: number
  turnaroundBufferMinutes: number
  metadata: Record<string, unknown>
}

export interface ResourceUnit {
  id: string
  tenantId: string
  resourceId: string
  unitNo: number
  label: string
  isActive: boolean
  metadata: Record<string, unknown>
}

export interface KitMember {
  id: string
  tenantId: string
  kitResourceId: string
  memberResourceId: string
  quantity: number
  isRequired: boolean
}

export interface Booking {
  id: string
  tenantId: string
  resourceId: string
  status: BookingStatus
  startsAt: Date
  endsAt: Date
  quantity: number
  customerName: string
  customerContact: Record<string, unknown>
  domainPayload: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
}

export interface Allocation {
  id: string
  bookingId: string
  tenantId: string
  resourceId: string
  unitNo: number
  startsAt: Date
  endsAt: Date
  isActiveLock: boolean
}

export interface AuditEvent {
  id: string
  bookingId: string
  tenantId: string
  fromStatus: BookingStatus | null
  toStatus: BookingStatus
  actor: string
  reason?: string | null
  payload?: Record<string, unknown>
  createdAt: Date
}
