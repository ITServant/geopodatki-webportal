import {
  evaluateCommandApproval,
  executeModOpsCommand,
  type ModOpsCommandName,
} from "@itservant/mod-ops"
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
    return NextResponse.json({ commands: [], requireSecondApprover: false })
  }

  const [cmdRes, policyRes] = await Promise.all([
    sql.query(
      `SELECT id, command_name, actor_id, actor_role, status, created_at
       FROM ops.command
       ORDER BY created_at DESC
       LIMIT 30`
    ),
    sql.query<{ value: unknown }>(
      `SELECT value FROM ops.policy WHERE key = 'require_second_approver' LIMIT 1`
    ),
  ])

  return NextResponse.json({
    commands: cmdRes.rows,
    requireSecondApprover: Boolean(policyRes.rows[0]?.value),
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

  const body = (await req.json()) as {
    commandName: ModOpsCommandName
    idempotencyKey: string
    actorId?: string
    approverId?: string
    reason?: string
    payload?: Record<string, unknown>
  }

  const actorId = body.actorId ?? "operator"
  const approverId = body.approverId ?? actorId
  const policyRes = await sql.query<{ value: unknown }>(
    `SELECT value FROM ops.policy WHERE key = 'require_second_approver' LIMIT 1`
  )
  const requireSecondApprover = Boolean(policyRes.rows[0]?.value)

  if (
    ["order.refund", "invoice.void_and_credit", "tax_regime.switch"].includes(
      body.commandName
    )
  ) {
    const approval = evaluateCommandApproval({
      commandActorId: actorId,
      approverId,
      requireSecondApprover,
      reason: body.reason,
    })

    const result = await executeModOpsCommand(sql, {
      commandName: body.commandName,
      idempotencyKey: body.idempotencyKey,
      actorId,
      actorRole: "Approver",
      payload: { ...body.payload, approval },
    })

    await sql.query(
      `INSERT INTO ops.command_approval (command_id, approver_id, self_approved, decision, reason)
       VALUES ($1, $2, $3, 'approved', $4)
       ON CONFLICT (command_id, approver_id) DO NOTHING`,
      [result.commandId, approverId, approval.selfApproved, approval.reason]
    )

    return NextResponse.json({ ...result, approval })
  }

  const result = await executeModOpsCommand(sql, {
    commandName: body.commandName,
    idempotencyKey: body.idempotencyKey,
    actorId,
    actorRole: "Operator",
    payload: body.payload ?? {},
  })

  return NextResponse.json(result)
}
