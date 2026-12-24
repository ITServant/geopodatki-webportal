import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UpdateSubBillingSchema = z.object({
  billingCompanyId: z.string().uuid().nullable(),
})

export async function PATCH(req: NextRequest) {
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

  const parsed = UpdateSubBillingSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljaven identifikator podjetja." },
      { status: 400 }
    )
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const membershipRes = await client.query(
    `SELECT role
     FROM ops.company_member
     WHERE user_id = $1 AND status = 'active'
     ORDER BY (role = 'owner') DESC
     LIMIT 1`,
    [session.user.id]
  )
  const memberRole = (membershipRes.rows[0] as undefined | { role?: string })
    ?.role
  if (memberRole && memberRole !== "owner") {
    return NextResponse.json(
      {
        error:
          "Sprememba plačnika naročnine je dovoljena samo lastniku podjetja.",
      },
      { status: 403 }
    )
  }

  if (parsed.data.billingCompanyId) {
    const owned = await client.query(
      `SELECT 1 FROM ops.user_company WHERE user_id = $1 AND company_id = $2 LIMIT 1`,
      [session.user.id, parsed.data.billingCompanyId]
    )
    if (owned.rows.length === 0) {
      return NextResponse.json(
        { error: "Podjetje ni shranjeno v vašem računu." },
        { status: 403 }
      )
    }
  }

  await client.query(
    `UPDATE ops.subscription
     SET billing_company_id = $2,
         updated_at = now()
     WHERE user_id = $1 AND status IN ('active', 'trialing', 'past_due')`,
    [session.user.id, parsed.data.billingCompanyId]
  )

  return NextResponse.json({
    ok: true,
    billingCompanyId: parsed.data.billingCompanyId,
  })
}
