import type { BaseDomainEvent } from "@itservant/core"

import {
  type CrmSqlExecutor,
  projectDomainEventToCrm,
} from "./crm-projector.js"

export interface ExistingDomainRecord {
  eventType: string
  aggregateType: string
  aggregateId: string
  payload: Record<string, unknown>
  occurredAt: Date | string
}

export interface ExistingRecordSource {
  readonly sourceId: string
  listExistingRecords: (
    sql: CrmSqlExecutor,
    brandId: string,
    options?: { limit?: number; offset?: number }
  ) => Promise<ExistingDomainRecord[]>
}

export interface BackfillFromExistingOptions {
  brandId: string
  sources: ExistingRecordSource[]
  batchSize?: number
}

export interface BackfillFromExistingResult {
  brandId: string
  scanned: number
  insertedEvents: number
  projectedActivities: number
  skippedExisting: number
}

async function backfillSingleSource(
  sql: CrmSqlExecutor,
  brandId: string,
  source: ExistingRecordSource,
  batchSize: number
): Promise<{
  scanned: number
  insertedEvents: number
  projectedActivities: number
  skippedExisting: number
}> {
  let scanned = 0
  let insertedEvents = 0
  let projectedActivities = 0
  let skippedExisting = 0
  let offset = 0

  while (true) {
    const records = await source.listExistingRecords(sql, brandId, {
      limit: batchSize,
      offset,
    })

    if (records.length === 0) {
      return { scanned, insertedEvents, projectedActivities, skippedExisting }
    }

    for (const record of records) {
      scanned += 1
      const occurredAtIso =
        record.occurredAt instanceof Date
          ? record.occurredAt.toISOString()
          : record.occurredAt

      const existingRes = await sql.query<{ id: string }>(
        `SELECT id
         FROM core.domain_events
         WHERE brand_id = $1
           AND event_type = $2
           AND aggregate_id = $3
         LIMIT 1`,
        [brandId, record.eventType, record.aggregateId]
      )

      if (existingRes.rows?.[0]?.id) {
        skippedExisting += 1
      } else {
        await sql.query<{ id: string }>(
          `INSERT INTO core.domain_events (
             brand_id,
             schema_version,
             event_type,
             aggregate_type,
             aggregate_id,
             payload,
             occurred_at,
             dispatched_at
           )
           VALUES ($1, 1, $2, $3, $4, $5::jsonb, $6::timestamptz, NOW())
           RETURNING id`,
          [
            brandId,
            record.eventType,
            record.aggregateType,
            record.aggregateId,
            JSON.stringify(record.payload),
            occurredAtIso,
          ]
        )

        insertedEvents += 1
      }

      const envelope: BaseDomainEvent = {
        brandId,
        schemaVersion: 1,
        eventType: record.eventType,
        aggregateType: record.aggregateType,
        aggregateId: record.aggregateId,
        payload: record.payload,
        occurredAt: occurredAtIso,
      }

      const projected = await projectDomainEventToCrm(sql, envelope)

      if (projected.activityInserted) {
        projectedActivities += 1
      }
    }

    if (records.length < batchSize) {
      return { scanned, insertedEvents, projectedActivities, skippedExisting }
    }

    offset += records.length
  }
}

/**
 * Idempotently backfills historical records from existing module tables into
 * `core.domain_events` and projects them into `mod_crm` using
 * `projectDomainEventToCrm`. Must be called inside a transaction or with a
 * connection where `set_config('app.brand_id', brandId, true)` is active.
 */
export async function backfillFromExisting(
  sql: CrmSqlExecutor,
  options: BackfillFromExistingOptions
): Promise<BackfillFromExistingResult> {
  const { brandId, sources } = options
  const batchSize = Math.max(1, options.batchSize ?? 200)

  await sql.query("SELECT set_config('app.brand_id', $1, true)", [brandId])

  let scanned = 0
  let insertedEvents = 0
  let projectedActivities = 0
  let skippedExisting = 0

  for (const source of sources) {
    const counts = await backfillSingleSource(sql, brandId, source, batchSize)

    scanned += counts.scanned
    insertedEvents += counts.insertedEvents
    projectedActivities += counts.projectedActivities
    skippedExisting += counts.skippedExisting
  }

  return {
    brandId,
    scanned,
    insertedEvents,
    projectedActivities,
    skippedExisting,
  }
}
