import {
  type CrmSqlExecutor,
  projectDomainEventToCrm,
} from "./crm-projector.js"

export interface PruneGatedActivitiesResult {
  deletedCount: number
  skipped: boolean
}

export interface ReplayOutboxResult {
  replayedCount: number
  activitiesInserted: number
}

export async function pruneGatedActivities(
  sql: CrmSqlExecutor,
  brandId: string,
  options: { allowUi: boolean; retainDays?: number }
): Promise<PruneGatedActivitiesResult> {
  // Never prune activities when CRM UI is active
  if (options.allowUi) {
    return { deletedCount: 0, skipped: true }
  }

  const retainDays = Math.max(1, Math.trunc(options.retainDays ?? 90))
  const cutoffDate = new Date(Date.now() - retainDays * 24 * 60 * 60 * 1000)
  const cutoff = cutoffDate.toISOString()

  // Delete only old activities; contacts and contact_identities are preserved indefinitely
  const result = await sql.query(
    `DELETE FROM mod_crm.activities
     WHERE brand_id = $1 AND occurred_at < $2`,
    [brandId, cutoff]
  )

  return {
    deletedCount: result.rowCount ?? 0,
    skipped: false,
  }
}

export async function replayOutboxToCrm(
  sql: CrmSqlExecutor,
  brandId: string
): Promise<ReplayOutboxResult> {
  await sql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])

  const events = await sql.query<{
    brand_id: string
    schema_version: number
    event_type: string
    aggregate_type: string
    aggregate_id: string
    payload: Record<string, unknown>
    occurred_at: Date | string
  }>(
    `SELECT brand_id, schema_version, event_type, aggregate_type, aggregate_id, payload, occurred_at
     FROM core.domain_events
     WHERE brand_id = $1
     ORDER BY occurred_at ASC`,
    [brandId]
  )

  let replayedCount = 0
  let activitiesInserted = 0

  for (const row of events.rows ?? []) {
    const occurredAt =
      row.occurred_at instanceof Date
        ? row.occurred_at.toISOString()
        : String(row.occurred_at)

    const result = await projectDomainEventToCrm(sql, {
      schemaVersion: row.schema_version,
      eventType: row.event_type,
      brandId: row.brand_id,
      aggregateType: row.aggregate_type,
      aggregateId: row.aggregate_id,
      payload: row.payload,
      occurredAt,
    })

    if (result.handled) {
      replayedCount += 1
      if (result.activityInserted) {
        activitiesInserted += 1
      }
    }
  }

  return { replayedCount, activitiesInserted }
}
