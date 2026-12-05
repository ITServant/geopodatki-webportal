import { describe, expect, it } from "vitest"

import { FixedClock, validateDeliverySlot } from "../clock/index.js"

describe("Clock & DST Delivery Slot Validation (Gate P16)", () => {
  const tz = "Europe/Ljubljana"

  it("validates standard slots inside operating hours with lead time", () => {
    // 12:00 UTC = 13:00 or 14:00 local depending on DST
    const clock = new FixedClock("2026-04-15T10:00:00Z")
    const result = validateDeliverySlot({
      scheduledForIso: "2026-04-15T12:00:00Z", // 14:00 CEST
      leadTimeMinutes: 30,
      ianaTimezone: tz,
      clock,
    })

    expect(result.valid).toBe(true)
    expect(result.localTimeString).toBe("14:00")
  })

  it("rejects slots scheduled within the lead time window", () => {
    const clock = new FixedClock("2026-04-15T10:00:00Z")
    const result = validateDeliverySlot({
      scheduledForIso: "2026-04-15T10:20:00Z", // 20m later, lead time is 30m
      leadTimeMinutes: 30,
      ianaTimezone: tz,
      clock,
    })

    expect(result.valid).toBe(false)
    expect(result.reason).toBe("past_cutoff")
  })

  it("handles spring-forward DST transition on 2026-03-29 (UTC+1 to UTC+2)", () => {
    // In Europe/Ljubljana, on 2026-03-29 at 02:00 local, clocks jump to 03:00.
    // 00:30 UTC -> 01:30 CET (valid, before shift, but outside operating hours 10-22)
    // 01:30 UTC -> 03:30 CEST (instant exists and correctly translates to 03:30 CEST)
    // 10:00 UTC -> 12:00 CEST (during operating hours)
    const clock = new FixedClock("2026-03-29T08:00:00Z")
    const result = validateDeliverySlot({
      scheduledForIso: "2026-03-29T10:00:00Z",
      leadTimeMinutes: 60,
      ianaTimezone: tz,
      clock,
    })

    expect(result.valid).toBe(true)
    expect(result.localTimeString).toBe("12:00")
  })

  it("handles fall-back DST transition on 2026-10-25 (UTC+2 to UTC+1)", () => {
    // In Europe/Ljubljana, on 2026-10-25 at 03:00 local, clocks jump back to 02:00.
    // 11:00 UTC is now 12:00 CET (UTC+1, whereas in summer it was UTC+2)
    const clock = new FixedClock("2026-10-25T08:00:00Z")
    const result = validateDeliverySlot({
      scheduledForIso: "2026-10-25T11:00:00Z",
      leadTimeMinutes: 60,
      ianaTimezone: tz,
      clock,
    })

    expect(result.valid).toBe(true)
    expect(result.localTimeString).toBe("12:00")
  })

  it("rejects slots scheduled outside operating hours (e.g. 23:30 local)", () => {
    const clock = new FixedClock("2026-04-15T12:00:00Z")
    const result = validateDeliverySlot({
      scheduledForIso: "2026-04-15T21:30:00Z", // 23:30 CEST
      leadTimeMinutes: 30,
      ianaTimezone: tz,
      openingHourLocal: 10,
      closingHourLocal: 22,
      clock,
    })

    expect(result.valid).toBe(false)
    expect(result.reason).toBe("outside_hours")
    expect(result.localTimeString).toBe("23:30")
  })
})
