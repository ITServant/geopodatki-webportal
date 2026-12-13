import { hashApiKey } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export type ApiKeyTier = "pro" | "pro_plus" | "studio"

const TIER_BURST_LIMITS: Record<ApiKeyTier, number> = {
  pro: 60,
  pro_plus: 120,
  studio: 300,
}

const BURST_WINDOW_MS = 60_000
const MAX_BURST_BUCKETS = 5000
const apiKeyBurstBuckets = new Map<string, number[]>()

export function resetApiKeyBurstLimiter(): void {
  apiKeyBurstBuckets.clear()
}

export function resolveApiKeyTierFromSku(
  sku: string | null | undefined
): ApiKeyTier {
  const s = (sku ?? "").toLowerCase()
  if (s.includes("studio")) return "studio"
  if (s.includes("pro_plus")) return "pro_plus"

  return "pro"
}

export function checkApiKeyBurstLimit(
  bucketKey: string,
  tier: ApiKeyTier
): { allowed: boolean; limit: number; retryAfterSec: number } {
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

    return { allowed: false, limit, retryAfterSec }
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

  return { allowed: true, limit, retryAfterSec: 0 }
}

export async function validateOpsApiKey(
  rawKey: string | null | undefined
): Promise<{
  valid: boolean
  userId?: string
  keyId?: string
  tier?: ApiKeyTier
  burstLimitPerMin?: number
}> {
  if (!rawKey?.trim()) return { valid: false }
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return { valid: false }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) return { valid: false }

  const keyHash = hashApiKey(rawKey.trim())
  try {
    const res = await client.query(
      `UPDATE ops.api_key k
       SET request_count = k.request_count + 1
       WHERE k.key_hash = $1 AND k.revoked_at IS NULL
       RETURNING k.id::text AS id, k.user_id,
         (SELECT s.sku FROM ops.subscription s
          WHERE s.user_id = k.user_id AND s.status IN ('active', 'trialing')
          ORDER BY s.created_at DESC LIMIT 1) AS active_sku`,
      [keyHash]
    )
    const row = res.rows[0] as
      | undefined
      | { id: string; user_id: string; active_sku?: string | null }
    if (!row) return { valid: false }

    const tier = resolveApiKeyTierFromSku(row.active_sku)

    return {
      valid: true,
      keyId: row.id,
      userId: row.user_id,
      tier,
      burstLimitPerMin: TIER_BURST_LIMITS[tier],
    }
  } catch {
    return { valid: false }
  }
}

export async function enforceOpsApiKeyBurstLimit(
  req: NextRequest
): Promise<NextResponse | null> {
  const rawKey = req.headers.get("x-api-key")?.trim()
  if (!rawKey) return null

  const keyInfo = await validateOpsApiKey(rawKey)
  if (!keyInfo.valid || !keyInfo.keyId || !keyInfo.tier) {
    return null
  }

  const burst = checkApiKeyBurstLimit(`opskey:${keyInfo.keyId}`, keyInfo.tier)
  if (!burst.allowed) {
    return NextResponse.json(
      {
        error: `Presežena minutna omejitev API ključa (${String(burst.limit)} zahtevkov/min).`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(burst.retryAfterSec),
          "X-RateLimit-Limit": String(burst.limit),
        },
      }
    )
  }

  return null
}
