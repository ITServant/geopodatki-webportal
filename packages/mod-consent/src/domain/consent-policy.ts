import { z } from "zod"

export const PurposeSchema = z.enum(["essential", "analytics", "marketing"])
export type Purpose = z.infer<typeof PurposeSchema>

const AllowedStorageKeysRecord = z.record(z.string(), z.array(z.string()))

export const ConsentPolicySchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    mode: z.enum(["strict-eu", "cnil-exempt", "unrestricted"]),
    analyticsExemptFromOptIn: z.boolean(),
    allowedStorageKeys: AllowedStorageKeysRecord.default({}),
    retentionDays: z
      .number()
      .int()
      .min(1)
      .max(365 * 2)
      .default(180),
  })
  .strict()
export type ConsentPolicy = z.infer<typeof ConsentPolicySchema>
