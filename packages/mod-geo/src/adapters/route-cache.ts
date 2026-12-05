import type { RouteOutcome } from "../domain/types.js"

export interface RouteCacheOptions {
  maxEntries?: number // default 5_000
  ttlMs?: number // default 6 h (positive results)
  negativeTtlMs?: number // default 60 s (failures / degraded results)
}

interface CacheEntry {
  outcome: RouteOutcome
  expiresAt: number
}

export class BoundedRouteCache {
  private readonly maxEntries: number
  private readonly ttlMs: number
  private readonly negativeTtlMs: number
  private readonly cache = new Map<string, CacheEntry>()
  private readonly inFlight = new Map<string, Promise<RouteOutcome>>()
  private hitCount = 0
  private missCount = 0

  constructor(options: RouteCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? 5000
    this.ttlMs = options.ttlMs ?? 6 * 3600 * 1000
    this.negativeTtlMs = options.negativeTtlMs ?? 60 * 1000
  }

  public get size(): number {
    return this.cache.size
  }

  public get hits(): number {
    return this.hitCount
  }

  public get misses(): number {
    return this.missCount
  }

  public get(key: string, nowMs = Date.now()): RouteOutcome | null {
    const entry = this.cache.get(key)
    if (!entry) {
      this.missCount++

      return null
    }

    if (entry.expiresAt <= nowMs) {
      this.cache.delete(key)
      this.missCount++

      return null
    }

    // LRU refresh by deleting and re-inserting
    this.cache.delete(key)
    this.cache.set(key, entry)
    this.hitCount++

    return entry.outcome
  }

  public set(key: string, outcome: RouteOutcome, nowMs = Date.now()): void {
    // eslint-disable-next-line unicorn/prefer-minimal-ternary
    const ttl = outcome.degraded ? this.negativeTtlMs : this.ttlMs
    const entry: CacheEntry = {
      outcome,
      expiresAt: nowMs + ttl,
    }

    if (this.cache.has(key)) {
      this.cache.delete(key)
    } else if (this.cache.size >= this.maxEntries) {
      // Evict oldest entry (first item in Map iterator)
      const oldestKey = this.cache.keys().next().value
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey)
      }
    }

    this.cache.set(key, entry)
  }

  public async getOrCompute(
    key: string,
    computeFn: () => Promise<RouteOutcome>,
    nowMs = Date.now()
  ): Promise<RouteOutcome> {
    const cached = this.get(key, nowMs)
    if (cached) {
      return cached
    }

    // Coalesce in-flight requests (single-flight)
    const pending = this.inFlight.get(key)
    if (pending) {
      return pending
    }

    const promise = (async () => {
      try {
        const result = await computeFn()
        this.set(key, result, Date.now())

        return result
      } finally {
        this.inFlight.delete(key)
      }
    })()

    this.inFlight.set(key, promise)

    return promise
  }

  public clear(): void {
    this.cache.clear()
    this.inFlight.clear()
    this.hitCount = 0
    this.missCount = 0
  }
}
