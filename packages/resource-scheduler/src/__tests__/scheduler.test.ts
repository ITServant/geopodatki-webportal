import { describe, expect, it } from "vitest"

import {
  planHospitalityAllocations,
  validateHospitalityBooking,
} from "../adapters/hospitality.js"
import {
  validateInsuranceCertificate,
  verifyBarcodeCheckOut,
} from "../adapters/rental.js"
import {
  applyTurnaroundBuffer,
  doIntervalsOverlap,
  ResourceUnavailableError,
  solveDiscreteAllocation,
  solveKitAllocation,
  solvePooledAllocation,
  sortResourcesCanonically,
} from "../solver.js"
import {
  assertValidTransition,
  canTransition,
  InvalidTransitionError,
  isTerminalStatus,
} from "../state-machine.js"
import type {
  Allocation,
  KitMember,
  ResourceUnit,
  ScheduledResource,
} from "../types.js"

describe("Universal Resource Scheduler (@repo/resource-scheduler)", () => {
  describe("State Machine", () => {
    it("allows valid forward transitions", () => {
      expect(canTransition("draft", "reserved")).toBe(true)
      expect(canTransition("reserved", "confirmed")).toBe(true)
      expect(canTransition("confirmed", "in_progress")).toBe(true)
      expect(canTransition("in_progress", "completed")).toBe(true)
      expect(canTransition("reserved", "cancelled")).toBe(true)
      expect(canTransition("confirmed", "no_show")).toBe(true)
    })

    it("blocks illegal transitions and throws InvalidTransitionError", () => {
      expect(canTransition("draft", "completed")).toBe(false)
      expect(canTransition("completed", "reserved")).toBe(false)
      expect(canTransition("cancelled", "confirmed")).toBe(false)

      expect(() => assertValidTransition("completed", "in_progress")).toThrow(
        InvalidTransitionError
      )
    })

    it("identifies terminal statuses", () => {
      expect(isTerminalStatus("completed")).toBe(true)
      expect(isTerminalStatus("cancelled")).toBe(true)
      expect(isTerminalStatus("no_show")).toBe(true)
      expect(isTerminalStatus("reserved")).toBe(false)
    })
  })

  describe("Solver Math & Overlaps", () => {
    it("correctly calculates interval overlaps", () => {
      const a = {
        startsAt: new Date("2026-11-10T12:00:00Z"),
        endsAt: new Date("2026-11-10T14:00:00Z"),
      }
      const b = {
        startsAt: new Date("2026-11-10T13:00:00Z"),
        endsAt: new Date("2026-11-10T15:00:00Z"),
      }
      const c = {
        startsAt: new Date("2026-11-10T14:00:00Z"),
        endsAt: new Date("2026-11-10T16:00:00Z"),
      }

      expect(doIntervalsOverlap(a, b)).toBe(true)
      // Half-open interval [12, 14) and [14, 16) do NOT overlap
      expect(doIntervalsOverlap(a, c)).toBe(false)
    })

    it("applies turnaround buffers to extend required reservation interval", () => {
      const interval = {
        startsAt: new Date("2026-11-10T12:00:00Z"),
        endsAt: new Date("2026-11-10T14:00:00Z"),
      }
      const buffered = applyTurnaroundBuffer(interval, 15)

      expect(buffered.endsAt.toISOString()).toBe("2026-11-10T14:15:00.000Z")
    })
  })

  describe("Discrete & Pooled Allocation Solvers", () => {
    const tableResource: ScheduledResource = {
      id: "room-1",
      tenantId: "gm",
      name: "Salon",
      type: "space",
      allocationStrategy: "discrete",
      capacity: 3,
      turnaroundBufferMinutes: 15,
      metadata: {},
    }

    const units: ResourceUnit[] = [
      {
        id: "u1",
        tenantId: "gm",
        resourceId: "room-1",
        unitNo: 1,
        label: "M1",
        isActive: true,
        metadata: {},
      },
      {
        id: "u2",
        tenantId: "gm",
        resourceId: "room-1",
        unitNo: 2,
        label: "M2",
        isActive: true,
        metadata: {},
      },
      {
        id: "u3",
        tenantId: "gm",
        resourceId: "room-1",
        unitNo: 3,
        label: "M3",
        isActive: true,
        metadata: {},
      },
    ]

    it("allocates free discrete unit and detects collisions", () => {
      const existing: Allocation[] = [
        {
          id: "a1",
          bookingId: "b1",
          tenantId: "gm",
          resourceId: "room-1",
          unitNo: 1,
          startsAt: new Date("2026-11-10T12:00:00Z"),
          endsAt: new Date("2026-11-10T14:00:00Z"),
          isActiveLock: true,
        },
      ]

      const plan = solveDiscreteAllocation(
        tableResource,
        units,
        existing,
        {
          startsAt: new Date("2026-11-10T13:00:00Z"),
          endsAt: new Date("2026-11-10T15:00:00Z"),
        },
        1
      )

      expect(plan).toHaveLength(1)
      // Unit 1 is busy, so it must allocate Unit 2
      expect(plan[0]?.unitNo).toBe(2)
    })

    it("throws ResourceUnavailableError when all discrete units are occupied", () => {
      const existing: Allocation[] = [1, 2, 3].map((unitNo) => ({
        id: `a${unitNo}`,
        bookingId: `b${unitNo}`,
        tenantId: "gm",
        resourceId: "room-1",
        unitNo,
        startsAt: new Date("2026-11-10T12:00:00Z"),
        endsAt: new Date("2026-11-10T14:00:00Z"),
        isActiveLock: true,
      }))

      expect(() =>
        solveDiscreteAllocation(
          tableResource,
          units,
          existing,
          {
            startsAt: new Date("2026-11-10T12:30:00Z"),
            endsAt: new Date("2026-11-10T13:30:00Z"),
          },
          1
        )
      ).toThrow(ResourceUnavailableError)
    })

    it("allocates pooled capacity up to limit and rejects overflows", () => {
      const poolResource: ScheduledResource = {
        id: "child-seats",
        tenantId: "gm",
        name: "Otroški sedeži",
        type: "equipment",
        allocationStrategy: "pooled",
        capacity: 4,
        turnaroundBufferMinutes: 0,
        metadata: {},
      }

      const existing: Allocation[] = [
        {
          id: "c1",
          bookingId: "b1",
          tenantId: "gm",
          resourceId: "child-seats",
          unitNo: 1,
          startsAt: new Date("2026-11-10T12:00:00Z"),
          endsAt: new Date("2026-11-10T14:00:00Z"),
          isActiveLock: true,
        },
        {
          id: "c2",
          bookingId: "b2",
          tenantId: "gm",
          resourceId: "child-seats",
          unitNo: 2,
          startsAt: new Date("2026-11-10T12:00:00Z"),
          endsAt: new Date("2026-11-10T14:00:00Z"),
          isActiveLock: true,
        },
      ]

      // Request 2 seats: should succeed (units 3 and 4)
      const plan = solvePooledAllocation(
        poolResource,
        existing,
        {
          startsAt: new Date("2026-11-10T12:30:00Z"),
          endsAt: new Date("2026-11-10T13:30:00Z"),
        },
        2
      )
      expect(plan).toHaveLength(2)
      expect(plan.map((p) => p.unitNo)).toEqual([3, 4])

      // Request 3 seats: capacity 4 - 2 busy = 2 available -> must throw
      expect(() =>
        solvePooledAllocation(
          poolResource,
          existing,
          {
            startsAt: new Date("2026-11-10T12:30:00Z"),
            endsAt: new Date("2026-11-10T13:30:00Z"),
          },
          3
        )
      ).toThrow(ResourceUnavailableError)
    })
  })

  describe("Composite Kit Cascade & Canonical Deadlock-Free Ordering", () => {
    it("sorts resources alphabetically by ID for canonical lock acquisition", () => {
      const list = [
        { id: "vehicle-car" },
        { id: "driver-john" },
        { id: "gimbal-ronin" },
      ]
      const sorted = sortResourcesCanonically(list)

      expect(sorted.map((r) => r.id)).toEqual([
        "driver-john",
        "gimbal-ronin",
        "vehicle-car",
      ])
    })

    it("solves multi-resource kit allocation atomically", () => {
      const kit: ScheduledResource = {
        id: "kit-camera-car",
        tenantId: "brand-alpha",
        name: "Camera Car Package",
        type: "kit",
        allocationStrategy: "composite_kit",
        capacity: 1,
        turnaroundBufferMinutes: 240,
        metadata: {},
      }

      const members: KitMember[] = [
        {
          id: "m1",
          tenantId: "brand-alpha",
          kitResourceId: "kit-camera-car",
          memberResourceId: "res-vehicle",
          quantity: 1,
          isRequired: true,
        },
        {
          id: "m2",
          tenantId: "brand-alpha",
          kitResourceId: "kit-camera-car",
          memberResourceId: "res-gimbal",
          quantity: 1,
          isRequired: true,
        },
      ]

      const childResources = new Map<string, ScheduledResource>([
        [
          "res-vehicle",
          {
            id: "res-vehicle",
            tenantId: "brand-alpha",
            name: "Porsche Cayenne",
            type: "vehicle",
            allocationStrategy: "discrete",
            capacity: 1,
            turnaroundBufferMinutes: 60,
            metadata: {},
          },
        ],
        [
          "res-gimbal",
          {
            id: "res-gimbal",
            tenantId: "brand-alpha",
            name: "Flight Head",
            type: "equipment",
            allocationStrategy: "discrete",
            capacity: 1,
            turnaroundBufferMinutes: 60,
            metadata: {},
          },
        ],
      ])

      const childUnits = new Map<string, ResourceUnit[]>([
        [
          "res-vehicle",
          [
            {
              id: "u-v1",
              tenantId: "brand-alpha",
              resourceId: "res-vehicle",
              unitNo: 1,
              label: "Cayenne #1",
              isActive: true,
              metadata: {},
            },
          ],
        ],
        [
          "res-gimbal",
          [
            {
              id: "u-g1",
              tenantId: "brand-alpha",
              resourceId: "res-gimbal",
              unitNo: 1,
              label: "Gimbal #1",
              isActive: true,
              metadata: {},
            },
          ],
        ],
      ])

      const plan = solveKitAllocation(
        kit,
        members,
        childResources,
        childUnits,
        [],
        {
          startsAt: new Date("2026-11-15T08:00:00Z"),
          endsAt: new Date("2026-11-15T18:00:00Z"),
        }
      )

      expect(plan).toHaveLength(2)
      // Must be canonically sorted by memberResourceId
      expect(plan[0]?.resourceId).toBe("res-gimbal")
      expect(plan[1]?.resourceId).toBe("res-vehicle")
    })
  })

  describe("Hospitality Adapter (Example Venue)", () => {
    it("validates upstairs notice and B2B requirements", () => {
      // Room 2 (Zgornja soba) without upstairsInformed -> throws
      expect(() =>
        validateHospitalityBooking({
          tenantId: "gm",
          customerName: "Novak",
          customerPhone: "+38640123456",
          roomResourceId: "room-2",
          partySize: 4,
          interval: { startsAt: new Date(), endsAt: new Date() },
          billingModality: "gotovina",
          upstairsInformed: false,
        })
      ).toThrow(/upstairsInformed/)

      // B2B dobavnica without taxId -> throws
      expect(() =>
        validateHospitalityBooking({
          tenantId: "gm",
          customerName: "Podjetje d.o.o.",
          customerPhone: "+38640123456",
          roomResourceId: "room-1",
          partySize: 6,
          interval: { startsAt: new Date(), endsAt: new Date() },
          billingModality: "dobavnica",
          upstairsInformed: true,
          b2bDetails: { companyName: "Podjetje d.o.o.", taxId: "" },
        })
      ).toThrow(/requires companyName and taxId/)
    })

    it("locks entire room on exclusive buyout", () => {
      const room: ScheduledResource = {
        id: "room-1",
        tenantId: "gm",
        name: "Salon",
        type: "space",
        allocationStrategy: "discrete",
        capacity: 3,
        turnaroundBufferMinutes: 15,
        metadata: {},
      }
      const roomUnits: ResourceUnit[] = [
        {
          id: "u1",
          tenantId: "gm",
          resourceId: "room-1",
          unitNo: 1,
          label: "M1",
          isActive: true,
          metadata: {},
        },
        {
          id: "u2",
          tenantId: "gm",
          resourceId: "room-1",
          unitNo: 2,
          label: "M2",
          isActive: true,
          metadata: {},
        },
        {
          id: "u3",
          tenantId: "gm",
          resourceId: "room-1",
          unitNo: 3,
          label: "M3",
          isActive: true,
          metadata: {},
        },
      ]

      const plan = planHospitalityAllocations(
        {
          tenantId: "gm",
          customerName: "Privatna Zabava",
          customerPhone: "+38640111222",
          roomResourceId: "room-1",
          partySize: 40,
          interval: {
            startsAt: new Date("2026-11-20T17:00:00Z"),
            endsAt: new Date("2026-11-20T23:00:00Z"),
          },
          exclusiveBuyout: true,
          upstairsInformed: true,
          billingModality: "kartica",
        },
        room,
        roomUnits,
        null,
        []
      )

      expect(plan).toHaveLength(3)
      expect(plan.map((p) => p.unitNo)).toEqual([1, 2, 3])
    })
  })

  describe("Rental Adapter", () => {
    it("enforces Certificate of Insurance (COI) verification gate", () => {
      expect(() =>
        validateInsuranceCertificate({
          tenantId: "brand-alpha",
          productionName: "Feature Film Shoot",
          contactPerson: "Janez Novak",
          kitResourceId: "kit-car",
          interval: {
            startsAt: new Date("2026-11-20T08:00:00Z"),
            endsAt: new Date("2026-11-20T20:00:00Z"),
          },
          insuranceCertificate: {
            coiVerified: false,
            expiresAt: new Date("2026-12-31T00:00:00Z"),
          },
        })
      ).toThrow(/Certificate of Insurance \(COI\) is required/)
    })

    it("verifies barcode check-out matches and rejects damaged units", () => {
      const unit = {
        unitId: "cam-1",
        barcode: "BC-ARRI-1234",
        lastInspectedAt: new Date(),
        conditionStatus: "pristine" as const,
      }

      expect(verifyBarcodeCheckOut("BC-ARRI-1234", unit)).toBe(true)

      expect(() => verifyBarcodeCheckOut("BC-ARRI-WRONG", unit)).toThrow(
        /Barcode mismatch/
      )

      expect(() =>
        verifyBarcodeCheckOut("BC-ARRI-1234", {
          ...unit,
          conditionStatus: "damaged",
        })
      ).toThrow(/condition is damaged/)
    })
  })

  describe("16-Way Concurrent Allocation Stress Simulation", () => {
    it("prevents double-booking across 16 concurrent requests for limited units", () => {
      const resource: ScheduledResource = {
        id: "room-vip",
        tenantId: "stress",
        name: "VIP Room",
        type: "space",
        allocationStrategy: "discrete",
        capacity: 4,
        turnaroundBufferMinutes: 15,
        metadata: {},
      }

      const units: ResourceUnit[] = [1, 2, 3, 4].map((unitNo) => ({
        id: `vip-u${unitNo}`,
        tenantId: "stress",
        resourceId: "room-vip",
        unitNo,
        label: `VIP Table ${unitNo}`,
        isActive: true,
        metadata: {},
      }))

      const allocations: Allocation[] = []
      let successfulBookings = 0
      let rejectedBookings = 0

      // Simulate 16 clients competing for the same 4 tables in the same timeslot
      const requestedInterval = {
        startsAt: new Date("2026-11-25T19:00:00Z"),
        endsAt: new Date("2026-11-25T21:00:00Z"),
      }

      for (let i = 0; i < 16; i++) {
        try {
          const plan = solveDiscreteAllocation(
            resource,
            units,
            allocations,
            requestedInterval,
            1
          )
          for (const item of plan) {
            allocations.push({
              id: `alloc-${i}`,
              bookingId: `b-${i}`,
              tenantId: "stress",
              resourceId: item.resourceId,
              unitNo: item.unitNo,
              startsAt: item.startsAt,
              endsAt: item.endsAt,
              isActiveLock: true,
            })
          }
          successfulBookings++
        } catch (err) {
          if (err instanceof ResourceUnavailableError) {
            rejectedBookings++
          }
        }
      }

      // Exactly 4 succeed, exactly 12 are safely rejected without double-allocation
      expect(successfulBookings).toBe(4)
      expect(rejectedBookings).toBe(12)
      expect(allocations).toHaveLength(4)
      const allocatedUnitNos = allocations
        .map((a) => a.unitNo)
        .sort((a, b) => a - b)
      expect(allocatedUnitNos).toEqual([1, 2, 3, 4])
    })
  })
})
