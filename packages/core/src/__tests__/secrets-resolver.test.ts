import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Mock "server-only" for vitest runtime
vi.mock("server-only", () => ({}))

import {
  assertAllowedEgress,
  assertStripeAccountPin,
  DisallowedEgressHostError,
  DisallowedSecretSlotError,
  MissingSecretError,
  SecretResolver,
  StripeAccountPinMismatchError,
} from "../secrets/resolver.js"

describe("P2-002 & P2-009: SecretResolver & Authority Guardrails", () => {
  let tmpSecretsDir: string

  beforeEach(() => {
    tmpSecretsDir = mkdtempSync(path.join(os.tmpdir(), "secrets-test-"))
  })

  afterEach(() => {
    rmSync(tmpSecretsDir, { recursive: true, force: true })
  })

  it("resolves secret from /run/secrets mount path", () => {
    const secretPath = path.join(tmpSecretsDir, "STRIPE_SECRET_KEY")
    writeFileSync(secretPath, "sk_live_mounted_docker_secret_1234\n", "utf8")

    const resolver = new SecretResolver({
      secretsDir: tmpSecretsDir,
      env: {},
    })

    const resolved = resolver.resolveSlot(
      "mod-commerce",
      "stripeSecretKey",
      "STRIPE_SECRET_KEY"
    )
    expect(resolved).toBe("sk_live_mounted_docker_secret_1234")
  })

  it("resolves secret from file pointer env var (<NAME>_FILE)", () => {
    const filePtrPath = path.join(tmpSecretsDir, "my-capi-token.txt")
    writeFileSync(filePtrPath, "capi_token_via_file_pointer_5678", "utf8")

    const resolver = new SecretResolver({
      secretsDir: path.join(tmpSecretsDir, "nonexistent"),
      env: {
        META_CAPI_TOKEN_FILE: filePtrPath,
      },
    })

    const resolved = resolver.resolveSlot(
      "mod-consent",
      "metaCapiToken",
      "META_CAPI_TOKEN"
    )
    expect(resolved).toBe("capi_token_via_file_pointer_5678")
  })

  it("resolves secret directly from environment variable", () => {
    const resolver = new SecretResolver({
      secretsDir: path.join(tmpSecretsDir, "nonexistent"),
      env: {
        STRIPE_SECRET_KEY: "sk_live_direct_env_value_9999",
      },
    })

    const resolved = resolver.resolveSlot(
      "mod-commerce",
      "stripeSecretKey",
      "STRIPE_SECRET_KEY"
    )
    expect(resolved).toBe("sk_live_direct_env_value_9999")
  })

  it("F16 / Gate S13: rejects secret slots outside compiled module allow-list", () => {
    const resolver = new SecretResolver({
      secretsDir: tmpSecretsDir,
      env: {
        DATABASE_URL: "postgres://user:pass@db:5432/db",
        STRAPI_ADMIN_JWT_SECRET: "admin-jwt-secret-leak",
      },
    })

    expect(() =>
      resolver.resolveSlot("mod-commerce", "stripeSecretKey", "DATABASE_URL")
    ).toThrow(DisallowedSecretSlotError)

    expect(() =>
      resolver.resolveSlot("mod-geo", "anySlot", "STRAPI_ADMIN_JWT_SECRET")
    ).toThrow(DisallowedSecretSlotError)
  })

  it("throws MissingSecretError when allowed slot has no secret configured", () => {
    const resolver = new SecretResolver({
      secretsDir: tmpSecretsDir,
      env: {},
    })

    expect(() =>
      resolver.resolveSlot(
        "mod-commerce",
        "stripeSecretKey",
        "STRIPE_SECRET_KEY"
      )
    ).toThrow(MissingSecretError)
  })

  it("RFC §4.4: enforces egress host allowlist", () => {
    const allowed = ["api.stripe.com", "graph.facebook.com"]

    expect(() =>
      assertAllowedEgress("https://api.stripe.com/v1/charges", allowed)
    ).not.toThrow()
    expect(() =>
      assertAllowedEgress(
        "https://subdomain.graph.facebook.com/events",
        allowed
      )
    ).not.toThrow()

    expect(() =>
      assertAllowedEgress("https://attacker.com/leak", allowed)
    ).toThrow(DisallowedEgressHostError)
  })

  it("RFC §4.4: enforces Stripe account id pinning against mismatch", () => {
    expect(() =>
      assertStripeAccountPin("acct_123456789", "acct_123456789")
    ).not.toThrow()

    expect(() =>
      assertStripeAccountPin("acct_attacker_diverted", "acct_123456789")
    ).toThrow(StripeAccountPinMismatchError)
  })
})
