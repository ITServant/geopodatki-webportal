import type { Locale } from "next-intl"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

// server-only guard throws outside Next.js server components — mock it
vi.mock("server-only", () => ({}))

const getEnvVarMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/env-vars", () => ({
  getEnvVar: getEnvVarMock,
}))

// We only test the pure-function part (getLocaleFallbackChain). The
// withLocaleFallback / fetchPageWithFallback functions depend on async
// draftMode and Strapi API calls, making them integration tests.
describe("getLocaleFallbackChain", () => {
  let getLocaleFallbackChain: (requestedLocale: Locale) => Locale[]

  beforeAll(async () => {
    const mod = await import("./server")
    getLocaleFallbackChain = mod.getLocaleFallbackChain
  })

  beforeEach(() => {
    vi.resetAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("defaults to sl,en when LOCALE_FALLBACKS is not set", () => {
    getEnvVarMock.mockReturnValue(undefined)

    expect(getLocaleFallbackChain("de" as unknown as Locale)).toEqual([
      "sl",
      "en",
    ])
  })

  it("excludes the requested locale from the chain", () => {
    getEnvVarMock.mockReturnValue("de,sl,en")

    expect(getLocaleFallbackChain("de" as unknown as Locale)).toEqual([
      "sl",
      "en",
    ])
  })

  it("returns an empty array when the chain contains only the requested locale", () => {
    getEnvVarMock.mockReturnValue("de")

    expect(getLocaleFallbackChain("de" as unknown as Locale)).toEqual([])
  })

  it("respects the env var override", () => {
    getEnvVarMock.mockReturnValue("en")

    expect(getLocaleFallbackChain("de" as unknown as Locale)).toEqual(["en"])
  })

  it("returns an empty array when the chain is empty", () => {
    getEnvVarMock.mockReturnValue("")

    expect(getLocaleFallbackChain("de" as unknown as Locale)).toEqual([])
  })
})
