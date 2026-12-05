import type {
  Allocation,
  KitMember,
  ResourceUnit,
  ScheduledResource,
} from "./types.js"

export interface TimeInterval {
  startsAt: Date
  endsAt: Date
}

export function doIntervalsOverlap(a: TimeInterval, b: TimeInterval): boolean {
  return (
    a.startsAt.getTime() < b.endsAt.getTime() &&
    b.startsAt.getTime() < a.endsAt.getTime()
  )
}

export function applyTurnaroundBuffer(
  interval: TimeInterval,
  turnaroundMinutes: number
): TimeInterval {
  if (turnaroundMinutes <= 0) return interval

  return {
    startsAt: interval.startsAt,
    endsAt: new Date(interval.endsAt.getTime() + turnaroundMinutes * 60 * 1000),
  }
}

export class ResourceUnavailableError extends Error {
  constructor(
    public readonly resourceId: string,
    public readonly requestedPeriod: TimeInterval,
    reason: string
  ) {
    super(
      `Resource "${resourceId}" is unavailable for period ${requestedPeriod.startsAt.toISOString()} - ${requestedPeriod.endsAt.toISOString()}: ${reason}`
    )
    this.name = "ResourceUnavailableError"
  }
}

export interface UnitAllocationPlan {
  resourceId: string
  unitNo: number
  startsAt: Date
  endsAt: Date
}

/**
 * Enforces canonical ordering (ASC by resourceId) to prevent database deadlocks
 * during concurrent composite kit locks and allocations.
 */
export function sortResourcesCanonically<T extends { id: string }>(
  resources: T[]
): T[] {
  return [...resources].sort((a, b) => a.id.localeCompare(b.id))
}

export function solveDiscreteAllocation(
  resource: ScheduledResource,
  units: ResourceUnit[],
  existingAllocations: Allocation[],
  requested: TimeInterval,
  quantity = 1
): UnitAllocationPlan[] {
  const bufferedPeriod = applyTurnaroundBuffer(
    requested,
    resource.turnaroundBufferMinutes
  )

  const activeUnits = units
    .filter((u) => u.resourceId === resource.id && u.isActive)
    .sort((a, b) => a.unitNo - b.unitNo)

  const availableUnits: ResourceUnit[] = []

  for (const unit of activeUnits) {
    const hasCollision = existingAllocations.some(
      (alloc) =>
        alloc.isActiveLock &&
        alloc.resourceId === resource.id &&
        alloc.unitNo === unit.unitNo &&
        doIntervalsOverlap(
          { startsAt: alloc.startsAt, endsAt: alloc.endsAt },
          bufferedPeriod
        )
    )

    if (!hasCollision) {
      availableUnits.push(unit)
      if (availableUnits.length >= quantity) break
    }
  }

  if (availableUnits.length < quantity) {
    throw new ResourceUnavailableError(
      resource.id,
      requested,
      `Requested ${quantity} unit(s), but only ${availableUnits.length} available.`
    )
  }

  return availableUnits.map((u) => ({
    resourceId: resource.id,
    unitNo: u.unitNo,
    startsAt: requested.startsAt,
    endsAt: requested.endsAt,
  }))
}

export function solvePooledAllocation(
  resource: ScheduledResource,
  existingAllocations: Allocation[],
  requested: TimeInterval,
  quantity = 1
): UnitAllocationPlan[] {
  const bufferedPeriod = applyTurnaroundBuffer(
    requested,
    resource.turnaroundBufferMinutes
  )

  const overlappingAllocations = existingAllocations.filter(
    (alloc) =>
      alloc.isActiveLock &&
      alloc.resourceId === resource.id &&
      doIntervalsOverlap(
        { startsAt: alloc.startsAt, endsAt: alloc.endsAt },
        bufferedPeriod
      )
  )

  const occupiedUnits = new Set(overlappingAllocations.map((a) => a.unitNo))
  const availableUnits: number[] = []

  for (let u = 1; u <= resource.capacity; u++) {
    if (!occupiedUnits.has(u)) {
      availableUnits.push(u)
      if (availableUnits.length >= quantity) break
    }
  }

  if (availableUnits.length < quantity) {
    throw new ResourceUnavailableError(
      resource.id,
      requested,
      `Capacity ${resource.capacity} exceeded. Free slots: ${availableUnits.length}, requested: ${quantity}.`
    )
  }

  return availableUnits.map((unitNo) => ({
    resourceId: resource.id,
    unitNo,
    startsAt: requested.startsAt,
    endsAt: requested.endsAt,
  }))
}

export function solveKitAllocation(
  kitResource: ScheduledResource,
  members: KitMember[],
  childResources: Map<string, ScheduledResource>,
  childUnits: Map<string, ResourceUnit[]>,
  existingAllocations: Allocation[],
  requested: TimeInterval
): UnitAllocationPlan[] {
  // Sort kit members canonically by memberResourceId to prevent deadlocks
  const canonicalMembers = [...members]
    .filter((m) => m.kitResourceId === kitResource.id)
    .sort((a, b) => a.memberResourceId.localeCompare(b.memberResourceId))

  const totalPlan: UnitAllocationPlan[] = []

  for (const member of canonicalMembers) {
    const child = childResources.get(member.memberResourceId)
    if (!child) {
      if (member.isRequired) {
        throw new ResourceUnavailableError(
          member.memberResourceId,
          requested,
          `Required kit member definition missing.`
        )
      }
      continue
    }

    const units = childUnits.get(child.id) || []
    const memberPlan: UnitAllocationPlan[] =
      child.allocationStrategy === "discrete"
        ? solveDiscreteAllocation(
            child,
            units,
            existingAllocations,
            requested,
            member.quantity
          )
        : solvePooledAllocation(
            child,
            existingAllocations,
            requested,
            member.quantity
          )

    totalPlan.push(...memberPlan)
  }

  return totalPlan
}
