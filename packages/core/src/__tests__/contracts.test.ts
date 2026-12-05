import { generateKeyPairSync, sign } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import {
  applyKAnonymityFloor,
  canonicalManifestPayload,
  normalizeModuleTelemetry,
  parseDomainEvent,
  recordOutboxEvent,
  resolveCapabilities,
  type SignedEntitlementManifest,
  verifyManifestSignature,
} from "../contracts/index.js"

function signManifest(
  unsigned: Omit<SignedEntitlementManifest, "signature">,
  privateKeyPem: string
): SignedEntitlementManifest {
  const payload = canonicalManifestPayload(unsigned)
  const signature = sign(
    null,
    Buffer.from(payload, "utf8"),
    privateKeyPem
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
  ).toString("base64url")

  return {
    ...unsigned,
    signature,
  }
}

describe("Stage 1 Kernel Contracts", () => {
  it("fails open in legacy_unmanaged mode with zero advisory banner", () => {
    const resolved = resolveCapabilities({
      mountedModules: ["consent", "forms", "rental"],
      entitlementMode: "legacy_unmanaged",
      manifest: null,
      unprovisionedSince: "2025-01-01T00:00:00Z",
      now: new Date("2026-11-18T00:00:00Z"),
    })

    expect(resolved.showAdminAdvisoryBanner).toBe(false)
    expect(resolved.capabilitiesByModule.consent?.state).toBe("mounted_active")
    expect(resolved.capabilitiesByModule.forms?.allowDerivedWrites).toBe(true)
    expect(resolved.capabilitiesByModule.rental?.allowUi).toBe(true)
    expect(resolved.capabilitiesByModule.rental?.allowEgress).toBe(true)
    expect(resolved.capabilitiesByModule.crm?.state).toBe("not_mounted")
    expect(resolved.capabilitiesByModule.crm?.allowDerivedWrites).toBe(false)
  })

  it("fails open for unknown module_id with unrecognized: true while gating unentitled known modules without blocking derived writes", () => {
    const resolved = resolveCapabilities({
      mountedModules: ["consent", "commerce", "future-x"],
      entitlementMode: "managed",
      manifest: {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "pro",
        entitledModules: ["consent"],
        issuedAt: "2026-01-01T00:00:00Z",
        validUntil: "2027-01-01T00:00:00Z",
        reviewDueAt: "2026-12-31T00:00:00Z",
        kid: "kid-1",
        signature: "sig",
      },
      now: new Date("2026-11-18T00:00:00Z"),
    })

    expect(resolved.capabilitiesByModule["future-x"]?.entitled).toBe(true)
    expect(resolved.capabilitiesByModule["future-x"]?.unrecognized).toBe(true)
    expect(resolved.capabilitiesByModule["future-x"]?.state).toBe(
      "mounted_active"
    )
    expect(resolved.unrecognizedModules).toEqual(["future-x"])

    expect(resolved.capabilitiesByModule.commerce?.state).toBe("mounted_gated")
    expect(resolved.capabilitiesByModule.commerce?.allowDerivedWrites).toBe(
      true
    )
    expect(resolved.capabilitiesByModule.commerce?.allowUi).toBe(false)
    expect(resolved.capabilitiesByModule.commerce?.allowEgress).toBe(false)
  })

  it("shows admin advisory banner when review_due_at is overdue without locking UI, and suppresses under 30d unprovisioned", () => {
    const baseManifest: SignedEntitlementManifest = {
      schemaVersion: 1,
      brandId: "brand-alpha",
      tier: "foundation",
      entitledModules: ["consent", "forms"],
      issuedAt: "2026-01-01T00:00:00Z",
      validUntil: "2026-06-01T00:00:00Z",
      reviewDueAt: "2026-10-01T00:00:00Z",
      kid: "kid-1",
      signature: "sig",
    }

    const overdue = resolveCapabilities({
      mountedModules: ["consent", "forms"],
      entitlementMode: "managed",
      manifest: baseManifest,
      unprovisionedSince: "2026-01-01T00:00:00Z",
      now: new Date("2026-11-18T00:00:00Z"),
    })

    expect(overdue.reviewOverdue).toBe(true)
    expect(overdue.cryptoExpired).toBe(true)
    expect(overdue.showAdminAdvisoryBanner).toBe(true)
    expect(overdue.capabilitiesByModule.consent?.allowUi).toBe(true)
    expect(overdue.capabilitiesByModule.forms?.allowDerivedWrites).toBe(true)

    const withinGrace = resolveCapabilities({
      mountedModules: ["consent", "forms"],
      entitlementMode: "managed",
      manifest: baseManifest,
      unprovisionedSince: "2026-11-10T00:00:00Z",
      now: new Date("2026-11-18T00:00:00Z"),
    })

    expect(withinGrace.showAdminAdvisoryBanner).toBe(false)
  })

  it("verifies Ed25519 manifest signatures with kid rotation and +/- 6h skew tolerance", () => {
    const kp1 = generateKeyPairSync("ed25519")
    const kp2 = generateKeyPairSync("ed25519")
    const keyRing = {
      "kid-1": kp1.publicKey.export({ type: "spki", format: "pem" }).toString(),
      "kid-2": kp2.publicKey.export({ type: "spki", format: "pem" }).toString(),
    }

    const manifest = signManifest(
      {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "pro",
        entitledModules: ["consent", "commerce"],
        issuedAt: "2026-01-01T00:00:00Z",
        validUntil: "2026-11-18T12:00:00Z",
        reviewDueAt: "2026-12-01T00:00:00Z",
        kid: "kid-2",
      },
      kp2.privateKey.export({ type: "pkcs8", format: "pem" }).toString()
    )

    const withinSkew = verifyManifestSignature(manifest, keyRing, {
      now: new Date("2026-11-18T17:00:00Z"),
    })

    expect(withinSkew.valid).toBe(true)
    expect(withinSkew.cryptoExpired).toBe(false)

    const unknownKid = verifyManifestSignature(
      { ...manifest, kid: "kid-99" },
      keyRing
    )

    expect(unknownKid.valid).toBe(false)
  })

  it("parses domain events tolerantly and records outbox events via tx without network I/O", async () => {
    const parsed = parseDomainEvent({
      schemaVersion: 1,
      eventType: "forms.submitted",
      brandId: "brand-alpha",
      aggregateType: "form_submission",
      aggregateId: "sub-123",
      payload: { submissionId: "sub-123", formId: "brief", stage: "submitted" },
      extraFutureField: "preserved",
    })

    expect(parsed).not.toBeNull()
    expect(parsed?.eventType).toBe("forms.submitted")

    const valuesMock = vi.fn().mockResolvedValue([])
    const insertMock = vi.fn().mockReturnValue({ values: valuesMock })
    const fakeTable = { name: "domain_events" }

    await recordOutboxEvent({ insert: insertMock }, parsed!, fakeTable)

    expect(insertMock).toHaveBeenCalledWith(fakeTable)
    expect(valuesMock).toHaveBeenCalledTimes(1)
  })

  it("applies k=5 anonymity floor and strips invalid/non-numeric telemetry keys", () => {
    expect(applyKAnonymityFloor(4)).toBe(0)
    expect(applyKAnonymityFloor(5)).toBe(5)
    expect(applyKAnonymityFloor(12.9)).toBe(12)

    const normalized = normalizeModuleTelemetry({
      quote_count: 4,
      order_count: 17,
      "Bad Key With Spaces": 100,
      free_text_note: "hello@example.com",
      nan_metric: NaN,
    })

    expect(normalized).toEqual({
      quote_count: 0,
      order_count: 17,
    })
  })
})
