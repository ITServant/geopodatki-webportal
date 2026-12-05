/* eslint-disable unicorn/prefer-uint8array-base64 */
import { createHmac, timingSafeEqual } from "node:crypto"

import { type ConsentState, ConsentStateSchema } from "./consent-state.js"

export const SECURE_CONSENT_COOKIE_NAME = "__Secure-itservant-consent"
export const CLIENT_MIRROR_COOKIE_NAME = "itservant_consent_client"

export interface ClientConsentMirror {
  essential: true
  analytics: boolean
  marketing: boolean
  policyId: string
  consentRecordId: string
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "")
}

function base64UrlDecode(str: string): string {
  let b64 = str.replaceAll("-", "+").replaceAll("_", "/")
  while (b64.length % 4 !== 0) {
    b64 += "="
  }

  return Buffer.from(b64, "base64").toString("utf8")
}

export function signConsentPayload(
  payloadJson: string,
  secret: string
): string {
  const hmac = createHmac("sha256", secret)
  hmac.update(payloadJson)

  return hmac.digest("hex")
}

export function createSignedConsentCookie(
  state: ConsentState,
  secret: string
): string {
  const validated = ConsentStateSchema.parse(state)
  const payloadJson = JSON.stringify(validated)
  const encodedPayload = base64UrlEncode(payloadJson)
  const signature = signConsentPayload(payloadJson, secret)

  return `${encodedPayload}.${signature}`
}

export function parseSignedConsentCookie(
  rawCookie: string,
  secret: string
): ConsentState | null {
  if (!rawCookie || typeof rawCookie !== "string") {
    return null
  }

  const parts = rawCookie.split(".")
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null
  }

  const [encodedPayload, providedSignature] = parts

  try {
    const payloadJson = base64UrlDecode(encodedPayload)
    const expectedSignature = signConsentPayload(payloadJson, secret)

    const expectedBuf = Buffer.from(expectedSignature, "hex")
    const providedBuf = Buffer.from(providedSignature, "hex")

    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return null
    }

    const parsed = JSON.parse(payloadJson) as unknown
    const result = ConsentStateSchema.safeParse(parsed)
    if (!result.success) {
      return null
    }

    return result.data
  } catch {
    return null
  }
}

export function createClientConsentMirror(
  state: ConsentState
): ClientConsentMirror {
  return {
    essential: true,
    analytics: state.analytics,
    marketing: state.marketing,
    policyId: state.policyId,
    consentRecordId: state.consentRecordId,
  }
}
