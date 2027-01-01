import { ENTITLEMENT_MATRIX, hashApiKey } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export type ApiKeyTier = "pro" | "pro_plus" | "studio" | "institutional"

export const TIER_BURST_LIMITS: Record<ApiKeyTier, number> = {
  pro: 15,
  pro_plus: 30,
  studio: 60,
  institutional: 60,
}

export const TIER_CONCURRENCY_LIMITS: Record<ApiKeyTier, number> = {
  pro: 2,
  pro_plus: 4,
  studio: 8,
  institutional: 8,
}

export const TIER_MONTHLY_QUOTAS: Record<ApiKeyTier, number> = {
  pro: ENTITLEMENT_MATRIX.pro.apiReqPerMonth,
  pro_plus: ENTITLEMENT_MATRIX.pro_plus.apiReqPerMonth,
  studio: ENTITLEMENT_MATRIX.studio.apiReqPerMonth,
  institutional: 50_000,
}

const BURST_WINDOW_MS = 60_000
const MAX_BURST_BUCKETS = 5000
const apiKeyBurstBuckets = new Map<string, number[]>()
const apiKeyInFlight = new Map<string, number>()

const LJUBLJANA_YM_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Ljubljana",
  year: "numeric",
  month: "2-digit",
})

export function getCurrentLjubljanaPeriodYm(now: Date = new Date()): string {
  const parts = LJUBLJANA_YM_FORMATTER.formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"

  return `${year}-${month}`
}

function secondsUntilNextLjubljanaMonth(now: Date = new Date()): number {
  const parts = LJUBLJANA_YM_FORMATTER.formatToParts(now)
  const year = Number(parts.find((p) => p.type === "year")?.value ?? "1970")
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1")
  const nextMonthUtc = Date.UTC(year, month, 1, 0, 0, 0)

  return Math.max(60, Math.ceil((nextMonthUtc - now.getTime()) / 1000))
}

export function resetApiKeyBurstLimiter(): void {
  apiKeyBurstBuckets.clear()
  apiKeyInFlight.clear()
}

export function resolveApiKeyTierFromSku(
  sku: string | null | undefined
): ApiKeyTier | null {
  const s = (sku ?? "").toLowerCase().trim()
  if (!s) return null
  if (s.includes("institutional")) return "institutional"
  if (s.includes("studio")) return "studio"
  if (s.includes("pro_plus")) return "pro_plus"
  if (s.includes("b2b_pro")) return "pro"

  return null
}

function getAppPgClient(): DrizzleSessionClient | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }

  return db.$client ?? db.session?.client ?? null
}

export function checkApiKeyBurstLimit(
  bucketKey: string,
  tier: ApiKeyTier
): {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSec: number
} {
  const limit = TIER_BURST_LIMITS[tier]
  const now = Date.now()
  const cutoff = now - BURST_WINDOW_MS
  const recent = (apiKeyBurstBuckets.get(bucketKey) ?? []).filter(
    (ts) => ts > cutoff
  )

  if (recent.length >= limit) {
    apiKeyBurstBuckets.set(bucketKey, recent)
    const oldest = recent[0] ?? now
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + BURST_WINDOW_MS - now) / 1000)
    )

    return { allowed: false, limit, remaining: 0, retryAfterSec }
  }

  recent.push(now)
  if (
    !apiKeyBurstBuckets.has(bucketKey) &&
    apiKeyBurstBuckets.size >= MAX_BURST_BUCKETS
  ) {
    const oldestKey = apiKeyBurstBuckets.keys().next().value
    if (oldestKey !== undefined) apiKeyBurstBuckets.delete(oldestKey)
  }
  apiKeyBurstBuckets.set(bucketKey, recent)

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - recent.length),
    retryAfterSec: 0,
  }
}

export function acquireApiKeyConcurrencyLease(
  keyId: string,
  tier: ApiKeyTier
): { allowed: boolean; limit: number; release: () => void } {
  const limit = TIER_CONCURRENCY_LIMITS[tier]
  const current = apiKeyInFlight.get(keyId) ?? 0
  if (current >= limit) {
    return { allowed: false, limit, release: () => {} }
  }

  apiKeyInFlight.set(keyId, current + 1)
  let released = false

  return {
    allowed: true,
    limit,
    release: () => {
      if (released) return
      released = true
      const next = (apiKeyInFlight.get(keyId) ?? 1) - 1
      if (next <= 0) {
        apiKeyInFlight.delete(keyId)
      } else {
        apiKeyInFlight.set(keyId, next)
      }
    },
  }
}

export interface ApiKeyValidationResult {
  valid: boolean
  reason?: "invalid_key" | "no_entitlement"
  userId?: string
  keyId?: string
  scopeKey?: string
  tier?: ApiKeyTier
  burstLimitPerMin?: number
  monthlyQuota?: number
}

export async function validateOpsApiKey(
  rawKey: string | null | undefined
): Promise<ApiKeyValidationResult> {
  if (!rawKey?.trim()) return { valid: false, reason: "invalid_key" }
  const client = getAppPgClient()
  if (!client) return { valid: false, reason: "invalid_key" }

  const keyHash = hashApiKey(rawKey.trim())
  try {
    const res = await client.query(
      `UPDATE ops.api_key k
       SET request_count = k.request_count + 1
       WHERE k.key_hash = $1 AND k.revoked_at IS NULL
       RETURNING
         k.id::text AS id,
         k.user_id,
         (
           SELECT s.sku FROM ops.subscription s
           WHERE s.status IN ('active', 'trialing')
             AND COALESCE(s.is_test_mode, false) = false
             AND (
               s.user_id = k.user_id
               OR s.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id
                   AND cm.status = 'active'
               )
             )
           ORDER BY s.created_at DESC
           LIMIT 1
         ) AS active_sku,
         (
           SELECT o.company_id::text FROM ops.order_ext o
           JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE pv.sku = 'b2b_pro_prepaid_6m'
             AND o.payment_state = 'paid'
             AND COALESCE(o.is_test_mode, false) = false
             AND COALESCE(o.paid_at, o.created_at) >= now() - interval '183 days'
             AND (
               o.user_id = k.user_id
               OR o.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id
                   AND cm.status = 'active'
               )
             )
           ORDER BY COALESCE(o.paid_at, o.created_at) DESC
           LIMIT 1
         ) AS prepaid_company_id,
         EXISTS (
           SELECT 1 FROM ops.order_ext o
           JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE pv.sku = 'b2b_pro_prepaid_6m'
             AND o.payment_state = 'paid'
             AND COALESCE(o.is_test_mode, false) = false
             AND COALESCE(o.paid_at, o.created_at) >= now() - interval '183 days'
             AND (
               o.user_id = k.user_id
               OR o.company_id IN (
                 SELECT cm.company_id FROM ops.company_member cm
                 WHERE cm.user_id = k.user_id
                   AND cm.status = 'active'
               )
             )
         ) AS has_prepaid_6m,
         (
           SELECT il.company_id::text FROM ops.org_institutional_license il
           WHERE il.status = 'active'
             AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
             AND il.company_id IN (
               SELECT cm.company_id FROM ops.company_member cm
               WHERE cm.user_id = k.user_id
                 AND cm.status = 'active'
             )
           ORDER BY il.annual_period_end DESC
           LIMIT 1
         ) AS institutional_company_id,
         (
           SELECT il.monthly_api_req_cap FROM ops.org_institutional_license il
           WHERE il.status = 'active'
             AND CURRENT_DATE BETWEEN il.annual_period_start AND il.annual_period_end
             AND il.company_id IN (
               SELECT cm.company_id FROM ops.company_member cm
               WHERE cm.user_id = k.user_id
                 AND cm.status = 'active'
             )
           ORDER BY il.annual_period_end DESC
           LIMIT 1
         ) AS institutional_api_cap`,
      [keyHash]
    )
    const row = res.rows[0] as
      | undefined
      | {
          id: string
          user_id: string
          active_sku?: string | null
          has_prepaid_6m?: boolean
          prepaid_company_id?: string | null
          institutional_company_id?: string | null
          institutional_api_cap?: number | null
        }
    if (!row) return { valid: false, reason: "invalid_key" }

    let tier: ApiKeyTier | null = resolveApiKeyTierFromSku(row.active_sku)
    let monthlyQuota = tier ? TIER_MONTHLY_QUOTAS[tier] : 0
    let scopeKey = `user:${row.user_id}`

    if (row.institutional_company_id) {
      tier = "institutional"
      monthlyQuota =
        Number(row.institutional_api_cap) > 0
          ? Number(row.institutional_api_cap)
          : TIER_MONTHLY_QUOTAS.institutional
      scopeKey = `company:${row.institutional_company_id}`
    } else if (!tier && row.has_prepaid_6m) {
      tier = "pro"
      monthlyQuota = TIER_MONTHLY_QUOTAS.pro
      if (row.prepaid_company_id) {
        scopeKey = `company:${row.prepaid_company_id}`
      }
    }

    if (!tier || monthlyQuota <= 0) {
      return {
        valid: false,
        reason: "no_entitlement",
        keyId: row.id,
        userId: row.user_id,
      }
    }

    return {
      valid: true,
      keyId: row.id,
      userId: row.user_id,
      scopeKey,
      tier,
      burstLimitPerMin: TIER_BURST_LIMITS[tier],
      monthlyQuota,
    }
  } catch (err) {
    console.error("[api-key-auth] validateOpsApiKey SQL error", err)

    return { valid: false, reason: "invalid_key" }
  }
}

export async function consumeMonthlyApiQuota(
  scopeKey: string,
  monthlyLimit: number,
  now: Date = new Date()
): Promise<{
  allowed: boolean
  periodYm: string
  used: number
  limit: number
  remaining: number
  retryAfterSec: number
}> {
  const periodYm = getCurrentLjubljanaPeriodYm(now)
  const retryAfterSec = secondsUntilNextLjubljanaMonth(now)
  const client = getAppPgClient()
  if (!client) {
    return {
      allowed: false,
      periodYm,
      used: monthlyLimit,
      limit: monthlyLimit,
      remaining: 0,
      retryAfterSec,
    }
  }

  const res = await client.query(
    `INSERT INTO ops.api_key_usage_monthly (scope_key, period_ym, requests_used, updated_at)
     VALUES ($1, $2, 1, now())
     ON CONFLICT (scope_key, period_ym) DO UPDATE
       SET requests_used = ops.api_key_usage_monthly.requests_used + 1,
           updated_at = now()
       WHERE ops.api_key_usage_monthly.requests_used < $3
     RETURNING requests_used`,
    [scopeKey, periodYm, monthlyLimit]
  )
  const row = res.rows[0] as undefined | { requests_used: number }
  if (!row) {
    return {
      allowed: false,
      periodYm,
      used: monthlyLimit,
      limit: monthlyLimit,
      remaining: 0,
      retryAfterSec,
    }
  }

  const used = Number(row.requests_used)

  return {
    allowed: true,
    periodYm,
    used,
    limit: monthlyLimit,
    remaining: Math.max(0, monthlyLimit - used),
    retryAfterSec: 0,
  }
}

export async function enforceOpsApiKeyBurstLimit(
  req: NextRequest
): Promise<NextResponse | null> {
  const result = await checkOpsApiKeyRequest(req)
  if ("response" in result) return result.response
  result.release()

  return null
}

type ApiKeyGuardCheck =
  | { response: NextResponse }
  | {
      release: () => void
      headers: Record<string, string>
    }

async function checkOpsApiKeyRequest(
  req: NextRequest
): Promise<ApiKeyGuardCheck> {
  const rawKey = req.headers.get("x-api-key")?.trim()
  // Anonymous browser traffic MUST pass through untouched.
  if (!rawKey) {
    return { release: () => {}, headers: {} }
  }

  const keyInfo = await validateOpsApiKey(rawKey)
  if (!keyInfo.valid) {
    if (keyInfo.reason === "no_entitlement") {
      return {
        response: NextResponse.json(
          {
            error:
              "API dostop zahteva aktivno naročnino (Pro, Pro+, Studio), predplačniški paket ali institucionalno licenco.",
          },
          { status: 403 }
        ),
      }
    }

    return {
      response: NextResponse.json(
        { error: "Neveljaven ali preklican API ključ." },
        { status: 401 }
      ),
    }
  }

  const keyId = keyInfo.keyId!
  const tier = keyInfo.tier!
  const scopeKey = keyInfo.scopeKey ?? `user:${keyInfo.userId ?? keyId}`
  const monthlyQuota = keyInfo.monthlyQuota ?? TIER_MONTHLY_QUOTAS[tier]

  const burst = checkApiKeyBurstLimit(`opskey:${keyId}`, tier)
  if (!burst.allowed) {
    return {
      response: NextResponse.json(
        {
          error: `Presežena minutna omejitev API ključa (${String(burst.limit)} zahtevkov/min).`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(burst.retryAfterSec),
            "X-RateLimit-Limit": String(burst.limit),
            "X-RateLimit-Remaining": "0",
          },
        }
      ),
    }
  }

  const lease = acquireApiKeyConcurrencyLease(keyId, tier)
  if (!lease.allowed) {
    return {
      response: NextResponse.json(
        {
          error: `Presežena omejitev sočasnih zahtevkov API ključa (${String(lease.limit)}).`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": "1",
            "X-RateLimit-Limit": String(burst.limit),
            "X-RateLimit-Remaining": String(burst.remaining),
          },
        }
      ),
    }
  }

  let monthly: Awaited<ReturnType<typeof consumeMonthlyApiQuota>>
  try {
    monthly = await consumeMonthlyApiQuota(scopeKey, monthlyQuota)
  } catch {
    lease.release()

    return {
      response: NextResponse.json(
        { error: "Napaka pri preverjanju mesečne kvote API ključa." },
        { status: 503 }
      ),
    }
  }

  if (!monthly.allowed) {
    lease.release()

    return {
      response: NextResponse.json(
        {
          error: `Presežena mesečna kvota API ključa (${String(monthly.limit)} zahtevkov za obdobje ${monthly.periodYm}).`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(monthly.retryAfterSec),
            "X-RateLimit-Limit": String(monthly.limit),
            "X-RateLimit-Remaining": "0",
          },
        }
      ),
    }
  }

  return {
    release: lease.release,
    headers: {
      "X-RateLimit-Limit": String(burst.limit),
      "X-RateLimit-Remaining": String(burst.remaining),
      "X-RateLimit-Monthly-Limit": String(monthly.limit),
      "X-RateLimit-Monthly-Remaining": String(monthly.remaining),
    },
  }
}

export async function withOpsApiKeyGuard(
  req: NextRequest,
  handler: () => Promise<NextResponse>
): Promise<NextResponse> {
  const check = await checkOpsApiKeyRequest(req)
  if ("response" in check) {
    return check.response
  }

  try {
    const res = await handler()
    for (const [k, v] of Object.entries(check.headers)) {
      if (!res.headers.has(k)) {
        res.headers.set(k, v)
      }
    }

    return res
  } finally {
    check.release()
  }
}
