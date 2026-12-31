import {
  enqueueEmailJob,
  getPlanChangeSpec,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

interface StripeSubscriptionScheduleSnapshot {
  schedule?: null | string | { id?: string }
}

function extractScheduleId(
  schedule: StripeSubscriptionScheduleSnapshot["schedule"]
): string | null {
  if (typeof schedule === "string" && schedule.trim()) {
    return schedule.trim()
  }
  if (
    schedule &&
    typeof schedule === "object" &&
    typeof schedule.id === "string"
  ) {
    return schedule.id.trim() || null
  }

  return null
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
      { error: "Preklic naročnine je dovoljen samo lastniku podjetja." },
      { status: 403 }
    )
  }

  const subRes = await client.query(
    `SELECT order_id, stripe_subscription_id
     FROM ops.order_ext
     WHERE user_id = $1
       AND payment_state = 'paid'
       AND stripe_subscription_id IS NOT NULL
       AND COALESCE(subscription_status, 'active') IN ('active', 'trialing', 'past_due')
     ORDER BY created_at DESC
     LIMIT 1`,
    [session.user.id]
  )
  const sub = subRes.rows[0] as
    | undefined
    | { order_id: string; stripe_subscription_id: string }

  if (!sub) {
    return NextResponse.json(
      { error: "Aktivne naročnine Stripe ni bilo mogoče najti." },
      { status: 404 }
    )
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()
  if (stripeSecret) {
    const encodedSubId = encodeURIComponent(sub.stripe_subscription_id)
    let stripeSub: StripeSubscriptionScheduleSnapshot
    try {
      const getRes = await fetch(
        `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
        {
          method: "GET",
          headers: { authorization: `Bearer ${stripeSecret}` },
          signal: AbortSignal.timeout(8000),
        }
      )
      if (!getRes.ok) {
        return NextResponse.json(
          { error: "Branje naročnine v sistemu Stripe ni uspelo." },
          { status: 502 }
        )
      }
      stripeSub = (await getRes.json()) as StripeSubscriptionScheduleSnapshot
    } catch {
      return NextResponse.json(
        { error: "Branje naročnine v sistemu Stripe ni uspelo." },
        { status: 502 }
      )
    }

    const existingScheduleId = extractScheduleId(stripeSub.schedule)
    if (existingScheduleId) {
      try {
        const relRes = await fetch(
          `https://api.stripe.com/v1/subscription_schedules/${encodeURIComponent(existingScheduleId)}/release`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${stripeSecret}` },
            signal: AbortSignal.timeout(8000),
          }
        )
        if (!relRes.ok) {
          return NextResponse.json(
            {
              error:
                "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
            },
            { status: 502 }
          )
        }
      } catch {
        return NextResponse.json(
          {
            error: "Sproščanje zakazane spremembe v sistemu Stripe ni uspelo.",
          },
          { status: 502 }
        )
      }
    }

    const body = new URLSearchParams({
      cancel_at_period_end: "true",
    })
    const stripeRes = await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodedSubId}`,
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
        { error: "Preklic naročnine v sistemu Stripe ni uspel." },
        { status: 502 }
      )
    }
  }

  await client.query(
    `UPDATE ops.order_ext
     SET cancel_at_period_end = true
     WHERE order_id = $1`,
    [sub.order_id]
  )
  await client.query(
    `UPDATE ops.subscription
     SET cancel_at_period_end = true,
         pending_sku = NULL,
         scheduled_change_at = NULL,
         updated_at = now()
     WHERE stripe_subscription_id = $1`,
    [sub.stripe_subscription_id]
  )

  const cancelRecipient = session.user.email?.trim()
  if (cancelRecipient) {
    try {
      const appUrl =
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      const subRow = sub as {
        sku?: string | null
        current_period_end?: string | null
      }
      const dateFmt = new Intl.DateTimeFormat("sl-SI", {
        timeZone: "Europe/Ljubljana",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
      const accessUntilSl = subRow.current_period_end
        ? dateFmt.format(new Date(subRow.current_period_end))
        : "ob koncu trenutnega obračunskega obdobja"
      const tierLabel = subRow.sku
        ? (getPlanChangeSpec(subRow.sku)?.nameSl ?? subRow.sku)
        : "Geopodatki B2B"
      await enqueueEmailJob(
        client as unknown as MinimalPgQueryClient,
        {
          to: cancelRecipient,
          replyTo: "podpora@geopodatki.si",
          templatePayload: {
            template: "subscription_canceled",
            tierLabelSl: tierLabel,
            accessUntilSl,
            accountUrl: `${appUrl}/racun`,
          },
        },
        `sub-cancel:${sub.stripe_subscription_id}`
      )
    } catch (err) {
      console.warn("[subscription/cancel] cancel email enqueue failed", {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return NextResponse.json({
    ok: true,
    orderId: sub.order_id,
    cancelAtPeriodEnd: true,
  })
}
