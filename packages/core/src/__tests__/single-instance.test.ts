import { describe, expect, it } from "vitest"

import {
  assertCompatibleCoreVersion,
  CORE_API_VERSION,
  CORE_INSTANCE_KEY,
  type CoreVersionError,
  DuplicateCoreInstanceError,
  getSharedRegistry,
  registerCoreInstance,
} from "../version.js"

describe("P0-014 Gate S12 Single-Instance Core Protocol", () => {
  it("exposes valid semver for CORE_API_VERSION", () => {
    expect(CORE_API_VERSION).toBe("2.1.0")
  })

  it("passes handshake when caller requires the matching major version", () => {
    expect(() => {
      assertCompatibleCoreVersion("@repo/mod-commerce", 2)
    }).not.toThrow()
  })

  it("fails fast with branded CoreVersionError when major version differs", () => {
    try {
      assertCompatibleCoreVersion("@repo/mod-commerce", 1)
      expect.fail("Should have thrown")
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(Error)
      const coreErr = err as CoreVersionError
      expect(coreErr.kind).toBe("CoreVersionError")
      expect(coreErr.callerModule).toBe("@repo/mod-commerce")
      expect(coreErr.activeVersion).toBe("2.1.0")
    }
  })

  it("returns existing registration if same version is registered again", () => {
    const reg = registerCoreInstance(CORE_API_VERSION)
    expect(reg.version).toBe(CORE_API_VERSION)
  })

  it("fails fast with DuplicateCoreInstanceError when an incompatible duplicate core tries to register", () => {
    expect(() => {
      registerCoreInstance("3.0.0")
    }).toThrow(DuplicateCoreInstanceError)
  })

  it("preserves shared registry state using Symbol.for across calls", () => {
    interface TestCounter {
      count: number
    }

    const reg1 = getSharedRegistry<TestCounter>("test-counter", () => ({
      count: 0,
    }))
    reg1.count += 5

    const reg2 = getSharedRegistry<TestCounter>("test-counter", () => ({
      count: 100,
    }))
    expect(reg2.count).toBe(5)
  })

  it("maintains global Symbol.for key for core instance inspection", () => {
    const globalObj = globalThis as typeof globalThis &
      Record<symbol, undefined | { version: string }>
    expect(globalObj[CORE_INSTANCE_KEY]?.version).toBe(CORE_API_VERSION)
  })
})
