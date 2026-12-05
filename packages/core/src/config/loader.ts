import { existsSync, mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  type ConfigEnvelope,
  FAIL_POLICY,
  type SignedEnvelope,
} from "./envelope.js"
import {
  type ConfigStateRecord,
  evaluateEpochRatchet,
} from "./epoch-ratchet.js"
import {
  type FreshnessAttestation,
  generateColdStartNonce,
  verifyFreshnessAttestation,
} from "./freshness.js"
import { LkgRingManager } from "./lkg.js"
import {
  type ConfigSource,
  type EvaluatedConfigState,
  evaluateLifecycleState,
} from "./state-machine.js"
import { type VerificationContext, verifySignedEnvelope } from "./verify.js"

export interface EpochStore {
  getFloor: (tenantId: string) => Promise<ConfigStateRecord | null>
  advanceFloor: (
    tenantId: string,
    epoch: number,
    contentHash: string,
    issuedAt: string,
    crlSerial?: number
  ) => Promise<boolean>
}

export interface ConfigLoaderAlerts {
  onStaleAlert?: (details: {
    tenantId: string
    epoch: number
    expiresAt: string
    source: ConfigSource
  }) => void
  onExpiredAlert?: (details: { tenantId: string; reason: string }) => void
}

export interface ConfigLoaderOptions {
  tenantId: string
  endpoint?: string // e.g. https://control-plane.internal
  fetchTimeoutMs?: number // default 3000ms per RFC §4.1.2
  pollIntervalMs?: number // default 60000ms
  storageDir?: string // default /data/config/<replica-id> or tmp directory
  replicaId?: string
  verificationContext: VerificationContext
  epochStore?: EpochStore
  buildMinEpoch?: number
  alerts?: ConfigLoaderAlerts
  fetchFn?: typeof fetch
}

type RemoteFetchOutcome = SignedEnvelope | null | { readonly notModified: true }

export class ConfigLoader {
  private readonly tenantId: string
  private readonly endpoint?: string
  private readonly fetchTimeoutMs: number
  private readonly pollIntervalMs: number
  private readonly storageDir: string
  private readonly verificationContext: VerificationContext
  private readonly epochStore?: EpochStore
  private readonly buildMinEpoch: number
  private readonly alerts: ConfigLoaderAlerts
  private readonly fetchFn: typeof fetch
  private readonly lkgManager: LkgRingManager

  private activeState: EvaluatedConfigState
  private lastETag: string | null = null
  private inFlightResolution: Promise<EvaluatedConfigState> | null = null
  private pollTimeout: NodeJS.Timeout | null = null
  private isPolling = false
  private readonly stateListeners: ((state: EvaluatedConfigState) => void)[] =
    []

  constructor(opts: ConfigLoaderOptions) {
    this.tenantId = opts.tenantId
    this.endpoint = opts.endpoint
    this.fetchTimeoutMs = opts.fetchTimeoutMs ?? 3000
    this.pollIntervalMs = opts.pollIntervalMs ?? 60_000
    this.verificationContext = opts.verificationContext
    this.epochStore = opts.epochStore
    this.buildMinEpoch = opts.buildMinEpoch ?? 0
    this.alerts = opts.alerts ?? {}
    this.fetchFn = opts.fetchFn ?? fetch

    const replicaId = opts.replicaId ?? "replica-default"
    this.storageDir = opts.storageDir ?? path.join("/data/config", replicaId)

    if (!existsSync(this.storageDir)) {
      try {
        mkdirSync(this.storageDir, { recursive: true })
      } catch {
        this.storageDir = path.join(
          os.tmpdir(),
          "control-plane-config",
          this.tenantId,
          replicaId
        )
        mkdirSync(this.storageDir, { recursive: true })
      }
    }

    this.lkgManager = new LkgRingManager({
      storageDir: this.storageDir,
      ringSize: 3,
    })

    this.activeState = {
      state: "expired",
      source: "build_default",
      highRiskFrozen: false,
      activeEnvelope: null,
      failPolicy: FAIL_POLICY,
    }
  }

  // -------------------------------------------------------------
  // Private Helper Methods (ordered before public methods)
  // -------------------------------------------------------------

  private async tryTier1Remote(
    nowMs: number
  ): Promise<EvaluatedConfigState | null> {
    if (!this.endpoint) return null

    try {
      const remoteResult = await this.fetchRemoteEnvelope()
      if (!remoteResult) return null

      if ("notModified" in remoteResult) {
        if (this.activeState.activeEnvelope) {
          return evaluateLifecycleState({
            nowMs,
            envelope: this.activeState.activeEnvelope,
            source: "remote",
          })
        }

        return null
      }

      const verified = await this.verifyAndRatchet(remoteResult)
      if (!verified) return null

      this.lkgManager.saveSnapshot(remoteResult)
      const crlIssuedAt = remoteResult.crl?.issuedAt

      return evaluateLifecycleState({
        nowMs,
        crlIssuedAtMs: crlIssuedAt ? Date.parse(crlIssuedAt) : undefined,
        envelope: remoteResult.payload,
        source: "remote",
      })
    } catch {
      return null
    }
  }

  private async tryTier2Lkg(
    nowMs: number
  ): Promise<EvaluatedConfigState | null> {
    try {
      const lkgEnvelope = this.lkgManager.loadNewestValid(
        this.verificationContext
      )
      if (!lkgEnvelope) return null

      const isRatchetValid = await this.checkEpochFloor(lkgEnvelope)
      if (!isRatchetValid) return null

      const crlIssuedAt = lkgEnvelope.crl?.issuedAt
      const evaluated = evaluateLifecycleState({
        nowMs,
        crlIssuedAtMs: crlIssuedAt ? Date.parse(crlIssuedAt) : undefined,
        envelope: lkgEnvelope.payload,
        source: "lkg_snapshot",
      })

      if (evaluated.state === "stale") {
        this.alerts.onStaleAlert?.({
          tenantId: this.tenantId,
          epoch: lkgEnvelope.payload.epoch,
          expiresAt: lkgEnvelope.payload.expiresAt,
          source: "lkg_snapshot",
        })
      }

      if (evaluated.state !== "expired") {
        return evaluated
      }

      return null
    } catch {
      return null
    }
  }

  private tier3BuildDefault(): EvaluatedConfigState {
    this.alerts.onExpiredAlert?.({
      tenantId: this.tenantId,
      reason:
        "Remote unreachable and no valid, unexpired LKG snapshot available",
    })

    return {
      state: "expired",
      source: "build_default",
      highRiskFrozen: false,
      activeEnvelope: null,
      failPolicy: FAIL_POLICY,
    }
  }

  private async executeThreeTierResolution(): Promise<EvaluatedConfigState> {
    const nowMs = Date.now()

    const tier1 = await this.tryTier1Remote(nowMs)
    if (tier1) return tier1

    const tier2 = await this.tryTier2Lkg(nowMs)
    if (tier2) return tier2

    return this.tier3BuildDefault()
  }

  private async fetchRemoteEnvelope(): Promise<RemoteFetchOutcome> {
    if (!this.endpoint) return null

    const nonce = generateColdStartNonce()
    const url = new URL(
      `/v1/envelopes/${encodeURIComponent(this.tenantId)}`,
      this.endpoint
    )
    url.searchParams.set("nonce", nonce)

    const headers: Record<string, string> = { Accept: "application/json" }
    if (this.lastETag) {
      headers["If-None-Match"] = this.lastETag
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => {
      controller.abort()
    }, this.fetchTimeoutMs)

    try {
      const response = await this.fetchFn(url.href, {
        method: "GET",
        headers,
        signal: controller.signal,
      })

      if (response.status === 304) {
        return { notModified: true }
      }

      if (!response.ok) {
        return null
      }

      const etag = response.headers.get("etag")
      if (etag) this.lastETag = etag

      const data = await response.json()
      const signedEnvelope: SignedEnvelope = data.envelope ?? data

      if (data.attestation) {
        const attestation = data.attestation as FreshnessAttestation
        const isFresh = verifyFreshnessAttestation(attestation, {
          expectedNonce: nonce,
          expectedTenantId: this.tenantId,
          expectedEpoch: signedEnvelope.payload.epoch,
          trustedSigningKeys: Object.values(
            this.verificationContext.trustedRootPublicKeys
          ),
          nowMs: Date.now(),
        })
        if (!isFresh.valid) {
          return null
        }
      }

      return signedEnvelope
    } catch {
      return null
    } finally {
      clearTimeout(timeoutId)
    }
  }

  private async verifyAndRatchet(
    signedEnvelope: SignedEnvelope
  ): Promise<boolean> {
    const verifyResult = verifySignedEnvelope(
      signedEnvelope,
      this.verificationContext
    )
    if (!verifyResult.ok) {
      return false
    }

    const payload = signedEnvelope.payload
    if (payload.tenantId !== this.tenantId) {
      return false
    }

    const stored = this.epochStore
      ? await this.epochStore.getFloor(this.tenantId)
      : null

    const crlMinEpoch =
      signedEnvelope.crl?.minEpochByTenant?.[this.tenantId] ?? 0
    const ratchetResult = evaluateEpochRatchet(
      {
        epoch: payload.epoch,
        contentHash: payload.contentHash,
        issuedAt: payload.issuedAt,
      },
      stored,
      Math.max(this.buildMinEpoch, crlMinEpoch)
    )

    if (!ratchetResult.accepted) {
      return false
    }

    if (this.epochStore) {
      await this.epochStore.advanceFloor(
        this.tenantId,
        payload.epoch,
        payload.contentHash,
        payload.issuedAt,
        signedEnvelope.crl?.serial
      )
    }

    return true
  }

  private async checkEpochFloor(
    signedEnvelope: SignedEnvelope
  ): Promise<boolean> {
    const payload = signedEnvelope.payload
    if (payload.tenantId !== this.tenantId) return false

    const stored = this.epochStore
      ? await this.epochStore.getFloor(this.tenantId)
      : null

    const crlMinEpoch =
      signedEnvelope.crl?.minEpochByTenant?.[this.tenantId] ?? 0
    const ratchetResult = evaluateEpochRatchet(
      {
        epoch: payload.epoch,
        contentHash: payload.contentHash,
        issuedAt: payload.issuedAt,
      },
      stored,
      Math.max(this.buildMinEpoch, crlMinEpoch)
    )

    return ratchetResult.accepted
  }

  private updateActiveState(newState: EvaluatedConfigState): void {
    this.activeState = newState
    for (const listener of this.stateListeners) {
      try {
        listener(newState)
      } catch {
        // ignore listener errors
      }
    }
  }

  // -------------------------------------------------------------
  // Public Interface Methods
  // -------------------------------------------------------------

  public getActiveState(): EvaluatedConfigState {
    return this.activeState
  }

  public getActiveEnvelope(): ConfigEnvelope | null {
    return this.activeState.activeEnvelope
  }

  public onStateChange(
    listener: (state: EvaluatedConfigState) => void
  ): () => void {
    this.stateListeners.push(listener)

    return () => {
      const idx = this.stateListeners.indexOf(listener)
      if (idx !== -1) this.stateListeners.splice(idx, 1)
    }
  }

  public async resolveConfig(): Promise<EvaluatedConfigState> {
    if (this.inFlightResolution) {
      return this.inFlightResolution
    }

    this.inFlightResolution = this.executeThreeTierResolution()
    try {
      const result = await this.inFlightResolution
      this.updateActiveState(result)

      return result
    } finally {
      this.inFlightResolution = null
    }
  }

  public startPolling(): void {
    if (this.isPolling) return
    this.isPolling = true

    const poll = async () => {
      if (!this.isPolling) return
      try {
        await this.resolveConfig()
      } catch {
        // resolution errors are caught inside resolveConfig
      }

      if (this.isPolling) {
        const jitter = (Math.random() - 0.5) * 0.2 * this.pollIntervalMs
        const nextDelay = Math.max(1000, this.pollIntervalMs + jitter)
        this.pollTimeout = setTimeout(poll, nextDelay)
      }
    }

    void poll()
  }

  public stopPolling(): void {
    this.isPolling = false
    if (this.pollTimeout) {
      clearTimeout(this.pollTimeout)
      this.pollTimeout = null
    }
  }
}

export function readDisabledSubscribersEnv(): string | undefined {
  return typeof process !== "undefined"
    ? process.env.IT_SERVANT_DISABLE_SUBSCRIBERS
    : undefined
}

const BRAND_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/

export function normalizeBrandId(raw: string): string {
  const normalized = raw.trim().toLowerCase()

  if (!BRAND_ID_RE.test(normalized)) {
    throw new Error(
      `Invalid brandId "${raw}": must match /^[a-z0-9][a-z0-9_-]{1,63}$/ after trim+lowercase`
    )
  }

  return normalized
}
