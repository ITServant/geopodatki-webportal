import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { maintenanceProxy } from "./maintenance"

function makeReq(
  pathname: string,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest(new URL(`https://geopodatki.si${pathname}`), {
    headers,
  })
}

describe("maintenanceProxy", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("returns null when both toggles are disabled", () => {
    vi.stubEnv("MAINTENANCE_MODE", "false")
    vi.stubEnv("CHECKOUT_PAUSED", "false")
    expect(maintenanceProxy(makeReq("/zemljevid"))).toBeNull()
  })

  it("rewrites public routes to /vzdrzevanje with 503 + Retry-After: 300 in MAINTENANCE_MODE", () => {
    vi.stubEnv("MAINTENANCE_MODE", "true")
    const res = maintenanceProxy(makeReq("/zemljevid"))
    expect(res).not.toBeNull()
    expect(res?.status).toBe(503)
    expect(res?.headers.get("Retry-After")).toBe("300")
    expect(res?.headers.get("x-middleware-rewrite")).toContain("/vzdrzevanje")
  })

  it("bypasses /api/health and MAINTENANCE_BYPASS_IPS in MAINTENANCE_MODE", () => {
    vi.stubEnv("MAINTENANCE_MODE", "true")
    vi.stubEnv("MAINTENANCE_BYPASS_IPS", "198.51.100.10, 203.0.113.5")
    expect(maintenanceProxy(makeReq("/api/health"))).toBeNull()
    expect(
      maintenanceProxy(
        makeReq("/zemljevid", { "cf-connecting-ip": "198.51.100.10" })
      )
    ).toBeNull()
    expect(
      maintenanceProxy(
        makeReq("/zemljevid", { "x-forwarded-for": "203.0.113.5, 10.0.0.1" })
      )
    ).toBeNull()
  })

  it("redirects checkout routes to /vzdrzevanje when CHECKOUT_PAUSED=true while keeping /zemljevid online", () => {
    vi.stubEnv("MAINTENANCE_MODE", "false")
    vi.stubEnv("CHECKOUT_PAUSED", "true")

    expect(maintenanceProxy(makeReq("/zemljevid"))).toBeNull()
    expect(maintenanceProxy(makeReq("/vodnik"))).toBeNull()

    const orderRes = maintenanceProxy(makeReq("/analiza/1234/100/narocilo"))
    expect(orderRes?.status).toBe(307)
    expect(orderRes?.headers.get("location")).toContain("/vzdrzevanje")

    const apiRes = maintenanceProxy(makeReq("/api/checkout"))
    expect(apiRes?.status).toBe(307)
    expect(apiRes?.headers.get("location")).toContain("/vzdrzevanje")
  })
})
