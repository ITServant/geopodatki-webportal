import { describe, expect, it } from "vitest"

import {
  assertDriverEligibleForDispatch,
  assertValidReservationTransition,
  createServiceBlackoutAllocation,
  releaseAllocation,
  sweepExpiredAllocations,
} from "../index.js"

describe("@itservant/mod-reservations", () => {
  it("enforces state transitions, TTL sweeping, and immutable releasedAt", () => {
    const now = new Date("2026-11-18T12:00:00Z")
    const hold = {
      id: "alloc-1",
      brandId: "brand-alpha" as const,
      assetId: "asset-1",
      source: "HOLD" as const,
      status: "tentative" as const,
      period: {
        start: new Date("2026-11-20T08:00:00Z"),
        end: new Date("2026-11-22T18:00:00Z"),
      },
      expiresAt: new Date("2026-11-18T11:30:00Z"),
      releasedAt: null,
    }

    const swept = sweepExpiredAllocations([hold], now)
    expect(swept).toHaveLength(1)
    expect(swept[0]?.status).toBe("expired")
    expect(swept[0]?.releasedAt).toEqual(now)

    const blackout = createServiceBlackoutAllocation({
      id: "svc-1",
      brandId: "brand-alpha",
      assetId: "asset-1",
      period: hold.period,
    })
    expect(blackout.source).toBe("SERVICE")
    expect(releaseAllocation(blackout, "cancelled", now).releasedAt).toEqual(
      now
    )
    expect(() =>
      assertValidReservationTransition("returned", "confirmed")
    ).toThrow()
  })

  it("blocks dispatch when driver credentials are expired or missing", () => {
    const dispatchEnd = new Date("2026-11-22T18:00:00Z")
    expect(() =>
      assertDriverEligibleForDispatch({
        driver: {
          userId: "u-1",
          categories: ["B"],
          licenseExpiresAt: new Date("2027-01-01T00:00:00Z"),
        },
        requiredCategories: ["B", "CE"],
        dispatchEnd,
      })
    ).toThrow(/missing required license category: CE/)

    expect(() =>
      assertDriverEligibleForDispatch({
        driver: {
          userId: "u-2",
          categories: ["B", "CE"],
          licenseExpiresAt: new Date("2026-11-21T00:00:00Z"),
        },
        requiredCategories: ["B"],
        dispatchEnd,
      })
    ).toThrow(/license expires/)
  })
})
