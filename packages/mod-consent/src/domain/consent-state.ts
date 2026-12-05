import { z } from "zod"

export const ConsentStateSchema = z
  .object({
    schemaVersion: z.literal(2),
    consentRecordId: z.string().uuid(),
    essential: z.literal(true),
    analytics: z.boolean(),
    marketing: z.boolean(),
    issuedAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true }),
    policyId: z.string().min(1),
    configEpoch: z.number().int().nonnegative(),
  })
  .strict()
export type ConsentState = z.infer<typeof ConsentStateSchema>

export const ConsentAuditRecordSchema = z
  .object({
    id: z.string().uuid(),
    ipHash: z.string().min(16),
    userAgent: z.string().max(500),
    consentVersion: z.string().min(1),
    purposes: z.record(z.string(), z.boolean()),
    configEpoch: z.number().int().nonnegative(),
    withdrawnAt: z.iso.datetime({ offset: true }).nullable(),
    createdAt: z.iso.datetime({ offset: true }),
  })
  .strict()
export type ConsentAuditRecord = z.infer<typeof ConsentAuditRecordSchema>
