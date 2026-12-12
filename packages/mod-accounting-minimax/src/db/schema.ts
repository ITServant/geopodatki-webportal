import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core"

export const accounting = pgSchema("accounting")

export const invoiceSequence = accounting.table("invoice_sequence", {
  seriesKey: text("series_key").primaryKey(),
  fiscalYear: integer("fiscal_year").notNull(),
  nextNumber: integer("next_number").notNull().default(1),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const issuedInvoice = accounting.table("issued_invoice", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull(),
  invoiceNumber: text("invoice_number").notNull().unique(),
  invoiceSeries: text("invoice_series"),
  zoi: text("zoi"),
  eor: text("eor"),
  minimaxInvoiceId: bigint("minimax_invoice_id", { mode: "number" }),
  pdfObjectKey: text("pdf_object_key"),
  creditNoteOf: uuid("credit_note_of"),
  isTestMode: boolean("is_test_mode").notNull().default(false),
  issuedAt: timestamp("issued_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const fiscalRetryQueue = accounting.table("fiscal_retry_queue", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status")
    .$type<"pending" | "processing" | "succeeded" | "failed">()
    .notNull()
    .default("pending"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastError: text("last_error"),
  payload: jsonb("payload")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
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
