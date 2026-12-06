import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

/**
 * Stripe webhook fulfillment: marks `ops.order_ext.payment_state = 'paid'`
 * and NEVER blocks customer entitlement on accounting/Minimax failures.
 */
export async function POST(req: NextRequest) {
  const payload = (await req.json()) as {
    type?: string
    data?: { object?: { metadata?: { order_id?: string } } }
  }

  const orderId = payload.data?.object?.metadata?.order_id
  if (!orderId) {
    return NextResponse.json({ received: true, fulfilled: false })
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (conn && payload.type === "checkout.session.completed") {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (client) {
      await client.query(
        `UPDATE ops.order_ext SET payment_state = 'paid' WHERE order_id = $1`,
        [orderId]
      )
    }
  }

  return NextResponse.json({ received: true, fulfilled: true, orderId })
}
