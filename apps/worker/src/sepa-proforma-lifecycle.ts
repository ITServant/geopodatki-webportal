import type { SqlExecutor } from "@itservant/core/worker"
import {
  enqueueEmailJob,
  formatLjubljanaDueDate15Days,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"

export const ECO_VIVO_SEPA_IBAN = "LT063250086207963485"
export const ECO_VIVO_SEPA_BIC = "REVOLT21"
export const ECO_VIVO_BENEFICIARY = "ECO-VIVO d.o.o."

const MS_PER_DAY = 24 * 60 * 60 * 1000

export interface SepaProformaLifecycleResult {
  reminded: number
  expired: number
}

interface PendingProformaRow {
  order_id: string
  proforma_status: string | null
  payment_reference_rf: string | null
  created_at: string
  expires_at: string | null
  reminder_sent_at: string | null
  unit_amount_cents: number | string
  buyer_email: string | null
}

export function buildEpcSepaQrPayload(input: {
  amountEurCents: number
  reference: string
  remittanceText?: string
}): string {
  const eur = (Math.max(0, input.amountEurCents) / 100).toFixed(2)

  return [
    "BCD",
    "002",
    "1",
    "SCT",
    ECO_VIVO_SEPA_BIC,
    ECO_VIVO_BENEFICIARY,
    ECO_VIVO_SEPA_IBAN,
    `EUR${eur}`,
    "",
    input.reference,
    "",
    input.remittanceText ?? "Plačilo geopodatki.si",
  ].join("\n")
}

export async function runSepaProformaLifecycle(input: {
  sql: SqlExecutor
  now?: Date
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn?: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<SepaProformaLifecycleResult> {
  const now = input.now ?? new Date()
  const reminderWindowBeforeDueMs = 3 * MS_PER_DAY
  const defaultTermDays = 15

  const pgClient: MinimalPgQueryClient = {
    query: async (text, params) => ({
      rows: [...(await input.sql<Record<string, unknown>>(text, params))],
    }),
  }

  const rows = await input.sql<PendingProformaRow>(
    `SELECT o.order_id,
            o.proforma_status,
            o.payment_reference_rf,
            o.created_at::text AS created_at,
            o.expires_at::text AS expires_at,
            o.reminder_sent_at::text AS reminder_sent_at,
            COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
            COALESCE(o.billing_snapshot_json->>'email', o.acquisition->>'buyerEmail') AS buyer_email
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.payment_method = 'bank_transfer'
       AND COALESCE(o.is_test_mode, false) = false
       AND COALESCE(o.payment_state, 'pending') <> 'paid'
       AND o.proforma_status IN ('awaiting_payment', 'reminded')
       AND NOT EXISTS (
         SELECT 1
         FROM ops.unmatched_bank_tx u
         WHERE u.matched_order_id = o.order_id
           AND u.status IN ('new', 'flagged')
       )`
  )

  let reminded = 0
  let expired = 0

  for (const row of rows) {
    const createdAt = new Date(row.created_at)
    const expiresAt = row.expires_at ? new Date(row.expires_at) : null
    const dueAt =
      expiresAt !== null && Number.isFinite(expiresAt.getTime())
        ? expiresAt
        : Number.isFinite(createdAt.getTime())
          ? new Date(createdAt.getTime() + defaultTermDays * MS_PER_DAY)
          : null

    const isExpired = dueAt !== null && dueAt.getTime() <= now.getTime()

    if (isExpired) {
      await input.sql(
        `UPDATE ops.order_ext
         SET proforma_status = 'expired_unpaid',
             payment_state = 'expired'
         WHERE order_id = $1`,
        [row.order_id]
      )
      if (row.buyer_email) {
        try {
          const appUrl =
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          await enqueueEmailJob(
            pgClient,
            {
              to: row.buyer_email,
              replyTo: "podpora@geopodatki.si",
              templatePayload: {
                template: "order_expired",
                orderId: row.order_id,
                amountEurCents: Number(row.unit_amount_cents),
                orderUrl: `${appUrl}/cenik`,
              },
            },
            `sepa-expired:${row.order_id}`
          )
        } catch (err) {
          input.logger?.warn?.("Failed to enqueue order_expired email", {
            orderId: row.order_id,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
      expired += 1
      continue
    }

    // D6: send exactly 1 reminder at due_date - 3 days
    const needsReminder =
      row.proforma_status === "awaiting_payment" &&
      !row.reminder_sent_at &&
      dueAt !== null &&
      now.getTime() >= dueAt.getTime() - reminderWindowBeforeDueMs &&
      now.getTime() < dueAt.getTime()

    if (needsReminder) {
      const paymentRef =
        row.payment_reference_rf?.trim() ||
        `SI00 ${row.order_id.slice(0, 8).toUpperCase()}`
      const amountCents = Number(row.unit_amount_cents)

      if (row.buyer_email) {
        const dueDate = formatLjubljanaDueDate15Days(createdAt)
        await enqueueEmailJob(
          pgClient,
          {
            to: row.buyer_email,
            replyTo: "podpora@geopodatki.si",
            templatePayload: {
              template: "order_sepa_reminder_day3",
              orderId: row.order_id,
              amountEurCents: amountCents,
              iban: ECO_VIVO_SEPA_IBAN,
              referenceSi00: paymentRef,
              dueDateSl: dueDate,
            },
          },
          `sepa-day3-reminder:${row.order_id}`
        )
      }

      await input.sql(
        `UPDATE ops.order_ext
         SET proforma_status = 'reminded',
             reminder_sent_at = $2::timestamptz
         WHERE order_id = $1`,
        [row.order_id, now.toISOString()]
      )
      reminded += 1
    }
  }

  input.logger?.info("Completed SEPA proforma lifecycle tick", {
    reminded,
    expired,
  })

  return { reminded, expired }
}
