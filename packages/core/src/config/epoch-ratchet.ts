export interface ConfigStateRecord {
  tenantId: string
  epochFloor: number
  contentHash: string
  issuedAt: string
  crlSerial: number
  ratchetedAt: string
}

export interface EpochRatchetResult {
  accepted: boolean
  currentFloor: number
  reason?: string
}

/**
 * Pure evaluation of the atomic epoch ratchet rule (RFC §4.1.1, F15):
 * - Accept if epoch > epochFloor
 * - Accept if epoch == epochFloor AND contentHash == stored.contentHash AND issuedAt >= stored.issuedAt
 * - Otherwise reject (replay / downgrade attempt)
 */
export function evaluateEpochRatchet(
  candidate: {
    epoch: number
    contentHash: string
    issuedAt: string
  },
  stored?: ConfigStateRecord | null,
  minEpochFromCrl?: number
): EpochRatchetResult {
  if (minEpochFromCrl !== undefined && candidate.epoch < minEpochFromCrl) {
    return {
      accepted: false,
      currentFloor: stored?.epochFloor ?? 0,
      reason: `Candidate epoch ${candidate.epoch} is below CRL minEpoch ${minEpochFromCrl}`,
    }
  }

  if (!stored) {
    return {
      accepted: true,
      currentFloor: candidate.epoch,
    }
  }

  if (candidate.epoch > stored.epochFloor) {
    return {
      accepted: true,
      currentFloor: candidate.epoch,
    }
  }

  if (candidate.epoch === stored.epochFloor) {
    if (candidate.contentHash !== stored.contentHash) {
      return {
        accepted: false,
        currentFloor: stored.epochFloor,
        reason: `Candidate has identical epoch ${candidate.epoch} but different contentHash`,
      }
    }
    const candidateIssuedAt = Date.parse(candidate.issuedAt)
    const storedIssuedAt = Date.parse(stored.issuedAt)
    if (candidateIssuedAt < storedIssuedAt) {
      return {
        accepted: false,
        currentFloor: stored.epochFloor,
        reason: `Candidate has older issuedAt (${candidate.issuedAt}) than stored (${stored.issuedAt})`,
      }
    }

    return {
      accepted: true,
      currentFloor: stored.epochFloor,
    }
  }

  return {
    accepted: false,
    currentFloor: stored.epochFloor,
    reason: `Epoch rollback attempt: candidate epoch ${candidate.epoch} is below stored floor ${stored.epochFloor}`,
  }
}
