import { z } from "zod"

export const NON_VAT_INVOICE_CLAUSE =
  "Oproščeno plačila DDV po 1. odstavku 94. člena Zakona o davku na dodano vrednost (ZDDV-1) — mali davčni zavezanec."

export const NonVatInvoiceLineSchema = z.object({
  sku: z.string().min(1),
  description: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPriceEur: z.number().finite(),
  lineTotalEur: z.number().finite(),
})

export const NonVatInvoicePayloadSchema = z.object({
  invoiceNumber: z.string().min(1),
  issuedAt: z.string().datetime(),
  customerName: z.string().min(1),
  customerTaxNumber: z.string().nullable(),
  taxRegime: z.literal("non_vat"),
  vatRate: z.null(),
  taxClause: z.literal(NON_VAT_INVOICE_CLAUSE),
  totalEur: z.number().nonnegative(),
  eorCode: z.string().nullable(),
  lines: z.array(NonVatInvoiceLineSchema).min(1),
})

export type NonVatInvoicePayload = z.infer<typeof NonVatInvoicePayloadSchema>

export interface RenderNonVatInvoiceInput {
  invoiceNumber: string
  issuedAt?: string
  customerName: string
  customerTaxNumber?: string | null
  eorCode?: string | null
  lines: {
    sku: string
    description: string
    quantity: number
    unitPriceEur: number
  }[]
}

export class NonVatInvoiceRenderer {
  render(input: RenderNonVatInvoiceInput): NonVatInvoicePayload {
    const computedLines = input.lines.map((line) => ({
      ...line,
      lineTotalEur: Number((line.quantity * line.unitPriceEur).toFixed(2)),
    }))
    const totalEur = Number(
      computedLines.reduce((sum, l) => sum + l.lineTotalEur, 0).toFixed(2)
    )
    const now = new Date()

    return NonVatInvoicePayloadSchema.parse({
      invoiceNumber: input.invoiceNumber,
      issuedAt: input.issuedAt ?? now.toISOString(),
      customerName: input.customerName,
      customerTaxNumber: input.customerTaxNumber ?? null,
      taxRegime: "non_vat",
      vatRate: null,
      taxClause: NON_VAT_INVOICE_CLAUSE,
      totalEur,
      eorCode: input.eorCode ?? null,
      lines: computedLines,
    })
  }
}
