import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const OrderMarkBankPaidSchema = z.object({
  orderId: z.string().uuid(),
})

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      orders: [],
      ytdEur: 0,
      vatThresholdEur: 60_000,
      alertPct: 80,
      alertTriggered: false,
    })
  }

  const [ordersRes, ytdRes, policyRes] = await Promise.all([
    sql.query(
      `SELECT o.order_id,
              o.tax_regime,
              o.payment_method,
              o.payment_state,
              o.subscription_status,
              o.revolut_tx_id,
              o.created_at,
              o.acquisition->>'buyerEmail' AS buyer_email,
              COALESCE(p.sku, o.price_version_id::text) AS sku,
              COALESCE(pv.unit_amount_cents, 0) AS unit_amount_cents,
              ao.status AS minimax_status,
              ao.invoice_number AS minimax_invoice_number
       FROM ops.order_ext o
       LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
       LEFT JOIN pricing.product p ON p.id = pv.product_id
       LEFT JOIN ops.accounting_outbox ao ON ao.order_id = o.order_id
       ORDER BY o.created_at DESC
       LIMIT 40`
    ),
    sql.query<{ ytd_eur: string | number }>(
      `SELECT COALESCE(ytd_eur, 0) AS ytd_eur
       FROM ops.revenue_ytd
       WHERE calendar_year = date_trunc('year', now())
       LIMIT 1`
    ),
    sql.query<{ key: string; value: number }>(
      `SELECT key, (value::text)::numeric AS value
       FROM ops.policy
       WHERE key IN ('vat_threshold_eur', 'vat_threshold_alert_pct')`
    ),
  ])

  const ytdEur = Number(ytdRes.rows[0]?.ytd_eur ?? 0)
  const threshold = Number(
    policyRes.rows.find((p) => p.key === "vat_threshold_eur")?.value ?? 60_000
  )
  const alertPct = Number(
    policyRes.rows.find((p) => p.key === "vat_threshold_alert_pct")?.value ?? 80
  )
  const pctUsed = threshold > 0 ? (ytdEur / threshold) * 100 : 0

  return NextResponse.json({
    orders: ordersRes.rows,
    ytdEur,
    vatThresholdEur: threshold,
    alertPct,
    alertTriggered: pctUsed >= alertPct,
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

  const parsed = OrderMarkBankPaidSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid orderId", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const { orderId } = parsed.data
  const actorId = auth.actor ?? "operator"

  const updated = await sql.query<{ order_id: string }>(
    `UPDATE ops.order_ext
     SET payment_state = 'paid'
     WHERE order_id = $1
       AND payment_method = 'bank_transfer'
     RETURNING order_id`,
    [orderId]
  )
  if (updated.rows.length === 0) {
    return NextResponse.json(
      { error: "Bank transfer order not found" },
      { status: 404 }
    )
  }

  const cmd = await executeModOpsCommand(sql, {
    commandName: "order.mark_bank_paid",
    idempotencyKey: `bank-paid:${orderId}`,
    actorId,
    actorRole: "Operator",
    payload: { orderId },
  })

  return NextResponse.json(cmd)
}
