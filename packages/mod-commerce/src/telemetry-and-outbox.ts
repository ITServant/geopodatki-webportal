import {
  type ModuleTelemetryProvider,
  type OutboxTx,
  recordOutboxEvent,
  sanitizeMetricValue,
} from "@itservant/core"

export interface SettleOrderWithOutboxInput {
  brandId: string
  orderId: string
  cartVersion: number
  customerId?: string | null
  breakdown: Record<string, unknown>
  breakdownHash: string
  totalMinor: number
  currency: string
  email?: string
  vatId?: string
  /** Must only be called from server-side webhook/payment settlement, never browser redirect. */
  settlementSource: "server_webhook" | "server_capture"
}

export async function settleOrderWithOutbox(
  tx: OutboxTx,
  input: SettleOrderWithOutboxInput,
  outboxTable?: unknown
): Promise<{ settled: boolean }> {
  let inserted = true

  if (tx.query) {
    const res = await tx.query(
      `INSERT INTO mod_commerce.orders (id, cart_version, customer_id, breakdown, breakdown_hash)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (id) DO NOTHING`,
      [
        input.orderId,
        input.cartVersion,
        input.customerId ?? null,
        JSON.stringify(input.breakdown),
        input.breakdownHash,
      ]
    )
    const rowCount =
      typeof res === "object" && res !== null && "rowCount" in res
        ? Number((res as { rowCount?: number | null }).rowCount ?? 0)
        : 1

    inserted = rowCount > 0
  }

  if (!inserted) {
    return { settled: false }
  }

  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "commerce.order_settled",
      brandId: input.brandId,
      aggregateType: "order",
      aggregateId: input.orderId,
      payload: {
        orderId: input.orderId,
        totalMinor: Math.trunc(input.totalMinor),
        currency: input.currency,
        settlementSource: input.settlementSource,
        ...(input.email && { email: input.email }),
        ...(input.vatId && { vatId: input.vatId }),
      },
    },
    outboxTable
  )

  return { settled: true }
}

export const commerceTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "commerce",
  metricKinds: {
    orders_settled_count: "operational_count",
    gross_revenue_cents: "cents",
    abandoned_checkouts_count: "operational_count",
    credit_notes_count: "operational_count",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      orders_settled_count: number
      gross_revenue_cents: number
      abandoned_checkouts_count: number
      credit_notes_count: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM mod_commerce.orders) AS orders_settled_count,
         (SELECT COALESCE(SUM((breakdown->>'totalCents')::bigint), 0)::int FROM mod_commerce.orders) AS gross_revenue_cents,
         (SELECT COUNT(*)::int FROM mod_commerce.idempotency WHERE status = 'failed') AS abandoned_checkouts_count,
         (SELECT COUNT(*)::int FROM commerce.billing_batches WHERE brand_id = $1 AND status = 'CREDIT_NOTE') AS credit_notes_count`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      orders_settled_count: sanitizeMetricValue(
        row?.orders_settled_count ?? 0,
        "operational_count"
      ),
      gross_revenue_cents: sanitizeMetricValue(
        row?.gross_revenue_cents ?? 0,
        "cents"
      ),
      abandoned_checkouts_count: sanitizeMetricValue(
        row?.abandoned_checkouts_count ?? 0,
        "operational_count"
      ),
      credit_notes_count: sanitizeMetricValue(
        row?.credit_notes_count ?? 0,
        "operational_count"
      ),
    }
  },
}
