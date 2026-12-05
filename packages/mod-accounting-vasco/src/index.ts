import { createHash } from "node:crypto"

import {
  assertIntegerMinorUnits,
  type AccountingBatchInput,
  type AccountingPort,
  type BrandId,
} from "@repo/types"

export interface VascoLineInput {
  readonly skuOrCode: string
  readonly description: string
  readonly quantity: number
  readonly unitNetMinor: number
  readonly taxRateBps: number
}

export interface VascoDraftLine {
  readonly code: string
  readonly description: string
  readonly quantity: number
  readonly unitNetMinor: number
  readonly lineNetMinor: number
  readonly lineVatMinor: number
  readonly taxRateBps: number
}

export interface VascoDraftInvoicePayload {
  readonly kind: "DRAFT_INVOICE" | "CREDIT_NOTE"
  readonly brandId: BrandId
  readonly batchId: string
  readonly idempotencyHash: string
  readonly clientVatId: string | null
  readonly reverseCharge: boolean
  readonly originalInvoiceNumber?: string
  readonly lines: readonly VascoDraftLine[]
  readonly totalNetMinor: number
  readonly totalVatMinor: number
  readonly totalGrossMinor: number
}

export function computeVascoBatchIdempotencyHash(params: {
  brandId: BrandId
  batchId: string
  clientVatId: string | null
  lines: readonly VascoLineInput[]
}): string {
  const canonical = JSON.stringify({
    brandId: params.brandId,
    batchId: params.batchId,
    clientVatId: params.clientVatId ?? "",
    lines: params.lines.map((l) => [
      l.skuOrCode,
      l.quantity,
      l.unitNetMinor,
      l.taxRateBps,
    ]),
  })

  return createHash("sha256").update(canonical).digest("hex")
}

export function mapBatchToVascoPayload(params: {
  brandId: BrandId
  batchId: string
  clientVatId: string | null
  reverseCharge: boolean
  lines: readonly VascoLineInput[]
}): VascoDraftInvoicePayload {
  if (params.reverseCharge && !params.clientVatId) {
    throw new Error(
      "EU B2B reverse_charge requires a non-empty clientVatId (Davčna / VAT ID)"
    )
  }

  let totalNetMinor = 0
  let totalVatMinor = 0

  const mappedLines: VascoDraftLine[] = params.lines.map((line) => {
    const unitNetMinor = assertIntegerMinorUnits(line.unitNetMinor)
    const lineNetMinor = unitNetMinor * line.quantity
    const effectiveTaxBps = params.reverseCharge ? 0 : line.taxRateBps
    const lineVatMinor = Math.round((lineNetMinor * effectiveTaxBps) / 10_000)

    totalNetMinor += lineNetMinor
    totalVatMinor += lineVatMinor

    return {
      code: line.skuOrCode,
      description: line.description,
      quantity: line.quantity,
      unitNetMinor,
      lineNetMinor,
      lineVatMinor,
      taxRateBps: effectiveTaxBps,
    }
  })

  return {
    kind: "DRAFT_INVOICE",
    brandId: params.brandId,
    batchId: params.batchId,
    idempotencyHash: computeVascoBatchIdempotencyHash(params),
    clientVatId: params.clientVatId,
    reverseCharge: params.reverseCharge,
    lines: mappedLines,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor: totalNetMinor + totalVatMinor,
  }
}

/**
 * INVOICED correction-note path: never mutates an INVOICED batch;
 * generates a compensating negative CREDIT_NOTE referencing the original Vasco invoice.
 */
export function buildVascoCreditNotePayload(params: {
  originalStatus: "DRAFT" | "PUSHED" | "INVOICED" | "CREDIT_NOTE"
  originalInvoiceNumber: string
  brandId: BrandId
  creditBatchId: string
  clientVatId: string | null
  reverseCharge: boolean
  lines: readonly VascoLineInput[]
}): VascoDraftInvoicePayload {
  if (params.originalStatus !== "INVOICED") {
    throw new Error(
      `Credit note can only target INVOICED batches (received ${params.originalStatus})`
    )
  }

  if (!params.originalInvoiceNumber.trim()) {
    throw new Error("originalInvoiceNumber is required for Vasco credit note")
  }

  const base = mapBatchToVascoPayload({
    brandId: params.brandId,
    batchId: params.creditBatchId,
    clientVatId: params.clientVatId,
    reverseCharge: params.reverseCharge,
    lines: params.lines,
  })

  return {
    ...base,
    kind: "CREDIT_NOTE",
    originalInvoiceNumber: params.originalInvoiceNumber,
    lines: base.lines.map((l) => ({
      ...l,
      lineNetMinor: -l.lineNetMinor,
      lineVatMinor: -l.lineVatMinor,
    })),
    totalNetMinor: -base.totalNetMinor,
    totalVatMinor: -base.totalVatMinor,
    totalGrossMinor: -base.totalGrossMinor,
  }
}

export class VascoRestAdapter implements AccountingPort {
  constructor(
    private readonly submitFn: (
      batch: AccountingBatchInput
    ) => Promise<{ externalId: string }>
  ) {}

  async pushDraftBatch(
    batch: AccountingBatchInput
  ): Promise<{ externalId: string }> {
    return this.submitFn(batch)
  }
}

export * from "./telemetry-and-outbox.js"
