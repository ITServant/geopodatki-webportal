import type { OutboxSqlClient } from "./dispatcher.js"
import { normalizeBrandId } from "../config/loader.js"
import { recordOutboxEvent } from "../contracts/events.js"

export interface ReconcileOutboxResult {
  formsInserted: number
  ordersInserted: number
}

export async function forEachBrandWithRls<T>(
  sql: OutboxSqlClient,
  brandIds: readonly string[],
  fn: (txSql: OutboxSqlClient, brandId: string) => Promise<T>
): Promise<T[]> {
  const results: T[] = []

  for (const brandId of brandIds) {
    await sql.query("BEGIN")
    try {
      await sql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])
      results.push(await fn(sql, brandId))
      await sql.query("COMMIT")
    } catch (error) {
      await sql.query("ROLLBACK")
      throw error
    }
  }

  return results
}

export async function pruneDispatchedOutboxEvents(
  txSql: OutboxSqlClient,
  brandId: string,
  retainDays = 395
): Promise<number> {
  await txSql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])
  const safeDays = Math.max(1, Math.trunc(retainDays))
  const res = await txSql.query(
    `DELETE FROM core.domain_events
     WHERE brand_id = $1
       AND dispatched_at IS NOT NULL
       AND occurred_at < NOW() - ($2::int || ' days')::interval`,
    [brandId, safeDays]
  )

  return res.rowCount ?? 0
}

export async function requeueDeadLettered(
  dbOrTx: OutboxSqlClient,
  brandId: string,
  eventIds?: readonly string[]
): Promise<number> {
  const normalizedBrand = normalizeBrandId(brandId)

  await dbOrTx.query(`SELECT set_config('app.brand_id', $1, true)`, [
    normalizedBrand,
  ])

  const res =
    eventIds && eventIds.length > 0
      ? await dbOrTx.query(
          `UPDATE core.domain_events
           SET dead_lettered_at = NULL,
               attempts = 0
           WHERE brand_id = $1
             AND dead_lettered_at IS NOT NULL
             AND id = ANY($2::uuid[])`,
          [normalizedBrand, [...eventIds]]
        )
      : await dbOrTx.query(
          `UPDATE core.domain_events
           SET dead_lettered_at = NULL,
               attempts = 0
           WHERE brand_id = $1
             AND dead_lettered_at IS NOT NULL`,
          [normalizedBrand]
        )

  return res.rowCount ?? 0
}

export async function reconcileMissingOutboxEvents(
  txSql: OutboxSqlClient,
  brandId: string
): Promise<ReconcileOutboxResult> {
  await txSql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])

  let formsInserted = 0
  let ordersInserted = 0

  const regCheck = await txSql.query<{
    forms_tbl: string | null
    orders_tbl: string | null
  }>(
    `SELECT
       to_regclass('mod_forms.form_submissions')::text AS forms_tbl,
       to_regclass('mod_commerce.orders')::text AS orders_tbl`
  )

  const hasForms = Boolean(regCheck.rows?.[0]?.forms_tbl)
  const hasOrders = Boolean(regCheck.rows?.[0]?.orders_tbl)

  if (hasForms) {
    const missingForms = await txSql.query<{
      id: string
      form_id: string
      stage: string
      created_at: Date | string
    }>(
      `SELECT f.id, f.form_id, f.stage, f.created_at
       FROM mod_forms.form_submissions f
       WHERE NOT EXISTS (
         SELECT 1 FROM core.domain_events e
         WHERE e.brand_id = $1
           AND e.aggregate_type = 'form_submission'
           AND e.aggregate_id = f.id
       )
       ORDER BY f.created_at ASC
       LIMIT 100`,
      [brandId]
    )

    for (const row of missingForms.rows ?? []) {
      const occurredAt =
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at)

      await recordOutboxEvent(txSql, {
        schemaVersion: 1,
        eventType: "forms.submitted",
        brandId,
        aggregateType: "form_submission",
        aggregateId: row.id,
        payload: {
          submissionId: row.id,
          formId: row.form_id,
          stage: row.stage,
        },
        occurredAt,
      })
      formsInserted += 1
    }
  }

  if (hasOrders) {
    const missingOrders = await txSql.query<{
      id: string
      breakdown: Record<string, unknown>
      created_at: Date | string
    }>(
      `SELECT o.id, o.breakdown, o.created_at
       FROM mod_commerce.orders o
       WHERE NOT EXISTS (
         SELECT 1 FROM core.domain_events e
         WHERE e.brand_id = $1
           AND e.aggregate_type = 'order'
           AND e.aggregate_id = o.id
       )
       ORDER BY o.created_at ASC
       LIMIT 100`,
      [brandId]
    )

    for (const row of missingOrders.rows ?? []) {
      const occurredAt =
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at)
      const totalMinor =
        typeof row.breakdown?.totalCents === "number"
          ? Math.trunc(row.breakdown.totalCents)
          : 0

      await recordOutboxEvent(txSql, {
        schemaVersion: 1,
        eventType: "commerce.order_settled",
        brandId,
        aggregateType: "order",
        aggregateId: row.id,
        payload: {
          orderId: row.id,
          totalMinor,
          currency: "EUR",
        },
        occurredAt,
      })
      ordersInserted += 1
    }
  }

  return { formsInserted, ordersInserted }
}
