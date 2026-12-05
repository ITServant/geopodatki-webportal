import { describe, expect, it } from "vitest"

import {
  createCrossDomainHandoffToken,
  getHostOnlyCookieConfig,
  parseEnvOriginList,
  verifyCrossDomainHandoffToken,
} from "./auth-handoff"

describe("auth-handoff & host-only cookie helpers", () => {
  const secret = "test-handoff-secret-0123456789abcdef"

  it("issues and verifies a valid single-use handoff token", () => {
    const used = new Set<string>()
    const token = createCrossDomainHandoffToken({
      userId: "user-42",
      targetOrigin: "https://rental.example.com/checkout",
      secret,
      nowMs: 1_700_000_000_000,
    })

    const verified = verifyCrossDomainHandoffToken({
      token,
      expectedOrigin: "https://rental.example.com",
      secret,
      nowMs: 1_700_000_010_000,
      consumeNonce: (nonce) => {
        if (used.has(nonce)) return false
        used.add(nonce)

        return true
      },
    })

    expect(verified?.sub).toBe("user-42")
    expect(verified?.targetOrigin).toBe("https://rental.example.com")

    // Replay must fail
    const replayed = verifyCrossDomainHandoffToken({
      token,
      expectedOrigin: "https://rental.example.com",
      secret,
      nowMs: 1_700_000_015_000,
      consumeNonce: (nonce) => {
        if (used.has(nonce)) return false
        used.add(nonce)

        return true
      },
    })
    expect(replayed).toBeNull()
  })

  it("rejects wrong origin or expired token", () => {
    const token = createCrossDomainHandoffToken({
      userId: "user-42",
      targetOrigin: "https://rental.example.com",
      secret,
      ttlSeconds: 30,
      nowMs: 1_700_000_000_000,
    })

    expect(
      verifyCrossDomainHandoffToken({
        token,
        expectedOrigin: "https://evil.example.com",
        secret,
        nowMs: 1_700_000_005_000,
      })
    ).toBeNull()

    expect(
      verifyCrossDomainHandoffToken({
        token,
        expectedOrigin: "https://rental.example.com",
        secret,
        nowMs: 1_700_000_035_000,
      })
    ).toBeNull()
  })

  it("builds host-only cookie config without Domain attribute", () => {
    const prod = getHostOnlyCookieConfig(true, "ros-portal")
    expect(prod.useSecureCookies).toBe(true)
    expect(prod.cookiePrefix).toBe("ros-portal")
    expect(prod.defaultCookieAttributes.path).toBe("/")
    expect("domain" in prod.defaultCookieAttributes).toBe(false)
    expect(
      parseEnvOriginList("https://a.example.com, https://b.example.com")
    ).toEqual(["https://a.example.com", "https://b.example.com"])
  })
})
