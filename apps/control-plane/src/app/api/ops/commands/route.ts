import {
  COMMAND_SET_V1,
  evaluateCommandApproval,
  executeModOpsCommand,
} from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const CommandPostSchema = z.object({
  commandName: z.enum(COMMAND_SET_V1),
  idempotencyKey: z.string().min(4),
  reason: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
})

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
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
    requireSecondApprover: policyRes.rows[0]?.value === true,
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

  const parsed = CommandPostSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid command payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"
  const approverId = actorId
  const policyRes = await sql.query<{ value: unknown }>(
    `SELECT value FROM ops.policy WHERE key = 'require_second_approver' LIMIT 1`
  )
  const requireSecondApprover = policyRes.rows[0]?.value === true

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
