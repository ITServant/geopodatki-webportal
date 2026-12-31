import { describe, expect, it } from "vitest"

import {
  acquireMinimaxTokenSingleFlight,
  allocateNextInvoiceNumber,
  assertZdavprEorGate,
  MinimaxClient,
  NON_VAT_INVOICE_CLAUSE,
  NonVatInvoiceRenderer,
  runNightlySequenceReconciliation,
} from "../index.js"

describe("mod-accounting-minimax non-VAT, circuit breaker & sequence", () => {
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

  it("enforces ZDavPR EOR gate on card payments and switches Tier A -> Tier B at 900 calls", async () => {
    const client = new MinimaxClient({ enabled: false })
    const renderer = new NonVatInvoiceRenderer()

    const cardNoEor = renderer.render({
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
    expect(() =>
      assertZdavprEorGate({
        paymentMethod: "card",
        eorCode: cardNoEor.eorCode,
      })
    ).toThrow("ZDavPR EOR gate")

    const cardWithEor = { ...cardNoEor, eorCode: "FURS-EOR-123456" }
    const tierA = await client.issueInvoice(cardWithEor, {
      paymentMethod: "card",
      callsLast24h: 120,
    })
    expect(tierA).toEqual({
      mode: "sandbox_noop",
      tier: "tier_a_direct",
      apiCallsPlanned: 2,
      invoiceNumber: "GP-2026-000042",
      synced: false,
      postingKind: "IssuedInvoice",
    })

    const tierB = await client.issueInvoice(cardWithEor, {
      paymentMethod: "card",
      callsLast24h: 900,
    })
    expect(tierB).toEqual({
      mode: "sandbox_noop",
      tier: "tier_b_aggregate_posting",
      apiCallsPlanned: 1,
      invoiceNumber: "GP-2026-000042",
      synced: false,
      postingKind: "IssuedInvoicePosting",
    })
  })

  it("protects OAuth2 token refresh with pg_try_advisory_lock and detects sequence gaps", async () => {
    const queries: string[] = []
    const mockSql = {
      query: async <T = Record<string, unknown>>(text: string) => {
        queries.push(text)
        if (text.includes("pg_try_advisory_lock")) {
          return { rows: [{ locked: true } as T] }
        }
        if (text.includes("FOR UPDATE")) {
          return { rows: [{ next_number: 5 } as T] }
        }

        return { rows: [] }
      },
    }

    const tokenRes = await acquireMinimaxTokenSingleFlight(
      mockSql,
      async () => ({
        accessToken: "tok-123",
        expiresInSec: 3600,
      })
    )
    expect(tokenRes).toEqual({ acquiredLock: true, accessToken: "tok-123" })
    expect(queries.some((q) => q.includes("pg_advisory_unlock"))).toBe(true)

    const recon = await runNightlySequenceReconciliation(
      mockSql,
      "GP",
      [1, 2, 4]
    )
    expect(recon.ok).toBe(false)
    expect(recon.missingNumbers).toEqual([3])
  })

  it("renders partial-discount promo invoice with negative discount line and cent-exact non-negative total", () => {
    const renderer = new NonVatInvoiceRenderer()
    const payload = renderer.render({
      invoiceNumber: "GP-2026-000099",
      customerName: "Marko Kovač",
      lines: [
        {
          sku: "bundle_pdf_dxf",
          description: "Paket PDF + DXF",
          quantity: 1,
          unitPriceEur: 19.9,
        },
        {
          sku: "promo_TEST20",
          description: "Popust (TEST20 - 20 %)",
          quantity: 1,
          unitPriceEur: -3.98,
        },
      ],
    })

    expect(payload.taxRegime).toBe("non_vat")
    expect(payload.vatRate).toBeNull()
    expect(payload.lines[1]?.unitPriceEur).toBe(-3.98)
    expect(payload.lines[1]?.lineTotalEur).toBe(-3.98)
    expect(payload.totalEur).toBe(15.92)

    expect(() =>
      renderer.render({
        invoiceNumber: "GP-2026-000100",
        customerName: "Marko Kovač",
        lines: [
          {
            sku: "bundle_pdf_dxf",
            description: "Paket PDF + DXF",
            quantity: 1,
            unitPriceEur: 19.9,
          },
          {
            sku: "promo_OVER",
            description: "Prevelik popust",
            quantity: 1,
            unitPriceEur: -25,
          },
        ],
      })
    ).toThrow()
  })
})
