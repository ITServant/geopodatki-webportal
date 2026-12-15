import { describe, expect, it } from "vitest"

import {
  signOrderAccessToken,
  verifyOrderAccessToken,
} from "../order-access-token"

describe("S65 order access token", () => {
  it("signs and verifies a guest order access token bound to orderId and parcelEid", () => {
    const orderId = "11111111-1111-4111-8111-111111111111"
    const parcelEid = "100123456"
    const token = signOrderAccessToken(orderId, parcelEid, 3600)

    expect(verifyOrderAccessToken(token, orderId, parcelEid)).toBe(true)
    expect(verifyOrderAccessToken(token, orderId, null)).toBe(true)
    expect(
      verifyOrderAccessToken(
        token,
        "22222222-2222-4222-8222-222222222222",
        parcelEid
      )
    ).toBe(false)
    expect(verifyOrderAccessToken(token, orderId, "999999999")).toBe(false)
    expect(verifyOrderAccessToken(`${token}tampered`, orderId, parcelEid)).toBe(
      false
    )
  })

  it("rejects expired tokens", () => {
    const orderId = "11111111-1111-4111-8111-111111111111"
    const token = signOrderAccessToken(orderId, null, -10)
    expect(verifyOrderAccessToken(token, orderId, null)).toBe(false)
  })
})
