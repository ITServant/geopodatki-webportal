import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

export interface CrossDomainHandoffPayload {
  sub: string
  targetOrigin: string
  nonce: string
  iat: number
  exp: number
}

const DEFAULT_TTL_SECONDS = 60

function toBase64Url(input: Buffer | string): string {
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib ES2022 lacks Uint8Array#toBase64
  return Buffer.from(input).toString("base64url")
}

function fromBase64Url(input: string): Buffer {
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- TS lib ES2022 lacks Uint8Array.fromBase64
  return Buffer.from(input, "base64url")
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url")
}

function normalizeOrigin(urlInput: string): string {
  const parsed = new URL(urlInput)

  return parsed.origin
}

/**
 * Resolve host-only __Host- cookie options for BetterAuth.
 * Never sets a Domain attribute so cookies remain bound to the issuing origin.
 */
export function getHostOnlyCookieConfig(
  isProduction: boolean,
  appSlug = "app"
) {
  const sanitizedSlug = appSlug.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")

  return {
    useSecureCookies: isProduction,
    cookiePrefix: sanitizedSlug,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      secure: isProduction,
    },
  }
}

/**
 * Parse comma-separated origins/hosts from env (APP_TRUSTED_ORIGINS / APP_ALLOWED_HOSTS).
 */
export function parseEnvOriginList(raw: string | undefined): string[] {
  if (!raw) return []

  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/**
 * Create a short-lived, single-use HMAC-SHA256 handoff token for cross-domain
 * navigation when apps run on separate root domains (e.g. web-main <-> web-rental).
 */
export function createCrossDomainHandoffToken(params: {
  userId: string
  targetOrigin: string
  secret: string
  ttlSeconds?: number
  nowMs?: number
}): string {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000)
  const payload: CrossDomainHandoffPayload = {
    sub: params.userId,
    targetOrigin: normalizeOrigin(params.targetOrigin),
    nonce: toBase64Url(randomBytes(16)),
    iat: nowSec,
    exp: nowSec + (params.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  }

  const encoded = toBase64Url(JSON.stringify(payload))
  const sig = signPayload(encoded, params.secret)

  return `${encoded}.${sig}`
}

/**
 * Verify a cross-domain handoff token against expected target origin, signature,
 * expiration, and optional single-use nonce store.
 */
export function verifyCrossDomainHandoffToken(params: {
  token: string
  expectedOrigin: string
  secret: string
  consumeNonce?: (nonce: string, exp: number) => boolean
  nowMs?: number
}): CrossDomainHandoffPayload | null {
  const parts = params.token.split(".")
  if (parts.length !== 2) return null

  const [encoded, sig] = parts
  if (!encoded || !sig) return null

  const expectedSig = signPayload(encoded, params.secret)
  const sigBuf = fromBase64Url(sig)
  const expectedBuf = fromBase64Url(expectedSig)

  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null
  }

  let parsed: CrossDomainHandoffPayload
  try {
    parsed = JSON.parse(
      fromBase64Url(encoded).toString("utf8")
    ) as CrossDomainHandoffPayload
  } catch {
    return null
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000)
  if (
    !parsed.sub ||
    !parsed.nonce ||
    parsed.exp <= nowSec ||
    parsed.targetOrigin !== normalizeOrigin(params.expectedOrigin)
  ) {
    return null
  }

  if (params.consumeNonce && !params.consumeNonce(parsed.nonce, parsed.exp)) {
    return null
  }

  return parsed
}
