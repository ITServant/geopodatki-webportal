import { generateKeyPairSync, sign } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  buildExternalRef,
  canonicalManifestPayload,
  normalizeBrandId,
  type OutboxSqlClient,
  requeueDeadLettered,
  sanitizeMetricValue,
  type SignedEntitlementManifest,
  verifyManifestSignature,
} from "../index.js"

function signTestManifest(
  unsigned: Omit<SignedEntitlementManifest, "signature">,
  privateKeyPem: string
): SignedEntitlementManifest {
  const payload = canonicalManifestPayload(unsigned)

  const sigBuf = sign(null, Buffer.from(payload, "utf8"), privateKeyPem)
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
  const signature = sigBuf.toString("base64url")

  return { ...unsigned, signature }
}

describe("Chief Architect Hardening Invariants", () => {
  it("enforces trial key scoping (trial === true, source === 'trial', <= 30d)", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    })
    const keyRing = { "trial-2026-11": publicKey }
    const issuedAt = "2026-11-01T00:00:00.000Z"
    const valid14d = "2026-11-15T00:00:00.000Z"
    const valid60d = "2026-12-31T00:00:00.000Z"
    const reviewDueAt = valid14d

    const validTrial = signTestManifest(
      {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "trial",
        entitledModules: ["consent", "forms", "crm"],
        issuedAt,
        validUntil: valid14d,
        reviewDueAt,
        kid: "trial-2026-11",
        source: "trial",
        trial: true,
      },
      privateKey
    )

    expect(
      verifyManifestSignature(validTrial, keyRing, {
        now: new Date("2026-11-02T00:00:00.000Z"),
      }).valid
    ).toBe(true)

    const nonTrial = signTestManifest(
      {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "pro",
        entitledModules: ["consent", "forms", "crm"],
        issuedAt,
        validUntil: valid14d,
        reviewDueAt,
        kid: "trial-2026-11",
        source: "offline-cli",
        trial: false,
      },
      privateKey
    )

    expect(verifyManifestSignature(nonTrial, keyRing).valid).toBe(false)

    const over30d = signTestManifest(
      {
        schemaVersion: 1,
        brandId: "brand-alpha",
        tier: "trial",
        entitledModules: ["consent", "forms", "crm"],
        issuedAt,
        validUntil: valid60d,
        reviewDueAt,
        kid: "trial-2026-11",
        source: "trial",
        trial: true,
      },
      privateKey
    )

    expect(verifyManifestSignature(over30d, keyRing).valid).toBe(false)
  })

  it("normalizes brandId and rejects invalid brandIds", () => {
    expect(normalizeBrandId("  Brand-Alpha  ")).toBe("brand-alpha")
    expect(() => normalizeBrandId("Invalid Brand!")).toThrow(/Invalid brandId/)
    expect(() => normalizeBrandId("a")).toThrow(/Invalid brandId/)
  })

  it("builds canonical external_ref_id strings via buildExternalRef", () => {
    expect(buildExternalRef("Mod-Forms", "Submission", "sub-123")).toBe(
      "mod-forms:submission:sub-123"
    )
  })

  it("floors only distinct_humans metrics at k=5 and passes operational metrics through", () => {
    expect(sanitizeMetricValue(3, "distinct_humans", 5)).toBe(0)
    expect(sanitizeMetricValue(5, "distinct_humans", 5)).toBe(5)
    expect(sanitizeMetricValue(3, "operational_count", 5)).toBe(3)
    expect(sanitizeMetricValue(4200, "cents", 5)).toBe(4200)
  })

  it("requeues dead-lettered events inside brand RLS scope while preserving last_error", async () => {
    const queries: { sql: string; params: unknown[] }[] = []
    const mockSql: OutboxSqlClient = {
      query: async <T = Record<string, unknown>>(
        sql: string,
        params: unknown[] = []
      ) => {
        queries.push({ sql, params })

        return { rows: [] as T[], rowCount: 2 }
      },
    }

    const count = await requeueDeadLettered(mockSql, "  Brand-Alpha ", [
      "00000000-0000-0000-0000-000000000001",
    ])

    expect(count).toBe(2)
    expect(queries[0]?.sql).toContain("set_config('app.brand_id'")
    expect(queries[0]?.params).toEqual(["brand-alpha"])
    expect(queries[1]?.sql).toContain("SET dead_lettered_at = NULL")
    expect(queries[1]?.sql).toContain("attempts = 0")
    expect(queries[1]?.sql).not.toContain("last_error = NULL")
  })
})
