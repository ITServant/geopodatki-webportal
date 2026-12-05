/* eslint-disable unicorn/prefer-uint8array-base64 */
import { generateKeyPairSync, sign } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  type ConfigEnvelope,
  type SignedEnvelope,
  type SigningCertificate,
  SIGNING_DOMAIN,
} from "../config/envelope.js"
import type { ConfigStateRecord } from "../config/epoch-ratchet.js"
import type { FreshnessAttestation } from "../config/freshness.js"
import { ConfigLoader, type EpochStore } from "../config/loader.js"
import { canonicalizeJson, computeContentHash } from "../config/verify.js"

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

function toIso(ms: number): string {
  const date = new Date(ms)

  return date.toISOString()
}

describe("P2-001 & P2-008: ConfigLoader 3-Tier Resolution & DB Epoch Ratchet", () => {
  let rootKeypair: ReturnType<typeof generateKeyPairSync>
  let signingKeypair: ReturnType<typeof generateKeyPairSync>
  let rootPublicKeyB64: string
  let signingPublicKeyB64: string
  const rootKid = "root-loader-2026"
  const signingKid = "sig-loader-2026"
  const tenantId = "tenant-alpha"
  let tmpBaseDir: string

  beforeEach(() => {
    rootKeypair = generateKeyPairSync("ed25519")
    signingKeypair = generateKeyPairSync("ed25519")
    rootPublicKeyB64 = exportSpkiB64(rootKeypair.publicKey)
    signingPublicKeyB64 = exportRawB64(signingKeypair.publicKey)
    tmpBaseDir = mkdtempSync(path.join(os.tmpdir(), "config-loader-test-"))
  })

  afterEach(() => {
    rmSync(tmpBaseDir, { recursive: true, force: true })
  })

  function buildValidCert(opts?: {
    maxRiskClass?: "low" | "high"
    scope?: string[]
  }): SigningCertificate {
    const certUnsigned = {
      kid: signingKid,
      publicKeyB64: signingPublicKeyB64,
      notBefore: toIso(Date.now() - 3_600_000),
      notAfter: toIso(Date.now() + 86_400_000),
      scope: opts?.scope ?? [tenantId],
      maxRiskClass: opts?.maxRiskClass ?? ("low" as const),
      rootKid,
    }
    const certCanonical = canonicalizeJson(certUnsigned)
    const rootSigB64 = sign(
      null,
      Buffer.from(certCanonical, "utf8"),
      rootKeypair.privateKey
    ).toString("base64")

    return {
      ...certUnsigned,
      rootSigB64,
    }
  }

  function buildSignedEnvelope(opts?: {
    epoch?: number
    issuedAt?: string
    expiresAt?: string
    tenant?: string
    riskClass?: "low" | "high"
    tamperContent?: boolean
    tamperSig?: boolean
  }): SignedEnvelope {
    const cert = buildValidCert({ maxRiskClass: opts?.riskClass ?? "low" })
    const now = Date.now()
    const issuedAt = opts?.issuedAt ?? toIso(now)
    const expiresAt = opts?.expiresAt ?? toIso(now + 48 * 3_600_000)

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
        runtime: { orderingPaused: false },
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
    const payload: ConfigEnvelope = {
      v: 2,
      tenantId: opts?.tenant ?? tenantId,
      epoch: opts?.epoch ?? 1,
      issuedAt,
      expiresAt,
      kid: signingKid,
      contentHash: opts?.tamperContent ? "00".repeat(32) : contentHash,
      riskClass: opts?.riskClass ?? "low",
      crlSerial: 0,
      target,
      modules,
    }

    const payloadCanonical = `${SIGNING_DOMAIN}${canonicalizeJson(payload)}`
    let sigB64 = sign(
      null,
      Buffer.from(payloadCanonical, "utf8"),
      signingKeypair.privateKey
    ).toString("base64")
    if (opts?.tamperSig) {
      sigB64 = Buffer.from(
        "bad-signature-content-bytes-padding-to-length-80-minimum"
      ).toString("base64")
    }

    return {
      payload,
      certChain: [cert],
      approvals: [],
      sigB64,
    }
  }

  function buildAttestation(
    nonce: string,
    epoch: number,
    tenant = tenantId
  ): FreshnessAttestation {
    const payload = {
      nonce,
      epoch,
      ts: toIso(Date.now()),
      tenantId: tenant,
    }
    const canonical = `itservant.freshness.v1\u{0}${canonicalizeJson(payload)}`
    const sigB64 = sign(
      null,
      Buffer.from(canonical, "utf8"),
      rootKeypair.privateKey
    ).toString("base64")

    return {
      payload,
      sigB64,
      signingKeyB64: rootPublicKeyB64,
    }
  }

  it("resolves Tier 1 remote envelope on 200 OK and stores to LKG ring", async () => {
    const envelope = buildSignedEnvelope({ epoch: 5 })
    const fetchMock = vi.fn().mockImplementation(async (urlStr: string) => {
      const url = new URL(urlStr)
      const nonce = url.searchParams.get("nonce") ?? ""
      const attestation = buildAttestation(nonce, 5)

      return {
        ok: true,
        status: 200,
        headers: new Headers({ etag: '"etag-epoch-5"' }),
        json: async () => ({ envelope, attestation }),
      }
    })

    const storageDir = path.join(tmpBaseDir, "replica-1")
    const loader = new ConfigLoader({
      tenantId,
      endpoint: "https://control-plane.internal",
      storageDir,
      fetchFn: fetchMock as unknown as typeof fetch,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })

    const state = await loader.resolveConfig()
    expect(state.state).toBe("fresh")
    expect(state.source).toBe("remote")
    expect(state.activeEnvelope?.epoch).toBe(5)

    const lkgSnapshot = loader["lkgManager"].loadNewestValid({
      tenantId,
      currentEpochFloor: 0,
      runningKernelVersion: "2.1.0",
      trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
    })
    expect(lkgSnapshot?.payload.epoch).toBe(5)
  })

  it("supports ETag 304 Not Modified without re-downloading envelope", async () => {
    const envelope = buildSignedEnvelope({ epoch: 5 })
    let callCount = 0
    const fetchMock = vi
      .fn()
      .mockImplementation(async (urlStr: string, init?: RequestInit) => {
        callCount++
        if (callCount === 1) {
          const url = new URL(urlStr)
          const nonce = url.searchParams.get("nonce") ?? ""

          return {
            ok: true,
            status: 200,
            headers: new Headers({ etag: '"etag-5"' }),
            json: async () => ({
              envelope,
              attestation: buildAttestation(nonce, 5),
            }),
          }
        }
        expect(
          (init?.headers as Record<string, string>)?.["If-None-Match"]
        ).toBe('"etag-5"')

        return {
          ok: true,
          status: 304,
          headers: new Headers(),
          json: async () => ({}),
        }
      })

    const loader = new ConfigLoader({
      tenantId,
      endpoint: "https://control-plane.internal",
      storageDir: path.join(tmpBaseDir, "replica-1"),
      fetchFn: fetchMock as unknown as typeof fetch,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })

    const first = await loader.resolveConfig()
    expect(first.state).toBe("fresh")

    const second = await loader.resolveConfig()
    expect(second.state).toBe("fresh")
    expect(second.activeEnvelope?.epoch).toBe(5)
    expect(callCount).toBe(2)
  })

  it("Gate P9: smoothly falls back to Tier 2 (LKG) when remote returns 500 error", async () => {
    const storageDir = path.join(tmpBaseDir, "replica-lkg")
    const lkgEnvelope = buildSignedEnvelope({ epoch: 3 })

    const loaderSeed = new ConfigLoader({
      tenantId,
      storageDir,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })
    loaderSeed["lkgManager"].saveSnapshot(lkgEnvelope)

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: new Headers(),
      json: async () => ({}),
    })

    const loader = new ConfigLoader({
      tenantId,
      endpoint: "https://control-plane.internal",
      storageDir,
      fetchFn: fetchMock as unknown as typeof fetch,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })

    const state = await loader.resolveConfig()
    expect(state.source).toBe("lkg_snapshot")
    expect(state.state).toBe("fresh")
    expect(state.activeEnvelope?.epoch).toBe(3)
  })

  it("Gate P9: detects stale LKG snapshot and fires onStaleAlert", async () => {
    const storageDir = path.join(tmpBaseDir, "replica-stale")
    const staleEnvelope = buildSignedEnvelope({
      epoch: 2,
      issuedAt: toIso(Date.now() - 48 * 3_600_000),
      expiresAt: toIso(Date.now() - 2 * 3_600_000),
    })

    const staleAlertSpy = vi.fn()
    const loader = new ConfigLoader({
      tenantId,
      storageDir,
      alerts: { onStaleAlert: staleAlertSpy },
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })
    loader["lkgManager"].saveSnapshot(staleEnvelope)

    const state = await loader.resolveConfig()
    expect(state.source).toBe("lkg_snapshot")
    expect(state.state).toBe("stale")
    expect(state.highRiskFrozen).toBe(true)
    expect(staleAlertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, epoch: 2 })
    )
  })

  it("Gate P9: falls back to Tier 3 (build_default) when LKG is older than 7 days (expired)", async () => {
    const storageDir = path.join(tmpBaseDir, "replica-expired")
    const expiredEnvelope = buildSignedEnvelope({
      epoch: 1,
      issuedAt: toIso(Date.now() - 10 * 24 * 3_600_000),
      expiresAt: toIso(Date.now() - 8 * 24 * 3_600_000),
    })

    const expiredAlertSpy = vi.fn()
    const loader = new ConfigLoader({
      tenantId,
      storageDir,
      alerts: { onExpiredAlert: expiredAlertSpy },
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })
    loader["lkgManager"].saveSnapshot(expiredEnvelope)

    const state = await loader.resolveConfig()
    expect(state.source).toBe("build_default")
    expect(state.state).toBe("expired")
    expect(state.activeEnvelope).toBeNull()
    expect(state.failPolicy["mod-commerce"]).toBe("fail_closed")
    expect(expiredAlertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId })
    )
  })

  it("P2-008: anchors epoch floor to shared database across replicas and blocks rollback", async () => {
    const dbRecord: { value: ConfigStateRecord | null } = { value: null }
    const epochStore: EpochStore = {
      getFloor: async (t: string) => (t === tenantId ? dbRecord.value : null),
      advanceFloor: async (t, epoch, contentHash, issuedAt, crlSerial) => {
        if (t === tenantId) {
          dbRecord.value = {
            tenantId: t,
            epochFloor: epoch,
            contentHash,
            issuedAt,
            crlSerial: crlSerial ?? 0,
            ratchetedAt: toIso(Date.now()),
          }

          return true
        }

        return false
      },
    }

    const dir1 = path.join(tmpBaseDir, "replica-a")
    const dir2 = path.join(tmpBaseDir, "replica-b")

    const env10 = buildSignedEnvelope({ epoch: 10 })
    const fetchA = vi.fn().mockImplementation(async (urlStr: string) => {
      const url = new URL(urlStr)

      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          envelope: env10,
          attestation: buildAttestation(
            url.searchParams.get("nonce") ?? "",
            10
          ),
        }),
      }
    })

    const replicaA = new ConfigLoader({
      tenantId,
      endpoint: "https://control-plane.internal",
      storageDir: dir1,
      epochStore,
      fetchFn: fetchA as unknown as typeof fetch,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })

    const stateA = await replicaA.resolveConfig()
    expect(stateA.activeEnvelope?.epoch).toBe(10)
    expect(dbRecord.value?.epochFloor).toBe(10)

    const env9 = buildSignedEnvelope({ epoch: 9 })
    const fetchB = vi.fn().mockImplementation(async (urlStr: string) => {
      const url = new URL(urlStr)

      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          envelope: env9,
          attestation: buildAttestation(url.searchParams.get("nonce") ?? "", 9),
        }),
      }
    })

    const replicaB = new ConfigLoader({
      tenantId,
      endpoint: "https://control-plane.internal",
      storageDir: dir2,
      epochStore,
      fetchFn: fetchB as unknown as typeof fetch,
      verificationContext: {
        tenantId,
        currentEpochFloor: 0,
        runningKernelVersion: "2.1.0",
        trustedRootPublicKeys: { [rootKid]: rootPublicKeyB64 },
      },
    })

    const stateB = await replicaB.resolveConfig()
    expect(stateB.source).toBe("build_default")
    expect(dbRecord.value?.epochFloor).toBe(10)
  })
})
