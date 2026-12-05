import {
  type ModuleTelemetryProvider,
  type OutboxTx,
  recordOutboxEvent,
  sanitizeMetricValue,
} from "@itservant/core"

export interface RecordVascoPartnerSyncedInput {
  brandId: string
  partnerId: string
  vatId?: string
  legalName?: string
}

export async function recordVascoPartnerSyncedOutbox(
  tx: OutboxTx,
  input: RecordVascoPartnerSyncedInput,
  outboxTable?: unknown
): Promise<void> {
  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "vasco.partner_synced",
      brandId: input.brandId,
      aggregateType: "vasco_partner",
      aggregateId: input.partnerId,
      payload: {
        partnerId: input.partnerId,
        ...(input.vatId && { vatId: input.vatId }),
        ...(input.legalName && { legalName: input.legalName }),
      },
    },
    outboxTable
  )
}

export const vascoTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "accounting-vasco",
  metricKinds: {
    invoices_exported_count: "operational_count",
    export_validation_errors: "operational_count",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      invoices_exported_count: number
      export_validation_errors: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM commerce.billing_batches WHERE brand_id = $1 AND status IN ('PUSHED', 'INVOICED')) AS invoices_exported_count,
         (SELECT COUNT(*)::int FROM core.domain_events WHERE brand_id = $1 AND event_type = 'vasco.partner_synced' AND last_error IS NOT NULL) AS export_validation_errors`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      invoices_exported_count: sanitizeMetricValue(
        row?.invoices_exported_count ?? 0,
        "operational_count"
      ),
      export_validation_errors: sanitizeMetricValue(
        row?.export_validation_errors ?? 0,
        "operational_count"
      ),
    }
  },
}
