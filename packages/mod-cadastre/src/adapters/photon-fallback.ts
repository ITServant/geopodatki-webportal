export interface PhotonHit {
  name: string
  street: string | null
  housenumber: string | null
  placeType: string | null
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
      type?: string
      city?: string
      locality?: string
      district?: string
      postcode?: string
      osm_type?: string
      osm_id?: number
    }
  }[]
}

export function parseTrailingHouseNumber(query: string): {
  streetPart: string
  houseNumber: string | null
  cityPart: string | null
} {
  const clean = query.trim().replaceAll(/\s+/g, " ")
  const commaIdx = clean.indexOf(",")
  if (commaIdx === -1) {
    const noCommaPostalMatch =
      /^(.*?\D)\s+(\d+(?:\s*[a-zA-Z])?)\s+(\d{4}(?:\s+.*)?)$/.exec(clean)
    if (noCommaPostalMatch) {
      return {
        streetPart: noCommaPostalMatch[1]!.trim(),
        houseNumber: noCommaPostalMatch[2]!
          .replaceAll(/\s+/g, "")
          .toLowerCase(),
        cityPart: noCommaPostalMatch[3]!.trim() || null,
      }
    }
  }
  const primaryPart = (
    commaIdx !== -1 ? clean.slice(0, commaIdx) : clean
  ).trim()
  const cityPart =
    commaIdx !== -1 ? clean.slice(commaIdx + 1).trim() || null : null
  const match = /^(.*?\D)\s+(\d+(?:\s*[a-zA-Z])?)$/.exec(primaryPart)
  if (!match) {
    return { streetPart: primaryPart, houseNumber: null, cityPart }
  }

  return {
    streetPart: match[1]!.trim(),
    houseNumber: match[2]!.replaceAll(/\s+/g, "").toLowerCase(),
    cityPart,
  }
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

  async search(
    query: string,
    limit = 5,
    options?: { lat?: number; lon?: number }
  ): Promise<PhotonHit[]> {
    const normalized = query.trim()
    if (!this.baseUrl || !normalized) {
      return []
    }

    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, this.timeoutMs)

    try {
      const params = new URLSearchParams({
        q: normalized,
        limit: String(limit),
      })
      if (
        typeof options?.lat === "number" &&
        Number.isFinite(options.lat) &&
        typeof options?.lon === "number" &&
        Number.isFinite(options.lon)
      ) {
        params.set("lat", String(options.lat))
        params.set("lon", String(options.lon))
      }
      const url = `${this.baseUrl}/api?${params.toString()}`
      const response = await this.fetchFn(url, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      })
      if (!response.ok) {
        return []
      }

      const payload = (await response.json()) as PhotonFeatureCollection
      const features = Array.isArray(payload.features) ? payload.features : []

      const hits = features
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
          const label = streetLine || props.name?.trim() || ""

          return {
            name: label,
            street: props.street ?? null,
            housenumber: props.housenumber ?? null,
            placeType: props.type ?? null,
            city: props.city ?? props.locality ?? props.district ?? null,
            postcode: props.postcode ?? null,
            lon: Number(coords[0]),
            lat: Number(coords[1]),
            osmType: props.osm_type ?? null,
            osmId: typeof props.osm_id === "number" ? props.osm_id : null,
          }
        })

      const { houseNumber } = parseTrailingHouseNumber(normalized)
      if (!houseNumber) {
        return hits
      }

      const baseNumber = houseNumber.replace(/[a-z]+$/i, "")

      return [...hits].sort((a, b) => {
        const aNorm = a.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ?? ""
        const bNorm = b.housenumber?.replaceAll(/\s+/g, "").toLowerCase() ?? ""
        const score = (norm: string) => {
          if (!norm) return 0
          if (norm === houseNumber) return 3
          if (baseNumber && norm.replace(/[a-z]+$/i, "") === baseNumber) {
            return 2
          }

          return 1
        }

        return score(bNorm) - score(aNorm)
      })
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
  }
}
