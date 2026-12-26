import type { OpsSqlExecutor } from "../commands/command-bus.js"
import {
  DXF_OVERAGE_UNIT_EUR,
  type EntitlementTier,
} from "../pricing/catalog.js"
import {
  getFeatureLimit,
  isFeatureEnabled,
  resolveTierFromSku,
} from "../pricing/feature-entitlements.js"

export type B2bQuotaSku =
  | "b2b_pro_monthly"
  | "b2b_pro_plus_monthly"
  | "b2b_studio_monthly"
  | "b2b_pro_annual"
  | "b2b_pro_plus_annual"
  | "b2b_studio_annual"
  | "b2b_pro_prepaid_6m"

export interface B2bQuotaLimits {
  monthlyReports: number
  monthlyDxfIncluded: number
  dxfOverageUnitEur: number
  deepOpnIncluded: boolean
  dailyDxfHardBlock: number
  monthlyApiRequests: number
  seats: number
  rolloverAllowed: false
}

/**
 * Maps every B2B SKU to its entitlement tier. Single source of truth for all
 * quota numbers is `ENTITLEMENT_MATRIX` (7 / 25 / 70 vpogledov, 1 / 3 / 5 seats,
 * `deep_opn` only on Pro+ / Studio) — the annual and 6-month prepaid variants
 * inherit the monthly tier contract (D10 / B2 reconciliation).
 */
const TIER_BY_SKU: Record<B2bQuotaSku, "pro" | "pro_plus" | "studio"> = {
  b2b_pro_monthly: "pro",
  b2b_pro_plus_monthly: "pro_plus",
  b2b_studio_monthly: "studio",
  b2b_pro_annual: "pro",
  b2b_pro_plus_annual: "pro_plus",
  b2b_studio_annual: "studio",
  b2b_pro_prepaid_6m: "pro",
}

export function quotaLimitsForTier(
  tier: "pro" | "pro_plus" | "studio"
): B2bQuotaLimits {
  const monthlyDxfIncluded = getFeatureLimit("dxf_gpkg_export", tier)

  return {
    monthlyReports: getFeatureLimit("pdf_v4_audited", tier),
    monthlyDxfIncluded,
    dxfOverageUnitEur: DXF_OVERAGE_UNIT_EUR,
    deepOpnIncluded: isFeatureEnabled("deep_opn_articles", tier),
    dailyDxfHardBlock: monthlyDxfIncluded,
    monthlyApiRequests: getFeatureLimit("api_req_per_month", tier),
    seats: getFeatureLimit("seats", tier),
    rolloverAllowed: false,
  }
}

export const B2B_QUOTA_TIERS: Record<B2bQuotaSku, B2bQuotaLimits> =
  Object.fromEntries(
    (Object.keys(TIER_BY_SKU) as B2bQuotaSku[]).map((sku) => [
      sku,
      quotaLimitsForTier(TIER_BY_SKU[sku]),
    ])
  ) as Record<B2bQuotaSku, B2bQuotaLimits>

export function entitlementTierForSku(sku: string): EntitlementTier {
  const tier = resolveTierFromSku(sku)
  if (["studio", "pro_plus", "pro"].includes(tier)) {
    return tier as EntitlementTier
  }

  return "pro"
}

export type ApiKeyScope =
  | "parcels:read"
  | "reports:generate"
  | "dxf:export"
  | "watchlist:read"

export interface ScopedApiKeyRecord {
  keyId: string
  companyId: string
  keySha256Hex: string
  scopes: readonly ApiKeyScope[]
  sku: B2bQuotaSku
}

export interface QuotaConsumptionResult {
  allowed: boolean
  used: number
  limit: number
  periodKey: string
  reason?: string
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

export function hashApiKey(rawKey: string): string {
  const encoder = new TextEncoder()
  const bytes = encoder.encode(rawKey)
  const bitLen = bytes.length * 8
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 2 ** 32), false)

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = [
      h[0]!,
      h[1]!,
      h[2]!,
      h[3]!,
      h[4]!,
      h[5]!,
      h[6]!,
      h[7]!,
    ]
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0]! + a) >>> 0
    h[1] = (h[1]! + b) >>> 0
    h[2] = (h[2]! + c) >>> 0
    h[3] = (h[3]! + d) >>> 0
    h[4] = (h[4]! + e) >>> 0
    h[5] = (h[5]! + f) >>> 0
    h[6] = (h[6]! + g) >>> 0
    h[7] = (h[7]! + hh) >>> 0
  }

  return Array.from(h, (v) => v.toString(16).padStart(8, "0")).join("")
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a.codePointAt(i) ?? 0) ^ (b.codePointAt(i) ?? 0)
  }

  return diff === 0
}

export function validateScopedApiKey(
  rawKey: string | null | undefined,
  requiredScope: ApiKeyScope,
  records: readonly ScopedApiKeyRecord[]
): ScopedApiKeyRecord | null {
  if (!rawKey) return null
  const candidateHex = hashApiKey(rawKey.trim())

  for (const record of records) {
    if (
      constantTimeHexEqual(candidateHex, record.keySha256Hex) &&
      record.scopes.includes(requiredScope)
    ) {
      return record
    }
  }

  return null
}

/**
 * Atomically consumes 1 monthly report unit in PostgreSQL with zero monthly rollover
 * (`periodKey` = `YYYY-MM`). Rejects once `used >= limit` (`5 / 15 / 40`).
 */
export async function consumeMonthlyReportQuota(
  sql: OpsSqlExecutor,
  input: { companyId: string; sku: B2bQuotaSku; periodKey?: string }
): Promise<QuotaConsumptionResult> {
  const limits = B2B_QUOTA_TIERS[input.sku]
  const now = new Date()
  const periodKey = input.periodKey ?? now.toISOString().slice(0, 7)

  const res = await sql.query<{ reports_used: number }>(
    `INSERT INTO ops.b2b_usage_monthly (company_id, period_ym, reports_used)
     VALUES ($1, $2, 1)
     ON CONFLICT (company_id, period_ym) DO UPDATE
       SET reports_used = ops.b2b_usage_monthly.reports_used + 1,
           updated_at = now()
     WHERE ops.b2b_usage_monthly.reports_used < $3
     RETURNING reports_used`,
    [input.companyId, periodKey, limits.monthlyReports]
  )

  if (res.rows.length === 0) {
    return {
      allowed: false,
      used: limits.monthlyReports,
      limit: limits.monthlyReports,
      periodKey,
      reason: `Mesečna kvota poročil (${String(limits.monthlyReports)}) je izčrpana; prenos v naslednji mesec ni mogoč.`,
    }
  }

  return {
    allowed: true,
    used: Number(res.rows[0]?.reports_used ?? 1),
    limit: limits.monthlyReports,
    periodKey,
  }
}

/**
 * Meters 1 DXF overage unit at `0,60 €/DXF` beyond the monthly included DXF quota (`60 / 200 / 500`).
 */
export async function recordMonthlyDxfOverage(
  sql: OpsSqlExecutor,
  input: { companyId: string; sku: B2bQuotaSku; periodKey?: string }
): Promise<{ overageCount: number; unitEur: number; periodKey: string }> {
  const limits = B2B_QUOTA_TIERS[input.sku]
  const now = new Date()
  const periodKey = input.periodKey ?? now.toISOString().slice(0, 7)

  const res = await sql.query<{
    dxf_overage_count: number
    dxf_overage_unit_eur: string | number
  }>(
    `INSERT INTO ops.b2b_usage_monthly (company_id, period_ym, dxf_overage_count, dxf_overage_unit_eur)
     VALUES ($1, $2, 1, $3)
     ON CONFLICT (company_id, period_ym) DO UPDATE
       SET dxf_overage_count = ops.b2b_usage_monthly.dxf_overage_count + 1,
           updated_at = now()
     RETURNING dxf_overage_count, dxf_overage_unit_eur`,
    [input.companyId, periodKey, limits.dxfOverageUnitEur]
  )

  return {
    overageCount: Number(res.rows[0]?.dxf_overage_count ?? 1),
    unitEur: Number(
      res.rows[0]?.dxf_overage_unit_eur ?? limits.dxfOverageUnitEur
    ),
    periodKey,
  }
}

/**
 * Atomically enforces the daily DXF fair-use cap (`60 / 200 / 500` per day).
 */
export async function consumeDailyDxfQuota(
  sql: OpsSqlExecutor,
  input: { companyId: string; sku: B2bQuotaSku; dayKey?: string }
): Promise<QuotaConsumptionResult> {
  const limits = B2B_QUOTA_TIERS[input.sku]
  const now = new Date()
  const dayKey = input.dayKey ?? now.toISOString().slice(0, 10)

  const res = await sql.query<{ dxf_used: number }>(
    `INSERT INTO ops.b2b_dxf_usage_daily (company_id, day_ymd, dxf_used)
     VALUES ($1, $2, 1)
     ON CONFLICT (company_id, day_ymd) DO UPDATE
       SET dxf_used = ops.b2b_dxf_usage_daily.dxf_used + 1,
           updated_at = now()
     WHERE ops.b2b_dxf_usage_daily.dxf_used < $3
     RETURNING dxf_used`,
    [input.companyId, dayKey, limits.dailyDxfHardBlock]
  )

  if (res.rows.length === 0) {
    return {
      allowed: false,
      used: limits.dailyDxfHardBlock,
      limit: limits.dailyDxfHardBlock,
      periodKey: dayKey,
      reason: `Dosežena je dnevna omejitev poštene uporabe DXF (${String(limits.dailyDxfHardBlock)}/dan).`,
    }
  }

  return {
    allowed: true,
    used: Number(res.rows[0]?.dxf_used ?? 1),
    limit: limits.dailyDxfHardBlock,
    periodKey: dayKey,
  }
}
