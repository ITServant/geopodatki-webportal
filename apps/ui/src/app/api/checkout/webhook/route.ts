import { createHmac, timingSafeEqual } from "node:crypto"

import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const processedEventIds = new Set<string>()
const MAX_CACHED_EVENTS = 2000

function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader) return false
  const parts = new Map<string, string>()
  for (const segment of signatureHeader.split(",")) {
    const [k, v] = segment.split("=", 2)
    if (k && v) {
      parts.set(k.trim(), v.trim())
    }
  }
  const timestamp = parts.get("t")
  const v1 = parts.get("v1")
  if (!timestamp || !v1) return false

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))
  if (!Number.isFinite(ageSec) || ageSec > 300) return false

  const expectedHex = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex")
  const expectedBuf = Buffer.from(expectedHex, "utf8")
  const actualBuf = Buffer.from(v1, "utf8")

  return (
    expectedBuf.length === actualBuf.length &&
    timingSafeEqual(expectedBuf, actualBuf)
  )
}

/**
 * Stripe webhook fulfillment: verifies `stripe-signature` HMAC-SHA256,
 * marks `ops.order_ext.payment_state = 'paid'`, and NEVER blocks entitlement
 * on accounting/Minimax failures.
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
    data?: { object?: { metadata?: { order_id?: string } } }
  }
  try {
    payload = JSON.parse(rawBody) as typeof payload
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  if (payload.id && processedEventIds.has(payload.id)) {
    return NextResponse.json({ received: true, deduplicated: true })
  }

  const orderId = payload.data?.object?.metadata?.order_id
  if (
    payload.type !== "checkout.session.completed" ||
    !orderId ||
    !UUID_RE.test(orderId)
  ) {
    return NextResponse.json({ received: true, fulfilled: false })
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

  await client.query(
    `UPDATE ops.order_ext
     SET payment_state = 'paid'
     WHERE order_id = $1
       AND payment_state <> 'paid'`,
    [orderId]
  )

  if (payload.id) {
    if (processedEventIds.size >= MAX_CACHED_EVENTS) {
      processedEventIds.clear()
    }
    processedEventIds.add(payload.id)
  }

  return NextResponse.json({ received: true, fulfilled: true, orderId })
}
