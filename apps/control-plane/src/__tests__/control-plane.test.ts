import { generateKeyPairSync } from "node:crypto"

import { verifyManifestSignature } from "@itservant/core"
import {
  BrandTelemetryHeartbeatSchema,
  parseHeartbeatIngestPayload,
} from "@itservant/mod-telemetry"
import { describe, expect, it } from "vitest"

import { evaluateAdvisoryRules } from "../lib/advisory-radar.js"
import { hashTelemetryToken, verifyBearerToken } from "../lib/auth.js"
import { buildTrialManifestAndCli } from "../lib/manifest-trial.js"
import { authorizeControlPlaneOperator } from "../lib/operator-auth.js"

describe("@repo/control-plane", () => {
  it("authenticates bearer tokens via constant-time SHA-256 comparison", () => {
    const token = "secret-brand-token-123"
    const hash = hashTelemetryToken(token)

    expect(verifyBearerToken(`Bearer ${token}`, hash)).toBe(true)
    expect(verifyBearerToken("Bearer wrong-token", hash)).toBe(false)
    expect(verifyBearerToken(null, hash)).toBe(false)
  })

  it("rejects extra/PII fields in BrandTelemetryHeartbeatSchema", () => {
    const valid = BrandTelemetryHeartbeatSchema.safeParse({
      schema_version: 1,
      brand_id: "brand-alpha",
      build_sha: "abc123",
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

    expect(valid.success).toBe(true)

    const withExtraField = BrandTelemetryHeartbeatSchema.safeParse({
      schema_version: 1,
      brand_id: "brand-alpha",
      build_sha: "abc123",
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
      email_leak: "user@example.com",
    })

    expect(withExtraField.success).toBe(false)
  })

  it("evaluates all 6 Advisory Radar rules", () => {
    const alerts = evaluateAdvisoryRules({
      heartbeat: {
        schema_version: 1,
        brand_id: "brand-alpha",
        build_sha: "sha-1",
        entitlement_mode: "legacy_unmanaged",
        manifest_digest: null,
        signature_valid: false,
        crypto_expired: false,
        review_overdue: true,
        mounted_modules: ["forms", "commerce", "geo", "future-mod"],
        effective_ui_modules: ["forms", "commerce", "geo"],
        unrecognized_modules: ["future-mod"],
        modules: {
          forms_unique_contacts_60d: 80,
          commerce_orders_settled_count: 45,
          geo_routes_calculated: 30,
          geo_out_of_zone_requests: 9,
        },
        health: "healthy",
      },
      unprovisionedSince: "2026-01-01T00:00:00Z",
      now: new Date("2026-11-19T00:00:00Z"),
    })

    const ruleCodes = alerts.map((a) => a.ruleCode)

    expect(ruleCodes).toEqual([
      "CRM_SPREADSHEET_BOTTLENECK",
      "VASCO_BOOKKEEPER_BOTTLENECK",
      "GEO_EXPANSION_SIGNAL",
      "UNPROVISIONED_BRAND_30D",
      "COMMERCIAL_REVIEW_DUE",
      "DECLARED_VS_EFFECTIVE_DRIFT",
    ])
  })

  it("generates a verifiable 30-day trial manifest and CLI command", () => {
    const kp = generateKeyPairSync("ed25519")
    const privPem = kp.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()
    const pubPem = kp.publicKey
      .export({ type: "spki", format: "pem" })
      .toString()

    const trial = buildTrialManifestAndCli({
      brandId: "brand-alpha",
      modules: ["consent", "forms", "crm"],
      kid: "kid-trial-1",
      privateKeyPem: privPem,
    })

    const verified = verifyManifestSignature(trial.manifest, {
      "kid-trial-1": pubPem,
    })

    expect(verified.valid).toBe(true)
    expect(trial.cliCommand).toContain("node scripts/sign-manifest.mjs")
    expect(trial.cliCommand).toContain("--modules consent,forms,crm")
    expect(trial.targetPath).toMatch(/^manifests\/brand-alpha\/.*\.json$/)
  })

  it("disallows CONTROL_PLANE_OPERATOR_TOKEN in production and enforces >=32 chars in dev", async () => {
    const emptyHeaders = new Headers()
    const denied = await authorizeControlPlaneOperator(emptyHeaders, {
      nodeEnv: "production",
    })

    expect(denied.authorized).toBe(false)
    expect(denied.status).toBe(401)

    const prodTokenHeaders = new Headers({
      authorization: `Bearer ${"a".repeat(36)}`,
    })
    const prodTokenDenied = await authorizeControlPlaneOperator(
      prodTokenHeaders,
      {
        nodeEnv: "production",
        operatorToken: "a".repeat(36),
      }
    )

    expect(prodTokenDenied.authorized).toBe(false)
    expect(prodTokenDenied.status).toBe(401)

    const shortDevTokenHeaders = new Headers({
      authorization: "Bearer short-token",
    })
    const shortDevDenied = await authorizeControlPlaneOperator(
      shortDevTokenHeaders,
      {
        nodeEnv: "development",
        operatorToken: "short-token",
      }
    )

    expect(shortDevDenied.authorized).toBe(false)
    expect(shortDevDenied.status).toBe(401)

    const longToken = "dev-operator-token-with-at-least-32-chars"
    const validDevHeaders = new Headers({
      authorization: `Bearer ${longToken}`,
    })
    const allowed = await authorizeControlPlaneOperator(validDevHeaders, {
      nodeEnv: "development",
      operatorToken: longToken,
    })

    expect(allowed.authorized).toBe(true)
    expect(allowed.status).toBe(200)
  })

  it("emits OUTBOX_BACKLOG_STALLED (>21600s), OUTBOX_DEAD_LETTERS_PRESENT, and DECLARED_VS_EFFECTIVE_DRIFT on digest mismatch", () => {
    const alerts = evaluateAdvisoryRules({
      stagedManifestDigest: "sha256:staged-newer",
      heartbeat: {
        schema_version: 1,
        brand_id: "brand-alpha",
        build_sha: "sha-1",
        entitlement_mode: "managed",
        manifest_digest: "sha256:abc",
        signature_valid: true,
        crypto_expired: false,
        review_overdue: false,
        mounted_modules: ["crm"],
        effective_ui_modules: ["crm"],
        unrecognized_modules: [],
        modules: {},
        health: {
          status: "degraded",
          pending_outbox_count: 12,
          oldest_pending_age_seconds: 22000,
          dead_lettered_count: 2,
        },
      },
    })

    expect(alerts.some((a) => a.ruleCode === "OUTBOX_BACKLOG_STALLED")).toBe(
      true
    )
    expect(
      alerts.some((a) => a.ruleCode === "OUTBOX_DEAD_LETTERS_PRESENT")
    ).toBe(true)
    expect(
      alerts.some((a) => a.ruleCode === "DECLARED_VS_EFFECTIVE_DRIFT")
    ).toBe(true)
  })

  it("strips unknown top-level and non-numeric module keys on lenient ingest", () => {
    const res = parseHeartbeatIngestPayload({
      schema_version: 1,
      brand_id: "brand-alpha",
      build_sha: "sha-2",
      entitlement_mode: "managed",
      manifest_digest: "sha256:abc",
      signature_valid: true,
      crypto_expired: false,
      review_overdue: false,
      mounted_modules: ["crm"],
      effective_ui_modules: ["crm"],
      unrecognized_modules: [],
      future_field: "ignored",
      modules: {
        forms_submissions_count: 12,
        leaked_email: "user@example.com",
      },
      health: {
        status: "healthy",
        pending_outbox_count: 0,
        oldest_pending_age_seconds: 0,
      },
    })

    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.strippedTopLevelKeys).toEqual(["future_field"])
      expect(res.strippedModuleKeys).toEqual(["leaked_email"])
      expect(res.heartbeat.modules).toEqual({ forms_submissions_count: 12 })
    }
  })
})
