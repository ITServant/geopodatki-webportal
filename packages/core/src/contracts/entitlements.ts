import { createHash, createPublicKey, verify } from "node:crypto"

export const KNOWN_MODULE_IDS = [
  "consent",
  "forms",
  "geo",
  "rental",
  "reservations",
  "commerce",
  "accounting-vasco",
  "crm",
  "telemetry",
] as const

export type KnownModuleId = (typeof KNOWN_MODULE_IDS)[number]
export type ModuleId = KnownModuleId | (string & {})

export type EntitlementMode = "legacy_unmanaged" | "managed"
export type ModuleMountState =
  | "not_mounted"
  | "mounted_gated"
  | "mounted_active"

export type ManifestSource = "offline-cli" | "heartbeat" | "trial"
export type ManifestDowngradeReason =
  | "non-payment"
  | "migration"
  | "error-correction"

export interface SignedEntitlementManifest {
  schemaVersion: 1
  brandId: string
  tier: string
  entitledModules: ModuleId[]
  issuedAt: string
  validUntil: string
  reviewDueAt: string
  kid: string
  source?: ManifestSource
  trial?: boolean
  downgrade?: boolean
  downgradeReason?: ManifestDowngradeReason
  signature: string
}

export interface ManifestVerificationResult {
  valid: boolean
  reason?: string
  digest: string
  cryptoExpired: boolean
}

export interface ModuleCapability {
  moduleId: ModuleId
  mounted: boolean
  entitled: boolean
  unrecognized: boolean
  state: ModuleMountState
  allowDerivedWrites: boolean
  allowUi: boolean
  allowEgress: boolean
}

export interface ResolveCapabilitiesInput {
  mountedModules: readonly ModuleId[]
  entitlementMode: EntitlementMode
  manifest?: SignedEntitlementManifest | null
  signatureValid?: boolean
  unprovisionedSince?: Date | string | null
  now?: Date
}

export interface ResolvedCapabilities {
  entitlementMode: EntitlementMode
  capabilitiesByModule: Record<string, ModuleCapability>
  mountedModules: ModuleId[]
  effectiveUiModules: ModuleId[]
  unrecognizedModules: ModuleId[]
  cryptoExpired: boolean
  reviewOverdue: boolean
  showAdminAdvisoryBanner: boolean
}

const KNOWN_MODULE_SET = new Set<string>(KNOWN_MODULE_IDS)
const CRYPTO_SKEW_TOLERANCE_MS = 6 * 60 * 60 * 1000
const UNPROVISIONED_BANNER_GRACE_MS = 30 * 24 * 60 * 60 * 1000

export function isKnownModuleId(moduleId: string): moduleId is KnownModuleId {
  return KNOWN_MODULE_SET.has(moduleId)
}

export function canonicalManifestPayload(
  manifest: Omit<SignedEntitlementManifest, "signature">
): string {
  const normalized: Record<string, unknown> = {
    schemaVersion: manifest.schemaVersion,
    brandId: manifest.brandId,
    tier: manifest.tier,
    entitledModules: [...manifest.entitledModules].sort((a, b) =>
      a.localeCompare(b)
    ),
    issuedAt: manifest.issuedAt,
    validUntil: manifest.validUntil,
    reviewDueAt: manifest.reviewDueAt,
    kid: manifest.kid,
  }

  if (manifest.source !== undefined) {
    normalized.source = manifest.source
  }

  if (manifest.trial !== undefined) {
    normalized.trial = manifest.trial
  }

  if (manifest.downgrade !== undefined) {
    normalized.downgrade = manifest.downgrade
  }

  if (manifest.downgradeReason !== undefined) {
    normalized.downgradeReason = manifest.downgradeReason
  }

  return JSON.stringify(normalized)
}

export function computeManifestDigest(
  manifest: Omit<SignedEntitlementManifest, "signature">
): string {
  return createHash("sha256")
    .update(canonicalManifestPayload(manifest))
    .digest("hex")
}

const TRIAL_MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000

export function verifyManifestSignature(
  manifest: SignedEntitlementManifest,
  keyRing: Record<string, string>,
  options?: { now?: Date; trialKeyIds?: readonly string[] }
): ManifestVerificationResult {
  const now = options?.now ?? new Date()
  const { signature, ...unsigned } = manifest
  const payload = canonicalManifestPayload(unsigned)
  const digest = createHash("sha256").update(payload).digest("hex")

  const issuedAtMs = Date.parse(manifest.issuedAt)
  const validUntilMs = Date.parse(manifest.validUntil)
  const cryptoExpired =
    Number.isFinite(validUntilMs) &&
    now.getTime() > validUntilMs + CRYPTO_SKEW_TOLERANCE_MS

  const isTrialKey =
    manifest.kid.startsWith("trial-") ||
    Boolean(options?.trialKeyIds?.includes(manifest.kid))

  if (isTrialKey) {
    if (manifest.trial !== true || manifest.source !== "trial") {
      return {
        valid: false,
        reason:
          "Trial signing key requires manifest.trial === true and manifest.source === 'trial'",
        digest,
        cryptoExpired,
      }
    }

    if (
      !Number.isFinite(issuedAtMs) ||
      !Number.isFinite(validUntilMs) ||
      validUntilMs > issuedAtMs + TRIAL_MAX_DURATION_MS
    ) {
      return {
        valid: false,
        reason: "Trial manifest validUntil exceeds 30-day maximum window",
        digest,
        cryptoExpired,
      }
    }
  }

  const publicKeyPem = keyRing[manifest.kid]

  if (!publicKeyPem) {
    return {
      valid: false,
      reason: `Unknown signing key id: ${manifest.kid}`,
      digest,
      cryptoExpired,
    }
  }

  try {
    const publicKey = createPublicKey(publicKeyPem)
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Buffer base64url matches TS lib target
    const signatureBuffer = Buffer.from(signature, "base64url")
    const verified = verify(
      null,
      Buffer.from(payload, "utf8"),
      publicKey,
      signatureBuffer
    )

    return {
      valid: verified,
      reason: verified ? undefined : "Invalid Ed25519 signature",
      digest,
      cryptoExpired,
    }
  } catch (error) {
    return {
      valid: false,
      reason:
        error instanceof Error ? error.message : "Signature verification error",
      digest,
      cryptoExpired,
    }
  }
}

export function resolveCapabilities(
  input: ResolveCapabilitiesInput
): ResolvedCapabilities {
  const now = input.now ?? new Date()
  const mountedSet = new Set<string>(input.mountedModules)
  const allModules: ModuleId[] = [...KNOWN_MODULE_IDS]

  for (const mounted of input.mountedModules) {
    if (!KNOWN_MODULE_SET.has(mounted)) {
      allModules.push(mounted)
    }
  }

  const manifest = input.manifest ?? null
  const validUntilMs = manifest ? Date.parse(manifest.validUntil) : NaN
  const reviewDueMs = manifest ? Date.parse(manifest.reviewDueAt) : NaN

  const cryptoExpired =
    Number.isFinite(validUntilMs) &&
    now.getTime() > validUntilMs + CRYPTO_SKEW_TOLERANCE_MS

  const reviewOverdue =
    input.entitlementMode === "managed" &&
    manifest !== null &&
    Number.isFinite(reviewDueMs) &&
    now.getTime() > reviewDueMs

  const unprovisionedDate = input.unprovisionedSince
    ? new Date(input.unprovisionedSince)
    : null
  const unprovisionedSinceMs = unprovisionedDate
    ? unprovisionedDate.getTime()
    : NaN
  const withinGracePeriod =
    Number.isFinite(unprovisionedSinceMs) &&
    now.getTime() - unprovisionedSinceMs < UNPROVISIONED_BANNER_GRACE_MS

  const showAdminAdvisoryBanner =
    input.entitlementMode === "managed" && reviewOverdue && !withinGracePeriod

  const failOpen =
    input.entitlementMode === "legacy_unmanaged" ||
    manifest === null ||
    input.signatureValid === false
  const entitledSet = manifest
    ? new Set<string>(manifest.entitledModules)
    : new Set<string>()

  const capabilitiesByModule: Record<string, ModuleCapability> = {}
  const effectiveUiModules: ModuleId[] = []
  const unrecognizedModules: ModuleId[] = []

  for (const moduleId of allModules) {
    const mounted = mountedSet.has(moduleId)
    const unrecognized = !isKnownModuleId(moduleId)

    if (unrecognized && mounted) {
      unrecognizedModules.push(moduleId)
    }

    if (!mounted) {
      capabilitiesByModule[moduleId] = {
        moduleId,
        mounted: false,
        entitled: false,
        unrecognized,
        state: "not_mounted",
        allowDerivedWrites: false,
        allowUi: false,
        allowEgress: false,
      }
      continue
    }

    // Unrecognized modules and legacy_unmanaged mode fail open; never hard-lock on valid_until or review_due_at
    const entitled = failOpen || unrecognized ? true : entitledSet.has(moduleId)

    const state: ModuleMountState = entitled
      ? "mounted_active"
      : "mounted_gated"

    if (entitled) {
      effectiveUiModules.push(moduleId)
    }

    capabilitiesByModule[moduleId] = {
      moduleId,
      mounted: true,
      entitled,
      unrecognized,
      state,
      allowDerivedWrites: true,
      allowUi: entitled,
      allowEgress: entitled,
    }
  }

  return {
    entitlementMode: input.entitlementMode,
    capabilitiesByModule,
    mountedModules: [...input.mountedModules],
    effectiveUiModules,
    unrecognizedModules,
    cryptoExpired,
    reviewOverdue,
    showAdminAdvisoryBanner,
  }
}
