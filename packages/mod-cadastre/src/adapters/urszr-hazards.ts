export interface UrszrHazardLookup {
  nearestShelterDistanceM: number | null
  nearestSirenDistanceM: number | null
  sevesoZone: string | null
}

export interface UrszrCivilProtectionProvider {
  lookupByParcel: (parcelEid: string) => Promise<UrszrHazardLookup>
}

export class FeatureFlaggedUrszrAdapter implements UrszrCivilProtectionProvider {
  private readonly enabled: boolean

  constructor(options?: { enabled?: boolean }) {
    this.enabled = options?.enabled ?? false
  }

  async lookupByParcel(_parcelEid: string): Promise<UrszrHazardLookup> {
    if (!this.enabled) {
      return {
        nearestShelterDistanceM: null,
        nearestSirenDistanceM: null,
        sevesoZone: null,
      }
    }

    return {
      nearestShelterDistanceM: null,
      nearestSirenDistanceM: null,
      sevesoZone: null,
    }
  }
}
