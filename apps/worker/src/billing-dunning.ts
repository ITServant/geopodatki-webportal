import type { SqlExecutor } from "@itservant/core/worker"
import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"

export interface DunningTickResult {
  reminded: number
  suspended: number
}

interface PastDueOrderRow {
  order_id: string
  stripe_invoice_id: string | null
  dunning_stage: number | string
  dunning_last_sent_at: string | null
  created_at: string
  unit_amount_cents: number | string
  buyer_email: string | null
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

export async function runBillingDunningTick(input: {
  sql: SqlExecutor
  now?: Date
  logger?: { info: (msg: string, meta?: Record<string, unknown>) => void }
}): Promise<DunningTickResult> {
  const now = input.now ?? new Date()
  const rows = await input.sql<PastDueOrderRow>(
    `SELECT o.order_id,
            o.stripe_invoice_id,
            COALESCE(o.dunning_stage, 0) AS dunning_stage,
            o.dunning_last_sent_at::text AS dunning_last_sent_at,
            o.created_at::text AS created_at,
            COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
            o.acquisition->>'buyerEmail' AS buyer_email
     FROM ops.order_ext o
     LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
     WHERE o.subscription_status = 'past_due'`
  )

  const pgClient: MinimalPgQueryClient = {
    query: async (text, params) => ({
      rows: [...(await input.sql<Record<string, unknown>>(text, params))],
    }),
  }
  const appUrl = process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"

  let reminded = 0
  let suspended = 0

  for (const row of rows) {
    const stage = Number(row.dunning_stage ?? 0)
    const refDate = new Date(row.dunning_last_sent_at ?? row.created_at)
    const refTime = refDate.getTime()
    const daysSinceLast = Number.isFinite(refTime)
      ? (now.getTime() - refTime) / MS_PER_DAY
      : 0

    let nextStage: 1 | 2 | 3 | null = null
    if (stage === 0) {
      nextStage = 1
    } else if (stage === 1 && daysSinceLast >= 3) {
      nextStage = 2
    } else if (stage === 2 && daysSinceLast >= 4) {
      nextStage = 3
    } else if (stage >= 3 && daysSinceLast >= 3) {
      await input.sql(
        `UPDATE ops.order_ext
         SET subscription_status = 'canceled',
             cancel_at_period_end = true
         WHERE order_id = $1`,
        [row.order_id]
      )
      await input.sql(
        `UPDATE ops.subscription
         SET status = 'canceled',
             updated_at = now()
         WHERE stripe_subscription_id = (
           SELECT stripe_subscription_id
           FROM ops.order_ext
           WHERE order_id = $1
         )
           AND stripe_subscription_id IS NOT NULL`,
        [row.order_id]
      )
      suspended += 1
      continue
    }

    if (!nextStage) continue

    await input.sql(
      `UPDATE ops.order_ext
       SET dunning_stage = $2,
           dunning_last_sent_at = $3::timestamptz
       WHERE order_id = $1`,
      [row.order_id, nextStage, now.toISOString()]
    )

    if (row.buyer_email) {
      const invKey = row.stripe_invoice_id ?? "latest"
      await enqueueEmailJob(
        pgClient,
        {
          to: row.buyer_email,
          templatePayload: {
            template: "subscription_dunning",
            orderId: row.order_id,
            stage: nextStage,
            amountEurCents: Number(row.unit_amount_cents),
            billingPortalUrl: `${appUrl}/racun`,
          },
        },
        `dunning:${row.order_id}:${String(nextStage)}:${invKey}`
      )
    }
    reminded += 1
  }

  input.logger?.info("Completed billing dunning tick", { reminded, suspended })

  return { reminded, suspended }
}
