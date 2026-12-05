import { z } from "zod"

export const ModuleIdSchema = z.enum([
  "mod-consent",
  "mod-commerce",
  "mod-geo",
  "mod-forms",
])
export type ModuleId = z.infer<typeof ModuleIdSchema>

const TenantScopeSchema = z.array(z.string().min(1)).min(1)
const ScopeSchema = z.union([z.literal("*"), TenantScopeSchema])

export const SigningCertificateSchema = z
  .object({
    kid: z.string().min(8),
    publicKeyB64: z.string().length(44), // Ed25519 raw 32 bytes, base64
    notBefore: z.iso.datetime({ offset: true }),
    notAfter: z.iso.datetime({ offset: true }),
    scope: ScopeSchema, // tenant ids
    maxRiskClass: z.enum(["low", "high"]),
    rootKid: z.string().min(8),
    rootSigB64: z.string().min(80),
  })
  .strict()
export type SigningCertificate = z.infer<typeof SigningCertificateSchema>

const RevokedItemSchema = z.object({
  kid: z.string(),
  compromisedSince: z.iso.datetime({ offset: true }),
})
const RevokedListSchema = z.array(RevokedItemSchema).max(64)
const TenantEpochRecordSchema = z.record(
  z.string(),
  z.number().int().nonnegative()
)

export const RevocationListSchema = z
  .object({
    serial: z.number().int().nonnegative(),
    issuedAt: z.iso.datetime({ offset: true }),
    revoked: RevokedListSchema,
    minEpochByTenant: TenantEpochRecordSchema.default({}),
    rootKid: z.string(),
    rootSigB64: z.string(),
  })
  .strict()
export type RevocationList = z.infer<typeof RevocationListSchema>

/** Per-module config is validated by the module's OWN compiled schema + guardrails, not by this file. */
export const ModuleConfigSchema = z
  .object({
    enabled: z.boolean(),
    install: z.record(z.string(), z.boolean()).default({}), // structural; triggers redeploy
    runtime: z.record(z.string(), z.boolean()).default({}), // behavioural; hot
    publicConfig: z.record(z.string(), z.unknown()).default({}),
    secretSlots: z.record(z.string(), z.string()).default({}), // slot -> allowed-name
  })
  .strict()
export type ModuleConfig = z.infer<typeof ModuleConfigSchema>

const TargetModulesSchema = z.record(ModuleIdSchema, z.string())
const TargetSchema = z
  .object({
    kernelVersion: z.string().min(1),
    minKernelVersion: z.string().min(1),
    modules: TargetModulesSchema,
  })
  .strict()

export const ConfigEnvelopeSchema = z
  .object({
    v: z.literal(2),
    tenantId: z.string().min(1),
    epoch: z.number().int().nonnegative(),
    issuedAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true }), // <= issuedAt + 72h (verified)
    kid: z.string().min(8),
    contentHash: z.string().length(64), // sha256(JCS({target, modules}))
    riskClass: z.enum(["low", "high"]),
    crlSerial: z.number().int().nonnegative(),
    target: TargetSchema,
    modules: z
      .record(ModuleIdSchema, ModuleConfigSchema)
      .refine(
        (m) => m["mod-consent"]?.enabled !== false,
        "mod-consent cannot be disabled"
      ),
  })
  .strict()
export type ConfigEnvelope = z.infer<typeof ConfigEnvelopeSchema>

const ApprovalItemSchema = z
  .object({ kid: z.string(), sigB64: z.string() })
  .strict()
const ApprovalsSchema = z.array(ApprovalItemSchema).max(2).default([])

export const SignedEnvelopeSchema = z
  .object({
    payload: ConfigEnvelopeSchema,
    certChain: z.array(SigningCertificateSchema).min(1).max(2),
    crl: RevocationListSchema.optional(),
    approvals: ApprovalsSchema,
    sigB64: z.string().min(80),
  })
  .strict()
export type SignedEnvelope = z.infer<typeof SignedEnvelopeSchema>

/** Domain-separated signing input: "itservant.cfg.v2\0" || JCS(payload) (RFC 8785). */
export const SIGNING_DOMAIN = "itservant.cfg.v2\u{0}"

export type FailPolicy = "fail_closed" | "fail_open" | "fail_degraded"

/** Compile-time. NEVER read from the envelope (F16). */
export const FAIL_POLICY = {
  "mod-consent": "fail_closed",
  "mod-commerce": "fail_closed",
  "mod-geo": "fail_degraded",
  "mod-forms": "fail_open",
} as const satisfies Record<ModuleId, FailPolicy>

export type ConfigSource = "remote" | "lkg_snapshot" | "build_default"

/**
 * Machine-readable descriptor shipped by each module for introspection and validation.
 */
export interface ModuleManifest<C = unknown> {
  id: ModuleId
  version: string
  kernelVersionRange: string
  requires: readonly ModuleId[]
  configSchema: z.ZodType<C>
  secretSlots: readonly string[]
  structuralFlags: readonly string[]
  health?: () => Promise<{ ok: boolean; detail?: string }>
}

/**
 * Verified runtime handle for an individual module.
 */
export interface ModuleRuntime<C = unknown> {
  readonly id: ModuleId
  readonly source: ConfigSource
  readonly epoch: number
  isEnabled: () => boolean
  config: () => C
}
