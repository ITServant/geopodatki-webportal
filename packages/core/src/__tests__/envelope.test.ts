/* eslint-disable unicorn/prefer-uint8array-base64 */
import { generateKeyPairSync, sign } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  type ConfigEnvelope,
  type SignedEnvelope,
  type SigningCertificate,
  SIGNING_DOMAIN,
} from "../config/envelope.js"
import {
  canonicalizeJson,
  computeContentHash,
  verifySignedEnvelope,
} from "../config/verify.js"

function generateTestEd25519() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const rawPublic = publicKey
    .export({ type: "spki", format: "der" })
    .subarray(12) // extract raw 32 bytes from Ed25519 SPKI

  return {
    rawPublicKeyB64: rawPublic.toString("base64"),
    privateKey,
  }
}

describe("ConfigEnvelope Verification & Cryptographic Guarantees", () => {
  const root = generateTestEd25519()
  const signer = generateTestEd25519()
  const tenantId = "tenant-alpha"
  const now = new Date("2026-11-05T12:00:00Z")

  // Generate certificate signed by root
  const certData = {
    kid: "signer-key-001",
    publicKeyB64: signer.rawPublicKeyB64,
    notBefore: "2026-11-01T00:00:00Z",
    notAfter: "2026-12-01T00:00:00Z",
    scope: "*" as const,
    maxRiskClass: "high" as const,
    rootKid: "root-key-001",
  }
  const certCanonical = canonicalizeJson(certData)
  const certSig = sign(
    null,
    Buffer.from(certCanonical),
    root.privateKey
  ).toString("base64")

  const cert: SigningCertificate = {
    ...certData,
    rootSigB64: certSig,
  }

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

  const contentHash = computeContentHash(target, modules)

  const payload: ConfigEnvelope = {
    v: 2,
    tenantId,
    epoch: 10,
    issuedAt: "2026-11-05T11:00:00Z",
    expiresAt: "2026-11-06T11:00:00Z",
    kid: cert.kid,
    contentHash,
    riskClass: "low",
    crlSerial: 1,
    target,
    modules,
  }

  const payloadCanonical = `${SIGNING_DOMAIN}${canonicalizeJson(payload)}`
  const envelopeSig = sign(
    null,
    Buffer.from(payloadCanonical),
    signer.privateKey
  ).toString("base64")

  const signedEnvelope: SignedEnvelope = {
    payload,
    certChain: [cert],
    sigB64: envelopeSig,
    approvals: [],
  }

  const baseContext = {
    now,
    tenantId,
    currentEpochFloor: 5,
    trustedRootPublicKeys: {
      "root-key-001": root.rawPublicKeyB64,
    },
    runningKernelVersion: "2.1.0",
  }

  it("successfully verifies a valid Ed25519 signed envelope", () => {
    const res = verifySignedEnvelope(signedEnvelope, baseContext)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.envelope.epoch).toBe(10)
    }
  })

  it("rejects envelope when payload is tampered", () => {
    const tampered = {
      ...signedEnvelope,
      payload: {
        ...signedEnvelope.payload,
        epoch: 11, // tampered epoch
      },
    }
    const res = verifySignedEnvelope(tampered, baseContext)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.reason).toBe("INVALID_ENVELOPE_SIGNATURE")
    }
  })

  it("rejects envelope when epoch regresses below epoch floor (anti-rollback)", () => {
    const regressed = {
      ...baseContext,
      currentEpochFloor: 15, // floor higher than envelope epoch (10)
    }
    const res = verifySignedEnvelope(signedEnvelope, regressed)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.reason).toBe("EPOCH_REGRESSION")
    }
  })

  it("rejects envelope when tenant ID does not match", () => {
    const wrongTenant = {
      ...baseContext,
      tenantId: "tenant-beta",
    }
    const res = verifySignedEnvelope(signedEnvelope, wrongTenant)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.reason).toBe("TENANT_MISMATCH")
    }
  })

  it("rejects envelope signed by untrusted root", () => {
    const wrongRoot = {
      ...baseContext,
      trustedRootPublicKeys: {
        "other-root": root.rawPublicKeyB64,
      },
    }
    const res = verifySignedEnvelope(signedEnvelope, wrongRoot)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.reason).toBe("UNTRUSTED_ROOT")
    }
  })
})
