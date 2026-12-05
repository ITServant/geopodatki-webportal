/* eslint-disable unicorn/prefer-uint8array-base64 */
import { createHash, verify } from "node:crypto"

import {
  type ConfigEnvelope,
  type ModuleId,
  SignedEnvelopeSchema,
  SIGNING_DOMAIN,
} from "./envelope.js"

/**
 * Deterministic JSON Canonicalization Scheme (RFC 8785 subset)
 * Recursively sorts keys and serializes without arbitrary whitespace.
 */
export function canonicalizeJson(obj: unknown): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj)
  }

  if (Array.isArray(obj)) {
    return `[${obj.map((item) => canonicalizeJson(item)).join(",")}]`
  }

  const sortedKeys = Object.keys(obj as Record<string, unknown>).sort((a, b) =>
    a.localeCompare(b)
  )
  const entries = sortedKeys.map(
    (key) =>
      `${JSON.stringify(key)}:${canonicalizeJson((obj as Record<string, unknown>)[key])}`
  )

  return `{${entries.join(",")}}`
}

export function computeContentHash(target: unknown, modules: unknown): string {
  const canonical = canonicalizeJson({ target, modules })

  return createHash("sha256").update(canonical).digest("hex")
}

export interface VerificationContext {
  now?: Date
  tenantId: string
  currentEpochFloor: number
  trustedRootPublicKeys: Record<string, string> // rootKid -> Ed25519 raw 32-byte base64 or SPKI
  trustedApproverPublicKeys?: Record<string, string> // approverKid -> Ed25519 SPKI or b64
  runningKernelVersion: string
  secretSlotAllowLists?: Partial<Record<ModuleId, readonly string[]>>
  egressAllowList?: readonly string[]
  activeEnvelope?: ConfigEnvelope | null
}

export type VerificationFailureReason =
  | "PAYLOAD_SIZE_EXCEEDED"
  | "INVALID_SCHEMA"
  | "TENANT_MISMATCH"
  | "UNTRUSTED_ROOT"
  | "CERTIFICATE_EXPIRED"
  | "CERTIFICATE_NOT_YET_VALID"
  | "CERTIFICATE_SCOPE_MISMATCH"
  | "INVALID_CERTIFICATE_SIGNATURE"
  | "REVOKED_CERTIFICATE"
  | "CRL_MIN_EPOCH_VIOLATION"
  | "KID_MISMATCH"
  | "INVALID_ENVELOPE_SIGNATURE"
  | "INVALID_CONTENT_HASH"
  | "EXPIRATION_WINDOW_EXCEEDED"
  | "ENVELOPE_EXPIRED"
  | "EPOCH_REGRESSION"
  | "KERNEL_VERSION_INCOMPATIBLE"
  | "DISALLOWED_SECRET_SLOT"
  | "DISALLOWED_EGRESS_HOST"
  | "GUARDRAIL_VIOLATION"
  | "SECURITY_CRITICAL_KEY_MUTATION"
  | "APPROVAL_REQUIRED"
  | "UNTRUSTED_APPROVER"
  | "INVALID_APPROVAL_SIGNATURE"
  | "CERTIFICATE_RISK_CLASS_INSUFFICIENT"

export type VerificationResult =
  | { readonly ok: true; readonly envelope: ConfigEnvelope }
  | {
      readonly ok: false
      readonly reason: VerificationFailureReason
      readonly detail?: string
    }

function rawB64ToEd25519PublicKey(rawB64: string): string {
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

export function verifyEd25519Signature(
  publicKeyB64: string,
  data: Buffer | string,
  sigB64: string
): boolean {
  try {
    const key = rawB64ToEd25519PublicKey(publicKeyB64)
    const sigBuffer = Buffer.from(sigB64, "base64")
    const dataBuffer = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8")

    return verify(null, dataBuffer, key, sigBuffer)
  } catch {
    return false
  }
}

function parseSemver(v: string): [number, number, number] {
  const parts = v.replace(/^v/, "").split(".").map(Number)

  return [parts[0] || 0, parts[1] || 0, parts[2] || 0]
}

function isSemverGte(actual: string, required: string): boolean {
  const [a1, a2, a3] = parseSemver(actual)
  const [r1, r2, r3] = parseSemver(required)
  if (a1 !== r1) return a1 > r1
  if (a2 !== r2) return a2 > r2

  return a3 >= r3
}

type CheckResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly reason: VerificationFailureReason
      readonly detail?: string
    }

function checkCertificateValidity(
  cert: {
    kid: string
    publicKeyB64: string
    notBefore: string
    notAfter: string
    scope: string | string[]
    maxRiskClass: string
    rootKid: string
    rootSigB64: string
  },
  ctx: VerificationContext,
  nowMs: number
): CheckResult {
  const rootPublicKey = ctx.trustedRootPublicKeys[cert.rootKid]
  if (!rootPublicKey) {
    return {
      ok: false,
      reason: "UNTRUSTED_ROOT",
      detail: `Root kid ${cert.rootKid} not in trusted roots`,
    }
  }

  const certCanonical = canonicalizeJson({
    kid: cert.kid,
    publicKeyB64: cert.publicKeyB64,
    notBefore: cert.notBefore,
    notAfter: cert.notAfter,
    scope: cert.scope,
    maxRiskClass: cert.maxRiskClass,
    rootKid: cert.rootKid,
  })
  if (!verifyEd25519Signature(rootPublicKey, certCanonical, cert.rootSigB64)) {
    return { ok: false, reason: "INVALID_CERTIFICATE_SIGNATURE" }
  }

  const notBefore = Date.parse(cert.notBefore) - 5 * 60 * 1000
  if (nowMs < notBefore) {
    return { ok: false, reason: "CERTIFICATE_NOT_YET_VALID" }
  }

  const notAfter = Date.parse(cert.notAfter) + 5 * 60 * 1000
  if (nowMs > notAfter) {
    return { ok: false, reason: "CERTIFICATE_EXPIRED" }
  }

  if (cert.scope !== "*" && !cert.scope.includes(ctx.tenantId)) {
    return { ok: false, reason: "CERTIFICATE_SCOPE_MISMATCH" }
  }

  return { ok: true }
}

function checkTimestampsAndHash(
  payload: ConfigEnvelope,
  nowMs: number
): CheckResult {
  const expectedHash = computeContentHash(payload.target, payload.modules)
  if (expectedHash !== payload.contentHash) {
    return { ok: false, reason: "INVALID_CONTENT_HASH" }
  }

  const issuedAt = Date.parse(payload.issuedAt)
  const expiresAt = Date.parse(payload.expiresAt)
  if (expiresAt - issuedAt > 72 * 60 * 60 * 1000 + 1000) {
    return { ok: false, reason: "EXPIRATION_WINDOW_EXCEEDED" }
  }

  if (nowMs > expiresAt) {
    return { ok: false, reason: "ENVELOPE_EXPIRED" }
  }

  return { ok: true }
}

const DEFAULT_SECRET_SLOTS: Record<ModuleId, readonly string[]> = {
  "mod-commerce": ["STRIPE_SECRET_KEY"],
  "mod-consent": ["META_CAPI_TOKEN"],
  "mod-geo": [],
  "mod-forms": [],
}

const BANNED_SECURITY_CRITICAL_KEYS = new Set([
  "FAIL_POLICY",
  "taxRateTable",
  "rateTable",
  "paymentDestination",
  "trustRoots",
  "DATABASE_URL",
  "STRAPI_ADMIN_JWT_SECRET",
])

function validateSecretSlots(
  moduleId: ModuleId,
  secretSlots: Record<string, string>,
  allowed: readonly string[]
): CheckResult {
  for (const [slotName, envName] of Object.entries(secretSlots)) {
    if (
      BANNED_SECURITY_CRITICAL_KEYS.has(slotName) ||
      BANNED_SECURITY_CRITICAL_KEYS.has(envName)
    ) {
      return {
        ok: false,
        reason: "SECURITY_CRITICAL_KEY_MUTATION",
        detail: `Disallowed secret slot attempt for ${slotName}`,
      }
    }
    if (!allowed.includes(envName)) {
      return {
        ok: false,
        reason: "DISALLOWED_SECRET_SLOT",
        detail: `Secret slot '${envName}' is not permitted for module '${moduleId}'`,
      }
    }
  }

  return { ok: true }
}

function validateCommercialGuardrails(
  moduleId: ModuleId,
  publicConfig: Record<string, unknown>
): CheckResult {
  for (const key of Object.keys(publicConfig)) {
    if (BANNED_SECURITY_CRITICAL_KEYS.has(key)) {
      return {
        ok: false,
        reason: "SECURITY_CRITICAL_KEY_MUTATION",
        detail: `Security-critical key '${key}' cannot be mutated by envelope`,
      }
    }
  }

  if (moduleId === "mod-geo") {
    const radius = publicConfig.maxDeliveryRadiusKm
    if (typeof radius === "number" && radius > 25) {
      return {
        ok: false,
        reason: "GUARDRAIL_VIOLATION",
        detail: `maxDeliveryRadiusKm ${radius} exceeds maximum limit of 25 km`,
      }
    }
  }

  if (moduleId === "mod-commerce") {
    const fee = publicConfig.maxDeliveryFeeCents
    if (typeof fee === "number" && fee > 1500) {
      return {
        ok: false,
        reason: "GUARDRAIL_VIOLATION",
        detail: `maxDeliveryFeeCents ${fee} exceeds maximum allowed fee of 1500`,
      }
    }
  }

  return { ok: true }
}

function validateEgressHosts(
  publicConfig: Record<string, unknown>,
  egressAllowList?: readonly string[]
): CheckResult {
  if (!egressAllowList || egressAllowList.length === 0) {
    return { ok: true }
  }

  for (const val of Object.values(publicConfig)) {
    if (
      typeof val === "string" &&
      (val.startsWith("http://") || val.startsWith("https://"))
    ) {
      try {
        const parsedUrl = new URL(val)
        if (!egressAllowList.includes(parsedUrl.hostname)) {
          return {
            ok: false,
            reason: "DISALLOWED_EGRESS_HOST",
            detail: `Host ${parsedUrl.hostname} is not in EGRESS_ALLOWLIST`,
          }
        }
      } catch {
        // not a valid URL, skip
      }
    }
  }

  return { ok: true }
}

function checkGuardrailsAndAllowLists(
  payload: ConfigEnvelope,
  ctx: VerificationContext
): CheckResult {
  const allowLists = { ...DEFAULT_SECRET_SLOTS, ...ctx.secretSlotAllowLists }

  for (const [modId, modConfig] of Object.entries(payload.modules)) {
    const moduleId = modId as ModuleId
    const allowed = allowLists[moduleId] ?? []

    const slotsCheck = validateSecretSlots(
      moduleId,
      modConfig.secretSlots,
      allowed
    )
    if (!slotsCheck.ok) return slotsCheck

    const guardrailCheck = validateCommercialGuardrails(
      moduleId,
      modConfig.publicConfig
    )
    if (!guardrailCheck.ok) return guardrailCheck

    const egressCheck = validateEgressHosts(
      modConfig.publicConfig,
      ctx.egressAllowList
    )
    if (!egressCheck.ok) return egressCheck
  }

  return { ok: true }
}

function checkCrlRevocation(
  crl:
    | undefined
    | {
        minEpochByTenant?: Record<string, number>
        revoked: { kid: string; compromisedSince: string }[]
      },
  certKid: string,
  tenantId: string,
  epoch: number,
  issuedAt: string
): CheckResult {
  if (!crl) return { ok: true }

  if (crl.minEpochByTenant && crl.minEpochByTenant[tenantId] !== undefined) {
    const minEpoch = crl.minEpochByTenant[tenantId]
    if (minEpoch !== undefined && epoch < minEpoch) {
      return {
        ok: false,
        reason: "CRL_MIN_EPOCH_VIOLATION",
        detail: `Epoch ${epoch} is below CRL minEpoch ${minEpoch}`,
      }
    }
  }

  const revokedEntry = crl.revoked.find((r) => r.kid === certKid)
  if (revokedEntry) {
    const issuedAtMs = Date.parse(issuedAt)
    const compromisedSinceMs = Date.parse(revokedEntry.compromisedSince)
    if (issuedAtMs >= compromisedSinceMs) {
      return { ok: false, reason: "REVOKED_CERTIFICATE" }
    }
  }

  return { ok: true }
}

function checkRiskAndApprovals(
  payload: ConfigEnvelope,
  cert: { maxRiskClass: string },
  approvals: readonly { kid: string; sigB64: string }[],
  ctx: VerificationContext
): CheckResult {
  const isHighRisk = payload.riskClass === "high"

  if (isHighRisk) {
    if (cert.maxRiskClass !== "high") {
      return {
        ok: false,
        reason: "CERTIFICATE_RISK_CLASS_INSUFFICIENT",
        detail: "Signing certificate is not authorized for high-risk envelopes",
      }
    }

    if (!approvals || approvals.length === 0) {
      return {
        ok: false,
        reason: "APPROVAL_REQUIRED",
        detail: "High-risk envelope requires at least one approver signature",
      }
    }

    const approverKeys = ctx.trustedApproverPublicKeys ?? {}
    const canonicalPayload = canonicalizeJson(payload)

    let validApprovalCount = 0
    for (const app of approvals) {
      const approverPublicKey = approverKeys[app.kid]
      if (!approverPublicKey) {
        return {
          ok: false,
          reason: "UNTRUSTED_APPROVER",
          detail: `Approver key ${app.kid} is not in trusted approver keys`,
        }
      }
      const dataToVerify = `itservant.approval.v1\u{0}${canonicalPayload}`
      if (
        !verifyEd25519Signature(approverPublicKey, dataToVerify, app.sigB64)
      ) {
        return {
          ok: false,
          reason: "INVALID_APPROVAL_SIGNATURE",
          detail: `Approver ${app.kid} signature is invalid`,
        }
      }
      validApprovalCount++
    }

    if (validApprovalCount < 1) {
      return { ok: false, reason: "APPROVAL_REQUIRED" }
    }
  }

  return { ok: true }
}

export function verifySignedEnvelope(
  rawInput: unknown,
  ctx: VerificationContext
): VerificationResult {
  // 1. Size check: <= 256 KB
  const rawSize =
    typeof rawInput === "string"
      ? Buffer.byteLength(rawInput, "utf8")
      : Buffer.byteLength(JSON.stringify(rawInput), "utf8")

  if (rawSize > 256 * 1024) {
    return {
      ok: false,
      reason: "PAYLOAD_SIZE_EXCEEDED",
      detail: `Envelope size ${rawSize} bytes exceeds 256 KB limit`,
    }
  }

  const parsed = SignedEnvelopeSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { ok: false, reason: "INVALID_SCHEMA", detail: parsed.error.message }
  }

  const { payload, certChain, crl, approvals, sigB64 } = parsed.data

  // 2. Tenant check
  if (payload.tenantId !== ctx.tenantId) {
    return {
      ok: false,
      reason: "TENANT_MISMATCH",
      detail: `Expected tenant ${ctx.tenantId}, got ${payload.tenantId}`,
    }
  }

  // 3. Cert and Root verification
  const cert = certChain.find((c) => c.kid === payload.kid)
  if (!cert) {
    return {
      ok: false,
      reason: "KID_MISMATCH",
      detail: `Cert for kid ${payload.kid} not in certChain`,
    }
  }

  const nowMs = (ctx.now ?? new Date()).getTime()

  const certCheck = checkCertificateValidity(cert, ctx, nowMs)
  if (!certCheck.ok) {
    return certCheck
  }

  // 4. Revocation verification (CRL)
  const crlCheck = checkCrlRevocation(
    crl,
    cert.kid,
    ctx.tenantId,
    payload.epoch,
    payload.issuedAt
  )
  if (!crlCheck.ok) {
    return crlCheck
  }

  // 5. Envelope signature verification
  const payloadCanonical = `${SIGNING_DOMAIN}${canonicalizeJson(payload)}`
  if (!verifyEd25519Signature(cert.publicKeyB64, payloadCanonical, sigB64)) {
    return { ok: false, reason: "INVALID_ENVELOPE_SIGNATURE" }
  }

  // 6. Timestamps and content hash
  const timeCheck = checkTimestampsAndHash(payload, nowMs)
  if (!timeCheck.ok) {
    return timeCheck
  }

  // 7. Kernel version check
  if (!isSemverGte(ctx.runningKernelVersion, payload.target.minKernelVersion)) {
    return {
      ok: false,
      reason: "KERNEL_VERSION_INCOMPATIBLE",
      detail: `Running kernel ${ctx.runningKernelVersion} is lower than required min ${payload.target.minKernelVersion}`,
    }
  }

  // 8. Epoch floor
  if (payload.epoch < ctx.currentEpochFloor) {
    return {
      ok: false,
      reason: "EPOCH_REGRESSION",
      detail: `Envelope epoch ${payload.epoch} is below floor ${ctx.currentEpochFloor}`,
    }
  }

  // 9. Guardrails and allow-lists (§4.4)
  const guardrailsCheck = checkGuardrailsAndAllowLists(payload, ctx)
  if (!guardrailsCheck.ok) {
    return guardrailsCheck
  }

  // 10. Risk class and approver co-signature check (§4.1, §4.4)
  const riskCheck = checkRiskAndApprovals(payload, cert, approvals, ctx)
  if (!riskCheck.ok) {
    return riskCheck
  }

  return { ok: true, envelope: payload }
}
