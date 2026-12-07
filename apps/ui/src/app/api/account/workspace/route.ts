import { ENTITLEMENT_MATRIX } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const WorkspaceSyncSchema = z.object({
  email: z.string().email().max(254).optional(),
  teamSeats: z.array(z.string().email().max(254)).max(5).optional(),
})

export async function GET(req: NextRequest) {
  let userEmail: string | null = null
  let userId: string | null = null
  let username: string | null = null

  try {
    const session = await getSessionSSR(req.headers)
    if (session?.user) {
      userEmail = session.user.email ?? null
      userId = session.user.id ?? null
      username = session.user.name ?? null
    }
  } catch {
    // Session unavailable
  }

  if (!userEmail) {
    userEmail = req.cookies.get("gp_account_email")?.value ?? null
  }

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
  if (conn && (userId || userEmail)) {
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
           WHERE ($1::text IS NOT NULL AND user_id = $1)
              OR ($2::text IS NOT NULL AND lower(acquisition->>'buyerEmail') = lower($2))
           ORDER BY created_at DESC
           LIMIT 25`,
          [userId, userEmail]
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
    signedIn: Boolean(userEmail),
    user: userEmail
      ? {
          id: userId,
          email: userEmail,
          name: username,
        }
      : null,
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

export async function POST(req: NextRequest) {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = WorkspaceSyncSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vnesite veljaven e-poštni naslov." },
      { status: 400 }
    )
  }

  const response = NextResponse.json({
    ok: true,
    email: parsed.data.email ?? null,
    teamSeats: parsed.data.teamSeats ?? [],
  })

  if (parsed.data.email) {
    response.cookies.set("gp_account_email", parsed.data.email.toLowerCase(), {
      httpOnly: true,
      secure:
        process.env.NODE_ENV === "production" &&
        process.env.DISABLE_HTTPS_REDIRECT !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    })
  }

  return response
}
