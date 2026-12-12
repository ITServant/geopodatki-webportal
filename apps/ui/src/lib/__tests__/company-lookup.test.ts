import { describe, expect, it, vi } from "vitest"

import {
  isSoleProprietor,
  lookupCompanyByTaxId,
  normalizeCompanyName,
  normalizeSlovenianTaxId,
  searchCompanies,
} from "../company-lookup"

describe("Zero-AJPES 3-tier company lookup & s.p. GDPR guardrail", () => {
  it("normalizes 8-digit Slovenian tax IDs with or without SI prefix", () => {
    expect(normalizeSlovenianTaxId("SI41827295")).toBe("41827295")
    expect(normalizeSlovenianTaxId("si 41827295")).toBe("41827295")
    expect(normalizeSlovenianTaxId("41827295")).toBe("41827295")
    expect(normalizeSlovenianTaxId("1234567")).toBeNull()
    expect(normalizeSlovenianTaxId("SI123456789")).toBeNull()
  })

  it("detects sole proprietors (s.p.) for GDPR autocomplete exclusion", () => {
    expect(isSoleProprietor("s.p.", "Kovač Janez")).toBe(true)
    expect(isSoleProprietor(null, "Geodezija, Janez Novak s.p.")).toBe(true)
    expect(isSoleProprietor("d.o.o.", "ECO-VIVO d.o.o.")).toBe(false)
    expect(normalizeCompanyName("ECO-VIVO d.o.o. Črnomelj")).toBe(
      "eco vivo d o o crnomelj"
    )
  })

  it("resolves Tier 1 ops.company before Tier 2 and Tier 3", async () => {
    const mockSql = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("FROM ops.company")) {
          return {
            rows: [
              {
                id: "comp-1",
                tax_number: "41827295",
                registration_number: "3955109000",
                legal_name: "ECO-VIVO d.o.o.",
                address: "Krakovska ulica 35",
                postal_code: "1000",
                city: "Ljubljana",
                legal_form: "d.o.o.",
                is_vat_payer: false,
              },
            ],
          }
        }

        return { rows: [] }
      }),
    }
    const fetchMock = vi.fn()

    const res = await lookupCompanyByTaxId("SI 41827295", {
      sql: mockSql,
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    expect(res).toEqual({
      id: "comp-1",
      taxId: "41827295",
      registrationNo: "3955109000",
      name: "ECO-VIVO d.o.o.",
      address: "Krakovska ulica 35",
      postalCode: "1000",
      city: "Ljubljana",
      legalForm: "d.o.o.",
      isVatPayer: false,
      source: "ops_company",
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("falls back to Tier 3 EU VIES for exact 8-digit tax ID (including s.p. VAT payers)", async () => {
    const mockSql = {
      query: vi.fn(async () => ({ rows: [] })),
    }
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        isValid: true,
        name: "GEODETSKI BIRO JANEZ NOVAK S.P.",
        address: "CESTA NA BRDO 10\n1000 LJUBLJANA",
      }),
    }))

    const res = await lookupCompanyByTaxId("12345678", {
      sql: mockSql,
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    expect(res).toEqual({
      taxId: "12345678",
      registrationNo: null,
      name: "GEODETSKI BIRO JANEZ NOVAK S.P.",
      address: "CESTA NA BRDO 10",
      postalCode: "1000",
      city: "LJUBLJANA",
      legalForm: null,
      isVatPayer: true,
      source: "eu_vies",
    })
  })

  it("excludes s.p. entries from name autocomplete searchCompanies", async () => {
    const mockSql = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("FROM ops.furs_registry")) {
          return {
            rows: [
              {
                tax_id: "11111111",
                registration_no: "1111111000",
                name: "Janez Novak s.p.",
                address: "Ulica 1",
                postal_code: "1000",
                city: "Ljubljana",
                legal_form: "s.p.",
                is_vat_payer: false,
              },
              {
                tax_id: "41827295",
                registration_no: "3955109000",
                name: "ECO-VIVO d.o.o.",
                address: "Krakovska ulica 35",
                postal_code: "1000",
                city: "Ljubljana",
                legal_form: "d.o.o.",
                is_vat_payer: false,
              },
            ],
          }
        }

        return { rows: [] }
      }),
    }

    const results = await searchCompanies("eco", { sql: mockSql })
    expect(results).toHaveLength(1)
    expect(results[0]?.name).toBe("ECO-VIVO d.o.o.")
    expect(results[0]?.source).toBe("furs_registry")
  })
})
