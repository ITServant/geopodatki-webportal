import { integer, pgSchema, text, timestamp } from "drizzle-orm/pg-core"

export const accounting = pgSchema("accounting")

export const invoiceSequence = accounting.table("invoice_sequence", {
  seriesKey: text("series_key").primaryKey(),
  fiscalYear: integer("fiscal_year").notNull(),
  nextNumber: integer("next_number").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export interface AccountingSqlExecutor {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>
}

/**
 * Allocates a gap-free invoice number inside an active transaction via `SELECT ... FOR UPDATE`.
 */
export async function allocateNextInvoiceNumber(
  sql: AccountingSqlExecutor,
  seriesKey: string,
  fiscalYear: number
): Promise<string> {
  await sql.query(
    `INSERT INTO accounting.invoice_sequence (series_key, fiscal_year, next_number)
     VALUES ($1, $2, 1)
     ON CONFLICT (series_key) DO NOTHING`,
    [seriesKey, fiscalYear]
  )

  const locked = await sql.query<{ next_number: number }>(
    `SELECT next_number
     FROM accounting.invoice_sequence
     WHERE series_key = $1
     FOR UPDATE`,
    [seriesKey]
  )

  const current = locked.rows[0]?.next_number ?? 1
  await sql.query(
    `UPDATE accounting.invoice_sequence
     SET next_number = next_number + 1,
         updated_at = now()
     WHERE series_key = $1`,
    [seriesKey]
  )

  return `${seriesKey}-${String(fiscalYear)}-${String(current).padStart(6, "0")}`
}
