import { NON_VAT_INVOICE_CLAUSE } from "@itservant/mod-accounting-minimax"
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

  const sp = req.nextUrl.searchParams
  const search = sp.get("search")?.trim() ?? ""
  const status = sp.get("status")?.trim() ?? ""
  const paymentMethod = sp.get("paymentMethod")?.trim() ?? ""
  const modeParam = sp.get("mode")?.trim().toLowerCase() ?? "all"
  const rawLimit = Number(sp.get("limit") ?? 50)
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.trunc(rawLimit)))
    : 50
  const rawOffset = Number(sp.get("offset") ?? 0)
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.trunc(rawOffset))
    : 0

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      items: [],
      totalCount: 0,
      limit,
      offset,
      counts: {},
      reconciliation: null,
      nonVatClause: NON_VAT_INVOICE_CLAUSE,
      sandboxMode,
    })
  }

  const whereClauses: string[] = []
  const whereParams: unknown[] = []
  const addParam = (val: unknown) => {
    whereParams.push(val)

    return `$${String(whereParams.length)}`
  }

  if (modeParam === "live") {
    whereClauses.push("COALESCE(ab.is_test_mode, false) = false")
  } else if (modeParam === "test") {
    whereClauses.push("COALESCE(ab.is_test_mode, false) = true")
  }
  if (status && status !== "all") {
    whereClauses.push(`ab.status = ${addParam(status)}`)
  }
  if (paymentMethod && paymentMethod !== "all") {
    whereClauses.push(`ab.payment_method = ${addParam(paymentMethod)}`)
  }
  if (search) {
    const p = addParam(`%${search}%`)
    whereClauses.push(
      `(ab.order_id::text ILIKE ${p}
        OR COALESCE(ab.invoice_number, '') ILIKE ${p}
        OR COALESCE(ab.revolut_tx_id, '') ILIKE ${p}
        OR COALESCE(oe.acquisition->>'buyerEmail', '') ILIKE ${p}
        OR COALESCE(c.legal_name, '') ILIKE ${p}
        OR ('SI00 ' || UPPER(LEFT(ab.order_id::text, 8))) ILIKE ${p})`
    )
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : ""
  const hasFilters = whereClauses.length > 0
  const limitPlaceholder = `$${String(whereParams.length + 1)}`
  const offsetPlaceholder = `$${String(whereParams.length + 2)}`

  const [itemsRes, countsRes, totalRes] = await Promise.all([
    sql.query(
      hasFilters
        ? `SELECT ab.id, ab.order_id, ab.idempotency_key, ab.invoice_number,
                  ab.payment_method, ab.tax_regime, ab.amount_eur, ab.sync_tier,
                  ab.eor_code, ab.revolut_tx_id, ab.status, ab.attempts, ab.last_error,
                  ab.is_test_mode, ab.minimax_external_id, ab.minimax_org_id, ab.document_stage,
                  ab.last_http_status, ab.last_attempt_at,
                  ab.created_at, ab.synced_at,
                  oe.acquisition->>'buyerEmail' AS buyer_email,
                  c.legal_name AS billing_company_name
           FROM ops.accounting_outbox ab
           LEFT JOIN ops.order_ext oe ON oe.order_id = ab.order_id
           LEFT JOIN ops.company c ON c.id = oe.billing_company_id
           ${whereSql}
           ORDER BY ab.created_at DESC
           LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`
        : `SELECT ab.id, ab.order_id, ab.idempotency_key, ab.invoice_number,
                  ab.payment_method, ab.tax_regime, ab.amount_eur, ab.sync_tier,
                  ab.eor_code, ab.revolut_tx_id, ab.status, ab.attempts, ab.last_error,
                  ab.is_test_mode, ab.minimax_external_id, ab.minimax_org_id, ab.document_stage,
                  ab.last_http_status, ab.last_attempt_at,
                  ab.created_at, ab.synced_at
           FROM ops.accounting_outbox ab
           ORDER BY ab.created_at DESC
           LIMIT $1 OFFSET $2`,
      hasFilters ? [...whereParams, limit, offset] : [limit, offset]
    ),
    sql.query<{ status: string; count: string | number }>(
      modeParam === "live"
        ? `SELECT status, COUNT(*)::int AS count
           FROM ops.accounting_outbox
           WHERE COALESCE(is_test_mode, false) = false
           GROUP BY status`
        : modeParam === "test"
          ? `SELECT status, COUNT(*)::int AS count
             FROM ops.accounting_outbox
             WHERE COALESCE(is_test_mode, false) = true
             GROUP BY status`
          : `SELECT status, COUNT(*)::int AS count
             FROM ops.accounting_outbox
             GROUP BY status`
    ),
    hasFilters
      ? sql.query<{ total: string | number }>(
          `SELECT COUNT(*)::int AS total
           FROM ops.accounting_outbox ab
           LEFT JOIN ops.order_ext oe ON oe.order_id = ab.order_id
           LEFT JOIN ops.company c ON c.id = oe.billing_company_id
           ${whereSql}`,
          whereParams
        )
      : Promise.resolve({ rows: [] as { total: string | number }[] }),
  ])

  const counts: Record<string, number> = {}
  let allTotal = 0
  for (const row of countsRes.rows) {
    const n = Number(row.count)
    counts[row.status] = n
    allTotal += n
  }
  const totalCount = hasFilters
    ? Number(totalRes.rows[0]?.total ?? itemsRes.rows.length)
    : allTotal || itemsRes.rows.length

  return NextResponse.json({
    items: itemsRes.rows,
    totalCount,
    limit,
    offset,
    counts,
    reconciliation: null,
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

    const actorId = auth.actor ?? "operator"
    const cmdIdempotencyKey = `accounting-retry:${parsed.data.outboxId}:${String(Date.now())}`
    const cmdPayload = JSON.stringify({
      outboxId: parsed.data.outboxId,
    })
    await sql.query(
      `INSERT INTO ops.command (command_name, idempotency_key, actor_id, actor_role, payload, status, executed_at)
       VALUES ('accounting.retry', $1, $2, 'Operator', $3::jsonb, 'executed', now())
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [cmdIdempotencyKey, actorId, cmdPayload]
    )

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
