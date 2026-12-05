import { describe, expect, it, vi } from "vitest"

import {
  drainResponseBody,
  getOrCreateSingleton,
  SingleFlightPoller,
} from "../runtime/timer-poller.js"

describe("SingleFlightPoller & Memory Discipline (Gate P16)", () => {
  it("chains execution without overlapping single-flight executions", async () => {
    let inFlightCount = 0
    let maxConcurrent = 0
    let runs = 0

    const poller = new SingleFlightPoller({
      intervalMs: 15,
      jitterMs: 0,
      task: async () => {
        inFlightCount++
        maxConcurrent = Math.max(maxConcurrent, inFlightCount)
        runs++
        await new Promise((r) => setTimeout(r, 5))
        inFlightCount--
      },
    })

    poller.start()
    await new Promise((r) => setTimeout(r, 120))
    await poller.stop()

    expect(maxConcurrent).toBe(1)
    expect(runs).toBeGreaterThanOrEqual(2)
  })

  it("handles drainResponseBody cancellation cleanly", async () => {
    let cancelled = false
    const mockResponse = {
      body: {
        cancel: async () => {
          cancelled = true
        },
      },
    } as unknown as Response

    await drainResponseBody(mockResponse)
    expect(cancelled).toBe(true)
  })

  it("maintains stable singleton reference via Symbol.for", () => {
    const key = `test.singleton.${Date.now()}`
    const factory = vi.fn(() => ({ id: Math.random() }))

    const instance1 = getOrCreateSingleton(key, factory)
    const instance2 = getOrCreateSingleton(key, factory)

    expect(instance1).toBe(instance2)
    expect(factory).toHaveBeenCalledTimes(1)
  })
})
