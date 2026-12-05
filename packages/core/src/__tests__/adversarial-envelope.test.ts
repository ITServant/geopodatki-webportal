/* eslint-disable unicorn/prefer-uint8array-base64 */
import { generateKeyPairSync, sign } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  type ConfigEnvelope,
  type SignedEnvelope,
  type SigningCertificate,
  SIGNING_DOMAIN,
} from "../config/envelope.js"
import { evaluateEpochRatchet } from "../config/epoch-ratchet.js"
import {
  generateColdStartNonce,
  verifyFreshnessAttestation,
} from "../config/freshness.js"
import { LkgRingManager } from "../config/lkg.js"
import { evaluateLifecycleState } from "../config/state-machine.js"
import {
  canonicalizeJson,
  computeContentHash,
  type VerificationContext,
  verifySignedEnvelope,
} from "../config/verify.js"

function exportSpkiB64(
  publicKey: ReturnType<typeof generateKeyPairSync>["publicKey"]
): string {
  return publicKey.export({ type: "spki", format: "der" }).toString("base64")
}

function exportRawB64(
  publicKey: ReturnType<typeof generateKeyPairSync>["publicKey"]
): string {
  const der = publicKey.export({ type: "spki", format: "der" })

  return der.subarray(-32).toString("base64")
}

describe("P0-009 Gate P14 Adversarial Verification Suite", () => {
  let rootKeypair: ReturnType<typeof generateKeyPairSync>
  let signingKeypair: ReturnType<typeof generateKeyPairSync>
  let approverKeypair: ReturnType<typeof generateKeyPairSync>
  let rootPublicKeyB64: string
  let signingPublicKeyB64: string
  let approverPublicKeyB64: string

  const rootKid = "root-adversarial-2026"
  const signingKid = "sig-adversarial-2026"
  const approverKid = "approver-adversarial-2026"
  const tenantId = "tenant-alpha"

  const defaultIssuedAt = "2026-11-05T12:00:00.000Z"
  const defaultExpiresAt = "2026-11-08T12:00:00.000Z" // exactly 72 hours

  beforeEach(() => {
    rootKeypair = generateKeyPairSync("ed25519")
    signingKeypair = generateKeyPairSync("ed25519")
    approverKeypair = generateKeyPairSync("ed25519")

    rootPublicKeyB64 = exportSpkiB64(rootKeypair.publicKey)
    signingPublicKeyB64 = exportRawB64(signingKeypair.publicKey)
    approverPublicKeyB64 = exportSpkiB64(approverKeypair.publicKey)
  })

  function createValidCert(
    overrides: Partial<SigningCertificate> = {}
  ): SigningCertificate {
    const certPayload = {
      kid: signingKid,
      publicKeyB64: signingPublicKeyB64,
      notBefore: "2026-11-01T00:00:00.000Z",
      notAfter: "2026-12-01T00:00:00.000Z",
      scope: "*",
      maxRiskClass: "low" as const,
      rootKid,
      ...overrides,
    }
    const certCanonical = canonicalizeJson(certPayload)
    const rootSigB64 = sign(
      null,
      Buffer.from(certCanonical, "utf8"),
      rootKeypair.privateKey
    ).toString("base64")

    return {
      ...certPayload,
      rootSigB64,
    } as SigningCertificate
  }

  function createValidPayload(
    overrides: Partial<ConfigEnvelope> = {}
  ): ConfigEnvelope {
    const target = {
      kernelVersion: "2.1.0",
      minKernelVersion: "2.0.0",
      modules: {
        "mod-consent": "1.0.0",
        "mod-commerce": "1.0.0",
        "mod-geo": "1.0.0",
        "mod-forms": "1.0.0",
      },
    }

    const modules = {
      "mod-consent": {
        enabled: true,
        install: {},
        runtime: {},
        publicConfig: {},
        secretSlots: { metaCapiToken: "META_CAPI_TOKEN" },
      },
      "mod-commerce": {
        enabled: true,
        install: {},
        runtime: {},
        publicConfig: { maxDeliveryFeeCents: 500 },
        secretSlots: { stripeSecretKey: "STRIPE_SECRET_KEY" },
      },
      "mod-geo": {
        enabled: true,
        install: {},
        runtime: {},
        publicConfig: { maxDeliveryRadiusKm: 15 },
        secretSlots: {},
      },
      "mod-forms": {
        enabled: true,
        install: {},
        runtime: {},
        publicConfig: {},
        secretSlots: {},
      },
    }

    const contentHash = computeContentHash(target, modules)

    return {
      v: 2,
      tenantId,
      epoch: 10,
      issuedAt: defaultIssuedAt,
      expiresAt: defaultExpiresAt,
      kid: signingKid,
      contentHash,
      riskClass: "low",
      crlSerial: 1,
      target,
      modules,
      ...overrides,
    }
  }

  function signEnvelope(
    payload: ConfigEnvelope,
    cert: SigningCertificate = createValidCert(),
    approvals: readonly { kid: string; sigB64: string }[] = []
  ): SignedEnvelope {
    const canonical = `${SIGNING_DOMAIN}${canonicalizeJson(payload)}`
    const sigB64 = sign(
      null,
      Buffer.from(canonical, "utf8"),
      signingKeypair.privateKey
    ).toString("base64")

    return {
      payload,
      certChain: [cert],
      approvals: [...approvals],
      sigB64,
    }
  }

  function getBaseContext(
    overrides: Partial<VerificationContext> = {}
  ): VerificationContext {
    return {
      now: new Date("2026-11-05T13:00:00.000Z"),
      tenantId,
      currentEpochFloor: 5,
      trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      trustedApproverPublicKeys: { [approverKid]: approverPublicKeyB64 },
      runningKernelVersion: "2.1.0",
      egressAllowList: ["api.stripe.com", "graph.facebook.com"],
      ...overrides,
    }
  }

  it("accepts a perfectly valid signed envelope", () => {
    const payload = createValidPayload()
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(true)
  })

  it("rejects when envelope exceeds 256 KB size limit", () => {
    const hugePadding = "x".repeat(300 * 1024)
    const result = verifySignedEnvelope(hugePadding, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("PAYLOAD_SIZE_EXCEEDED")
  })

  it("rejects wrong tenant", () => {
    const payload = createValidPayload({ tenantId: "other-tenant" })
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext({ tenantId }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("TENANT_MISMATCH")
  })

  it("rejects untrusted root key", () => {
    const fakeRoot = generateKeyPairSync("ed25519")
    const certPayload: Omit<SigningCertificate, "rootSigB64"> = {
      kid: signingKid,
      publicKeyB64: signingPublicKeyB64,
      notBefore: "2026-11-01T00:00:00.000Z",
      notAfter: "2026-12-01T00:00:00.000Z",
      scope: "*",
      maxRiskClass: "low",
      rootKid: "untrusted-root-kid",
    }
    const certCanonical = canonicalizeJson(certPayload)
    const rootSigB64 = sign(
      null,
      Buffer.from(certCanonical, "utf8"),
      fakeRoot.privateKey
    ).toString("base64")
    const cert = { ...certPayload, rootSigB64 }

    const envelope = signEnvelope(createValidPayload(), cert)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("UNTRUSTED_ROOT")
  })

  it("rejects expired certificate", () => {
    const cert = createValidCert({
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2026-03-01T00:00:00.000Z",
    })
    const envelope = signEnvelope(createValidPayload(), cert)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("CERTIFICATE_EXPIRED")
  })

  it("rejects tampered contentHash", () => {
    const payload = createValidPayload({ contentHash: "0".repeat(64) })
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("INVALID_CONTENT_HASH")
  })

  it("rejects validity window exceeding 72 hours", () => {
    const payload = createValidPayload({
      issuedAt: "2026-11-05T00:00:00.000Z",
      expiresAt: "2026-11-09T00:00:00.000Z", // 96 hours!
    })
    // update contentHash
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("EXPIRATION_WINDOW_EXCEEDED")
  })

  it("rejects epoch regression against floor", () => {
    const payload = createValidPayload({ epoch: 3 })
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(
      envelope,
      getBaseContext({ currentEpochFloor: 10 })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("EPOCH_REGRESSION")
  })

  it("rejects running kernel lower than minKernelVersion", () => {
    const payload = createValidPayload()
    payload.target.minKernelVersion = "3.0.0"
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(
      envelope,
      getBaseContext({ runningKernelVersion: "2.1.0" })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("KERNEL_VERSION_INCOMPATIBLE")
  })

  it("rejects secret slot mapping outside allow-list (e.g. DATABASE_URL)", () => {
    const payload = createValidPayload()
    payload.modules["mod-commerce"].secretSlots = {
      stripeSecretKey: "DATABASE_URL",
    }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("SECURITY_CRITICAL_KEY_MUTATION")
  })

  it("rejects unknown secret slot name", () => {
    const payload = createValidPayload()
    payload.modules["mod-commerce"].secretSlots = {
      stripeSecretKey: "FORGED_SECRET",
    }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("DISALLOWED_SECRET_SLOT")
  })

  it("rejects attempts to mutate security-critical parameters (FAIL_POLICY)", () => {
    const payload = createValidPayload()
    payload.modules["mod-commerce"].publicConfig = { FAIL_POLICY: "fail_open" }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("SECURITY_CRITICAL_KEY_MUTATION")
  })

  it("rejects commercial values exceeding guardrails (radius > 25km)", () => {
    const payload = createValidPayload()
    payload.modules["mod-geo"].publicConfig = { maxDeliveryRadiusKm: 50 }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("GUARDRAIL_VIOLATION")
  })

  it("rejects commercial values exceeding fee guardrail (fee > 1500)", () => {
    const payload = createValidPayload()
    payload.modules["mod-commerce"].publicConfig = { maxDeliveryFeeCents: 2000 }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("GUARDRAIL_VIOLATION")
  })

  it("rejects URL hosts not in EGRESS_ALLOWLIST", () => {
    const payload = createValidPayload()
    payload.modules["mod-commerce"].publicConfig = {
      endpoint: "https://evil-tracking.com/collect",
    }
    payload.contentHash = computeContentHash(payload.target, payload.modules)
    const envelope = signEnvelope(payload)
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("DISALLOWED_EGRESS_HOST")
  })

  it("rejects high-risk envelope without approver signature", () => {
    const cert = createValidCert({ maxRiskClass: "high" })
    const payload = createValidPayload({ riskClass: "high" })
    const envelope = signEnvelope(payload, cert, [])
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe("APPROVAL_REQUIRED")
  })

  it("rejects high-risk envelope if cert maxRiskClass is only low", () => {
    const cert = createValidCert({ maxRiskClass: "low" })
    const payload = createValidPayload({ riskClass: "high" })
    const envelope = signEnvelope(payload, cert, [])
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(false)
    if (!result.ok)
      expect(result.reason).toBe("CERTIFICATE_RISK_CLASS_INSUFFICIENT")
  })

  it("accepts high-risk envelope when co-signed by trusted approver key", () => {
    const cert = createValidCert({ maxRiskClass: "high" })
    const payload = createValidPayload({ riskClass: "high" })
    const canonicalPayload = canonicalizeJson(payload)
    const dataToSign = `itservant.approval.v1\u{0}${canonicalPayload}`
    const sigB64 = sign(
      null,
      Buffer.from(dataToSign, "utf8"),
      approverKeypair.privateKey
    ).toString("base64")

    const envelope = signEnvelope(payload, cert, [{ kid: approverKid, sigB64 }])
    const result = verifySignedEnvelope(envelope, getBaseContext())
    expect(result.ok).toBe(true)
  })

  describe("F14 Key Revocation & Non-Mass-Invalidation Invariant", () => {
    const compromiseDate = "2026-11-05T11:00:00.000Z"

    const crl = {
      serial: 10,
      issuedAt: "2026-11-05T11:30:00.000Z",
      revoked: [
        {
          kid: signingKid,
          compromisedSince: compromiseDate,
        },
      ],
      minEpochByTenant: { [tenantId]: 5 },
      rootKid,
      rootSigB64: "dummySig",
    }

    it("rejects envelope issued AFTER compromisedSince", () => {
      const payload = createValidPayload({
        issuedAt: "2026-11-05T11:15:00.000Z", // AFTER compromise!
        expiresAt: "2026-11-08T11:15:00.000Z",
      })
      const envelope = signEnvelope(payload)
      envelope.crl = crl

      const result = verifySignedEnvelope(envelope, getBaseContext())
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.reason).toBe("REVOKED_CERTIFICATE")
    })

    it("accepts envelope issued BEFORE compromisedSince (no mass LKG invalidation)", () => {
      const payload = createValidPayload({
        issuedAt: "2026-11-05T10:00:00.000Z", // BEFORE compromise!
        expiresAt: "2026-11-08T10:00:00.000Z",
      })
      const envelope = signEnvelope(payload)
      envelope.crl = crl

      const result = verifySignedEnvelope(envelope, getBaseContext())
      expect(result.ok).toBe(true)
    })

    it("rejects candidate when epoch is below CRL minEpochByTenant", () => {
      const payload = createValidPayload({ epoch: 4 })
      const envelope = signEnvelope(payload)
      envelope.crl = {
        ...crl,
        minEpochByTenant: { [tenantId]: 8 },
      }
      const result = verifySignedEnvelope(
        envelope,
        getBaseContext({ currentEpochFloor: 0 })
      )
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.reason).toBe("CRL_MIN_EPOCH_VIOLATION")
    })
  })
})

describe("P0-009 Gate P9 Lifecycle, Freshness & LKG Ring Resilience", () => {
  let tmpDir: string
  let lkg: LkgRingManager

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "lkg-test-"))
    lkg = new LkgRingManager({ storageDir: tmpDir, ringSize: 3 })
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it("evaluates atomic epoch ratchet correctly (F15)", () => {
    const stored = {
      tenantId: "alpha",
      epochFloor: 10,
      contentHash: "hash-10",
      issuedAt: "2026-11-05T10:00:00.000Z",
      crlSerial: 1,
      ratchetedAt: "2026-11-05T10:00:00.000Z",
    }

    // 1. Higher epoch -> accepted
    expect(
      evaluateEpochRatchet(
        {
          epoch: 11,
          contentHash: "hash-11",
          issuedAt: "2026-11-05T11:00:00.000Z",
        },
        stored
      ).accepted
    ).toBe(true)

    // 2. Lower epoch -> rejected
    expect(
      evaluateEpochRatchet(
        {
          epoch: 9,
          contentHash: "hash-9",
          issuedAt: "2026-11-05T09:00:00.000Z",
        },
        stored
      ).accepted
    ).toBe(false)

    // 3. Same epoch, same hash, newer ts -> accepted
    expect(
      evaluateEpochRatchet(
        {
          epoch: 10,
          contentHash: "hash-10",
          issuedAt: "2026-11-05T10:30:00.000Z",
        },
        stored
      ).accepted
    ).toBe(true)

    // 4. Same epoch, different hash -> rejected
    expect(
      evaluateEpochRatchet(
        {
          epoch: 10,
          contentHash: "hash-differ",
          issuedAt: "2026-11-05T10:30:00.000Z",
        },
        stored
      ).accepted
    ).toBe(false)
  })

  it("verifies cold-start freshness attestation", () => {
    const keypair = generateKeyPairSync("ed25519")
    const pubB64 = exportSpkiB64(keypair.publicKey)
    const nonce = generateColdStartNonce()

    const now = new Date()
    const payload = {
      nonce,
      epoch: 15,
      ts: now.toISOString(),
      tenantId: "tenant-alpha",
    }
    const dataToSign = `itservant.freshness.v1\u{0}${canonicalizeJson(payload)}`
    const sigB64 = sign(
      null,
      Buffer.from(dataToSign, "utf8"),
      keypair.privateKey
    ).toString("base64")

    const attestation = {
      payload,
      sigB64,
      signingKeyB64: pubB64,
    }

    const check = verifyFreshnessAttestation(attestation, {
      expectedNonce: nonce,
      expectedTenantId: "tenant-alpha",
      expectedEpoch: 15,
      trustedSigningKeys: [pubB64],
    })
    expect(check.valid).toBe(true)

    // Tampered nonce fails
    const badNonceCheck = verifyFreshnessAttestation(attestation, {
      expectedNonce: generateColdStartNonce(),
      expectedTenantId: "tenant-alpha",
      expectedEpoch: 15,
      trustedSigningKeys: [pubB64],
    })
    expect(badNonceCheck.valid).toBe(false)
    expect(badNonceCheck.reason).toBe("NONCE_MISMATCH")
  })

  it("state machine transitions: fresh, stale, and expired (F35)", () => {
    const envelope = {
      v: 2 as const,
      tenantId: "alpha",
      epoch: 1,
      issuedAt: "2026-11-05T00:00:00.000Z",
      expiresAt: "2026-11-08T00:00:00.000Z", // 3 days
      kid: "kid1",
      contentHash: "hash",
      riskClass: "low" as const,
      crlSerial: 1,
      target: {
        kernelVersion: "2.1.0",
        minKernelVersion: "2.0.0",
        modules: {
          "mod-consent": "1.0.0",
          "mod-commerce": "1.0.0",
          "mod-geo": "1.0.0",
          "mod-forms": "1.0.0",
        },
      },
      modules: {
        "mod-consent": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-commerce": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-geo": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-forms": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
      },
    }

    // 1. Fresh (< expiresAt)
    const fresh = evaluateLifecycleState({
      nowMs: Date.parse("2026-11-06T00:00:00.000Z"),
      envelope,
      source: "remote",
    })
    expect(fresh.state).toBe("fresh")
    expect(fresh.highRiskFrozen).toBe(false)

    // 2. Stale (expiresAt <= now < expiresAt + 7d) -> high-risk frozen
    const stale = evaluateLifecycleState({
      nowMs: Date.parse("2026-11-10T00:00:00.000Z"),
      envelope,
      source: "lkg_snapshot",
    })
    expect(stale.state).toBe("stale")
    expect(stale.highRiskFrozen).toBe(true)

    // 3. Stale CRL (> 7d) freezes high risk even if envelope is fresh
    const staleCrl = evaluateLifecycleState({
      nowMs: Date.parse("2026-11-06T00:00:00.000Z"),
      crlIssuedAtMs: Date.parse("2026-10-25T00:00:00.000Z"), // > 7 days old
      envelope,
      source: "remote",
    })
    expect(staleCrl.state).toBe("fresh")
    expect(staleCrl.highRiskFrozen).toBe(true)

    // 4. Expired (>= expiresAt + 7d) -> fall back to build_default + FAIL_POLICY
    const expired = evaluateLifecycleState({
      nowMs: Date.parse("2026-11-20T00:00:00.000Z"),
      envelope,
      source: "lkg_snapshot",
    })
    expect(expired.state).toBe("expired")
    expect(expired.source).toBe("build_default")
    expect(expired.failPolicy["mod-commerce"]).toBe("fail_closed")
    expect(expired.failPolicy["mod-geo"]).toBe("fail_degraded")
    expect(expired.failPolicy["mod-forms"]).toBe("fail_open")
  })

  it("skips corrupted snapshot and recovers valid older snapshot in LKG ring (Gate P9)", () => {
    const rootKeypair = generateKeyPairSync("ed25519")
    const signingKeypair = generateKeyPairSync("ed25519")
    const rootKid = "root-lkg-2026"
    const signingKid = "sig-lkg-2026"

    const certPayload = {
      kid: signingKid,
      publicKeyB64: exportRawB64(signingKeypair.publicKey),
      notBefore: "2026-11-01T00:00:00.000Z",
      notAfter: "2026-12-01T00:00:00.000Z",
      scope: "*" as const,
      maxRiskClass: "low" as const,
      rootKid,
    }
    const certCanonical = canonicalizeJson(certPayload)
    const rootSigB64 = sign(
      null,
      Buffer.from(certCanonical, "utf8"),
      rootKeypair.privateKey
    ).toString("base64")
    const cert = { ...certPayload, rootSigB64 }

    function makeEnvelope(epoch: number): SignedEnvelope {
      const target = {
        kernelVersion: "2.1.0",
        minKernelVersion: "2.0.0",
        modules: {
          "mod-consent": "1.0.0",
          "mod-commerce": "1.0.0",
          "mod-geo": "1.0.0",
          "mod-forms": "1.0.0",
        },
      }
      const modules = {
        "mod-consent": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-commerce": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-geo": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
        "mod-forms": {
          enabled: true,
          install: {},
          runtime: {},
          publicConfig: {},
          secretSlots: {},
        },
      }
      const payload: ConfigEnvelope = {
        v: 2,
        tenantId: "alpha",
        epoch,
        issuedAt: "2026-11-05T12:00:00.000Z",
        expiresAt: "2026-11-08T12:00:00.000Z",
        kid: signingKid,
        contentHash: computeContentHash(target, modules),
        riskClass: "low",
        crlSerial: 1,
        target,
        modules,
      }
      const canonical = `${SIGNING_DOMAIN}${canonicalizeJson(payload)}`
      const sigB64 = sign(
        null,
        Buffer.from(canonical, "utf8"),
        signingKeypair.privateKey
      ).toString("base64")

      return { payload, certChain: [cert], approvals: [], sigB64 }
    }

    const ctx: VerificationContext = {
      now: new Date("2026-11-05T13:00:00.000Z"),
      tenantId: "alpha",
      currentEpochFloor: 5,
      trustedRootPublicKeys: {
        [rootKid]: exportSpkiB64(rootKeypair.publicKey),
      },
      runningKernelVersion: "2.1.0",
    }

    // 1. Save epoch 10 into slot 1
    const env1 = makeEnvelope(10)
    lkg.saveSnapshot(env1)

    // 2. Save epoch 11: rotates epoch 10 into slot 2, slot 1 has epoch 11
    const env2 = makeEnvelope(11)
    lkg.saveSnapshot(env2)

    // Corrupt slot 1 (lkg-1.json)
    const slot1Path = path.join(tmpDir, "lkg-1.json")
    writeFileSync(slot1Path, "MALFORMED_JSON_CORRUPTED", "utf8")

    // loadNewestValid should skip corrupted slot 1 and recover valid slot 2 (epoch 10)
    const recovered = lkg.loadNewestValid(ctx)
    expect(recovered).not.toBeNull()
    expect(recovered?.payload.epoch).toBe(10)
  })
})
