import {
  NON_VAT_INVOICE_CLAUSE,
  runNightlySequenceReconciliation,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const AccountingActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("retry"),
    outboxId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("set_eor"),
    outboxId: z.string().uuid(),
    eorCode: z.string().trim().min(4).max(128),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      items: [],
      counts: {},
      reconciliation: null,
      nonVatClause: NON_VAT_INVOICE_CLAUSE,
      sandboxMode: process.env.MINIMAX_SANDBOX_MODE === "true",
    })
  }

  const [itemsRes, countsRes] = await Promise.all([
    sql.query(
      `SELECT id, order_id, idempotency_key, invoice_number,
              payment_method, tax_regime, amount_eur, sync_tier,
              eor_code, revolut_tx_id, status, attempts, last_error,
              created_at, synced_at
       FROM ops.accounting_outbox
       ORDER BY created_at DESC
       LIMIT 40`
    ),
    sql.query<{ status: string; count: string | number }>(
      `SELECT status, COUNT(*)::int AS count
       FROM ops.accounting_outbox
       GROUP BY status`
    ),
  ])

  const counts: Record<string, number> = {}
  for (const row of countsRes.rows) {
    counts[row.status] = Number(row.count)
  }

  const accountingSql: AccountingSqlExecutor = {
    query: async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ) => ({
      rows: [
        ...(await sql.query<T>(text, params ? [...params] : undefined)).rows,
      ],
    }),
  }

  const issuedNumbers = (itemsRes.rows as { invoice_number?: string | null }[])
    .map((r) =>
      Number(
        String(r.invoice_number ?? "")
          .split("-")
          .pop()
      )
    )
    .filter((n) => Number.isFinite(n) && n > 0)

  let reconciliation: Awaited<
    ReturnType<typeof runNightlySequenceReconciliation>
  > | null
  try {
    reconciliation = await runNightlySequenceReconciliation(
      accountingSql,
      "GP",
      issuedNumbers
    )
  } catch {
    reconciliation = null
  }

  return NextResponse.json({
    items: itemsRes.rows,
    counts,
    reconciliation,
    nonVatClause: NON_VAT_INVOICE_CLAUSE,
    sandboxMode: process.env.MINIMAX_SANDBOX_MODE === "true",
  })
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: "Cross-origin forbidden" },
      { status: 403 }
    )
  }

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const parsed = AccountingActionSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  if (parsed.data.action === "retry") {
    await sql.query(
      `UPDATE ops.accounting_outbox
       SET status = 'pending',
           last_error = NULL
       WHERE id = $1`,
      [parsed.data.outboxId]
    )

    return NextResponse.json({ ok: true, status: "pending" })
  }

  await sql.query(
    `UPDATE ops.accounting_outbox
     SET eor_code = $2,
         status = 'pending',
         last_error = NULL
     WHERE id = $1`,
    [parsed.data.outboxId, parsed.data.eorCode]
  )

  return NextResponse.json({ ok: true, status: "pending" })
}
