import { generateKeyPairSync, sign } from "node:crypto"

import {
  canonicalManifestPayload,
  type SignedEntitlementManifest,
  type TelemetrySqlClient,
} from "@itservant/core"
import { describe, expect, it } from "vitest"

import {
  HeartbeatTransmitter,
  TelemetryCollector,
  validateHeartbeatPayload,
} from "../index.js"

function signTestManifest(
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

  return { ...unsigned, signature }
}

describe("@itservant/mod-telemetry", () => {
  it("collects k=5 floored metrics and rejects invalid/extra heartbeat fields", async () => {
    const collector = new TelemetryCollector()
    const sql: TelemetrySqlClient = {
      query: async <T = Record<string, unknown>>() => ({
        rows: [] as T[],
        rowCount: 0,
      }),
    }

    const heartbeat = await collector.collectForBrand(sql, {
      brandId: "brand-alpha",
      buildSha: "sha-1234",
      mountedModules: ["forms", "crm"],
      providers: [
        {
          moduleId: "forms",
          collect: async () => ({
            submissions_total: 4,
            unique_contacts_60d: 12,
            bad_string: "should-be-stripped",
          }),
        },
      ],
    })

    expect(heartbeat.entitlement_mode).toBe("legacy_unmanaged")
    expect(heartbeat.modules).toEqual({
      forms_submissions_total: 0,
      forms_unique_contacts_60d: 12,
    })

    expect(() =>
      validateHeartbeatPayload({
        ...heartbeat,
        unexpected_top_level: true,
      })
    ).toThrow()

    expect(() =>
      validateHeartbeatPayload({
        ...heartbeat,
        modules: { forms_submissions_total: "not-a-number" },
      })
    ).toThrow()
  })

  it("transmits heartbeats safely without throwing and applies verified returned manifests", async () => {
    const kp = generateKeyPairSync("ed25519")
    const pubPem = kp.publicKey
      .export({ type: "spki", format: "pem" })
      .toString()
    const privPem = kp.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()

    const manifest = signTestManifest(
      {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "pro",
        entitledModules: ["consent", "forms", "crm"],
        issuedAt: "2026-11-19T00:00:00Z",
        validUntil: "2027-06-01T00:00:00Z",
        reviewDueAt: "2027-02-01T00:00:00Z",
        kid: "kid-1",
      },
      privPem
    )

    const executedSql: string[] = []
    const sql: TelemetrySqlClient = {
      query: async <T = Record<string, unknown>>(text: string) => {
        executedSql.push(text)

        return { rows: [] as T[], rowCount: 1 }
      },
    }

    const transmitter = new HeartbeatTransmitter({
      controlPlaneUrl: "https://control.example.com/heartbeat",
      telemetryToken: "tok-test",
      keyRing: { "kid-1": pubPem },
      maxRetries: 1,
      fetchFn: async () =>
        Response.json(
          { manifest },
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        ),
    })

    const heartbeat = validateHeartbeatPayload({
      schema_version: 1,
      brand_id: "brand-alpha",
      build_sha: "sha-1234",
      entitlement_mode: "legacy_unmanaged",
      manifest_digest: null,
      signature_valid: true,
      crypto_expired: false,
      review_overdue: false,
      mounted_modules: ["forms"],
      effective_ui_modules: ["forms"],
      unrecognized_modules: [],
      modules: { forms_submissions_total: 10 },
      health: "healthy",
    })

    const res = await transmitter.transmit(sql, heartbeat)

    expect(res.ok).toBe(true)
    expect(res.manifestApplied).toBe(true)
    expect(
      executedSql.some((s) => s.includes("INSERT INTO core.brand_entitlements"))
    ).toBe(true)
    expect(
      executedSql.some((s) =>
        s.includes("INSERT INTO core.brand_entitlement_history")
      )
    ).toBe(true)

    // Network failure never throws uncaught errors
    const failingTransmitter = new HeartbeatTransmitter({
      controlPlaneUrl: "https://control.example.com/heartbeat",
      maxRetries: 0,
      fetchFn: async () => {
        throw new Error("Network down")
      },
    })

    const failRes = await failingTransmitter.transmit(sql, heartbeat)

    expect(failRes.ok).toBe(false)
    expect(failRes.error).toContain("Network down")

    // Monotonic heartbeat ingest: blocks module removal with telemetry.manifest_downgrade_blocked
    const nowTs = new Date()
    const futureTs = new Date(nowTs.getTime() + 180 * 24 * 60 * 60 * 1000)
    const downgradeUnsigned = {
      schemaVersion: 1 as const,
      brandId: "brand-alpha",
      tier: "foundation",
      entitledModules: ["consent"],
      issuedAt: nowTs.toISOString(),
      validUntil: futureTs.toISOString(),
      reviewDueAt: futureTs.toISOString(),
      kid: "kid-1",
    }
    const downgradeSigBuf = sign(
      null,
      Buffer.from(canonicalManifestPayload(downgradeUnsigned), "utf8"),
      privPem
    )
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    const downgradeSig = downgradeSigBuf.toString("base64url")
    const downgradeManifest = { ...downgradeUnsigned, signature: downgradeSig }

    const warnings: string[] = []
    const downgradeSql: TelemetrySqlClient = {
      query: async <T = Record<string, unknown>>(text: string) => {
        if (text.includes("SELECT manifest_json")) {
          return {
            rows: [{ manifest_json: manifest }] as unknown as T[],
            rowCount: 1,
          }
        }

        return { rows: [] as T[], rowCount: 1 }
      },
    }

    const monotonicTransmitter = new HeartbeatTransmitter({
      controlPlaneUrl: "https://control.example.com/heartbeat",
      telemetryToken: "tok-test",
      keyRing: { "kid-1": pubPem },
      maxRetries: 0,
      onWarning: (event) => {
        warnings.push(event)
      },
      fetchFn: async () =>
        Response.json(
          { manifest: downgradeManifest },
          { status: 200, headers: { "content-type": "application/json" } }
        ),
    })

    const downgradeRes = await monotonicTransmitter.transmit(
      downgradeSql,
      heartbeat
    )

    expect(downgradeRes.ok).toBe(true)
    expect(downgradeRes.manifestApplied).toBe(false)
    expect(warnings).toContain("telemetry.manifest_downgrade_blocked")
  })
})
