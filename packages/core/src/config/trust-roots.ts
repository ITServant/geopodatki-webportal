/* eslint-disable unicorn/prefer-uint8array-base64 */
import { createHash, verify } from "node:crypto"

import type { RevocationList, SigningCertificate } from "./envelope.js"
import { canonicalizeJson } from "./verify.js"

export interface TrustRoot {
  kid: string
  publicKeyB64: string
  description: string
  fingerprint: string
}

export interface ApproverKey {
  kid: string
  publicKeyB64: string
  description: string
}

function computeFingerprint(rawB64: string): string {
  return createHash("sha256")
    .update(Buffer.from(rawB64, "base64"))
    .digest("hex")
}

/**
 * Pinned offline root keys (>=2 for rotation overlap).
 * In production, these are pinned in the container image.
 */
export const PINNED_TRUST_ROOTS: readonly TrustRoot[] = [
  {
    kid: "root-2026-primary",
    publicKeyB64:
      "MCowBQYDK2VwAyEAGb+7m8sJk3Xp8D/K9uX2+YwF4wO5j0k7mHn6rK1b71s=",
    description: "Primary offline root key 2026 (hardware-backed 2-of-3)",
    fingerprint: computeFingerprint(
      "MCowBQYDK2VwAyEAGb+7m8sJk3Xp8D/K9uX2+YwF4wO5j0k7mHn6rK1b71s="
    ),
  },
  {
    kid: "root-2026-secondary",
    publicKeyB64:
      "MCowBQYDK2VwAyEAfv3sL9sM1Jp4K8/L9wY2+NwF5xP6k1l8mIo7sL2c82t=",
    description: "Secondary offline root key 2026 (rotation overlap)",
    fingerprint: computeFingerprint(
      "MCowBQYDK2VwAyEAfv3sL9sM1Jp4K8/L9wY2+NwF5xP6k1l8mIo7sL2c82t="
    ),
  },
] as const

/**
 * Pinned approver keys for co-signing high-risk changes (§4.1, §4.4).
 */
export const PINNED_APPROVER_KEYS: readonly ApproverKey[] = [
  {
    kid: "approver-2026-security-officer",
    publicKeyB64:
      "MCowBQYDK2VwAyEAmN9tL8sM1Jp4K8/L9wY2+NwF5xP6k1l8mIo7sL2c99a=",
    description: "Security Officer Co-Signing Key",
  },
] as const

function rawB64ToEd25519Spki(rawB64: string): string {
  if (rawB64.includes("BEGIN PUBLIC KEY")) {
    return rawB64
  }
  const rawBytes = Buffer.from(rawB64, "base64")
  if (rawBytes.length === 32) {
    const prefix = Buffer.from("302a300506032b6570032100", "hex")
    const spki = Buffer.concat([prefix, rawBytes])

    return `-----BEGIN PUBLIC KEY-----\n${spki.toString("base64")}\n-----END PUBLIC KEY-----`
  }

  return `-----BEGIN PUBLIC KEY-----\n${rawB64}\n-----END PUBLIC KEY-----`
}

export function verifyRootSignature(
  rootPublicKeyB64: string,
  dataCanonical: string,
  sigB64: string
): boolean {
  try {
    const spki = rawB64ToEd25519Spki(rootPublicKeyB64)
    const sigBuffer = Buffer.from(sigB64, "base64")
    const dataBuffer = Buffer.from(dataCanonical, "utf8")

    return verify(null, dataBuffer, spki, sigBuffer)
  } catch {
    return false
  }
}

export function verifySigningCertificateAgainstRoots(
  cert: SigningCertificate,
  trustedRoots: Record<string, string>
): boolean {
  const rootKey = trustedRoots[cert.rootKid]
  if (!rootKey) return false

  const canonical = canonicalizeJson({
    kid: cert.kid,
    publicKeyB64: cert.publicKeyB64,
    notBefore: cert.notBefore,
    notAfter: cert.notAfter,
    scope: cert.scope,
    maxRiskClass: cert.maxRiskClass,
    rootKid: cert.rootKid,
  })

  return verifyRootSignature(rootKey, canonical, cert.rootSigB64)
}

export function verifyRevocationListAgainstRoots(
  crl: RevocationList,
  trustedRoots: Record<string, string>
): boolean {
  const rootKey = trustedRoots[crl.rootKid]
  if (!rootKey) return false

  const canonical = canonicalizeJson({
    serial: crl.serial,
    issuedAt: crl.issuedAt,
    revoked: crl.revoked,
    minEpochByTenant: crl.minEpochByTenant,
    rootKid: crl.rootKid,
  })

  return verifyRootSignature(rootKey, canonical, crl.rootSigB64)
}
