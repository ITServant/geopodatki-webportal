import { createHmac, timingSafeEqual } from "node:crypto"

import {
  enqueueEmailJob,
  markOrderPaid,
  runInPaymentTransaction,
  type MinimalPgQueryClient,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getGeoPool } from "@/lib/geo-db"
import { signOrderAccessToken } from "@/lib/order-access-token"

interface DrizzleSessionClient extends PaymentPoolLike {
  query: <T = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ) => Promise<{ rows: T[] }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader) return false
  let timestamp: string | null = null
  const v1Signatures: string[] = []
  for (const segment of signatureHeader.split(",")) {
    const [k, v] = segment.split("=", 2)
    const key = k?.trim()
    const val = v?.trim()
    if (!key || !val) continue
    if (key === "t") timestamp = val
    if (key === "v1") v1Signatures.push(val)
  }
  if (!timestamp || v1Signatures.length === 0) return false

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))
  if (!Number.isFinite(ageSec) || ageSec > 300) return false

  const expectedHex = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex")
  const expectedBuf = Buffer.from(expectedHex, "utf8")

  return v1Signatures.some((v1) => {
    const actualBuf = Buffer.from(v1, "utf8")

    return (
      expectedBuf.length === actualBuf.length &&
      timingSafeEqual(expectedBuf, actualBuf)
    )
  })
}

export function mapStripeSubStatus(
  raw: string | undefined
): "active" | "past_due" | "canceled" | "incomplete" | "trialing" {
  switch (raw) {
    case "active":
      return "active"
    case "past_due":
    case "unpaid":
      return "past_due"
    case "canceled":
      return "canceled"
    case "trialing":
      return "trialing"

    default:
      return "incomplete"
  }
}

async function resolveOrderIdByPaymentIntent(
  client: DrizzleSessionClient,
  paymentIntentId: string | null | undefined,
  fallbackOrderId: string | null
): Promise<string | null> {
  if (paymentIntentId) {
    const peRes = await client.query<{ order_id: string }>(
      `SELECT order_id
       FROM ops.payment_event
       WHERE external_id = $1
       LIMIT 1`,
      [`stripe:${paymentIntentId}`]
    )
    if (peRes.rows[0]?.order_id) {
      return peRes.rows[0].order_id
    }

    const ordRes = await client.query<{ order_id: string }>(
      `SELECT order_id
       FROM ops.order_ext
       WHERE stripe_payment_intent_id = $1
       LIMIT 1`,
      [paymentIntentId]
    )
    if (ordRes.rows[0]?.order_id) {
      return ordRes.rows[0].order_id
    }
  }

  return fallbackOrderId
}

/**
 * Stripe webhook fulfillment:
 * - Verifies `stripe-signature` HMAC-SHA256
 * - Tracks processing state in `ops.stripe_webhook_event` (returns 500 on error for retry)
 * - Routes payment settlement exclusively through transactional `markOrderPaid`
 * - Enqueues async Minimax invoicing/credit-notes (never calls Minimax synchronously)
 */
export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!secret || !conn) {
    return NextResponse.json(
      { error: "Stripe webhook is not configured" },
      { status: 503 }
    )
  }

  const rawBody = await req.text()
  const signature = req.headers.get("stripe-signature")
  if (!verifyStripeSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { error: "Invalid Stripe signature" },
      { status: 401 }
    )
  }

  let payload: {
    id?: string
    type?: string
    livemode?: boolean
    created?: number
    data?: {
      object?: {
        id?: string
        payment_status?: string
        payment_intent?: string | null
        status?: string
        customer?: string | null
        subscription?: string | null
        cancel_at_period_end?: boolean
        current_period_end?: number
        amount?: number
        amount_total?: number
        amount_refunded?: number
        refunded?: boolean
        currency?: string
        metadata?: { order_id?: string }
      }
    }
  }
  try {
    payload = JSON.parse(rawBody) as typeof payload
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  const configuredMode =
    process.env.PAYMENT_MODE?.trim().toLowerCase() === "live" ? "live" : "test"
  if (typeof payload.livemode === "boolean") {
    if (configuredMode === "live" && payload.livemode === false) {
      return NextResponse.json(
        { error: "Live payment mode rejects test-mode Stripe events" },
        { status: 400 }
      )
    }
    if (configuredMode === "test" && payload.livemode === true) {
      return NextResponse.json(
        { error: "Test payment mode rejects live-mode Stripe events" },
        { status: 400 }
      )
    }
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return NextResponse.json(
      { error: "Database client unavailable" },
      { status: 503 }
    )
  }

  const obj = payload.data?.object
  const rawOrderId = obj?.metadata?.order_id
  const validOrderId =
    rawOrderId && UUID_RE.test(rawOrderId) ? rawOrderId : null
  const eventCreatedSec =
    typeof payload.created === "number" ? payload.created : null

  if (payload.id) {
    const dedupeRes = await client.query<{ status: string }>(
      `INSERT INTO ops.stripe_webhook_event (
         event_id, event_type, order_id, status, stripe_created_at
       )
       VALUES ($1, $2, $3, 'received', CASE WHEN $4::bigint IS NOT NULL THEN to_timestamp($4::bigint) ELSE NULL END)
       ON CONFLICT (event_id) DO UPDATE
         SET event_id = EXCLUDED.event_id
       RETURNING status`,
      [payload.id, payload.type ?? "unknown", validOrderId, eventCreatedSec]
    )
    if (dedupeRes.rows[0]?.status === "processed") {
      return NextResponse.json({ received: true, deduplicated: true })
    }
  }

  try {
    let responseBody: Record<string, unknown> = {
      received: true,
      fulfilled: false,
    }

    switch (payload.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        if (obj?.payment_status !== "paid" || !validOrderId) {
          break
        }
        const customerId =
          typeof obj.customer === "string" ? obj.customer : null
        const subscriptionId =
          typeof obj.subscription === "string" ? obj.subscription : null
        const paymentIntentId =
          typeof obj.payment_intent === "string" ? obj.payment_intent : null
        const sessionId = typeof obj.id === "string" ? obj.id : validOrderId
        const isTestEvent =
          payload.livemode === false || configuredMode === "test"

        let amountCents =
          typeof obj.amount_total === "number" ? obj.amount_total : -1
        if (amountCents < 0) {
          const amtRes = await client.query<{
            amount_charged_cents: number | null
            unit_amount_cents: number | null
          }>(
            `SELECT o.amount_charged_cents,
                    COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents
             FROM ops.order_ext o
             LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE o.order_id = $1
             LIMIT 1`,
            [validOrderId]
          )
          const r = amtRes.rows[0]
          amountCents = Number(
            r?.amount_charged_cents ?? r?.unit_amount_cents ?? 0
          )
        }

        const markResult = await runInPaymentTransaction(client, (tx) =>
          markOrderPaid(tx, validOrderId, {
            kind: "stripe_session",
            sessionId,
            paymentIntentId,
            customerId,
            subscriptionId,
            amountCents,
            currency: obj.currency ?? "eur",
            livemode:
              typeof payload.livemode === "boolean"
                ? payload.livemode
                : !isTestEvent,
            metadataOrderId: validOrderId,
            eventCreated: eventCreatedSec ?? undefined,
          })
        )

        const orderRow = markResult.order
        const buyerEmail = orderRow?.buyer_email?.trim()
        if (
          buyerEmail &&
          (markResult.transitioned || !orderRow?.email_sent_at)
        ) {
          const appUrl =
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          let pdfUrl = `${appUrl}/racun`
          if (orderRow?.parcel_eid?.trim()) {
            const geo = getGeoPool()
            if (geo) {
              try {
                const pRes = await geo.query<{
                  ko_id: number
                  parcel_number: string
                }>(
                  `SELECT ko_id, parcel_number FROM cadastre.parcels WHERE eid = $1 LIMIT 1`,
                  [orderRow.parcel_eid.trim()]
                )
                const pRow = pRes.rows[0]
                if (pRow) {
                  const token = signOrderAccessToken(
                    validOrderId,
                    orderRow.parcel_eid.trim()
                  )
                  pdfUrl = `${appUrl}/analiza/${String(pRow.ko_id)}/${encodeURIComponent(pRow.parcel_number.replaceAll("/", "-"))}?order=${validOrderId}&token=${encodeURIComponent(token)}`
                }
              } catch {
                // Fall back to /racun
              }
            }
          }
          await enqueueEmailJob(
            client as unknown as MinimalPgQueryClient,
            {
              to: buyerEmail,
              templatePayload: {
                template: "order_confirmed_b2c",
                orderId: validOrderId,
                amountEurCents: amountCents,
                pdfUrl,
              },
            },
            `order-confirmed:${validOrderId}`
          )
          await client.query(
            `UPDATE ops.order_ext
             SET email_sent_at = COALESCE(email_sent_at, now())
             WHERE order_id = $1`,
            [validOrderId]
          )
        }

        const opsNotifyTo =
          process.env.OPS_ALERT_EMAIL?.trim() ||
          process.env.SMTP_NOTIFY_TO?.trim()
        if (opsNotifyTo && markResult.transitioned) {
          await enqueueEmailJob(
            client as unknown as MinimalPgQueryClient,
            {
              to: opsNotifyTo,
              templatePayload: {
                template: "admin_ops_alert",
                alertKind: "paid_order",
                titleSl: "Novo plačano naročilo",
                detailsSl: `Naročilo ${validOrderId} (${String((amountCents / 100).toFixed(2))} €) je bilo uspešno plačano.`,
                orderId: validOrderId,
              },
            },
            `ops-paid-order:${validOrderId}`
          )
        }

        responseBody = {
          received: true,
          fulfilled: markResult.transitioned,
          orderId: validOrderId,
        }
        break
      }

      case "customer.subscription.updated": {
        const subId = obj?.id
        if (!subId) break

        if (eventCreatedSec !== null) {
          const newerRes = await client.query<{ cnt: string | number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM ops.stripe_webhook_event e
             JOIN ops.order_ext o ON o.order_id = e.order_id
             WHERE o.stripe_subscription_id = $1
               AND e.event_type IN ('customer.subscription.updated', 'customer.subscription.deleted')
               AND e.status = 'processed'
               AND e.stripe_created_at > to_timestamp($2::bigint)`,
            [subId, eventCreatedSec]
          )
          if (Number(newerRes.rows[0]?.cnt ?? 0) > 0) {
            responseBody = {
              received: true,
              ignoredStaleSubscriptionEvent: subId,
            }
            break
          }
        }

        const status = mapStripeSubStatus(obj.status)
        const periodEndSec =
          typeof obj.current_period_end === "number"
            ? obj.current_period_end
            : null

        await client.query(
          `UPDATE ops.order_ext
           SET subscription_status = $2,
               cancel_at_period_end = COALESCE($3, cancel_at_period_end),
               current_period_end = COALESCE(to_timestamp($4), current_period_end)
           WHERE stripe_subscription_id = $1`,
          [subId, status, obj.cancel_at_period_end ?? null, periodEndSec]
        )

        responseBody = { received: true, updatedSubscription: subId }
        break
      }

      case "customer.subscription.deleted": {
        const subId = obj?.id
        if (!subId) break
        await client.query(
          `UPDATE ops.order_ext
           SET subscription_status = 'canceled',
               cancel_at_period_end = true
           WHERE stripe_subscription_id = $1`,
          [subId]
        )

        responseBody = { received: true, canceledSubscription: subId }
        break
      }

      case "invoice.paid": {
        const subId =
          typeof obj?.subscription === "string" ? obj.subscription : null
        if (!subId) break

        const invoiceId = typeof obj?.id === "string" ? obj.id : null
        await client.query(
          `UPDATE ops.order_ext
           SET payment_state = CASE
                 WHEN payment_state IN ('refunded', 'disputed') THEN payment_state
                 ELSE 'paid'
               END,
               subscription_status = 'active',
               dunning_stage = 0,
               stripe_invoice_id = COALESCE($2, stripe_invoice_id)
           WHERE stripe_subscription_id = $1`,
          [subId, invoiceId]
        )

        responseBody = { received: true, paidSubscription: subId }
        break
      }

      case "invoice.payment_failed": {
        const subId =
          typeof obj?.subscription === "string" ? obj.subscription : null
        if (!subId) break

        const invoiceId = typeof obj?.id === "string" ? obj.id : null
        await client.query(
          `UPDATE ops.order_ext
           SET subscription_status = 'past_due',
               stripe_invoice_id = COALESCE($2, stripe_invoice_id)
           WHERE stripe_subscription_id = $1`,
          [subId, invoiceId]
        )

        const failedOrderInfo = await client.query<{
          order_id?: string
          buyer_email?: string | null
          amount_cents?: number | string | null
        }>(
          `SELECT o.order_id,
                  o.acquisition->>'buyerEmail' AS buyer_email,
                  COALESCE(o.amount_charged_cents, COALESCE(ROUND(pv.amount * 100)::int, 0)) AS amount_cents
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.stripe_subscription_id = $1
           LIMIT 1`,
          [subId]
        )
        const failedRow = failedOrderInfo.rows[0]
        const failedEmail = failedRow?.buyer_email?.trim()
        if (failedEmail && failedRow?.order_id) {
          const appUrl =
            process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
          await enqueueEmailJob(
            client as unknown as MinimalPgQueryClient,
            {
              to: failedEmail,
              templatePayload: {
                template: "subscription_dunning",
                orderId: failedRow.order_id,
                stage: 1,
                amountEurCents: Number(failedRow.amount_cents ?? 0),
                billingPortalUrl: `${appUrl}/racun`,
              },
            },
            `dunning:${failedRow.order_id}:1:${invoiceId ?? "latest"}`
          )
        }

        responseBody = { received: true, pastDueSubscription: subId }
        break
      }

      case "charge.refunded": {
        const paymentIntentId =
          typeof obj?.payment_intent === "string" ? obj.payment_intent : null
        const targetOrderId = await resolveOrderIdByPaymentIntent(
          client,
          paymentIntentId,
          validOrderId
        )

        if (!targetOrderId) {
          responseBody = { received: true, refunded: false }
          break
        }

        const isFullRefund =
          obj?.refunded === true ||
          (typeof obj?.amount === "number" &&
            typeof obj?.amount_refunded === "number" &&
            obj.amount_refunded >= obj.amount) ||
          (typeof obj?.amount !== "number" && obj?.refunded !== false)

        const refundAmountCents =
          typeof obj?.amount_refunded === "number"
            ? obj.amount_refunded
            : typeof obj?.amount === "number"
              ? obj.amount
              : 0

        await client.query(
          `UPDATE ops.order_ext
           SET payment_state = $2,
               access_revoked_at = CASE
                 WHEN $3 THEN COALESCE(access_revoked_at, now())
                 ELSE access_revoked_at
               END
           WHERE order_id = $1`,
          [
            targetOrderId,
            isFullRefund ? "refunded" : "partially_refunded",
            isFullRefund,
          ]
        )

        const chargeId = typeof obj?.id === "string" ? obj.id : targetOrderId
        await client.query(
          `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
           VALUES ('accounting.issue_credit_note', $1, $2::jsonb, now(), 5)
           ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [
            `accounting.issue_credit_note:${chargeId}:${String(refundAmountCents)}`,
            JSON.stringify({
              orderId: targetOrderId,
              chargeId,
              refundAmountCents,
              isFullRefund,
            }),
          ]
        )

        if (isFullRefund) {
          const refundOrderRes = await client.query<{
            buyer_email?: string | null
            amount_cents?: number | string | null
          }>(
            `SELECT o.acquisition->>'buyerEmail' AS buyer_email,
                    COALESCE(o.amount_charged_cents, COALESCE(ROUND(pv.amount * 100)::int, 0)) AS amount_cents
             FROM ops.order_ext o
             LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE o.order_id = $1
             LIMIT 1`,
            [targetOrderId]
          )
          const refundOrder = refundOrderRes.rows[0]
          if (refundOrder?.buyer_email?.trim()) {
            await enqueueEmailJob(
              client as unknown as MinimalPgQueryClient,
              {
                to: refundOrder.buyer_email.trim(),
                templatePayload: {
                  template: "order_refunded",
                  orderId: targetOrderId,
                  amountEurCents: Number(
                    refundAmountCents || refundOrder.amount_cents || 0
                  ),
                  reasonSl: "Vračilo kupnine preko Stripe",
                },
              },
              `order-refunded:${targetOrderId}`
            )
          }
        }

        responseBody = {
          received: true,
          refunded: true,
          orderId: targetOrderId,
          full: isFullRefund,
        }
        break
      }

      case "charge.dispute.created": {
        const paymentIntentId =
          typeof obj?.payment_intent === "string" ? obj.payment_intent : null
        const targetOrderId = await resolveOrderIdByPaymentIntent(
          client,
          paymentIntentId,
          validOrderId
        )
        if (targetOrderId) {
          await client.query(
            `UPDATE ops.order_ext
             SET payment_state = 'disputed',
                 access_revoked_at = COALESCE(access_revoked_at, now())
             WHERE order_id = $1`,
            [targetOrderId]
          )
        }
        responseBody = {
          received: true,
          disputed: Boolean(targetOrderId),
          orderId: targetOrderId,
        }
        break
      }

      case "charge.dispute.closed": {
        const paymentIntentId =
          typeof obj?.payment_intent === "string" ? obj.payment_intent : null
        const targetOrderId = await resolveOrderIdByPaymentIntent(
          client,
          paymentIntentId,
          validOrderId
        )
        const disputeStatus = obj?.status
        if (targetOrderId && disputeStatus === "lost") {
          const disputeId = typeof obj?.id === "string" ? obj.id : targetOrderId
          const disputeAmountCents =
            typeof obj?.amount === "number" ? obj.amount : 0
          await client.query(
            `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
             VALUES ('accounting.issue_credit_note', $1, $2::jsonb, now(), 5)
             ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
            [
              `accounting.issue_credit_note:dispute:${disputeId}`,
              JSON.stringify({
                orderId: targetOrderId,
                disputeId,
                refundAmountCents: disputeAmountCents,
                isFullRefund: true,
                reason: "dispute_lost",
              }),
            ]
          )
        }
        responseBody = {
          received: true,
          disputeClosed: Boolean(targetOrderId),
          status: disputeStatus ?? null,
        }
        break
      }

      default:
        break
    }

    if (payload.id) {
      await client.query(
        `UPDATE ops.stripe_webhook_event
         SET status = 'processed',
             processed_at = now(),
             last_error = NULL
         WHERE event_id = $1`,
        [payload.id]
      )
    }

    return NextResponse.json(responseBody)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (payload.id) {
      try {
        await client.query(
          `UPDATE ops.stripe_webhook_event
           SET status = 'failed',
               last_error = $2
           WHERE event_id = $1`,
          [payload.id, msg.slice(0, 500)]
        )
      } catch {
        // Best-effort failure record
      }
    }

    return NextResponse.json(
      { error: "Stripe webhook processing failed" },
      { status: 500 }
    )
  }
}
