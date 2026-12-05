#!/usr/bin/env node

/**
 * Offline Ed25519 Entitlement Manifest Signing CLI
 *
 * Usage:
 *   node scripts/sign-manifest.mjs \
 *     --brand brand-alpha \
 *     --tier pro \
 *     --modules consent,forms,commerce,crm \
 *     --valid-days 180 \
 *     --review-days 90 \
 *     --kid kid-2026-11 \
 *     --private-key-file ./private-ed25519.pem \
 *     --out-dir manifests/brand-alpha
 */

import {
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ALLOWED_DOWNGRADE_REASONS = new Set([
  "non-payment",
  "migration",
  "error-correction",
])

function parseArgs(argv) {
  const args = {}

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]

    if (!token.startsWith("--")) {
      continue
    }

    const key = token.slice(2)

    if (key === "allow-downgrade" || key === "trial") {
      args[key] = "true"
      continue
    }

    const value = argv[i + 1]

    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for flag --${key}`)
    }

    args[key] = value
    i += 1
  }

  return args
}

function canonicalPayload(unsigned) {
  const normalized = {
    schemaVersion: unsigned.schemaVersion,
    brandId: unsigned.brandId,
    tier: unsigned.tier,
    entitledModules: [...unsigned.entitledModules].sort((a, b) =>
      a.localeCompare(b)
    ),
    issuedAt: unsigned.issuedAt,
    validUntil: unsigned.validUntil,
    reviewDueAt: unsigned.reviewDueAt,
    kid: unsigned.kid,
  }

  if (unsigned.source !== undefined) {
    normalized.source = unsigned.source
  }

  if (unsigned.trial !== undefined) {
    normalized.trial = unsigned.trial
  }

  if (unsigned.downgrade !== undefined) {
    normalized.downgrade = unsigned.downgrade
  }

  if (unsigned.downgradeReason !== undefined) {
    normalized.downgradeReason = unsigned.downgradeReason
  }

  return JSON.stringify(normalized)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const brandId = args.brand
  const tier = args.tier ?? "foundation"
  const modulesRaw = args.modules ?? ""
  const validDays = Number.parseInt(args["valid-days"] ?? "180", 10)
  const reviewDays = Number.parseInt(args["review-days"] ?? "90", 10)
  const kid = args.kid
  const privateKeyFile = args["private-key-file"]
  const outDir = args["out-dir"] ?? (brandId ? `manifests/${brandId}` : null)

  if (!brandId || !kid || !privateKeyFile || !outDir) {
    throw new Error(
      "Required flags: --brand, --kid, --private-key-file (optional: --tier, --modules, --valid-days, --review-days, --out-dir)"
    )
  }

  if (!Number.isFinite(validDays) || validDays < 1) {
    throw new Error("--valid-days must be a positive integer")
  }

  if (!Number.isFinite(reviewDays) || reviewDays < 1) {
    throw new Error("--review-days must be a positive integer")
  }

  const allowDowngrade = args["allow-downgrade"] === "true"
  const downgradeReason = args["downgrade-reason"]

  if (allowDowngrade && !ALLOWED_DOWNGRADE_REASONS.has(downgradeReason ?? "")) {
    throw new Error(
      "--allow-downgrade requires --downgrade-reason <non-payment|migration|error-correction>"
    )
  }

  const entitledModules = modulesRaw
    .split(",")
    .map((m) => m.trim())
    .filter((m) => m.length > 0)

  const now = new Date()
  const issuedAt = now.toISOString()
  const validUntil = new Date(
    now.getTime() + validDays * 24 * 60 * 60 * 1000
  ).toISOString()
  const reviewDueAt = new Date(
    now.getTime() + reviewDays * 24 * 60 * 60 * 1000
  ).toISOString()

  const unsigned = {
    schemaVersion: 1,
    brandId,
    tier,
    entitledModules,
    issuedAt,
    validUntil,
    reviewDueAt,
    kid,
    source: "offline-cli",
    ...(allowDowngrade
      ? { downgrade: true, downgradeReason }
      : {}),
  }

  const payload = canonicalPayload(unsigned)
  const privateKeyPem = readFileSync(path.resolve(privateKeyFile), "utf8")
  const privateKey = createPrivateKey(privateKeyPem)
  const publicKey = createPublicKey(privateKey)

  const signature = sign(
    null,
    Buffer.from(payload, "utf8"),
    privateKey
  ).toString("base64url")

  const roundTripValid = verify(
    null,
    Buffer.from(payload, "utf8"),
    publicKey,
    Buffer.from(signature, "base64url")
  )

  if (!roundTripValid) {
    throw new Error("Ed25519 signature round-trip verification failed")
  }

  const signedManifest = {
    ...unsigned,
    signature,
  }

  const resolvedOutDir = path.resolve(outDir)
  mkdirSync(resolvedOutDir, { recursive: true })
  const stamp = issuedAt.replaceAll(/[:.]/g, "-")
  const outFile = path.join(resolvedOutDir, `${stamp}.json`)

  writeFileSync(outFile, `${JSON.stringify(signedManifest, null, 2)}\n`, "utf8")
  console.log(`Signed manifest verified and written to ${outFile}`)
}

main()
