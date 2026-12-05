import {
  type ModuleTelemetryProvider,
  type OutboxTx,
  recordOutboxEvent,
  sanitizeMetricValue,
} from "@itservant/core"

export interface RecordGeoResolvedOutboxInput {
  brandId: string
  requestId: string
  zoneId: string
  distanceKm: number
  email?: string
  vatId?: string
}

export async function recordGeoResolvedOutbox(
  tx: OutboxTx,
  input: RecordGeoResolvedOutboxInput,
  outboxTable?: unknown
): Promise<void> {
  await recordOutboxEvent(
    tx,
    {
      schemaVersion: 1,
      eventType: "geo.resolved",
      brandId: input.brandId,
      aggregateType: "geo_lookup",
      aggregateId: input.requestId,
      payload: {
        zoneId: input.zoneId,
        distanceKm: input.distanceKm,
        ...(input.email && { email: input.email }),
        ...(input.vatId && { vatId: input.vatId }),
      },
    },
    outboxTable
  )
}

export const geoTelemetryProvider: ModuleTelemetryProvider = {
  moduleId: "geo",
  metricKinds: {
    routes_calculated: "operational_count",
    out_of_zone_requests: "operational_count",
  },
  collect: async (sql, brandId) => {
    const res = await sql.query<{
      routes_calculated: number
      out_of_zone_requests: number
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM core.domain_events WHERE brand_id = $1 AND event_type = 'geo.resolved') AS routes_calculated,
         (SELECT COUNT(*)::int FROM core.domain_events WHERE brand_id = $1 AND event_type = 'geo.resolved' AND payload->>'zoneId' = 'out_of_zone') AS out_of_zone_requests`,
      [brandId]
    )

    const row = res.rows?.[0]

    return {
      routes_calculated: sanitizeMetricValue(
        row?.routes_calculated ?? 0,
        "operational_count"
      ),
      out_of_zone_requests: sanitizeMetricValue(
        row?.out_of_zone_requests ?? 0,
        "operational_count"
      ),
    }
  },
}
