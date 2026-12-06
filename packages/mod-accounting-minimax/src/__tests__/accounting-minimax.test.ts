import { describe, expect, it } from "vitest"

import {
  allocateNextInvoiceNumber,
  MinimaxClient,
  NON_VAT_INVOICE_CLAUSE,
  NonVatInvoiceRenderer,
} from "../index.js"

describe("mod-accounting-minimax non-VAT & invoice sequence", () => {
  it("allocates gap-free invoice numbers via SELECT ... FOR UPDATE", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("FOR UPDATE")) {
          return { rows: [{ next_number: 42 } as T] }
        }

        return { rows: [] }
      },
    }

    const num = await allocateNextInvoiceNumber(mockSql, "GP", 2026)
    expect(num).toBe("GP-2026-000042")
    expect(queries.some((q) => q.includes("FOR UPDATE"))).toBe(true)
  })

  it("renders non-VAT invoice payload with zero VAT breakdown and required clause", () => {
    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000042",
      customerName: "Geo Studio d.o.o.",
      customerTaxNumber: "12345678",
      lines: [
        {
          sku: "bundle_pdf_dxf",
          description: "Poročilo o nepremičnini + DXF",
          quantity: 1,
          unitPriceEur: 19.9,
        },
      ],
    })

    expect(payload.taxRegime).toBe("non_vat")
    expect(payload.vatRate).toBeNull()
    expect(payload.taxClause).toBe(NON_VAT_INVOICE_CLAUSE)
    expect(payload.totalEur).toBe(19.9)
  })

  it("returns sandbox_noop when MINIMAX_ENABLED is false", async () => {
    const client = new MinimaxClient({ enabled: false })
    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000042",
      customerName: "Ana Novak",
      lines: [
        {
          sku: "pdf_report",
          description: "Poročilo",
          quantity: 1,
          unitPriceEur: 14.9,
        },
      ],
    })

    const res = await client.issueInvoice(payload)
    expect(res).toEqual({
      mode: "sandbox_noop",
      invoiceNumber: "GP-2026-000042",
      synced: false,
    })
  })
})
