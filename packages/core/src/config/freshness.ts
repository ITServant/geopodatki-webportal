import { randomBytes } from "node:crypto"

import { z } from "zod"

import { canonicalizeJson, verifyEd25519Signature } from "./verify.js"

export const FreshnessAttestationPayloadSchema = z
  .object({
    nonce: z.string().length(64), // 32 bytes hex
    epoch: z.number().int().nonnegative(),
    ts: z.iso.datetime({ offset: true }),
    tenantId: z.string().min(1),
  })
  .strict()
export type FreshnessAttestationPayload = z.infer<
  typeof FreshnessAttestationPayloadSchema
>

export const FreshnessAttestationSchema = z
  .object({
    payload: FreshnessAttestationPayloadSchema,
    sigB64: z.string().min(80),
    signingKeyB64: z.string().min(44),
  })
  .strict()
export type FreshnessAttestation = z.infer<typeof FreshnessAttestationSchema>

export function generateColdStartNonce(): string {
  return randomBytes(32).toString("hex")
}

export interface VerifyAttestationOptions {
  expectedNonce: string
  expectedTenantId: string
  expectedEpoch: number
  trustedSigningKeys: string[]
  nowMs?: number
  maxAgeMs?: number // Default: 60_000 ms (1 minute)
}

export function verifyFreshnessAttestation(
  rawAttestation: unknown,
  opts: VerifyAttestationOptions
): { valid: boolean; reason?: string } {
  const parsed = FreshnessAttestationSchema.safeParse(rawAttestation)
  if (!parsed.success) {
    return { valid: false, reason: "INVALID_ATTESTATION_SCHEMA" }
  }

  const { payload, sigB64, signingKeyB64 } = parsed.data

  if (!opts.trustedSigningKeys.includes(signingKeyB64)) {
    return { valid: false, reason: "UNTRUSTED_ATTESTATION_SIGNING_KEY" }
  }

  if (payload.nonce !== opts.expectedNonce) {
    return { valid: false, reason: "NONCE_MISMATCH" }
  }

  if (payload.tenantId !== opts.expectedTenantId) {
    return { valid: false, reason: "TENANT_MISMATCH" }
  }

  if (payload.epoch < opts.expectedEpoch) {
    return { valid: false, reason: "ATTESTED_EPOCH_TOO_LOW" }
  }

  const now = opts.nowMs ?? Date.now()
  const attestationTs = Date.parse(payload.ts)
  const maxAge = opts.maxAgeMs ?? 60_000

  if (Math.abs(now - attestationTs) > maxAge) {
    return { valid: false, reason: "ATTESTATION_TIMESTAMP_STALE" }
  }

  const canonical = `itservant.freshness.v1\u{0}${canonicalizeJson(payload)}`
  const verified = verifyEd25519Signature(signingKeyB64, canonical, sigB64)
  if (!verified) {
    return { valid: false, reason: "INVALID_ATTESTATION_SIGNATURE" }
  }

  return { valid: true }
}
