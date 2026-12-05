import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/navigation", () => ({
  routing: {
    defaultLocale: "sl",
  },
}))

import { addDefaultLocalePathVariants } from "./cache-paths"

describe("cache path helpers", () => {
  it("adds default-locale variants for unprefixed page paths", () => {
    const paths = new Set<string>()

    addDefaultLocalePathVariants(paths, ["/about"])

    expect([...paths]).toEqual(["/sl/about", "/about"])
  })

  it("adds unprefixed variants for default-locale-prefixed page paths", () => {
    const paths = new Set<string>()

    addDefaultLocalePathVariants(paths, ["/sl/about"])

    expect([...paths]).toEqual(["/sl/about", "/about"])
  })

  it("handles the default-locale root path", () => {
    const paths = new Set<string>()

    addDefaultLocalePathVariants(paths, ["/sl"])

    expect([...paths]).toEqual(["/sl", "/"])
  })

  it("adds default-locale variants for wildcard paths", () => {
    const paths = new Set<string>()

    addDefaultLocalePathVariants(paths, ["/jobs/*"])

    expect([...paths]).toEqual(["/sl/jobs/*", "/jobs/*"])
  })

  it("keeps full-site wildcard purges as a single path", () => {
    const paths = new Set<string>()

    addDefaultLocalePathVariants(paths, ["/*"])

    expect([...paths]).toEqual(["/*"])
  })
})
