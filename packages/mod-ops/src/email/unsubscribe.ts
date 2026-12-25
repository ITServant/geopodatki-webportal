import { createHmac, timingSafeEqual } from "node:crypto"

export const UNSUBSCRIBE_SCOPE_GZ1C = "gz1c_decree_alert" as const
export const UNSUBSCRIBE_REASON_GZ1C = "gz1c_decree_alert_unsubscribe" as const

export type UnsubscribeScope = typeof UNSUBSCRIBE_SCOPE_GZ1C

export interface UnsubscribeTokenPayload {
  email: string
  scope: UnsubscribeScope
  iat: number
}

const DEFAULT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60 // 1 year

function getUnsubscribeSecret(explicitSecret?: string): string {
  const fromArg = explicitSecret?.trim()
  if (fromArg && fromArg.length >= 16) {
    return fromArg
  }
  const fromEnv =
    process.env.PROMO_SIGNING_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim()
  if (fromEnv && fromEnv.length >= 32) {
    return fromEnv
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "PROMO_SIGNING_SECRET or BETTER_AUTH_SECRET (>= 32 chars) is required in production."
    )
  }

  return "dev-geopodatki-unsubscribe-secret"
}

export function signUnsubscribeToken(
  email: string,
  options?: {
    scope?: UnsubscribeScope
    iat?: number
    secret?: string
  }
): string {
  const normalizedEmail = email.trim().toLowerCase()
  const payload: UnsubscribeTokenPayload = {
    email: normalizedEmail,
    scope: options?.scope ?? UNSUBSCRIBE_SCOPE_GZ1C,
    iat: options?.iat ?? Math.floor(Date.now() / 1000),
  }
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node < 24 lib target
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  )
  const sig = createHmac("sha256", getUnsubscribeSecret(options?.secret))
    .update(encodedPayload)
    .digest("base64url")

  return `${encodedPayload}.${sig}`
}

export function verifyUnsubscribeToken(
  token: string | null | undefined,
  options?: {
    expectedScope?: UnsubscribeScope
    maxAgeSeconds?: number
    secret?: string
    nowEpochSeconds?: number
  }
): UnsubscribeTokenPayload | null {
  if (!token || typeof token !== "string") return null
  const dotIndex = token.indexOf(".")
  if (dotIndex <= 0 || token.slice(dotIndex + 1).includes(".")) {
    return null
  }

  const encodedPayload = token.slice(0, dotIndex)
  const providedSig = token.slice(dotIndex + 1)
  if (!encodedPayload || !providedSig) return null

  let expectedSig: string
  try {
    expectedSig = createHmac("sha256", getUnsubscribeSecret(options?.secret))
      .update(encodedPayload)
      .digest("base64url")
  } catch {
    return null
  }

  const a = Buffer.from(providedSig, "utf8")
  const b = Buffer.from(expectedSig, "utf8")
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null
  }

  let parsed: unknown
  try {
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node < 24 lib target
    const rawJson = Buffer.from(encodedPayload, "base64url").toString("utf8")
    parsed = JSON.parse(rawJson)
  } catch {
    return null
  }

  if (typeof parsed !== "object" || parsed === null) return null
  const candidate = parsed as Record<string, unknown>
  const email =
    typeof candidate.email === "string"
      ? candidate.email.trim().toLowerCase()
      : ""
  if (!email || !email.includes("@") || email.length > 320) return null
  const expectedScope = options?.expectedScope ?? UNSUBSCRIBE_SCOPE_GZ1C
  if (candidate.scope !== expectedScope) return null
  const iat = candidate.iat
  if (typeof iat !== "number" || !Number.isSafeInteger(iat) || iat <= 0) {
    return null
  }

  const now = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000)
  const maxAge = options?.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS
  if (iat > now + 300 || now - iat > maxAge) {
    return null
  }

  return {
    email,
    scope: expectedScope,
    iat,
  }
}
