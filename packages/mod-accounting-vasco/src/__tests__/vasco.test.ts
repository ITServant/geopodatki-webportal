import { describe, expect, it } from "vitest"

import {
  buildVascoCreditNotePayload,
  mapBatchToVascoPayload,
} from "../index.js"

describe("@itservant/mod-accounting-vasco", () => {
  it("computes standard 22% VAT and EU B2B reverse_charge 0% VAT", () => {
    const standard = mapBatchToVascoPayload({
      brandId: "brand-alpha",
      batchId: "batch-1",
      clientVatId: "SI12345678",
      reverseCharge: false,
      lines: [
        {
          skuOrCode: "DAY-DRV",
          description: "Precision driver day",
          quantity: 2,
          unitNetMinor: 50_000,
          taxRateBps: 2200,
        },
      ],
    })
    expect(standard.totalNetMinor).toBe(100_000)
    expect(standard.totalVatMinor).toBe(22_000)
    expect(standard.totalGrossMinor).toBe(122_000)

    const euB2b = mapBatchToVascoPayload({
      brandId: "brand-alpha",
      batchId: "batch-2",
      clientVatId: "DE123456789",
      reverseCharge: true,
      lines: [
        {
          skuOrCode: "DAY-DRV",
          description: "Precision driver day",
          quantity: 2,
          unitNetMinor: 50_000,
          taxRateBps: 2200,
        },
      ],
    })
    expect(euB2b.totalVatMinor).toBe(0)
    expect(euB2b.totalGrossMinor).toBe(100_000)
  })

  it("emits compensating CREDIT_NOTE only for INVOICED batches", () => {
    const cn = buildVascoCreditNotePayload({
      originalStatus: "INVOICED",
      originalInvoiceNumber: "2026-00014",
      brandId: "brand-alpha",
      creditBatchId: "batch-cn-1",
      clientVatId: "SI12345678",
      reverseCharge: false,
      lines: [
        {
          skuOrCode: "DAY-DRV",
          description: "Correction",
          quantity: 1,
          unitNetMinor: 50_000,
          taxRateBps: 2200,
        },
      ],
    })
    expect(cn.kind).toBe("CREDIT_NOTE")
    expect(cn.totalGrossMinor).toBe(-61_000)
  })
})
