export interface PhotonHit {
  name: string
  city: string | null
  postcode: string | null
  lat: number
  lon: number
  osmType: string | null
  osmId: number | null
}

interface PhotonFeatureCollection {
  features?: {
    geometry?: { coordinates?: [number, number] }
    properties?: {
      name?: string
      street?: string
      housenumber?: string
      city?: string
      locality?: string
      district?: string
      postcode?: string
      osm_type?: string
      osm_id?: number
    }
  }[]
}

export class PhotonFallbackClient {
  private readonly baseUrl: string | undefined
  private readonly timeoutMs: number
  private readonly fetchFn: typeof fetch

  constructor(options?: {
    baseUrl?: string
    timeoutMs?: number
    fetchFn?: typeof fetch
  }) {
    const trimmed = options?.baseUrl?.trim()
    let cleanBase = trimmed
    while (cleanBase?.endsWith("/")) {
      cleanBase = cleanBase.slice(0, -1)
    }
    this.baseUrl = cleanBase || undefined
    this.timeoutMs = options?.timeoutMs ?? 800
    this.fetchFn = options?.fetchFn ?? fetch
  }

  async search(query: string, limit = 5): Promise<PhotonHit[]> {
    const normalized = query.trim()
    if (!this.baseUrl || !normalized) {
      return []
    }

    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, this.timeoutMs)

    try {
      const url = `${this.baseUrl}/api?q=${encodeURIComponent(normalized)}&limit=${String(limit)}`
      const response = await this.fetchFn(url, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      })
      if (!response.ok) {
        return []
      }

      const payload = (await response.json()) as PhotonFeatureCollection
      const features = Array.isArray(payload.features) ? payload.features : []

      return features
        .filter((f) => {
          const props = f.properties
          const hasLabel =
            typeof props?.name === "string" || typeof props?.street === "string"

          return (
            Array.isArray(f.geometry?.coordinates) &&
            f.geometry.coordinates.length >= 2 &&
            hasLabel
          )
        })
        .map((f) => {
          const coords = f.geometry?.coordinates ?? [0, 0]
          const props = f.properties ?? {}
          const streetLine = [props.street, props.housenumber]
            .filter(Boolean)
            .join(" ")
            .trim()
          const label = props.name?.trim() || streetLine

          return {
            name: label,
            city: props.city ?? props.locality ?? props.district ?? null,
            postcode: props.postcode ?? null,
            lon: Number(coords[0]),
            lat: Number(coords[1]),
            osmType: props.osm_type ?? null,
            osmId: typeof props.osm_id === "number" ? props.osm_id : null,
          }
        })
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
  }
}
