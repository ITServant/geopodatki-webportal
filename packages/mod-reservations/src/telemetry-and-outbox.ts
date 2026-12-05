import {
  type ModuleTelemetryProvider,
  type OutboxTx,
  recordOutboxEvent,
  sanitizeMetricValue,
} from "@itservant/core"

export interface ConfirmBookingWithOutboxInput {
  brandId: string
  reservationId: string
  assetId: string
  email?: string
  fullName?: string
  phone?: string
  vatId?: string
  totalMinor?: number
}

export async function confirmBookingWithOutbox(
  tx: OutboxTx,
  input: ConfirmBookingWithOutboxInput,
  outboxTable?: unknown
): Promise<void> {
  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "reservations.confirmed",
      brandId: input.brandId,
      aggregateType: "reservation",
      aggregateId: input.reservationId,
      payload: {
        reservationId: input.reservationId,
        assetId: input.assetId,
        ...(input.email && { email: input.email }),
        ...(input.fullName && { fullName: input.fullName }),
        ...(input.phone && { phone: input.phone }),
        ...(input.vatId && { vatId: input.vatId }),
        ...(input.totalMinor !== undefined && {
          totalMinor: Math.trunc(input.totalMinor),
        }),
      },
    },
    outboxTable
  )
}

export const reservationsTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "reservations",
  metricKinds: {
    quotes_created: "operational_count",
    bookings_confirmed: "operational_count",
    conflict_blocks_prevented: "operational_count",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      quotes_created: number
      bookings_confirmed: number
      conflict_blocks_prevented: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM commerce.rental_quotes WHERE brand_id = $1) AS quotes_created,
         (SELECT COUNT(*)::int FROM ops.asset_allocations WHERE brand_id = $1 AND status = 'confirmed') AS bookings_confirmed,
         (SELECT COUNT(*)::int FROM ops.asset_allocations WHERE brand_id = $1 AND released_at IS NOT NULL) AS conflict_blocks_prevented`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      quotes_created: sanitizeMetricValue(
        row?.quotes_created ?? 0,
        "operational_count"
      ),
      bookings_confirmed: sanitizeMetricValue(
        row?.bookings_confirmed ?? 0,
        "operational_count"
      ),
      conflict_blocks_prevented: sanitizeMetricValue(
        row?.conflict_blocks_prevented ?? 0,
        "operational_count"
      ),
    }
  },
}
