import { z } from "zod"

export const COMMAND_SET_V1 = [
  "price_version.publish",
  "offer.create",
  "offer.send",
  "offer.accept",
  "order.mark_bank_paid",
  "order.refund",
  "invoice.void_and_credit",
  "opn_rule.publish",
  "company.verify",
  "company.merge",
  "company.mark_stale",
  "tax_regime.switch",
  "cadastre.regime.upsert",
  "cadastre.regime.set_status",
  "promo_code.create",
  "promo_code.toggle",
  "accounting.dismiss",
] as const

export type ModOpsCommandName = (typeof COMMAND_SET_V1)[number]

export const ModOpsCommandInputSchema = z.object({
  commandName: z.enum(COMMAND_SET_V1),
  idempotencyKey: z.string().min(4),
  actorId: z.string().min(1),
  actorRole: z.enum(["Operator", "Approver", "Viewer", "System"]),
  payload: z.record(z.string(), z.unknown()),
})

export type ModOpsCommandInput = z.infer<typeof ModOpsCommandInputSchema>

export interface OpsSqlExecutor {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

/**
 * Validates the Slovenian 8-digit tax number Mod11 checksum (FURS standard).
 */
export function isValidSiTaxNumberMod11(digits: string): boolean {
  if (!/^\d{8}$/.test(digits)) return false
  const weights = [8, 7, 6, 5, 4, 3, 2] as const
  let sum = 0
  for (let i = 0; i < 7; i++) {
    sum += Number(digits[i]) * weights[i]!
  }
  const remainder = sum % 11
  if (remainder === 1) return false
  const checkDigit = remainder === 0 ? 0 : 11 - remainder

  return checkDigit === Number(digits.at(7))
}

/**
 * Normalizes a Slovenian tax number by removing whitespace and leading `SI` (case-insensitive)
 * and validating the 8-digit Mod11 checksum so `SI41827295` and `41827295` resolve identically.
 */
export function normalizeSiTaxNumber(
  rawTaxNumber: string | null | undefined,
  countryCode = "SI"
): string | null {
  if (!rawTaxNumber) return null
  const compact = rawTaxNumber.replaceAll(/\s+/g, "").toUpperCase()
  if (!compact) return null

  if (countryCode.toUpperCase() === "SI") {
    const stripped = compact.startsWith("SI") ? compact.slice(2) : compact
    if (!/^\d{8}$/.test(stripped)) {
      throw new Error(
        "Invalid Slovenian 8-digit tax_number after normalization"
      )
    }
    if (!isValidSiTaxNumberMod11(stripped)) {
      throw new Error(
        "Invalid Slovenian tax_number checksum (Mod11 verification failed)"
      )
    }

    return stripped
  }

  return compact
}

export interface ApprovalGuardInput {
  commandActorId: string
  approverId: string
  requireSecondApprover: boolean
  reason?: string | null
}

export interface ApprovalGuardResult {
  approved: boolean
  selfApproved: boolean
  reason: string
}

export function evaluateCommandApproval(
  input: ApprovalGuardInput
): ApprovalGuardResult {
  const isSelf = input.approverId === input.commandActorId
  if (input.requireSecondApprover && isSelf) {
    throw new Error(
      "Two-person approval policy active: approver_id must differ from command actor_id"
    )
  }

  const trimmedReason = input.reason?.trim() ?? ""
  if (isSelf && trimmedReason.length === 0) {
    throw new Error("Solo self-approval requires a mandatory non-empty reason")
  }

  return {
    approved: true,
    selfApproved: isSelf,
    reason: trimmedReason || "Approved by second approver",
  }
}

export async function executeModOpsCommand(
  sql: OpsSqlExecutor,
  rawInput: ModOpsCommandInput
): Promise<{ commandId: string; status: string; deduplicated: boolean }> {
  const input = ModOpsCommandInputSchema.parse(rawInput)
  if (input.actorRole === "Viewer") {
    throw new Error("Viewer role cannot execute write commands")
  }

  const existing = await sql.query<{ id: string; status: string }>(
    `SELECT id, status FROM ops.command WHERE idempotency_key = $1 LIMIT 1`,
    [input.idempotencyKey]
  )
  if (existing.rows[0]) {
    return {
      commandId: existing.rows[0].id,
      status: existing.rows[0].status,
      deduplicated: true,
    }
  }

  const inserted = await sql.query<{ id: string }>(
    `INSERT INTO ops.command (command_name, idempotency_key, actor_id, actor_role, payload, status, executed_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'executed', now())
     RETURNING id`,
    [
      input.commandName,
      input.idempotencyKey,
      input.actorId,
      input.actorRole,
      JSON.stringify(input.payload),
    ]
  )

  const commandId = inserted.rows[0]?.id ?? "unknown"
  await sql.query(
    `INSERT INTO ops.command_event (command_id, event_type, actor_id, detail)
     VALUES ($1, 'executed', $2, $3::jsonb)`,
    [
      commandId,
      input.actorId,
      JSON.stringify({ commandName: input.commandName }),
    ]
  )

  return { commandId, status: "executed", deduplicated: false }
}
