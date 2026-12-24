import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!stripeSecret || !conn) {
    return NextResponse.json(
      { error: "Portal za obračunavanje Stripe trenutno ni konfiguriran." },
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
          "Upravljanje plačilnega portala je dovoljeno samo lastniku podjetja.",
      },
      { status: 403 }
    )
  }

  const subRes = await client.query(
    `SELECT stripe_customer_id
     FROM ops.order_ext
     WHERE user_id = $1
       AND stripe_customer_id IS NOT NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [session.user.id]
  )
  const customerId = (
    subRes.rows[0] as undefined | { stripe_customer_id?: string }
  )?.stripe_customer_id
  if (!customerId) {
    return NextResponse.json(
      {
        error:
          "Aktivni profil stranke Stripe ni bil najden za ta uporabniški račun.",
      },
      { status: 404 }
    )
  }

  const appUrl = process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
  const body = new URLSearchParams({
    customer: customerId,
    return_url: `${appUrl}/racun`,
  })

  const stripeRes = await fetch(
    "https://api.stripe.com/v1/billing_portal/sessions",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${stripeSecret}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    }
  )

  if (!stripeRes.ok) {
    return NextResponse.json(
      { error: "Odpiranje portala Stripe ni uspelo." },
      { status: 502 }
    )
  }

  const portal = (await stripeRes.json()) as { url?: string }
  if (!portal.url) {
    return NextResponse.json(
      { error: "Stripe ni vrnil povezave do portala." },
      { status: 502 }
    )
  }

  return NextResponse.json({ ok: true, url: portal.url })
}
