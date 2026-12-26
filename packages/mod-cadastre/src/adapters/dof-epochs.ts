export type DofEpochId = "1997_2001" | "2006" | "2021_2023"

export interface DofEpochResult {
  epoch: DofEpochId
  label: string
  year: number | null
  available: boolean
  note: string
  source: string
}

export interface DofEpochProvider {
  listEpochs: (parcelEid: string) => Promise<DofEpochResult[]>
}

export class FeatureFlaggedDofEpochProvider implements DofEpochProvider {
  private readonly archiveEnabled: boolean

  constructor(options?: { archiveEnabled?: boolean }) {
    this.archiveEnabled = options?.archiveEnabled ?? false
  }

  async listEpochs(_parcelEid: string): Promise<DofEpochResult[]> {
    const archiveNote = this.archiveEnabled ? "na voljo" : "ni na voljo"

    return [
      {
        epoch: "1997_2001",
        label: "Arhivski DOF (1997–2001)",
        year: 2000,
        available: this.archiveEnabled,
        note: archiveNote,
        source: "GURS (arhiv)",
      },
      {
        epoch: "2006",
        label: "Arhivski DOF (2006)",
        year: 2006,
        available: this.archiveEnabled,
        note: archiveNote,
        source: "GURS (arhiv)",
      },
      {
        epoch: "2021_2023",
        label: "DOF025 (2021–2023)",
        year: 2023,
        available: true,
        note: "GURS javni WMS DOF025 (GURS — Splošni pogoji)",
        source: "GURS DOF025",
      },
    ]
  }
}

export interface EvidenceClassInput {
  knYearBuilt: number | null
  cutoffYear: number
  hasPartsRegistered: boolean
  preCutoffDofAvailable: boolean
  preCutoffDofVisible?: boolean
  extensionSuspected?: boolean
}

export function selectEvidenceClass(
  input: EvidenceClassInput
): "A" | "B" | "C" | "D" {
  if (input.knYearBuilt === null || input.knYearBuilt > input.cutoffYear) {
    return "D"
  }

  if (input.extensionSuspected || !input.hasPartsRegistered) {
    return "C"
  }

  if (input.preCutoffDofAvailable) {
    return input.preCutoffDofVisible ? "A" : "C"
  }

  return "B"
}
