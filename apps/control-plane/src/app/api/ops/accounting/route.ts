import {
  NON_VAT_INVOICE_CLAUSE,
  runNightlySequenceReconciliation,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"
import { executeModOpsCommand } from "@itservant/mod-ops"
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
  z.object({
    action: z.literal("dismiss"),
    outboxId: z.string().uuid(),
    note: z.string().trim().min(3).max(500),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sandboxMode =
    process.env.PAYMENT_MODE?.trim().toLowerCase() !== "live" ||
    process.env.MINIMAX_SANDBOX_MODE === "true" ||
    process.env.MINIMAX_ENABLED?.trim().toLowerCase() !== "true"

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      items: [],
      counts: {},
      reconciliation: null,
      nonVatClause: NON_VAT_INVOICE_CLAUSE,
      sandboxMode,
    })
  }

  const [itemsRes, countsRes] = await Promise.all([
    sql.query(
      `SELECT id, order_id, idempotency_key, invoice_number,
              payment_method, tax_regime, amount_eur, sync_tier,
              eor_code, revolut_tx_id, status, attempts, last_error,
              is_test_mode, minimax_external_id, minimax_org_id, document_stage,
              last_http_status, last_attempt_at,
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
    sandboxMode,
  })
}

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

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
    const updated = await sql.query(
      `UPDATE ops.accounting_outbox
       SET status = 'pending',
           attempts = 0,
           last_error = NULL,
           last_http_status = NULL,
           next_attempt_at = now(),
           updated_at = now()
       WHERE id = $1
       RETURNING id`,
      [parsed.data.outboxId]
    )

    if (updated.rows.length === 0) {
      return NextResponse.json(
        { error: "Outbox row not found" },
        { status: 404 }
      )
    }

    return NextResponse.json({ ok: true, status: "pending", attempts: 0 })
  }

  if (parsed.data.action === "dismiss") {
    const updated = await sql.query(
      `UPDATE ops.accounting_outbox
       SET status = 'dismissed',
           last_error = $2,
           last_attempt_at = now()
       WHERE id = $1
         AND status NOT IN ('synced', 'awaiting_eor')
       RETURNING id`,
      [parsed.data.outboxId, `Dismissed by operator: ${parsed.data.note}`]
    )

    if (updated.rows.length === 0) {
      return NextResponse.json(
        {
          error:
            "Outbox row not found or cannot be dismissed (synced/awaiting_eor rows are protected).",
        },
        { status: 409 }
      )
    }

    const actorId = auth.actor ?? "operator"
    await executeModOpsCommand(sql, {
      commandName: "accounting.dismiss",
      idempotencyKey: `accounting-dismiss:${parsed.data.outboxId}:${String(Date.now())}`,
      actorId,
      actorRole: "Operator",
      payload: {
        outboxId: parsed.data.outboxId,
        note: parsed.data.note,
      },
    })

    return NextResponse.json({ ok: true, status: "dismissed" })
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
