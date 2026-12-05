import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import {
  type ConsentPolicy,
  ConsentPolicySchema,
} from "../domain/consent-policy.js"
import {
  type ConsentAuditRecord,
  ConsentAuditRecordSchema,
  type ConsentState,
  ConsentStateSchema,
} from "../domain/consent-state.js"
import {
  createClientConsentMirror,
  createSignedConsentCookie,
  parseSignedConsentCookie,
  SECURE_CONSENT_COOKIE_NAME,
} from "../domain/cookie.js"
import { type ConsentAuditStore, ConsentVerifier } from "../domain/verifier.js"
import { SpyTelemetrySink } from "../ports/telemetry-sink.js"

class MockAuditStore implements ConsentAuditStore {
  public records = new Map<string, ConsentAuditRecord>()
  public queryCount = 0

  async getAuditRecord(id: string): Promise<ConsentAuditRecord | null> {
    this.queryCount++

    return this.records.get(id) ?? null
  }
}

describe("mod-consent Core Contracts (P0-006)", () => {
  describe("ConsentPolicySchema", () => {
    it("validates strict-eu policy fixture from qa/fixtures", () => {
      const filePath = path.resolve(
        __dirname,
        "../../../../qa/fixtures/consent-policy.strict-eu.json"
      )
      const raw = JSON.parse(readFileSync(filePath, "utf8"))
      const result = ConsentPolicySchema.safeParse(raw)
      expect(result.success).toBe(true)
    })

    it("validates cnil-exempt policy fixture from qa/fixtures", () => {
      const filePath = path.resolve(
        __dirname,
        "../../../../qa/fixtures/consent-policy.cnil-exempt.json"
      )
      const raw = JSON.parse(readFileSync(filePath, "utf8"))
      const result = ConsentPolicySchema.safeParse(raw)
      expect(result.success).toBe(true)
    })

    it("validates strict-eu policy fixture", () => {
      const policy = {
        id: "policy-strict-eu",
        version: "2026.1",
        mode: "strict-eu",
        analyticsExemptFromOptIn: false,
        allowedStorageKeys: {
          essential: ["NEXT_LOCALE", "session_id"],
          analytics: [],
          marketing: [],
        },
        retentionDays: 180,
      }
      expect(ConsentPolicySchema.safeParse(policy).success).toBe(true)
    })

    it("validates cnil-exempt policy fixture", () => {
      const policy = {
        id: "policy-cnil-exempt",
        version: "2026.1",
        mode: "cnil-exempt",
        analyticsExemptFromOptIn: true,
        allowedStorageKeys: {
          essential: ["NEXT_LOCALE"],
        },
        retentionDays: 365,
      }
      expect(ConsentPolicySchema.safeParse(policy).success).toBe(true)
    })
  })

  describe("ConsentStateSchema", () => {
    it("validates consent state with essential true", () => {
      const state = {
        schemaVersion: 2,
        consentRecordId: "33333333-3333-4333-a333-333333333333",
        essential: true,
        analytics: true,
        marketing: false,
        issuedAt: "2026-11-05T12:00:00Z",
        expiresAt: "2027-05-05T12:00:00Z",
        policyId: "policy-strict-eu",
        configEpoch: 1,
      }
      expect(ConsentStateSchema.safeParse(state).success).toBe(true)
    })

    it("rejects consent state when essential is false", () => {
      const invalid = {
        schemaVersion: 2,
        consentRecordId: "33333333-3333-4333-a333-333333333333",
        essential: false, // Invariant: essential cannot be opted out
        analytics: false,
        marketing: false,
        issuedAt: "2026-11-05T12:00:00Z",
        expiresAt: "2027-05-05T12:00:00Z",
        policyId: "policy-strict-eu",
        configEpoch: 1,
      }
      expect(ConsentStateSchema.safeParse(invalid).success).toBe(false)
    })
  })

  describe("ConsentAuditRecordSchema", () => {
    it("validates append-only immutable consent audit record", () => {
      const record = {
        id: "44444444-4444-4444-a444-444444444444",
        ipHash:
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        userAgent: "Mozilla/5.0 (Playwright Test Runner)",
        consentVersion: "2026.1",
        purposes: { essential: true, analytics: false, marketing: false },
        configEpoch: 1,
        withdrawnAt: null,
        createdAt: "2026-11-05T12:00:00Z",
      }
      expect(ConsentAuditRecordSchema.safeParse(record).success).toBe(true)
    })
  })

  describe("TelemetrySink & Gate P6 Short-Circuit Verification", () => {
    it("dispatches telemetry when consent includes marketing", async () => {
      const sink = new SpyTelemetrySink()
      const event = {
        name: "LeadGenerated",
        payload: { value: 100 },
        timestamp: new Date(),
      }
      const consent = {
        schemaVersion: 2 as const,
        consentRecordId: "33333333-3333-4333-a333-333333333333",
        essential: true as const,
        analytics: true,
        marketing: true,
        issuedAt: "2026-11-05T12:00:00Z",
        expiresAt: "2027-05-05T12:00:00Z",
        policyId: "policy-strict-eu",
        configEpoch: 1,
      }

      const dispatched = await sink.dispatch(event, consent)
      expect(dispatched).toBe(true)
      expect(sink.events.length).toBe(1)
      expect(sink.events[0]?.name).toBe("LeadGenerated")
    })

    it("short-circuits (0 events) when consent is null", async () => {
      const sink = new SpyTelemetrySink()
      const event = {
        name: "LeadGenerated",
        payload: { value: 100 },
        timestamp: new Date(),
      }

      const dispatched = await sink.dispatch(event, null)
      expect(dispatched).toBe(false)
      expect(sink.events.length).toBe(0)
    })

    it("short-circuits (0 events) when marketing is false", async () => {
      const sink = new SpyTelemetrySink()
      const event = {
        name: "LeadGenerated",
        payload: { value: 100 },
        timestamp: new Date(),
      }
      const consent = {
        schemaVersion: 2 as const,
        consentRecordId: "33333333-3333-4333-a333-333333333333",
        essential: true as const,
        analytics: true,
        marketing: false, // Explicit opt-out
        issuedAt: "2026-11-05T12:00:00Z",
        expiresAt: "2027-05-05T12:00:00Z",
        policyId: "policy-strict-eu",
        configEpoch: 1,
      }

      const dispatched = await sink.dispatch(event, consent)
      expect(dispatched).toBe(false)
      expect(sink.events.length).toBe(0)
    })
  })

  describe("P0-015 Signed Cookie & Gate P6 Server Egress Suite", () => {
    const SECRET = "consent-signing-secret-very-secure-2026"
    const validRecordId = "55555555-5555-4555-a555-555555555555"

    const baseState: ConsentState = {
      schemaVersion: 2,
      consentRecordId: validRecordId,
      essential: true,
      analytics: true,
      marketing: true,
      issuedAt: "2026-11-05T12:00:00.000Z",
      expiresAt: "2027-05-05T12:00:00.000Z",
      policyId: "policy-strict-eu",
      configEpoch: 1,
    }

    const strictPolicy: ConsentPolicy = {
      id: "policy-strict-eu",
      version: "2026.1",
      mode: "strict-eu",
      analyticsExemptFromOptIn: false,
      allowedStorageKeys: {
        essential: ["NEXT_LOCALE"],
        analytics: [],
        marketing: [],
      },
      retentionDays: 180,
    }

    it("creates and parses a tamper-evident signed consent cookie", () => {
      const cookieValue = createSignedConsentCookie(baseState, SECRET)
      const parsed = parseSignedConsentCookie(cookieValue, SECRET)
      expect(parsed).toEqual(baseState)

      const mirror = createClientConsentMirror(baseState)
      expect(mirror.essential).toBe(true)
      expect(mirror.marketing).toBe(true)
      expect(mirror.consentRecordId).toBe(validRecordId)
    })

    // Gate P6: all 7 cases
    it("Case 1: blocks egress when no cookie is supplied", async () => {
      const store = new MockAuditStore()
      const verifier = new ConsentVerifier({ store, secret: SECRET })

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader: undefined,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("Case 2: blocks egress when cookie is unsigned (legacy/plain JSON)", async () => {
      const store = new MockAuditStore()
      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const plainJson = encodeURIComponent(JSON.stringify(baseState))
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${plainJson}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("Case 3: blocks egress when cookie signature is tampered", async () => {
      const store = new MockAuditStore()
      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const cookieValue = createSignedConsentCookie(baseState, SECRET)
      const [payload, sig] = cookieValue.split(".")
      const tamperedSig = sig!.replace(/[0-9a-f]/, (c) =>
        c === "a" ? "b" : "a"
      )
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${payload}.${tamperedSig}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("Case 4: blocks egress when audit row is marked withdrawn in DB", async () => {
      const store = new MockAuditStore()
      store.records.set(validRecordId, {
        id: validRecordId,
        ipHash: "hash-1234567890123456",
        userAgent: "Playwright",
        consentVersion: "2026.1",
        purposes: { essential: true, marketing: true },
        configEpoch: 1,
        withdrawnAt: "2026-11-05T12:15:00.000Z", // WITHDRAWN
        createdAt: "2026-11-05T12:00:00.000Z",
      })

      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const cookieValue = createSignedConsentCookie(baseState, SECRET)
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("Case 5: blocks egress when marketing is false", async () => {
      const store = new MockAuditStore()
      store.records.set(validRecordId, {
        id: validRecordId,
        ipHash: "hash-1234567890123456",
        userAgent: "Playwright",
        consentVersion: "2026.1",
        purposes: { essential: true, marketing: false },
        configEpoch: 1,
        withdrawnAt: null,
        createdAt: "2026-11-05T12:00:00.000Z",
      })

      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const cookieValue = createSignedConsentCookie(
        { ...baseState, marketing: false },
        SECRET
      )
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("Case 6: blocks egress when consent has expired (> 6 months)", async () => {
      const store = new MockAuditStore()
      store.records.set(validRecordId, {
        id: validRecordId,
        ipHash: "hash-1234567890123456",
        userAgent: "Playwright",
        consentVersion: "2026.1",
        purposes: { essential: true, marketing: true },
        configEpoch: 1,
        withdrawnAt: null,
        createdAt: "2026-01-01T12:00:00.000Z",
      })

      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const expiredState: ConsentState = {
        ...baseState,
        expiresAt: "2026-07-01T12:00:00.000Z",
      }
      const cookieValue = createSignedConsentCookie(expiredState, SECRET)
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:30:00.000Z"), // now > expiresAt
      })
      expect(allowed).toBe(false)
    })

    it("Case 7: blocks egress when policy is strict-eu and analytics was not opted-in", async () => {
      const store = new MockAuditStore()
      store.records.set(validRecordId, {
        id: validRecordId,
        ipHash: "hash-1234567890123456",
        userAgent: "Playwright",
        consentVersion: "2026.1",
        purposes: { essential: true, analytics: false },
        configEpoch: 1,
        withdrawnAt: null,
        createdAt: "2026-11-05T12:00:00.000Z",
      })

      const verifier = new ConsentVerifier({ store, secret: SECRET })
      const noAnalyticsState: ConsentState = {
        ...baseState,
        analytics: false,
      }
      const cookieValue = createSignedConsentCookie(noAnalyticsState, SECRET)
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`

      const allowed = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "analytics",
        now: new Date("2026-11-05T12:30:00.000Z"),
      })
      expect(allowed).toBe(false)
    })

    it("permits egress and caches DB check within 30s TTL when all conditions pass", async () => {
      const store = new MockAuditStore()
      store.records.set(validRecordId, {
        id: validRecordId,
        ipHash: "hash-1234567890123456",
        userAgent: "Playwright",
        consentVersion: "2026.1",
        purposes: { essential: true, marketing: true },
        configEpoch: 1,
        withdrawnAt: null,
        createdAt: "2026-11-05T12:00:00.000Z",
      })

      const verifier = new ConsentVerifier({
        store,
        secret: SECRET,
        cacheTtlMs: 30_000,
      })
      const cookieValue = createSignedConsentCookie(baseState, SECRET)
      const cookieHeader = `${SECURE_CONSENT_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`

      // First query hits DB
      const allowed1 = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:00:05.000Z"),
      })
      expect(allowed1).toBe(true)
      expect(store.queryCount).toBe(1)

      // Second query within 30s hits cache
      const allowed2 = await verifier.verifyConsentForEgress({
        cookieHeader,
        policy: strictPolicy,
        purpose: "marketing",
        now: new Date("2026-11-05T12:00:20.000Z"),
      })
      expect(allowed2).toBe(true)
      expect(store.queryCount).toBe(1) // Cache hit!
    })
  })
})
