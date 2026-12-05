import type { ConsentPolicy } from "./consent-policy.js"
import type { ConsentAuditRecord } from "./consent-state.js"
import {
  parseSignedConsentCookie,
  SECURE_CONSENT_COOKIE_NAME,
} from "./cookie.js"

export interface ConsentAuditStore {
  getAuditRecord: (id: string) => Promise<ConsentAuditRecord | null>
}

interface CacheEntry {
  withdrawn: boolean
  cachedAt: number
}

export class ConsentVerifier {
  private readonly store: ConsentAuditStore
  private readonly secret: string
  private readonly cacheTtlMs: number
  private readonly cache = new Map<string, CacheEntry>()

  constructor(opts: {
    store: ConsentAuditStore
    secret: string
    cacheTtlMs?: number
  }) {
    this.store = opts.store
    this.secret = opts.secret
    this.cacheTtlMs = opts.cacheTtlMs ?? 30_000 // <= 30s cache TTL (F27)
  }

  public invalidateCache(recordId: string): void {
    this.cache.delete(recordId)
  }

  public async verifyConsentForEgress(params: {
    cookieHeader?: string
    policy: ConsentPolicy
    purpose: "marketing" | "analytics"
    now: Date
  }): Promise<boolean> {
    const { cookieHeader, policy, purpose, now } = params

    if (!cookieHeader) {
      return false
    }

    // 1. Extract cookie value
    const match = cookieHeader.match(
      new RegExp(String.raw`(?:^|;\s*)${SECURE_CONSENT_COOKIE_NAME}=([^;]*)`)
    )
    if (!match?.[1]) {
      return false
    }

    const rawCookie = decodeURIComponent(match[1])

    // 2. Cryptographic signature check
    const state = parseSignedConsentCookie(rawCookie, this.secret)
    if (!state) {
      return false
    }

    // 3. Expiration check (> 6 months or expired)
    const expiryDate = new Date(state.expiresAt)
    const expiresAt = expiryDate.getTime()
    if (expiresAt <= now.getTime()) {
      return false
    }

    // 4. Purpose-specific opt-in check
    if (purpose === "marketing" && !state.marketing) {
      return false
    }

    if (
      purpose === "analytics" &&
      !policy.analyticsExemptFromOptIn &&
      !state.analytics
    ) {
      return false
    }

    // 5. DB-verified withdrawal check with <= 30s cache (F27)
    const nowMs = now.getTime()
    const cached = this.cache.get(state.consentRecordId)
    if (cached && nowMs - cached.cachedAt < this.cacheTtlMs) {
      return !cached.withdrawn
    }

    const auditRecord = await this.store.getAuditRecord(state.consentRecordId)
    if (!auditRecord) {
      return false
    }

    const isWithdrawn = auditRecord.withdrawnAt !== null
    this.cache.set(state.consentRecordId, {
      withdrawn: isWithdrawn,
      cachedAt: nowMs,
    })

    return !isWithdrawn
  }
}
