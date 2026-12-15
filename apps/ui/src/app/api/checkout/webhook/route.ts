import { createHmac, timingSafeEqual } from "node:crypto"

import {
  allocateNextInvoiceNumber,
  assertMinimaxLiveConfig,
  MinimaxClient,
  NonVatInvoiceRenderer,
  type AccountingSqlExecutor,
} from "@itservant/mod-accounting-minimax"
import { enqueueEmailJob, type MinimalPgQueryClient } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getGeoPool } from "@/lib/geo-db"
import { signOrderAccessToken } from "@/lib/order-access-token"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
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

function mapStripeSubStatus(
  raw: string | undefined
): "active" | "past_due" | "canceled" | "incomplete" | "trialing" {
  switch (raw) {
    case "past_due":
    case "unpaid":
      return "past_due"
    case "canceled":
      return "canceled"
    case "trialing":
      return "trialing"
    case "incomplete":
    case "incomplete_expired":
      return "incomplete"

    default:
      return "active"
  }
}

/**
 * Stripe webhook fulfillment: verifies `stripe-signature` HMAC-SHA256,
 * deduplicates persistently via `ops.stripe_webhook_event`, and handles
 * checkout + subscription lifecycle events.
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

  if (payload.id) {
    const dedupeRes = await client.query(
      `INSERT INTO ops.stripe_webhook_event (event_id, event_type, order_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [payload.id, payload.type ?? "unknown", validOrderId]
    )
    if (dedupeRes.rows.length === 0) {
      return NextResponse.json({ received: true, deduplicated: true })
    }
  }

  switch (payload.type) {
    case "checkout.session.completed": {
      if (obj?.payment_status !== "paid" || !validOrderId) {
        return NextResponse.json({ received: true, fulfilled: false })
      }
      const customerId = typeof obj.customer === "string" ? obj.customer : null
      const subscriptionId =
        typeof obj.subscription === "string" ? obj.subscription : null
      const paymentIntentId =
        typeof obj.payment_intent === "string" ? obj.payment_intent : null
      const isTestEvent =
        payload.livemode === false || configuredMode === "test"

      await client.query(
        `UPDATE ops.order_ext
         SET payment_state = 'paid',
             paid_at = COALESCE(paid_at, now()),
             stripe_customer_id = COALESCE($2, stripe_customer_id),
             stripe_subscription_id = COALESCE($3, stripe_subscription_id),
             stripe_payment_intent_id = COALESCE($5, stripe_payment_intent_id),
             subscription_status = CASE
               WHEN $3 IS NOT NULL THEN 'active'
               ELSE subscription_status
             END,
             is_test_mode = CASE
               WHEN $4 THEN true
               ELSE is_test_mode
             END
         WHERE order_id = $1`,
        [validOrderId, customerId, subscriptionId, isTestEvent, paymentIntentId]
      )

      type MaybeOrderEmailRow =
        | undefined
        | {
            buyer_email?: string | null
            parcel_eid?: string | null
            amount_cents?: number | string | null
          }
      let orderRow: MaybeOrderEmailRow
      try {
        const orderInfo = await client.query(
          `SELECT o.acquisition->>'buyerEmail' AS buyer_email,
                  o.parcel_eid,
                  COALESCE(ROUND(pv.amount * 100)::int, 0) AS amount_cents
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.order_id = $1
           LIMIT 1`,
          [validOrderId]
        )
        orderRow = orderInfo.rows[0] as MaybeOrderEmailRow
      } catch {
        orderRow = undefined
      }

      const amountCents = Number(orderRow?.amount_cents ?? 0)
      if (!isTestEvent && process.env.MINIMAX_ENABLED?.trim() === "true") {
        const accountingSql = client as unknown as AccountingSqlExecutor
        const idempotencyKey = `stripe:${paymentIntentId ?? validOrderId}`
        try {
          const cfg = assertMinimaxLiveConfig(process.env)
          const existing = await client.query(
            `SELECT id FROM accounting.issued_invoice
             WHERE order_id = $1 AND credit_note_of IS NULL
             LIMIT 1`,
            [validOrderId]
          )
          if (existing.rows.length === 0) {
            const minimax = new MinimaxClient({
              enabled: cfg.enabled,
              config: cfg,
              sql: accountingSql,
            })
            const now = new Date()
            const year = now.getFullYear()
            const invoiceNo = await allocateNextInvoiceNumber(
              accountingSql,
              "WEB1",
              year
            )
            const renderer = new NonVatInvoiceRenderer()
            const invoicePayload = renderer.render({
              invoiceNumber: invoiceNo,
              issuedAt: now.toISOString(),
              customerName: orderRow?.buyer_email ?? "Končni kupec",
              lines: [
                {
                  sku: "geopodatki_order",
                  description: "geopodatki.si digitalna storitev",
                  quantity: 1,
                  unitPriceEur: amountCents / 100,
                },
              ],
            })
            const issued = await minimax.addIssuedInvoiceAndFiscalize({
              payload: invoicePayload,
              paymentMethod: "card",
              isTestMode: false,
            })
            await client.query(
              `INSERT INTO accounting.issued_invoice (
                 order_id, invoice_number, invoice_series, zoi, eor,
                 minimax_invoice_id, pdf_object_key, is_test_mode
               )
               VALUES ($1, $2, 'WEB1', $3, $4, $5, $6, false)
               ON CONFLICT (invoice_number) DO NOTHING`,
              [
                validOrderId,
                issued.invoiceNumber,
                issued.zoi,
                issued.eor,
                issued.invoiceId,
                issued.pdfBase64
                  ? `invoices/${String(year)}/${issued.invoiceNumber}.pdf`
                  : null,
              ]
            )
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          try {
            await client.query(
              `INSERT INTO accounting.fiscal_retry_queue (
                   order_id, idempotency_key, status, attempts, last_error, payload
                 )
                 VALUES ($1, $2, 'pending', 1, $3, $4::jsonb)
                 ON CONFLICT (idempotency_key) DO NOTHING`,
              [
                validOrderId,
                idempotencyKey,
                msg.slice(0, 500),
                JSON.stringify({
                  paymentMethod: "card",
                  amountCents,
                }),
              ]
            )
          } catch {
            // best-effort retry queue insert
          }
        }
      }

      const buyerEmail = orderRow?.buyer_email?.trim()
      if (buyerEmail) {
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
      if (opsNotifyTo) {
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

      return NextResponse.json({
        received: true,
        fulfilled: true,
        orderId: validOrderId,
      })
    }

    case "customer.subscription.updated": {
      const subId = obj?.id
      if (!subId) return NextResponse.json({ received: true, fulfilled: false })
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

      return NextResponse.json({ received: true, updatedSubscription: subId })
    }

    case "customer.subscription.deleted": {
      const subId = obj?.id
      if (!subId) return NextResponse.json({ received: true, fulfilled: false })
      await client.query(
        `UPDATE ops.order_ext
         SET subscription_status = 'canceled',
             cancel_at_period_end = true
         WHERE stripe_subscription_id = $1`,
        [subId]
      )

      return NextResponse.json({ received: true, canceledSubscription: subId })
    }

    case "invoice.paid": {
      const subId =
        typeof obj?.subscription === "string" ? obj.subscription : null
      if (!subId) return NextResponse.json({ received: true, fulfilled: false })

      const invoiceId = typeof obj?.id === "string" ? obj.id : null
      await client.query(
        `UPDATE ops.order_ext
         SET payment_state = 'paid',
             subscription_status = 'active',
             dunning_stage = 0,
             stripe_invoice_id = COALESCE($2, stripe_invoice_id)
         WHERE stripe_subscription_id = $1`,
        [subId, invoiceId]
      )

      return NextResponse.json({ received: true, paidSubscription: subId })
    }

    case "invoice.payment_failed": {
      const subId =
        typeof obj?.subscription === "string" ? obj.subscription : null
      if (!subId) return NextResponse.json({ received: true, fulfilled: false })

      const invoiceId = typeof obj?.id === "string" ? obj.id : null
      await client.query(
        `UPDATE ops.order_ext
         SET subscription_status = 'past_due',
             stripe_invoice_id = COALESCE($2, stripe_invoice_id)
         WHERE stripe_subscription_id = $1`,
        [subId, invoiceId]
      )

      let failedRow:
        | undefined
        | {
            order_id?: string
            buyer_email?: string | null
            amount_cents?: number | string | null
          }
      try {
        const failedOrderInfo = await client.query(
          `SELECT o.order_id,
                  o.acquisition->>'buyerEmail' AS buyer_email,
                  COALESCE(ROUND(pv.amount * 100)::int, 0) AS amount_cents
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.stripe_subscription_id = $1
           LIMIT 1`,
          [subId]
        )
        failedRow = failedOrderInfo.rows[0] as
          | undefined
          | {
              order_id?: string
              buyer_email?: string | null
              amount_cents?: number | string | null
            }
      } catch {
        failedRow = undefined
      }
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

      return NextResponse.json({ received: true, pastDueSubscription: subId })
    }

    case "charge.refunded": {
      const isTestEvent =
        payload.livemode === false || configuredMode === "test"
      if (validOrderId) {
        await client.query(
          `UPDATE ops.order_ext
           SET payment_state = 'refunded'
           WHERE order_id = $1`,
          [validOrderId]
        )
        const refundOrderRes = await client.query(
          `SELECT buyer_email, unit_amount_cents
           FROM core.orders
           WHERE id = $1
           LIMIT 1`,
          [validOrderId]
        )
        const refundOrder = refundOrderRes.rows[0] as
          | undefined
          | { buyer_email?: string | null; unit_amount_cents?: number | string }
        if (refundOrder?.buyer_email) {
          await enqueueEmailJob(
            client as unknown as MinimalPgQueryClient,
            {
              to: refundOrder.buyer_email.trim(),
              templatePayload: {
                template: "order_refunded",
                orderId: validOrderId,
                amountEurCents: Number(refundOrder.unit_amount_cents ?? 0),
                reasonSl: "Vračilo kupnine preko Stripe",
              },
            },
            `order-refunded:${validOrderId}`
          )
        }
        if (!isTestEvent && process.env.MINIMAX_ENABLED?.trim() === "true") {
          try {
            const origRes = await client.query(
              `SELECT id, minimax_invoice_id
               FROM accounting.issued_invoice
               WHERE order_id = $1
                 AND is_test_mode = false
                 AND credit_note_of IS NULL
                 AND minimax_invoice_id IS NOT NULL
               LIMIT 1`,
              [validOrderId]
            )
            const orig = origRes.rows[0] as
              | undefined
              | { id?: string; minimax_invoice_id?: number }
            if (orig?.id && typeof orig.minimax_invoice_id === "number") {
              const cfg = assertMinimaxLiveConfig(process.env)
              const minimax = new MinimaxClient({
                enabled: cfg.enabled,
                config: cfg,
              })
              const credit = await minimax.copyToCreditNote({
                originalInvoiceId: orig.minimax_invoice_id,
                paymentMethod: "card",
                isTestMode: false,
              })
              if (credit.creditNoteNumber) {
                await client.query(
                  `INSERT INTO accounting.issued_invoice (
                     order_id, invoice_number, invoice_series,
                     minimax_invoice_id, credit_note_of, is_test_mode
                   )
                   VALUES ($1, $2, 'CREDIT_FISCAL', $3, $4, false)
                   ON CONFLICT (invoice_number) DO NOTHING`,
                  [
                    validOrderId,
                    credit.creditNoteNumber,
                    credit.creditNoteInvoiceId,
                    orig.id,
                  ]
                )
              }
            }
          } catch {
            // Non-blocking: refund state is persisted; credit note can be retried
          }
        }
      } else if (typeof obj?.customer === "string") {
        await client.query(
          `UPDATE ops.order_ext
           SET payment_state = 'refunded'
           WHERE order_id = (
             SELECT order_id FROM ops.order_ext
             WHERE stripe_customer_id = $1
             ORDER BY created_at DESC LIMIT 1
           )`,
          [obj.customer]
        )
      }

      return NextResponse.json({ received: true, refunded: true })
    }

    default:
      return NextResponse.json({ received: true, fulfilled: false })
  }
}
