import { sign } from "node:crypto"

import {
  canonicalManifestPayload,
  type SignedEntitlementManifest,
} from "@itservant/core"

export interface TrialManifestOutput {
  manifest: SignedEntitlementManifest
  cliCommand: string
  targetPath: string
}

export function buildTrialManifestAndCli(input: {
  brandId: string
  tier?: string
  modules: string[]
  kid?: string
  privateKeyPem?: string
  now?: Date
}): TrialManifestOutput {
  const now = input.now ?? new Date()
  const issuedAt = now.toISOString()
  const validUntilDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
  const validUntil = validUntilDate.toISOString()
  const reviewDueDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
  const reviewDueAt = reviewDueDate.toISOString()
  const kid = input.kid ?? "trial-2026-11"
  const tier = input.tier ?? "trial-30d"
  const entitledModules = [...new Set(input.modules)]

  const unsigned: Omit<SignedEntitlementManifest, "signature"> = {
    schemaVersion: 1,
    brandId: input.brandId,
    tier,
    entitledModules,
    issuedAt,
    validUntil,
    reviewDueAt,
    kid,
    source: "trial",
    trial: true,
  }

  let signature = "SIGN_OFFLINE_WITH_ED25519_PRIVATE_KEY"

  if (input.privateKeyPem) {
    const payload = canonicalManifestPayload(unsigned)

    signature = sign(
      null,
      Buffer.from(payload, "utf8"),
      input.privateKeyPem
      // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    ).toString("base64url")
  }

  const stamp = issuedAt.replaceAll(/[:.]/g, "-")
  const targetPath = `manifests/${input.brandId}/${stamp}.json`
  const cliCommand = [
    "node scripts/sign-manifest.mjs",
    `--brand ${input.brandId}`,
    `--tier ${tier}`,
    `--modules ${entitledModules.join(",")}`,
    "--valid-days 30",
    "--review-days 30",
    "--trial",
    `--kid ${kid}`,
    "--private-key-file ./secrets/ed25519-private.pem",
    `--out-dir manifests/${input.brandId}`,
  ].join(" ")

  return {
    manifest: {
      ...unsigned,
      signature,
    },
    cliCommand,
    targetPath,
  }
}
