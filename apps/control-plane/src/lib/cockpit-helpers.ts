import { randomBytes } from "node:crypto"

import { hashApiKey } from "@itservant/mod-ops"
import { z } from "zod"

const LJUBLJANA_YM_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Ljubljana",
  year: "numeric",
  month: "2-digit",
})

export function getCurrentLjubljanaPeriodYm(now: Date = new Date()): string {
  const parts = LJUBLJANA_YM_FORMATTER.formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"

  return `${year}-${month}`
}

export const LICENSE_STATUSES = [
  "draft",
  "active",
  "expired",
  "revoked",
] as const

export const TAX_REGIMES = ["non_vat", "vat"] as const

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Datum mora biti v obliki YYYY-MM-DD.")

export const UpsertLicenseSchema = z
  .object({
    action: z.enum(["create", "update", "upsert"]).optional().default("upsert"),
    id: z.string().uuid().optional().nullable(),
    companyId: z.string().uuid().optional().nullable(),
    fursTaxId: z.string().trim().min(6).max(32).optional().nullable(),
    companyName: z.string().trim().min(2).max(200).optional().nullable(),
    companyTaxNumber: z.string().trim().max(32).optional().nullable(),
    status: z.enum(LICENSE_STATUSES).default("draft"),
    annual_period_start: IsoDateSchema,
    annual_period_end: IsoDateSchema,
    seats_cap: z.coerce.number().int().positive().max(10_000).default(10),
    monthly_reports_cap: z.coerce
      .number()
      .int()
      .positive()
      .max(1_000_000)
      .default(500),
    monthly_api_req_cap: z.coerce
      .number()
      .int()
      .positive()
      .max(100_000_000)
      .default(50_000),
    purchase_order_ref: z.string().trim().max(200).optional().nullable(),
    ujp_eracun_ref: z.string().trim().max(200).optional().nullable(),
    zjn3_threshold_cap_eur: z.coerce
      .number()
      .int()
      .positive()
      .max(10_000_000)
      .default(10_000),
    tax_regime: z.enum(TAX_REGIMES).default("non_vat"),
    notes: z.string().trim().max(4000).optional().nullable(),
  })
  .refine((d) => d.annual_period_end > d.annual_period_start, {
    message: "Končni datum mora biti po začetnem datumu.",
    path: ["annual_period_end"],
  })

/**
 * Generates an API key using the exact prefix + SHA-256 hash format
 * verified by `apps/ui/src/lib/api-key-auth.ts` and `apps/ui/src/app/api/account/api-keys/route.ts`.
 */
export function generateOpsApiKey(): {
  rawKey: string
  prefix: string
  keyHash: string
} {
  const rawKey = `gp_live_${randomBytes(18).toString("hex")}`
  const prefix = rawKey.slice(0, 14)
  const keyHash = hashApiKey(rawKey)

  return { rawKey, prefix, keyHash }
}
