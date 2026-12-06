export interface ArsoHazardLookup {
  hazardsCompleteness: "complete" | "partial" | "unavailable"
  seismicAgG: number | null
  floodHazard: string | null
  landslideRisk: string | null
  waterProtectionVvo: string | null
  natura2000: boolean
}

export interface ArsoHazardProvider {
  lookupByParcel: (parcelEid: string) => Promise<ArsoHazardLookup>
}

export class PartialHazardAdapter implements ArsoHazardProvider {
  async lookupByParcel(_parcelEid: string): Promise<ArsoHazardLookup> {
    return {
      hazardsCompleteness: "partial",
      seismicAgG: null,
      floodHazard: null,
      landslideRisk: null,
      waterProtectionVvo: null,
      natura2000: false,
    }
  }
}
