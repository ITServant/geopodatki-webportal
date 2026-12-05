export interface GeoPoint {
  readonly lat: number
  readonly lng: number
}

export interface OsrmTableOptions {
  readonly baseUrl: string
  readonly maxChunkSize?: number
  readonly lruMaxEntries?: number
  readonly lruTtlMs?: number
  readonly vehicleMultipliers?: Readonly<Record<string, number>>
  readonly fetchFn?: typeof fetch
}

export interface OsrmTableEntry {
  readonly durationSeconds: number
  readonly distanceMeters: number | null
}

/**
 * OSRM `/table/v1/driving/` HTTP client with coordinate chunking, LRU cache,
 * per-vehicle-class duration multiplier, and `null` fallback on transport error.
 */
export class OsrmTableClient {
  private readonly baseUrl: string
  private readonly maxChunkSize: number
  private readonly lruMaxEntries: number
  private readonly lruTtlMs: number
  private readonly vehicleMultipliers: Readonly<Record<string, number>>
  private readonly fetchFn: typeof fetch
  private readonly cache = new Map<
    string,
    { expiresAt: number; value: OsrmTableEntry | null }
  >()

  constructor(options: OsrmTableOptions) {
    let cleanUrl = options.baseUrl
    while (cleanUrl.endsWith("/")) {
      cleanUrl = cleanUrl.slice(0, -1)
    }

    this.baseUrl = cleanUrl
    this.maxChunkSize = options.maxChunkSize ?? 25
    this.lruMaxEntries = options.lruMaxEntries ?? 256
    this.lruTtlMs = options.lruTtlMs ?? 5 * 60_000
    this.vehicleMultipliers = options.vehicleMultipliers ?? {
      van: 1.15,
      truck: 1.35,
      camera_car: 1.25,
    }
    this.fetchFn = options.fetchFn ?? fetch
  }

  private cacheKey(
    origin: GeoPoint,
    dest: GeoPoint,
    vehicleClass: string
  ): string {
    return `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}->${dest.lat.toFixed(5)},${dest.lng.toFixed(5)}:${vehicleClass}`
  }

  private getCached(key: string): OsrmTableEntry | null | undefined {
    const entry = this.cache.get(key)
    if (!entry) return undefined

    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key)

      return undefined
    }

    this.cache.delete(key)
    this.cache.set(key, entry)

    return entry.value
  }

  private setCached(key: string, value: OsrmTableEntry | null): void {
    if (this.cache.size >= this.lruMaxEntries) {
      const oldestKey = this.cache.keys().next().value
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey)
      }
    }

    this.cache.set(key, {
      expiresAt: Date.now() + this.lruTtlMs,
      value,
    })
  }

  private async fetchChunk(params: {
    origin: GeoPoint
    destinations: readonly GeoPoint[]
    chunkIndices: readonly number[]
    vehicleClass: string
    multiplier: number
    results: (OsrmTableEntry | null)[]
  }): Promise<void> {
    const chunkDests = params.chunkIndices
      .map((idx) => params.destinations[idx])
      .filter((d): d is GeoPoint => d !== undefined)

    const coords = [params.origin, ...chunkDests]
      .map((p) => `${p.lng},${p.lat}`)
      .join(";")
    const destIndexes = chunkDests.map((_, idx) => idx + 1).join(";")
    const url = `${this.baseUrl}/table/v1/driving/${coords}?sources=0&destinations=${destIndexes}&annotations=duration,distance`

    try {
      const res = await this.fetchFn(url)
      if (!res.ok) return

      const data = (await res.json()) as {
        code?: string
        durations?: (number | null)[][]
        distances?: (number | null)[][]
      }
      if (data.code !== "Ok" || !data.durations?.[0]) return

      const rowDurations = data.durations[0]
      const rowDistances = data.distances?.[0]

      for (const [j, origIdx] of params.chunkIndices.entries()) {
        const dest = params.destinations[origIdx]
        if (!dest) continue

        const rawDuration = rowDurations[j]
        const rawDistance = rowDistances?.[j] ?? null
        const value: OsrmTableEntry | null =
          typeof rawDuration === "number"
            ? {
                durationSeconds: Math.round(rawDuration * params.multiplier),
                distanceMeters: rawDistance,
              }
            : null

        params.results[origIdx] = value
        this.setCached(
          this.cacheKey(params.origin, dest, params.vehicleClass),
          value
        )
      }
    } catch {
      // Graceful null fallback on network failure
    }
  }

  async getMatrix(params: {
    origin: GeoPoint
    destinations: readonly GeoPoint[]
    vehicleClass?: string
  }): Promise<(OsrmTableEntry | null)[]> {
    const vehicleClass = params.vehicleClass ?? "default"
    const multiplier = this.vehicleMultipliers[vehicleClass] ?? 1
    const results: (OsrmTableEntry | null)[] = Array.from(
      { length: params.destinations.length },
      () => null
    )

    const uncachedIndices: number[] = []
    for (const [i, dest] of params.destinations.entries()) {
      const key = this.cacheKey(params.origin, dest, vehicleClass)
      const hit = this.getCached(key)
      if (hit === undefined) {
        uncachedIndices.push(i)
      } else {
        results[i] = hit
      }
    }

    for (
      let offset = 0;
      offset < uncachedIndices.length;
      offset += this.maxChunkSize
    ) {
      const chunkIndices = uncachedIndices.slice(
        offset,
        offset + this.maxChunkSize
      )

      await this.fetchChunk({
        origin: params.origin,
        destinations: params.destinations,
        chunkIndices,
        vehicleClass,
        multiplier,
        results,
      })
    }

    return results
  }
}
