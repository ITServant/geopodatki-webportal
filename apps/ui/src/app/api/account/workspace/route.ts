import { ENTITLEMENT_MATRIX } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const userId = session.user.id
  const userEmail = session.user.email ?? null
  const verifiedEmail =
    userEmail && (session.user.emailVerified ?? false) ? userEmail : null

  const orders: {
    orderId: string
    parcelEid: string | null
    paymentMethod: string
    paymentState: string
    createdAt: string
    koId?: number
    parcelNumber?: string
  }[] = []

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      if (client) {
        const res = await client.query(
          `SELECT order_id, parcel_eid, payment_method, payment_state, created_at
           FROM ops.order_ext
           WHERE user_id = $1
              OR ($2::text IS NOT NULL AND lower(acquisition->>'buyerEmail') = lower($2))
           ORDER BY created_at DESC
           LIMIT 25`,
          [userId, verifiedEmail]
        )
        for (const row of res.rows as {
          order_id: string
          parcel_eid: string | null
          payment_method: string
          payment_state: string
          created_at: string
        }[]) {
          orders.push({
            orderId: row.order_id,
            parcelEid: row.parcel_eid,
            paymentMethod: row.payment_method,
            paymentState: row.payment_state,
            createdAt: row.created_at,
          })
        }
      }
    } catch {
      // DB unavailable; return empty orders cleanly
    }
  }

  return NextResponse.json({
    signedIn: true,
    user: {
      id: userId,
      email: userEmail,
      name: session.user.name ?? null,
    },
    plan: {
      code: "free",
      nameSl: "Brezplačni",
      monthlyLimit: ENTITLEMENT_MATRIX.free.monthlyReports,
      monthlyUsed: 0,
      seatsLimit: ENTITLEMENT_MATRIX.free.seats,
    },
    orders,
  })
}

export function DELETE() {
  const response = NextResponse.json({ ok: true })
  response.cookies.set("gp_account_email", "", {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.DISABLE_HTTPS_REDIRECT !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  })

  return response
}
