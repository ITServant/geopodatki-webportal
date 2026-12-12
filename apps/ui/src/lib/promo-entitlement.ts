import crypto from "node:crypto"

import { getAppDb } from "@repo/db"

export const BETA_ENTITLEMENT_COOKIE = "gp_beta_entitlement"
const DEFAULT_BETA_CODES = "PRIJATELJ100,GEODET-TEST,ANZE-DEMO"
const ENTITLEMENT_TTL_MS = 7 * 24 * 60 * 60 * 1000

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

function getSigningSecret(): string | null {
  const secret =
    process.env.PROMO_SIGNING_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.AUTH_SECRET?.trim()

  if (secret && secret.length >= 32) {
    return secret
  }

  if (process.env.NODE_ENV === "production") {
    return null
  }

  return "dev-promo-entitlement-key-32-chars"
}

function getEnvPromoCodes(): Set<string> {
  const configured = process.env.BETA_PROMO_CODES
  const raw =
    configured !== undefined
      ? configured.trim()
      : process.env.NODE_ENV === "production" ||
          process.env.STRICT_BETA_PROMO === "true"
        ? ""
        : DEFAULT_BETA_CODES

  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  )
}

export async function validatePromoCode(codeRaw: string): Promise<{
  valid: boolean
  code: string
  discountPct: number
}> {
  const normalized = codeRaw.trim().toUpperCase()
  if (!normalized) {
    return { valid: false, code: "", discountPct: 0 }
  }

  const envCodes = getEnvPromoCodes()
  if (envCodes.has(normalized)) {
    return { valid: true, code: normalized, discountPct: 100 }
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return { valid: false, code: normalized, discountPct: 0 }
  }

  try {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (!client) return { valid: false, code: normalized, discountPct: 0 }

    const res = await client.query(
      `UPDATE ops.promo_code
       SET used_count = used_count + 1
       WHERE upper(code) = $1
         AND active = true
         AND discount_pct = 100
         AND (expires_at IS NULL OR expires_at > now())
         AND (max_uses IS NULL OR used_count < max_uses)
       RETURNING code, discount_pct`,
      [normalized]
    )
    const row = res.rows[0] as
      | undefined
      | { code: string; discount_pct: number }
    if (row && Number(row.discount_pct) === 100) {
      return {
        valid: true,
        code: row.code.toUpperCase(),
        discountPct: Number(row.discount_pct),
      }
    }
  } catch {
    // Table may not exist yet in beta environments; fall through
  }

  return { valid: false, code: normalized, discountPct: 0 }
}

export function createEntitlementCookieValue(
  code: string,
  scope = "all",
  unlockedParcels: readonly string[] = [],
  maxUnlocks = 3
): string {
  const secret = getSigningSecret()
  if (!secret) {
    throw new Error(
      "PROMO_SIGNING_SECRET or BETTER_AUTH_SECRET (>= 32 chars) is required in production."
    )
  }
  const payload = JSON.stringify({
    code: code.toUpperCase(),
    scope,
    unlockedParcels: [...new Set(unlockedParcels)].slice(0, maxUnlocks),
    maxUnlocks,
    exp: Date.now() + ENTITLEMENT_TTL_MS,
  })
  const hexPayload = Buffer.from(payload, "utf8").toString("hex")
  const sig = crypto
    .createHmac("sha256", secret)
    .update(hexPayload)
    .digest("hex")

  return `${hexPayload}.${sig}`
}

export function verifyEntitlementCookieValue(
  rawCookie: string | null | undefined,
  parcelKey?: string
): {
  valid: boolean
  code?: string
  godMode?: boolean
  remainingUnlocks?: number
  unlockedParcels?: string[]
} {
  const secret = getSigningSecret()
  if (!secret || !rawCookie) return { valid: false }
  const dotIdx = rawCookie.indexOf(".")
  if (dotIdx <= 0) return { valid: false }

  const hexPayload = rawCookie.slice(0, dotIdx)
  const sig = rawCookie.slice(dotIdx + 1)
  if (!hexPayload || !sig) return { valid: false }

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(hexPayload)
    .digest("hex")

  const sigBuf = Buffer.from(sig, "utf8")
  const expBuf = Buffer.from(expectedSig, "utf8")
  if (
    sigBuf.length !== expBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expBuf)
  ) {
    return { valid: false }
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(hexPayload, "hex").toString("utf8")
    ) as {
      code?: string
      exp?: number
      unlockedParcels?: string[]
      maxUnlocks?: number
    }
    if (!parsed.exp || parsed.exp < Date.now()) {
      return { valid: false }
    }

    const maxUnlocks =
      typeof parsed.maxUnlocks === "number" && parsed.maxUnlocks > 0
        ? parsed.maxUnlocks
        : 3
    const unlocked = Array.isArray(parsed.unlockedParcels)
      ? parsed.unlockedParcels
      : []

    if (
      parcelKey &&
      unlocked.length >= maxUnlocks &&
      !unlocked.includes(parcelKey)
    ) {
      return { valid: false }
    }

    return {
      valid: true,
      code: parsed.code,
      godMode: parsed.code === "GEODET-TEST",
      unlockedParcels: unlocked,
      remainingUnlocks: Math.max(0, maxUnlocks - unlocked.length),
    }
  } catch {
    return { valid: false }
  }
}

export function trackParcelInEntitlementCookie(
  rawCookie: string | null | undefined,
  parcelKey: string
): { valid: boolean; godMode?: boolean; updatedCookieValue?: string } {
  const verified = verifyEntitlementCookieValue(rawCookie, parcelKey)
  if (!verified.valid || !verified.code) {
    return { valid: false }
  }
  const unlocked = verified.unlockedParcels ?? []
  if (unlocked.includes(parcelKey)) {
    return { valid: true, godMode: verified.godMode }
  }

  return {
    valid: true,
    godMode: verified.godMode,
    updatedCookieValue: createEntitlementCookieValue(
      verified.code,
      "all",
      [...unlocked, parcelKey],
      3
    ),
  }
}
