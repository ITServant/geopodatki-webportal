import "server-only"

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

import type { ModuleId } from "../config/envelope.js"

export const COMPILED_SECRET_SLOT_ALLOWLIST: Record<
  ModuleId,
  readonly string[]
> = {
  "mod-commerce": ["STRIPE_SECRET_KEY"],
  "mod-consent": ["META_CAPI_TOKEN"],
  "mod-geo": [],
  "mod-forms": [],
}

export class DisallowedSecretSlotError extends Error {
  public readonly kind = "DisallowedSecretSlotError" as const
  constructor(
    public readonly moduleId: ModuleId,
    public readonly slotName: string,
    public readonly envVarName: string
  ) {
    super(
      `Disallowed secret slot: module "${moduleId}" slot "${slotName}" mapped to "${envVarName}" is outside compiled allow-list.`
    )
    this.name = "DisallowedSecretSlotError"
  }
}

export class MissingSecretError extends Error {
  public readonly kind = "MissingSecretError" as const
  constructor(
    public readonly moduleId: ModuleId,
    public readonly slotName: string,
    public readonly secretName: string
  ) {
    super(
      `Missing required secret: "${secretName}" for slot "${slotName}" in module "${moduleId}".`
    )
    this.name = "MissingSecretError"
  }
}

export class DisallowedEgressHostError extends Error {
  public readonly kind = "DisallowedEgressHostError" as const
  constructor(
    public readonly host: string,
    public readonly url: string
  ) {
    super(`Disallowed egress host "${host}" for destination "${url}".`)
    this.name = "DisallowedEgressHostError"
  }
}

export class StripeAccountPinMismatchError extends Error {
  public readonly kind = "StripeAccountPinMismatchError" as const
  constructor(
    public readonly retrievedId: string,
    public readonly pinnedId: string
  ) {
    super(
      `Stripe account pin mismatch: retrieved account "${retrievedId}" does not match pinned STRIPE_ACCOUNT_ID "${pinnedId}". Failing closed.`
    )
    this.name = "StripeAccountPinMismatchError"
  }
}

export interface SecretResolverOptions {
  secretsDir?: string // defaults to /run/secrets
  allowLists?: Partial<Record<ModuleId, readonly string[]>>
  env?: Record<string, string | undefined>
}

export class SecretResolver {
  private readonly secretsDir: string
  private readonly allowLists: Record<ModuleId, readonly string[]>
  private readonly env: Record<string, string | undefined>

  constructor(opts?: SecretResolverOptions) {
    this.secretsDir = opts?.secretsDir ?? "/run/secrets"
    this.allowLists = {
      ...COMPILED_SECRET_SLOT_ALLOWLIST,
      ...opts?.allowLists,
    }
    this.env = opts?.env ?? process.env
  }

  private readRawSecret(name: string): string | null {
    // 1. Docker / Coolify secrets mount at /run/secrets/<name>
    const mountPath = path.join(this.secretsDir, name)
    if (existsSync(mountPath)) {
      try {
        return readFileSync(mountPath, "utf8").trim()
      } catch {
        // fallback to env on read error
      }
    }

    // 2. Secret file pointer env var <NAME>_FILE
    const filePointer = this.env[`${name}_FILE`]
    if (filePointer && existsSync(filePointer)) {
      try {
        return readFileSync(filePointer, "utf8").trim()
      } catch {
        // fallback to env on read error
      }
    }

    // 3. Direct environment variable
    const directEnv = this.env[name]
    if (directEnv && directEnv.trim().length > 0) {
      return directEnv.trim()
    }

    return null
  }

  /**
   * Resolves a secret slot for a module, asserting authority bounds (RFC §4.3, F16).
   * Resolution order:
   * 1. Docker / Coolify secret file: /run/secrets/<name>
   * 2. Indirect file pointer env var: <NAME>_FILE
   * 3. Environment variable: process.env[name]
   */
  public resolveSlot(
    moduleId: ModuleId,
    slotName: string,
    configuredEnvName: string
  ): string {
    const allowed = this.allowLists[moduleId] ?? []
    if (!allowed.includes(configuredEnvName)) {
      throw new DisallowedSecretSlotError(moduleId, slotName, configuredEnvName)
    }

    const secretValue = this.readRawSecret(configuredEnvName)
    if (!secretValue) {
      throw new MissingSecretError(moduleId, slotName, configuredEnvName)
    }

    return secretValue
  }
}

/**
 * Validates egress URLs against EGRESS_ALLOWLIST (RFC §4.4, Gate S13).
 */
export function assertAllowedEgress(
  destinationUrl: string | URL,
  allowedHosts?: readonly string[]
): void {
  const allowList =
    allowedHosts ??
    (process.env.EGRESS_ALLOWLIST
      ? process.env.EGRESS_ALLOWLIST.split(",").map((h) => h.trim())
      : [])

  // If no egress allowlist is configured, egress is unbounded in dev, or specify exact list
  if (allowList.length === 0) return

  const parsed =
    destinationUrl instanceof URL ? destinationUrl : new URL(destinationUrl)

  const hostname = parsed.hostname.toLowerCase()
  const isAllowed = allowList.some((allowed) => {
    const clean = allowed.toLowerCase().trim()

    return hostname === clean || hostname.endsWith(`.${clean}`)
  })

  if (!isAllowed) {
    throw new DisallowedEgressHostError(hostname, parsed.href)
  }
}

/**
 * Payment destination pin (RFC §4.4, Gate P14).
 * Ensures that retrieved Stripe account matches pinned STRIPE_ACCOUNT_ID.
 */
export function assertStripeAccountPin(
  retrievedAccountId: string,
  pinnedAccountId?: string
): void {
  const expected = pinnedAccountId ?? process.env.STRIPE_ACCOUNT_ID
  if (!expected) {
    return // No pin configured (e.g. standard direct key mode)
  }

  if (retrievedAccountId !== expected) {
    throw new StripeAccountPinMismatchError(retrievedAccountId, expected)
  }
}
