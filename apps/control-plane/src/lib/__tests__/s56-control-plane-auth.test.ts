import { describe, expect, it } from "vitest"

import { resolveControlPlaneAuthConfig } from "../passkey-auth"

describe("S56 Control Plane Better Auth Hardening", () => {
  it("prioritizes CONTROL_PLANE_URL over BETTER_AUTH_URL and sets strict gp-admin host-only cookies", () => {
    const cfg = resolveControlPlaneAuthConfig(
      {
        CONTROL_PLANE_URL: "https://admin.geopodatki.si",
        BETTER_AUTH_URL: "https://geopodatki.si",
      },
      true
    )

    expect(cfg.baseURL).toBe("https://admin.geopodatki.si")
    expect(cfg.rpID).toBe("admin.geopodatki.si")
    expect(cfg.trustedOrigins).toEqual(["https://admin.geopodatki.si"])
    expect(cfg.trustedOrigins).not.toContain("http://localhost:3003")
    expect(cfg.advanced.cookiePrefix).toBe("gp-admin")
    expect(cfg.advanced.defaultCookieAttributes).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
    })
    expect(
      (cfg.advanced.defaultCookieAttributes as Record<string, unknown>).domain
    ).toBeUndefined()
  })

  it("throws fatal boot assertion in production if baseURL is not admin.geopodatki.si or localhost is in trustedOrigins", () => {
    expect(() =>
      resolveControlPlaneAuthConfig(
        {
          CONTROL_PLANE_URL: "https://geopodatki.si",
        },
        true
      )
    ).toThrow(/FATAL/)

    expect(() =>
      resolveControlPlaneAuthConfig(
        {
          CONTROL_PLANE_URL: "https://admin.geopodatki.si",
          CONTROL_PLANE_TRUSTED_ORIGINS: "http://localhost:3003",
        },
        true
      )
    ).toThrow(/FATAL/)
  })
})
