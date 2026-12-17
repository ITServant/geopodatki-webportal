import {
  enqueueEmailJob,
  markOrderPaid,
  runInPaymentTransaction,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

import { getGeoPool } from "@/lib/geo-db"
import { signOrderAccessToken } from "@/lib/order-access-token"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
  amount_charged_cents: number | string | null
  is_test_mode: boolean | null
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
): Promise<{
  paid: boolean
  sku: string | null
  orderId?: string
  accessToken?: string
}> {
  const cleanOrderId = orderId?.trim() || null
  const cleanCallerSessionId = opts?.sessionId?.trim() || null
  const hasValidOrderId = Boolean(cleanOrderId && UUID_RE.test(cleanOrderId))
  const hasStripeSessionHint = Boolean(
    cleanCallerSessionId && /^cs_(?:test|live)_\w+$/.test(cleanCallerSessionId)
  )

  if (!hasValidOrderId && !hasStripeSessionHint) {
    return { paid: false, sku: null }
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return { paid: false, sku: null }
  }

  const db = getAppDb(conn) as unknown as {
    $client?: PaymentPoolLike
    session?: { client?: PaymentPoolLike }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return { paid: false, sku: null }
  }

  let row: OrderRow | undefined
  try {
    const res = hasValidOrderId
      ? await client.query<OrderRow>(
          `SELECT o.order_id,
                  o.user_id,
                  o.company_id,
                  o.parcel_eid,
                  o.payment_state,
                  o.stripe_session_id,
                  o.email_sent_at::text AS email_sent_at,
                  o.acquisition->>'buyerEmail' AS buyer_email,
                  pv.sku,
                  COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                  o.amount_charged_cents,
                  COALESCE(o.is_test_mode, false) AS is_test_mode
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.order_id = $1
           LIMIT 1`,
          [cleanOrderId]
        )
      : await client.query<OrderRow>(
          `SELECT o.order_id,
                  o.user_id,
                  o.company_id,
                  o.parcel_eid,
                  o.payment_state,
                  o.stripe_session_id,
                  o.email_sent_at::text AS email_sent_at,
                  o.acquisition->>'buyerEmail' AS buyer_email,
                  pv.sku,
                  COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                  o.amount_charged_cents,
                  COALESCE(o.is_test_mode, false) AS is_test_mode
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.stripe_session_id = $1
           LIMIT 1`,
          [cleanCallerSessionId]
        )
    row = res.rows[0]
  } catch (err) {
    console.error("[reconcile-stripe-order] order query failed", err)

    return { paid: false, sku: null }
  }

  if (!row) {
    return { paid: false, sku: null }
  }

  const resolvedOrderId = row.order_id
  let isPaid = row.payment_state === "paid"
  const stripeSessionId = row.stripe_session_id?.trim() || null
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()

  if (!isPaid && row.payment_state === "pending") {
    if (!stripeSessionId) {
      return { paid: false, sku: null }
    }
    if (!stripeSecret) {
      console.error(
        "[reconcile-stripe-order] STRIPE_SECRET_KEY missing; cannot reconcile pending order",
        { orderId: resolvedOrderId }
      )
    } else {
      try {
        const stripeRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(stripeSessionId)}`,
          {
            headers: { authorization: `Bearer ${stripeSecret}` },
            signal: AbortSignal.timeout(6000),
          }
        )
        if (!stripeRes.ok) {
          console.error(
            "[reconcile-stripe-order] Stripe session fetch failed",
            {
              orderId: resolvedOrderId,
              stripeSessionId,
              status: stripeRes.status,
            }
          )
        } else {
          const session = (await stripeRes.json()) as {
            payment_status?: string
            customer?: string | null
            subscription?: string | null
            payment_intent?: string | null
            client_reference_id?: string | null
            livemode?: boolean
            currency?: string | null
            amount_total?: number | null
            metadata?: null | { order_id?: string }
          }

          if (
            session.payment_status === "paid" &&
            typeof session.amount_total === "number"
          ) {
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
            const metadataOrderId =
              session.metadata?.order_id ??
              session.client_reference_id ??
              undefined

            const markResult = await runInPaymentTransaction(client, (tx) =>
              markOrderPaid(tx, resolvedOrderId, {
                kind: "stripe_session",
                sessionId: stripeSessionId,
                paymentIntentId,
                customerId,
                subscriptionId,
                amountCents: session.amount_total!,
                currency: session.currency ?? "eur",
                livemode:
                  typeof session.livemode === "boolean"
                    ? session.livemode
                    : !row!.is_test_mode,
                metadataOrderId,
              })
            )

            if (
              markResult.transitioned ||
              markResult.reason === "ALREADY_PAID"
            ) {
              isPaid = true
            } else {
              console.error(
                "[reconcile-stripe-order] markOrderPaid rejected transition",
                {
                  orderId: resolvedOrderId,
                  reason: markResult.reason,
                  stripeSessionId,
                  sessionLivemode: session.livemode,
                  orderIsTestMode: Boolean(row.is_test_mode),
                  amountTotal: session.amount_total,
                  expectedCents:
                    row.amount_charged_cents ?? row.unit_amount_cents,
                  metadataOrderId: metadataOrderId ?? null,
                }
              )
            }
          } else {
            console.error("[reconcile-stripe-order] Stripe session not paid", {
              orderId: resolvedOrderId,
              stripeSessionId,
              paymentStatus: session.payment_status ?? null,
              amountTotal: session.amount_total ?? null,
            })
          }
        }
      } catch (err) {
        console.error(
          "[reconcile-stripe-order] Stripe reconciliation failed",
          err
        )
      }
    }
  }

  const chargedCents = Number(
    row.amount_charged_cents ?? row.unit_amount_cents ?? 0
  )

  if (isPaid && !row.email_sent_at && row.buyer_email?.trim()) {
    try {
      const claimRes = await client.query<{ order_id: string }>(
        `UPDATE ops.order_ext
         SET email_sent_at = now()
         WHERE order_id = $1 AND email_sent_at IS NULL
         RETURNING order_id`,
        [resolvedOrderId]
      )
      if (claimRes.rows.length > 0) {
        const cleanEmail = row.buyer_email.trim()
        const appUrl =
          process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
        const pdfUrl = await resolveOrderAccessUrl(
          resolvedOrderId,
          row.parcel_eid,
          appUrl
        )
        await enqueueEmailJob(
          client as unknown as MinimalPgQueryClient,
          {
            to: cleanEmail,
            templatePayload: {
              template: "order_confirmed_b2c",
              orderId: resolvedOrderId,
              amountEurCents: chargedCents,
              pdfUrl,
            },
          },
          `order-confirmed:${resolvedOrderId}`
        )
      }
    } catch (err) {
      console.error("[reconcile-stripe-order] email dispatch failed", err)
    }
  }

  const returnSessionMatches =
    isPaid &&
    Boolean(stripeSessionId) &&
    Boolean(cleanCallerSessionId) &&
    cleanCallerSessionId === stripeSessionId

  const result: {
    paid: boolean
    sku: string | null
    orderId?: string
    accessToken?: string
  } = {
    paid: isPaid,
    sku: row.sku ?? null,
  }
  if (isPaid || !hasValidOrderId) {
    result.orderId = resolvedOrderId
  }
  if (returnSessionMatches) {
    result.accessToken = signOrderAccessToken(resolvedOrderId, row.parcel_eid)
  }

  return result
}
