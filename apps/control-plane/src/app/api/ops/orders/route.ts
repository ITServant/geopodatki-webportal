import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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
      `SELECT order_id, tax_regime, payment_method, payment_state, price_version_id, created_at
       FROM ops.order_ext
       ORDER BY created_at DESC
       LIMIT 30`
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
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  const body = (await req.json()) as { orderId: string }
  await sql.query(
    `UPDATE ops.order_ext SET payment_state = 'paid' WHERE order_id = $1`,
    [body.orderId]
  )

  const cmd = await executeModOpsCommand(sql, {
    commandName: "order.mark_bank_paid",
    idempotencyKey: `bank-paid:${body.orderId}`,
    actorId: "operator",
    actorRole: "Operator",
    payload: { orderId: body.orderId },
  })

  return NextResponse.json(cmd)
}
