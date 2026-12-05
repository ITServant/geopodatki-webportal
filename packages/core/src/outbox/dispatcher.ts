import { readDisabledSubscribersEnv } from "../config/loader.js"
import type { BaseDomainEvent } from "../contracts/events.js"

export interface OutboxSqlClient {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows?: T[]; rowCount?: number | null }>
}

export interface OutboxSubscriber {
  id: string
  handle: (event: BaseDomainEvent, sql: OutboxSqlClient) => Promise<void>
}

export interface OutboxDispatchSummary {
  claimed: number
  dispatched: number
  failed: number
  skippedSubscribers: string[]
}

interface PendingDomainEventRow {
  id: string
  brand_id: string
  schema_version: number
  event_type: string
  aggregate_type: string
  aggregate_id: string
  payload: Record<string, unknown>
  occurred_at: Date | string
  attempts: number
}

export function parseDisabledSubscribers(rawEnv?: string): Set<string> {
  const source = rawEnv ?? readDisabledSubscribersEnv() ?? ""

  const disabled = new Set<string>()

  for (const part of source.split(",")) {
    const trimmed = part.trim().toLowerCase()

    if (trimmed.length > 0) {
      disabled.add(trimmed)
    }
  }

  return disabled
}

export class OutboxDispatcher {
  private readonly subscribers: readonly OutboxSubscriber[]
  private readonly batchSize: number
  private readonly disabledSubscribers: Set<string>

  constructor(options: {
    subscribers: readonly OutboxSubscriber[]
    batchSize?: number
    disabledSubscribersEnv?: string
  }) {
    this.subscribers = options.subscribers
    this.batchSize = Math.max(1, Math.trunc(options.batchSize ?? 25))
    this.disabledSubscribers = parseDisabledSubscribers(
      options.disabledSubscribersEnv
    )
  }

  async drainBrandBatch(
    txSql: OutboxSqlClient,
    brandId: string
  ): Promise<OutboxDispatchSummary> {
    await txSql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])

    const pending = await txSql.query<PendingDomainEventRow>(
      `SELECT id, brand_id, schema_version, event_type, aggregate_type, aggregate_id, payload, occurred_at, attempts
       FROM core.domain_events
       WHERE brand_id = $1
         AND dispatched_at IS NULL
         AND dead_lettered_at IS NULL
         AND attempts < 5
       ORDER BY occurred_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [brandId, this.batchSize]
    )

    const rows = pending.rows ?? []
    const activeSubscribers = this.subscribers.filter(
      (sub) => !this.disabledSubscribers.has(sub.id.toLowerCase())
    )
    const skippedSubscribers = this.subscribers
      .filter((sub) => this.disabledSubscribers.has(sub.id.toLowerCase()))
      .map((sub) => sub.id)

    let dispatched = 0
    let failed = 0

    for (const row of rows) {
      const occurredAt =
        row.occurred_at instanceof Date
          ? row.occurred_at.toISOString()
          : String(row.occurred_at)

      const event: BaseDomainEvent = {
        schemaVersion: 1,
        eventType: row.event_type,
        brandId: row.brand_id,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        payload: row.payload,
        occurredAt,
      }

      try {
        for (const subscriber of activeSubscribers) {
          await subscriber.handle(event, txSql)
        }

        await txSql.query(
          `UPDATE core.domain_events
           SET dispatched_at = NOW(), last_error = NULL
           WHERE id = $1`,
          [row.id]
        )
        dispatched += 1
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)

        await txSql.query(
          `UPDATE core.domain_events
           SET attempts = attempts + 1,
               last_error = $2,
               dead_lettered_at = CASE WHEN attempts + 1 >= 5 THEN NOW() ELSE dead_lettered_at END
           WHERE id = $1`,
          [row.id, message.slice(0, 1000)]
        )
        failed += 1
      }
    }

    return {
      claimed: rows.length,
      dispatched,
      failed,
      skippedSubscribers,
    }
  }
}
