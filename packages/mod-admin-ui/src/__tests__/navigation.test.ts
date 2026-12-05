import { describe, expect, it } from "vitest"

import {
  isPortalGroupActive,
  isPortalRouteActive,
  normalizePath,
} from "../navigation.js"

describe("portal navigation helpers", () => {
  it("normalizes trailing slashes and query strings", () => {
    expect(normalizePath("/portal/items/?tab=active")).toBe("/portal/items")
    expect(normalizePath("/")).toBe("/")
  })

  it("matches exact and prefix routes", () => {
    expect(
      isPortalRouteActive("/portal/items/42", {
        href: "/portal/items",
        matchPrefix: true,
      })
    ).toBe(true)

    expect(
      isPortalRouteActive("/portal/items/42", {
        href: "/portal/items",
        matchPrefix: false,
      })
    ).toBe(false)

    expect(
      isPortalRouteActive("/portal", {
        href: "/portal",
        matchPrefix: false,
      })
    ).toBe(true)
  })

  it("detects active navigation groups", () => {
    expect(
      isPortalGroupActive("/portal/admin/users", {
        id: "admin",
        label: "Admin",
        items: [
          {
            id: "users",
            label: "Users",
            href: "/portal/admin/users",
            matchPrefix: true,
          },
        ],
      })
    ).toBe(true)
  })
})
