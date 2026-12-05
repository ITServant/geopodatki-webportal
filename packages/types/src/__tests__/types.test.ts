import { describe, expect, it } from "vitest"

import {
  addMoney,
  countBillingDaysLjubljana,
  isBrandId,
  money,
  multiplyMoney,
  parseSku,
  toLjubljanaDateString,
} from "../index.js"

describe("@repo/types DST & money invariants", () => {
  it("validates brand discriminators and SKUs", () => {
    expect(isBrandId("brand-alpha")).toBe(true)
    expect(isBrandId("brand-beta")).toBe(true)
    expect(isBrandId("")).toBe(false)
    expect(parseSku("sku-van-001")).toBe("SKU-VAN-001")
  })

  it("enforces integer minor-unit money arithmetic", () => {
    const a = money(15000)
    const b = money(2500)
    expect(addMoney(a, b).amountMinor).toBe(17500)
    expect(multiplyMoney(a, 3).amountMinor).toBe(45000)
    expect(() => money(15.5)).toThrow()
  })

  it("handles Europe/Ljubljana March spring-forward & October fall-back DST boundaries without off-by-one", () => {
    // 2026-03-29 is spring-forward in Europe/Ljubljana (23-hour day)
    const marchStart = new Date("2026-03-28T09:00:00+01:00")
    const marchEnd = new Date("2026-03-30T09:00:00+02:00")
    expect(toLjubljanaDateString(marchStart)).toBe("2026-03-28")
    expect(toLjubljanaDateString(marchEnd)).toBe("2026-03-30")
    expect(countBillingDaysLjubljana(marchStart, marchEnd)).toBe(2)

    // 2026-10-25 is fall-back in Europe/Ljubljana (25-hour day)
    const octStart = new Date("2026-10-24T09:00:00+02:00")
    const octEnd = new Date("2026-10-26T09:00:00+01:00")
    expect(toLjubljanaDateString(octStart)).toBe("2026-10-24")
    expect(toLjubljanaDateString(octEnd)).toBe("2026-10-26")
    expect(countBillingDaysLjubljana(octStart, octEnd)).toBe(2)
  })
})
