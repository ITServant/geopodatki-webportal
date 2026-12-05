import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/modules/registry.generated", () => ({
  isRouteDisabled: (pathname: string) => {
    const clean = pathname.replace(/^\/(de|en|it|sl)/, "")

    return (
      clean.startsWith("/cart") ||
      clean.startsWith("/checkout") ||
      clean.startsWith("/orders")
    )
  },
}))

import { disabledModulesProxy } from "./disabledModules"

describe("Gate P10: disabledModulesProxy", () => {
  it("returns HTTP 410 Gone for disabled module routes", () => {
    const req = new NextRequest("http://localhost:3000/en/checkout")
    const res = disabledModulesProxy(req)

    expect(res).not.toBeNull()
    expect(res?.status).toBe(410)
    expect(res?.headers.get("X-Robots-Tag")).toBe(
      "noindex, nofollow, noarchive"
    )
    expect(res?.headers.get("Cache-Control")).toContain("public")
  })

  it("returns HTTP 410 Gone for root localized paths", () => {
    const req = new NextRequest("http://localhost:3000/cart")
    const res = disabledModulesProxy(req)

    expect(res).not.toBeNull()
    expect(res?.status).toBe(410)
  })

  it("returns null for enabled routes", () => {
    const req = new NextRequest("http://localhost:3000/en/about-us")
    const res = disabledModulesProxy(req)

    expect(res).toBeNull()
  })
})
