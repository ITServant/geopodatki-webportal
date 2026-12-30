import crypto from "node:crypto"

import { getAppDb } from "@repo/db"

export const BETA_ENTITLEMENT_COOKIE = "gp_beta_entitlement"
const DEFAULT_BETA_CODES = ""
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

export type PromoDiscountType = "percent" | "fixed_eur" | "free_100"

export interface PromoValidationResult {
  valid: boolean
  promoCodeId?: string
  code: string
  discountType?: PromoDiscountType
  discountValue?: number
  discountPct: number
  allowedSkus?: string[] | null
  maxUnlocks?: number
  reason?: "INVALID" | "INACTIVE" | "EXPIRED" | "EXHAUSTED" | "SKU_NOT_ALLOWED"
  errorMessage?: string
}

export function computePromoDiscountedAmount(
  baseAmountEur: number,
  discountType: PromoDiscountType,
  discountValue: number
): number {
  if (discountType === "free_100") return 0
  if (discountType === "percent") {
    const pct = Math.min(100, Math.max(0, discountValue))

    return Math.max(0, Number((baseAmountEur * (1 - pct / 100)).toFixed(2)))
  }

  return Math.max(
    0,
    Number((baseAmountEur - Math.max(0, discountValue)).toFixed(2))
  )
}

interface PromoCodeDbRow {
  id: string
  code: string
  discount_type: PromoDiscountType
  discount_value: number | string
  allowed_skus: string[] | null
  max_uses: number | null
  used_count: number
  max_unlocks?: number | null
  expires_at: string | Date | null
  is_active: boolean
}

export async function validatePromoCode(
  codeRaw: string,
  options?: {
    sku?: string
    consume?: boolean
    client?: DrizzleSessionClient
  }
): Promise<PromoValidationResult> {
  const normalized = codeRaw.trim().toUpperCase()
  if (!normalized) {
    return {
      valid: false,
      code: "",
      discountPct: 0,
      reason: "INVALID",
      errorMessage: "Vnesite veljavno promocijsko kodo.",
    }
  }

  let client = options?.client
  if (!client) {
    const conn = process.env.DATABASE_URL_APP?.trim()
    if (!conn) {
      // Fallback to hardcoded beta codes only when DATABASE_URL_APP is unconfigured (e.g. unit tests)
      const envCodes = getEnvPromoCodes()
      if (envCodes.has(normalized)) {
        return {
          valid: true,
          code: normalized,
          discountType: "free_100",
          discountValue: 100,
          discountPct: 100,
          allowedSkus: null,
          maxUnlocks: 3,
        }
      }

      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "INVALID",
        errorMessage: "Promocijska koda ni veljavna.",
      }
    }

    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    client = db.$client ?? db.session?.client
  }

  if (!client) {
    return {
      valid: false,
      code: normalized,
      discountPct: 0,
      reason: "INVALID",
      errorMessage: "Baza promocijskih kod trenutno ni dosegljiva.",
    }
  }

  try {
    const selRes = await client.query(
      `SELECT id, code, discount_type, discount_value::float8 AS discount_value,
              allowed_skus, max_uses, used_count, max_unlocks, expires_at, is_active
       FROM ops.promo_code
       WHERE upper(code) = $1
       LIMIT 1`,
      [normalized]
    )
    const row = selRes.rows[0] as PromoCodeDbRow | undefined
    if (!row) {
      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "INVALID",
        errorMessage: "Promocijska koda ne obstaja.",
      }
    }
    if (!row.is_active) {
      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "INACTIVE",
        errorMessage: "Promocijska koda je preklicana.",
      }
    }
    if (row.expires_at && Date.parse(String(row.expires_at)) <= Date.now()) {
      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "EXPIRED",
        errorMessage: "Promocijska koda je potekla.",
      }
    }
    if (row.max_uses !== null && row.used_count >= row.max_uses) {
      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "EXHAUSTED",
        errorMessage: "Promocijska koda je že porabljena.",
      }
    }
    if (
      options?.sku &&
      Array.isArray(row.allowed_skus) &&
      row.allowed_skus.length > 0 &&
      !row.allowed_skus.includes(options.sku)
    ) {
      return {
        valid: false,
        code: normalized,
        discountPct: 0,
        reason: "SKU_NOT_ALLOWED",
        errorMessage: "Promocijska koda ne velja za izbrani paket.",
      }
    }

    if (options?.consume) {
      const updRes = await client.query(
        `UPDATE ops.promo_code
         SET used_count = used_count + 1
         WHERE id = $1
           AND is_active = true
           AND (expires_at IS NULL OR expires_at > now())
           AND (max_uses IS NULL OR used_count < max_uses)
         RETURNING id, code, discount_type, discount_value::float8 AS discount_value, allowed_skus, max_unlocks`,
        [row.id]
      )
      const updated = updRes.rows[0] as PromoCodeDbRow | undefined
      if (!updated) {
        return {
          valid: false,
          code: normalized,
          discountPct: 0,
          reason: "EXHAUSTED",
          errorMessage: "Promocijska koda je že porabljena ali je potekla.",
        }
      }
    }

    const discountValue = Number(row.discount_value)
    const discountPct =
      row.discount_type === "free_100"
        ? 100
        : row.discount_type === "percent"
          ? Math.min(100, Math.max(0, discountValue))
          : 0

    return {
      valid: true,
      promoCodeId: row.id,
      code: row.code.toUpperCase(),
      discountType: row.discount_type,
      discountValue,
      discountPct,
      allowedSkus: row.allowed_skus,
      maxUnlocks: row.max_unlocks ?? 3,
    }
  } catch {
    return {
      valid: false,
      code: normalized,
      discountPct: 0,
      reason: "INVALID",
      errorMessage: "Napaka pri preverjanju promocijske kode.",
    }
  }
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
      godMode:
        parsed.code === "GEODET-TEST" &&
        process.env.PAYMENT_MODE?.trim().toLowerCase() !== "live",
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
