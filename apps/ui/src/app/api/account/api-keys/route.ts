import { randomBytes, randomUUID } from "node:crypto"

import { hashApiKey } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

export interface AccountApiKeySummary {
  id: string
  label: string
  prefix: string
  createdAt: string
  requestCount: number
  revoked: boolean
}

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const apiKeyLimiter = new BoundedRateLimiter(20, 60_000)

// Non-production fallback used only when DATABASE_URL_APP is unset
const devFallbackKeysByUser = new Map<string, AccountApiKeySummary[]>()

const CreateKeySchema = z.object({
  label: z.string().min(1).max(80),
})

const RevokeKeySchema = z.object({
  id: z.string().min(1).max(80),
})

async function requireSessionUserId(req: NextRequest): Promise<string | null> {
  try {
    const session = await getSessionSSR(req.headers)
    if (session?.user?.id) {
      return session.user.id
    }
  } catch {
    return null
  }

  return null
}

function getDbClient(): DrizzleSessionClient | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }

  return db.$client ?? db.session?.client ?? null
}

function logApiKeyError(op: string, userId: string, err: unknown): void {
  const pgErr = err as { code?: string; message?: string }
  console.error(`[api/account/api-keys] ${op} failed`, {
    code: pgErr?.code ?? null,
    message: pgErr?.message ?? String(err),
    userId,
  })
}

export async function GET(req: NextRequest) {
  const userId = await requireSessionUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const client = getDbClient()
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Baza API ključev ni na voljo." },
        { status: 503 }
      )
    }

    return NextResponse.json({
      keys: devFallbackKeysByUser.get(userId) ?? [],
    })
  }

  try {
    const res = await client.query(
      `SELECT id::text AS id, name AS label, key_prefix AS prefix,
              created_at::text AS created_at, request_count, revoked_at
       FROM ops.api_key
       WHERE user_id = $1
          OR user_id IN (
            SELECT cm2.user_id
            FROM ops.company_member cm1
            JOIN ops.company_member cm2
              ON cm2.company_id = cm1.company_id
            WHERE cm1.user_id = $1
              AND cm1.status = 'active'
              AND cm2.status = 'active'
              AND cm2.user_id IS NOT NULL
          )
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    )
    const keys: AccountApiKeySummary[] = (
      res.rows as {
        id: string
        label: string
        prefix: string
        created_at: string
        request_count: number
        revoked_at: string | null
      }[]
    ).map((r) => ({
      id: r.id,
      label: r.label,
      prefix: r.prefix,
      createdAt: r.created_at,
      requestCount: Number(r.request_count ?? 0),
      revoked: r.revoked_at !== null,
    }))

    return NextResponse.json({ keys })
  } catch (err) {
    logApiKeyError("GET", userId, err)

    return NextResponse.json(
      { error: "Branje API ključev ni uspelo." },
      { status: 503 }
    )
  }
}

export async function POST(req: NextRequest) {
  const userId = await requireSessionUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const clientIp = getTrustedClientIp(req.headers)
  if (!apiKeyLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtevkov. Počakajte minuto." },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = CreateKeySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vnesite veljavno oznako ključa." },
      { status: 400 }
    )
  }

  const rawSecret = `gp_live_${randomBytes(18).toString("hex")}`
  const prefix = rawSecret.slice(0, 14)
  const keyHash = hashApiKey(rawSecret)
  const keyId = randomUUID()
  const nowDate = new Date()
  const created: AccountApiKeySummary = {
    id: keyId,
    label: parsed.data.label.trim(),
    prefix,
    createdAt: nowDate.toISOString(),
    requestCount: 0,
    revoked: false,
  }

  const client = getDbClient()
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Baza API ključev ni na voljo." },
        { status: 503 }
      )
    }
    const existing = devFallbackKeysByUser.get(userId) ?? []
    devFallbackKeysByUser.set(userId, [created, ...existing])

    return NextResponse.json({ key: created, rawKey: rawSecret })
  }

  try {
    // Check personal ops.order_ext entitlement first so active personal B2B
    // subscribers are never blocked, then fall back to ops.company_member.
    const personalSubRes = await client.query(
      `SELECT o.order_id
       FROM ops.order_ext o
       JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE o.payment_state = 'paid'
         AND o.access_revoked_at IS NULL
         AND COALESCE(o.subscription_status, 'active') IN ('active', 'trialing')
         AND pv.sku IN (
           'b2b_pro_monthly', 'b2b_pro_annual', 'b2b_pro_prepaid_6m',
           'b2b_pro_plus_monthly', 'b2b_pro_plus_annual',
           'b2b_studio_monthly', 'b2b_studio_annual'
         )
         AND o.created_at >= now() - interval '366 days'
         AND (o.user_id = $1 OR o.claimed_user_id = $1)
       LIMIT 1`,
      [userId]
    )

    let hasEntitlement = personalSubRes.rows.length > 0
    if (!hasEntitlement) {
      const companySubRes = await client.query(
        `SELECT o.order_id
         FROM ops.order_ext o
         JOIN pricing.price_version pv ON pv.id = o.price_version_id
         JOIN ops.company_member cm
           ON cm.company_id = o.company_id
          AND cm.user_id = $1
          AND cm.status = 'active'
         WHERE o.payment_state = 'paid'
           AND o.access_revoked_at IS NULL
           AND COALESCE(o.subscription_status, 'active') IN ('active', 'trialing')
           AND pv.sku IN (
             'b2b_pro_monthly', 'b2b_pro_annual', 'b2b_pro_prepaid_6m',
             'b2b_pro_plus_monthly', 'b2b_pro_plus_annual',
             'b2b_studio_monthly', 'b2b_studio_annual'
           )
           AND o.created_at >= now() - interval '366 days'
         LIMIT 1`,
        [userId]
      )
      hasEntitlement = companySubRes.rows.length > 0
    }

    if (!hasEntitlement) {
      return NextResponse.json(
        {
          error:
            "Ustvarjanje API ključev je na voljo izključno naročnikom poslovnih paketov (Pro, Pro+ ali Studio).",
        },
        { status: 403 }
      )
    }

    const activeCountRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM ops.api_key
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    )

    const activeCount = Number(
      (activeCountRes.rows[0] as undefined | { cnt?: number })?.cnt ?? 0
    )
    if (activeCount >= 10) {
      return NextResponse.json(
        {
          error:
            "Dosegli ste največje dovoljeno število aktivnih API ključev (10).",
        },
        { status: 400 }
      )
    }

    await client.query(
      `INSERT INTO ops.api_key (id, user_id, name, key_prefix, key_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [keyId, userId, created.label, prefix, keyHash]
    )

    return NextResponse.json({ key: created, rawKey: rawSecret })
  } catch (err) {
    logApiKeyError("POST", userId, err)

    return NextResponse.json(
      { error: "Shranjevanje API ključa ni uspelo." },
      { status: 503 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  const userId = await requireSessionUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = RevokeKeySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Manjka identifikator ključa." },
      { status: 400 }
    )
  }

  const client = getDbClient()
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Baza API ključev ni na voljo." },
        { status: 503 }
      )
    }
    const existing = devFallbackKeysByUser.get(userId) ?? []
    devFallbackKeysByUser.set(
      userId,
      existing.map((k) =>
        k.id === parsed.data.id ? { ...k, revoked: true } : k
      )
    )

    return NextResponse.json({ ok: true })
  }

  try {
    await client.query(
      `UPDATE ops.api_key
       SET revoked_at = now()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [parsed.data.id, userId]
    )

    return NextResponse.json({ ok: true })
  } catch (err) {
    logApiKeyError("DELETE", userId, err)

    return NextResponse.json(
      { error: "Preklic API ključa ni uspel." },
      { status: 503 }
    )
  }
}
