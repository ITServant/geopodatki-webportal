import { getAppDb } from "@repo/db"

import { BoundedRateLimiter } from "@/lib/rate-limit"

export const companyLookupRateLimiter = new BoundedRateLimiter(30, 60_000)

export interface CompanyLookupResult {
  id?: string
  taxId: string
  registrationNo: string | null
  name: string
  address: string | null
  postalCode: string | null
  city: string | null
  legalForm: string | null
  isVatPayer: boolean
  source: "ops_company" | "furs_registry" | "eu_vies"
}

export interface CompanySqlClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export interface CompanyLookupDeps {
  sql?: CompanySqlClient | null
  fetchFn?: typeof fetch
}

export function normalizeSlovenianTaxId(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replaceAll(/\s+/g, "")
  const withoutPrefix = cleaned.startsWith("SI") ? cleaned.slice(2) : cleaned

  return /^\d{8}$/.test(withoutPrefix) ? withoutPrefix : null
}

export function normalizeSlovenianRegNo(raw: string): string | null {
  const cleaned = raw.trim().replaceAll(/\s+/g, "")

  return /^\d{10}$/.test(cleaned) ? cleaned : null
}

export function normalizeCompanyName(raw: string): string {
  return raw
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9\s]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
}

export function isSoleProprietor(
  legalForm: string | null | undefined,
  name: string | null | undefined
): boolean {
  const lf = (legalForm ?? "").trim().toLowerCase()
  if (/\bs\.?\s*p\.?\b/i.test(lf) || lf.includes("samostojni podjetnik")) {
    return true
  }
  const n = (name ?? "").trim().toLowerCase()

  return (
    /(?:^|[\s,])s\.?\s*p\.?$/i.test(n) || /\bsamostojni\s+podjetnik\b/i.test(n)
  )
}

function getDefaultSqlClient(): CompanySqlClient | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  try {
    const db = getAppDb(conn) as unknown as {
      $client?: CompanySqlClient
      session?: { client?: CompanySqlClient }
    }

    return db.$client ?? db.session?.client ?? null
  } catch {
    return null
  }
}

interface Tier1Row {
  id: string
  tax_number: string | null
  registration_number: string | null
  legal_name: string
  address: string | null
  postal_code: string | null
  city: string | null
  legal_form: string | null
  is_vat_payer: boolean | null
}

interface Tier2Row {
  tax_id: string
  registration_no: string | null
  name: string
  address: string | null
  postal_code: string | null
  city: string | null
  legal_form: string | null
  is_vat_payer: boolean
}

function mapTier1Row(row: Tier1Row): CompanyLookupResult | null {
  if (!row.tax_number) return null

  return {
    id: row.id,
    taxId: row.tax_number,
    registrationNo: row.registration_number,
    name: row.legal_name,
    address: row.address,
    postalCode: row.postal_code,
    city: row.city,
    legalForm: row.legal_form,
    isVatPayer: Boolean(row.is_vat_payer),
    source: "ops_company",
  }
}

function mapTier2Row(row: Tier2Row): CompanyLookupResult {
  return {
    taxId: row.tax_id,
    registrationNo: row.registration_no,
    name: row.name,
    address: row.address,
    postalCode: row.postal_code,
    city: row.city,
    legalForm: row.legal_form,
    isVatPayer: Boolean(row.is_vat_payer),
    source: "furs_registry",
  }
}

interface ViesRestResponse {
  isValid?: boolean
  name?: string
  address?: string
  vatNumber?: string
}

function parseViesAddress(rawAddress: string | undefined): {
  address: string | null
  postalCode: string | null
  city: string | null
} {
  if (!rawAddress || rawAddress.trim() === "---") {
    return { address: null, postalCode: null, city: null }
  }
  const lines = rawAddress
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const street = lines[0] ?? null
  const cityLine = lines[1] ?? ""
  const m = /^(\d{4})\s+(.+)$/.exec(cityLine)

  return {
    address: street,
    postalCode: m ? m[1]! : null,
    city: m ? m[2]!.trim() : cityLine || null,
  }
}

async function fetchEuViesByTaxId(
  taxId: string,
  fetchFn: typeof fetch
): Promise<CompanyLookupResult | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, 3500)
  try {
    const res = await fetchFn(
      `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/SI/vat/${encodeURIComponent(taxId)}`,
      {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
      }
    )
    if (!res.ok) return null
    const data = (await res.json()) as ViesRestResponse
    if (!data.isValid || !data.name || data.name.trim() === "---") {
      return null
    }
    const parsedAddr = parseViesAddress(data.address)

    return {
      taxId,
      registrationNo: null,
      name: data.name.trim(),
      address: parsedAddr.address,
      postalCode: parsedAddr.postalCode,
      city: parsedAddr.city,
      legalForm: null,
      isVatPayer: true,
      source: "eu_vies",
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 3-tier exact lookup by 8-digit Slovenian tax ID:
 * Tier 1: `ops.company` (< 5 ms)
 * Tier 2: `ops.furs_registry` (< 15 ms, legal entities only)
 * Tier 3: EU VIES REST fallback (~150 ms, supports s.p. VAT payers by exact tax ID)
 */
export async function lookupCompanyByTaxId(
  rawTaxId: string,
  deps: CompanyLookupDeps = {}
): Promise<CompanyLookupResult | null> {
  const taxId = normalizeSlovenianTaxId(rawTaxId)
  if (!taxId) return null

  const sql = deps.sql !== undefined ? deps.sql : getDefaultSqlClient()
  if (sql) {
    try {
      const t1 = await sql.query(
        `SELECT id, tax_number, registration_number, legal_name, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.company
         WHERE tax_number = $1 AND status <> 'rejected'
         ORDER BY (status = 'verified') DESC, created_at DESC
         LIMIT 1`,
        [taxId]
      )
      const r1 = t1.rows[0] as Tier1Row | undefined
      if (r1) {
        const mapped = mapTier1Row(r1)
        if (mapped) return mapped
      }
    } catch {
      // Fall through to Tier 2
    }

    try {
      const t2 = await sql.query(
        `SELECT tax_id, registration_no, name, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.furs_registry
         WHERE tax_id = $1
         LIMIT 1`,
        [taxId]
      )
      const r2 = t2.rows[0] as Tier2Row | undefined
      if (r2 && !isSoleProprietor(r2.legal_form, r2.name)) {
        return mapTier2Row(r2)
      }
    } catch {
      // Fall through to Tier 3
    }
  }

  const fetchFn = deps.fetchFn ?? fetch

  return fetchEuViesByTaxId(taxId, fetchFn)
}

/**
 * 3-tier autocomplete search:
 * - Exact 8-digit tax ID -> `lookupCompanyByTaxId`
 * - Exact 10-digit registration no -> Tier 1 / Tier 2 legal entities
 * - Partial name -> Tier 1 `ops.company` + Tier 2 `ops.furs_registry` (`pg_trgm`),
 *   strictly excluding sole proprietors (`s.p.`) per ADR-0013 GDPR guardrail.
 */
export async function searchCompanies(
  rawQuery: string,
  deps: CompanyLookupDeps = {}
): Promise<CompanyLookupResult[]> {
  const trimmed = rawQuery.trim()
  if (trimmed.length < 2) return []

  const exactTaxId = normalizeSlovenianTaxId(trimmed)
  if (exactTaxId) {
    const exact = await lookupCompanyByTaxId(exactTaxId, deps)

    return exact && !isSoleProprietor(exact.legalForm, exact.name)
      ? [exact]
      : []
  }

  const sql = deps.sql !== undefined ? deps.sql : getDefaultSqlClient()
  if (!sql) return []

  const exactRegNo = normalizeSlovenianRegNo(trimmed)
  if (exactRegNo) {
    const out: CompanyLookupResult[] = []
    const seen = new Set<string>()
    try {
      const t1 = await sql.query(
        `SELECT id, tax_number, registration_number, legal_name, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.company
         WHERE registration_number = $1 AND status <> 'rejected'
         LIMIT 5`,
        [exactRegNo]
      )
      for (const row of t1.rows as Tier1Row[]) {
        const mapped = mapTier1Row(row)
        if (
          mapped &&
          !isSoleProprietor(mapped.legalForm, mapped.name) &&
          !seen.has(mapped.taxId)
        ) {
          seen.add(mapped.taxId)
          out.push(mapped)
        }
      }
    } catch {
      // Ignore Tier 1 error
    }
    try {
      const t2 = await sql.query(
        `SELECT tax_id, registration_no, name, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.furs_registry
         WHERE registration_no = $1
         LIMIT 5`,
        [exactRegNo]
      )
      for (const row of t2.rows as Tier2Row[]) {
        if (
          !isSoleProprietor(row.legal_form, row.name) &&
          !seen.has(row.tax_id)
        ) {
          seen.add(row.tax_id)
          out.push(mapTier2Row(row))
        }
      }
    } catch {
      // Ignore Tier 2 error
    }

    return out
  }

  const norm = normalizeCompanyName(trimmed)
  if (norm.length < 2) return []
  const likePattern = `%${norm}%`

  const results: CompanyLookupResult[] = []
  const seenTaxIds = new Set<string>()
  const spRegex = String.raw`\ms\.?\s*p\.?\M`

  try {
    const t1 = await sql.query(
      `SELECT id, tax_number, registration_number, legal_name, address, postal_code, city, legal_form, is_vat_payer
       FROM ops.company
       WHERE status <> 'rejected'
         AND tax_number IS NOT NULL
         AND normalized_name ILIKE $1
         AND COALESCE(legal_form, '') !~* $2
       ORDER BY (status = 'verified') DESC, legal_name ASC
       LIMIT 8`,
      [likePattern, spRegex]
    )
    for (const row of t1.rows as Tier1Row[]) {
      const mapped = mapTier1Row(row)
      if (
        mapped &&
        !isSoleProprietor(mapped.legalForm, mapped.name) &&
        !seenTaxIds.has(mapped.taxId)
      ) {
        seenTaxIds.add(mapped.taxId)
        results.push(mapped)
      }
    }
  } catch {
    // Fall through to Tier 2
  }

  try {
    const t2 = await sql.query(
      `SELECT tax_id, registration_no, name, address, postal_code, city, legal_form, is_vat_payer
       FROM ops.furs_registry
       WHERE name_normalized ILIKE $2
         AND COALESCE(legal_form, '') !~* $3
       ORDER BY similarity(name_normalized, $1) DESC, name ASC
       LIMIT 6`,
      [norm, likePattern, spRegex]
    )
    for (const row of t2.rows as Tier2Row[]) {
      if (
        !isSoleProprietor(row.legal_form, row.name) &&
        !seenTaxIds.has(row.tax_id)
      ) {
        seenTaxIds.add(row.tax_id)
        results.push(mapTier2Row(row))
      }
    }
  } catch {
    // Return any Tier 1 matches
  }

  return results.slice(0, 6)
}
