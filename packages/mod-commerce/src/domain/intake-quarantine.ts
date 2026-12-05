export type IntakeScanStatus = "QUARANTINED" | "CLEAN" | "REJECTED"

export interface IntakeQuarantineFile {
  readonly id: string
  readonly brandId: string
  readonly quarantineBucket: string
  readonly objectKey: string
  readonly sha256: string
  readonly mimeType: string
  readonly byteSize: number
  readonly scanStatus: IntakeScanStatus
  readonly promotedBucket: string | null
  readonly promotedKey: string | null
}

const ALLOWED_INTAKE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/csv",
])

export function assertIntakePromotable(file: IntakeQuarantineFile): void {
  if (file.scanStatus !== "CLEAN") {
    throw new Error(
      `Intake file ${file.id} cannot be promoted while scanStatus=${file.scanStatus}`
    )
  }

  if (!ALLOWED_INTAKE_MIME_TYPES.has(file.mimeType)) {
    throw new Error(`Unsupported intake MIME type: ${file.mimeType}`)
  }

  if (!/^[a-f0-9]{64}$/i.test(file.sha256)) {
    throw new Error(`Invalid sha256 digest on intake file ${file.id}`)
  }
}
