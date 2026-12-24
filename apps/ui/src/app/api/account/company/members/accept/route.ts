import { createHash } from "node:crypto"

import {
  runInPaymentTransaction,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const AcceptInviteSchema = z.object({
  token: z.string().trim().min(16).max(256),
})

function getClient(): DrizzleSessionClient | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }

  return db.$client ?? db.session?.client ?? null
}

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = AcceptInviteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Manjka ali je neveljaven žeton povabila." },
      { status: 400 }
    )
  }

  const client = getClient()
  if (!client) {
    return NextResponse.json({ error: "Baza ni dosegljiva." }, { status: 503 })
  }

  const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex")
  const sessionEmail = session.user.email?.trim().toLowerCase() ?? ""

  try {
    const result = await runInPaymentTransaction(
      client as unknown as PaymentPoolLike,
      async (tx) => {
        const inviteRes = await tx.query<{
          id: string
          company_id: string
          invited_email: string
          role: string
          status: string
        }>(
          `SELECT id, company_id, invited_email, role, status
           FROM ops.company_member
           WHERE invite_token_hash = $1
             AND status = 'invited'
           LIMIT 1
           FOR UPDATE`,
          [tokenHash]
        )
        const invite = inviteRes.rows[0]
        if (!invite) {
          return { error: "NOT_FOUND" as const }
        }

        const invitedEmail = invite.invited_email.trim().toLowerCase()
        if (sessionEmail && invitedEmail && sessionEmail !== invitedEmail) {
          return { error: "EMAIL_MISMATCH" as const }
        }

        await tx.query(
          `UPDATE ops.company_member
           SET user_id = $2,
               status = 'active',
               invite_token_hash = NULL,
               accepted_at = now()
           WHERE id = $1`,
          [invite.id, session.user!.id]
        )

        await tx.query(
          `INSERT INTO ops.company_audit_log (
             company_id, actor_user_id, action, target_ref, metadata
           ) VALUES ($1, $2, 'team.accept_invite', $3, $4::jsonb)`,
          [
            invite.company_id,
            session.user!.id,
            invite.id,
            JSON.stringify({ email: invitedEmail, role: invite.role }),
          ]
        )

        return {
          error: null,
          companyId: invite.company_id,
          role: invite.role,
        }
      }
    )

    if (result.error === "NOT_FOUND") {
      return NextResponse.json(
        { error: "Povabilo ni bilo najdeno ali je že bilo uporabljeno." },
        { status: 404 }
      )
    }
    if (result.error === "EMAIL_MISMATCH") {
      return NextResponse.json(
        {
          error:
            "Povabilo je izdano za drug e-poštni naslov. Prijavite se s povabljenim računom.",
        },
        { status: 403 }
      )
    }

    return NextResponse.json({
      ok: true,
      companyId: result.companyId,
      role: result.role,
    })
  } catch {
    return NextResponse.json(
      { error: "Sprejem povabila ni uspel. Poskusite znova." },
      { status: 503 }
    )
  }
}
