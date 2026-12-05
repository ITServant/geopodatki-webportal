import { z } from "zod"

export interface CrmSqlClient {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: T[]; rowCount: number | null }>
}

const VAT_PATTERNS: Record<string, RegExp> = {
  SI: /^SI\d{8}$/,
  AT: /^ATU\d{8}$/,
  DE: /^DE\d{9}$/,
  HR: /^HR\d{11}$/,
  IT: /^IT\d{11}$/,
}

export const CreateAccountSchema = z.object({
  tenantId: z.string().uuid(),
  brandId: z.string().min(1),
  accountKind: z.enum(["b2b", "b2c"]),
  status: z.enum(["lead", "client", "archived"]).default("lead"),
  name: z.string().min(1),
  vatId: z.string().nullable().optional(),
  vatCountry: z.string().length(2).default("SI"),
  viesValid: z.boolean().nullable().optional(),
  billingEmail: z.string().email().nullable().optional(),
})

export type CreateAccountInput = z.infer<typeof CreateAccountSchema>

/**
 * Validate EU/SI VAT ID format per country code.
 */
export function validateVatFormat(
  vatCountry: string,
  vatId: string | null | undefined
): boolean {
  if (!vatId) return false
  const normalized = vatId.replaceAll(/\s+/g, "").toUpperCase()
  const pattern = VAT_PATTERNS[vatCountry.toUpperCase()]
  if (pattern) {
    return pattern.test(normalized)
  }

  return /^[A-Z]{2}[A-Z0-9]{6,14}$/.test(normalized)
}

export async function createCrmAccount(
  client: CrmSqlClient,
  input: CreateAccountInput
): Promise<{ id: string }> {
  const parsed = CreateAccountSchema.parse(input)
  if (
    parsed.accountKind === "b2b" &&
    parsed.vatId &&
    !validateVatFormat(parsed.vatCountry, parsed.vatId)
  ) {
    throw new Error(
      `Invalid VAT format '${parsed.vatId}' for country '${parsed.vatCountry}'`
    )
  }

  const res = await client.query<{ id: string }>(
    `INSERT INTO crm.accounts
       (tenant_id, brand_id, account_kind, status, name, vat_id, vat_country, vies_valid, vies_verified_at, billing_email)
     VALUES
       ($1::uuid, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 IS NOT NULL THEN now() ELSE NULL END, $9)
     RETURNING id`,
    [
      parsed.tenantId,
      parsed.brandId,
      parsed.accountKind,
      parsed.status,
      parsed.name,
      parsed.vatId ?? null,
      parsed.vatCountry.toUpperCase(),
      parsed.viesValid ?? null,
      parsed.billingEmail ?? null,
    ]
  )

  return { id: res.rows[0]!.id }
}

export async function convertLeadToClient(
  client: CrmSqlClient,
  tenantId: string,
  accountId: string
): Promise<void> {
  await client.query(
    `UPDATE crm.accounts
     SET status = 'client', updated_at = now()
     WHERE id = $1::uuid AND tenant_id = $2::uuid AND status = 'lead'`,
    [accountId, tenantId]
  )
}

export interface ResolvedRate {
  unitRateMinor: bigint
  rateCardVersion: number
  currency: string
  scopeKind: "project" | "client" | "person" | "default"
}

/**
 * Resolve rate using normative §8.3 priority:
 * project override -> client rate card -> person override -> default rate card.
 */
export async function resolveEffectiveRate(
  client: CrmSqlClient,
  input: {
    tenantId: string
    brandId: string
    projectId: string
    clientId?: string | null
    personId?: string | null
    costCenter: string
    itemKey: string
    uom: string
  }
): Promise<ResolvedRate | null> {
  const res = await client.query<{
    unit_rate_minor: string
    version: number
    currency: string
    scope_kind: "project" | "client" | "person" | "default"
  }>(
    `SELECT rci.unit_rate_minor::text, rc.version, rc.currency, rc.scope_kind
     FROM commerce.rate_cards rc
     JOIN commerce.rate_card_items rci ON rci.rate_card_id = rc.id
     WHERE rc.tenant_id = $1::uuid
       AND rc.brand_id = $2
       AND rc.is_active = true
       AND rci.cost_center = $3
       AND rci.item_key = $4
       AND rci.uom = $5
       AND (
         (rc.scope_kind = 'project' AND rc.scope_id = $6::uuid)
         OR (rc.scope_kind = 'client' AND rc.scope_id = $7::uuid)
         OR (rc.scope_kind = 'person' AND rc.scope_id = $8::uuid)
         OR (rc.scope_kind = 'default' AND rc.scope_id IS NULL)
       )
     ORDER BY
       CASE rc.scope_kind
         WHEN 'project' THEN 1
         WHEN 'client' THEN 2
         WHEN 'person' THEN 3
         WHEN 'default' THEN 4
       END ASC,
       rc.version DESC
     LIMIT 1`,
    [
      input.tenantId,
      input.brandId,
      input.costCenter,
      input.itemKey,
      input.uom,
      input.projectId,
      input.clientId ?? null,
      input.personId ?? null,
    ]
  )

  const row = res.rows[0]
  if (!row) return null

  return {
    unitRateMinor: BigInt(row.unit_rate_minor),
    rateCardVersion: row.version,
    currency: row.currency,
    scopeKind: row.scope_kind,
  }
}
