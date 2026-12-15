import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

import { auth } from "@/lib/auth"
import { getGeoPool } from "@/lib/geo-db"
import { signOrderAccessToken } from "@/lib/order-access-token"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CREDIT_PACK_SKUS = new Set([
  "pack_5",
  "pack_10",
  "credit_pack_10",
  "credit_pack_25",
  "credit_pack_50",
])

interface OrderRow {
  order_id: string
  user_id: string | null
  company_id: string | null
  parcel_eid: string | null
  payment_state: string
  stripe_session_id: string | null
  email_sent_at: string | null
  buyer_email: string | null
  sku: string | null
  unit_amount_cents: number | string | null
}

async function resolveOrderAccessUrl(
  orderId: string,
  parcelEid: string | null,
  appUrl: string
): Promise<string> {
  if (!parcelEid?.trim()) {
    return `${appUrl}/racun`
  }
  const geo = getGeoPool()
  if (!geo) {
    return `${appUrl}/racun`
  }
  try {
    const pRes = await geo.query<{ ko_id: number; parcel_number: string }>(
      `SELECT ko_id, parcel_number FROM cadastre.parcels WHERE eid = $1 LIMIT 1`,
      [parcelEid.trim()]
    )
    const pRow = pRes.rows[0]
    if (pRow) {
      const token = signOrderAccessToken(orderId, parcelEid.trim())

      return `${appUrl}/analiza/${String(pRow.ko_id)}/${encodeURIComponent(pRow.parcel_number.replaceAll("/", "-"))}?checkout=success&order=${orderId}&token=${encodeURIComponent(token)}`
    }
  } catch {
    // Fall back to /racun
  }

  return `${appUrl}/racun`
}

export async function reconcileOrderOnReturn(
  orderId: string | null | undefined,
  opts?: { sessionId?: string | null; requestHeaders?: Headers }
): Promise<{ paid: boolean; sku: string | null }> {
  if (!orderId || !UUID_RE.test(orderId)) {
    return { paid: false, sku: null }
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return { paid: false, sku: null }
  }

  const db = getAppDb(conn) as unknown as {
    $client?: {
      query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
    }
    session?: {
      client?: {
        query: (
          text: string,
          params?: unknown[]
        ) => Promise<{ rows: unknown[] }>
      }
    }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return { paid: false, sku: null }
  }

  let row: OrderRow | undefined
  try {
    const res = await client.query(
      `SELECT o.order_id,
              o.user_id,
              o.company_id,
              o.parcel_eid,
              o.payment_state,
              o.stripe_session_id,
              o.email_sent_at::text AS email_sent_at,
              o.acquisition->>'buyerEmail' AS buyer_email,
              pv.sku,
              COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents
       FROM ops.order_ext o
       LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE o.order_id = $1
       LIMIT 1`,
      [orderId]
    )
    row = res.rows[0] as OrderRow | undefined
  } catch (err) {
    console.error("[reconcile-stripe-order] order query failed", err)

    return { paid: false, sku: null }
  }

  if (!row) {
    return { paid: false, sku: null }
  }

  let isPaid = row.payment_state === "paid"
  const stripeSessionId = opts?.sessionId?.trim() || row.stripe_session_id
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()

  if (
    !isPaid &&
    row.payment_state === "pending" &&
    stripeSessionId &&
    stripeSecret
  ) {
    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(stripeSessionId)}`,
        {
          headers: { authorization: `Bearer ${stripeSecret}` },
          signal: AbortSignal.timeout(6000),
        }
      )
      if (stripeRes.ok) {
        const session = (await stripeRes.json()) as {
          payment_status?: string
          customer?: string | null
          subscription?: string | null
          payment_intent?: string | null
          livemode?: boolean
        }
        if (session.payment_status === "paid") {
          const customerId =
            typeof session.customer === "string" ? session.customer : null
          const subscriptionId =
            typeof session.subscription === "string"
              ? session.subscription
              : null
          const paymentIntentId =
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : null

          await client.query(
            `UPDATE ops.order_ext
             SET payment_state = 'paid',
                 paid_at = COALESCE(paid_at, now()),
                 stripe_session_id = COALESCE(stripe_session_id, $2),
                 stripe_customer_id = COALESCE($3, stripe_customer_id),
                 stripe_subscription_id = COALESCE($4, stripe_subscription_id),
                 stripe_payment_intent_id = COALESCE($5, stripe_payment_intent_id),
                 subscription_status = CASE
                   WHEN $4 IS NOT NULL THEN 'active'
                   ELSE subscription_status
                 END
             WHERE order_id = $1 AND payment_state = 'pending'`,
            [
              orderId,
              stripeSessionId,
              customerId,
              subscriptionId,
              paymentIntentId,
            ]
          )

          if (row.sku && CREDIT_PACK_SKUS.has(row.sku)) {
            await client.query(
              `UPDATE ops.credit_pack_balance
               SET credits_remaining = credits_total,
                   expires_at = COALESCE(expires_at, now() + interval '12 months')
               WHERE order_id = $1`,
              [orderId]
            )
          }

          if (subscriptionId && row.user_id) {
            await client.query(
              `UPDATE ops.subscription
               SET stripe_subscription_id = COALESCE(stripe_subscription_id, $1),
                   status = 'active',
                   updated_at = now()
               WHERE user_id = $2 AND status = 'incomplete'`,
              [subscriptionId, row.user_id]
            )
          }

          isPaid = true
        }
      }
    } catch (err) {
      console.error(
        "[reconcile-stripe-order] Stripe reconciliation failed",
        err
      )
      // Best-effort Stripe reconciliation; webhook will still handle fulfillment
    }
  }

  if (isPaid && !row.email_sent_at && row.buyer_email?.trim()) {
    try {
      const claimRes = await client.query(
        `UPDATE ops.order_ext
         SET email_sent_at = now()
         WHERE order_id = $1 AND email_sent_at IS NULL
         RETURNING order_id`,
        [orderId]
      )
      if (claimRes.rows.length > 0) {
        const cleanEmail = row.buyer_email.trim()
        const appUrl =
          process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
        const pdfUrl = await resolveOrderAccessUrl(
          orderId,
          row.parcel_eid,
          appUrl
        )
        await enqueueEmailJob(
          client as unknown as MinimalPgQueryClient,
          {
            to: cleanEmail,
            templatePayload: {
              template: "order_confirmed_b2c",
              orderId,
              amountEurCents: Number(row.unit_amount_cents ?? 0),
              pdfUrl,
            },
          },
          `order-confirmed:${orderId}`
        )

        if (opts?.requestHeaders) {
          try {
            await (
              auth.api as unknown as {
                signInMagicLink?: (opts: {
                  body: { email: string; callbackURL: string }
                  headers: Headers
                }) => Promise<unknown>
              }
            ).signInMagicLink?.({
              body: { email: cleanEmail, callbackURL: "/racun" },
              headers: opts.requestHeaders,
            })
          } catch {
            // Magic link dispatch is best-effort
          }
        }
      }
    } catch (err) {
      console.error("[reconcile-stripe-order] email dispatch failed", err)
      // Best-effort email dispatch
    }
  }

  return { paid: isPaid, sku: row.sku ?? null }
}
