import {
  redeemVpogled,
  type PaymentPoolLike,
  type RedeemVpogledFailure,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const PARCEL_EID_RE = /^\d{8,20}$/

const FAILURE_RESPONSES: Record<
  RedeemVpogledFailure,
  { status: number; error: string }
> = {
  not_a_member: {
    status: 403,
    error: "Status člana podjetja ni aktiven.",
  },
  quota_exceeded: {
    status: 402,
    error: "Mesečna kvota vpogledov je izčrpana.",
  },
  deep_opn_not_included: {
    status: 403,
    error:
      "Vaš paket ne vključuje globinskega OPN. Nadgradite na Pro+ ali Studio.",
  },
  insufficient_credits: {
    status: 402,
    error: "Premalo preostalih vpogledov v projektni zalogi.",
  },
  no_entitlement: {
    status: 402,
    error:
      "Za to parcelo ni aktivne projektne zaloge ali naročnine. Dodajte vpogled ali obnovite paket.",
  },
}

/** Atomic on-parcel `vpogled` redemption (blueprint §3.3, D10/D11). */
export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = null
  }
  const payload = (body ?? null) as null | {
    parcelEid?: unknown
    deepOpn?: unknown
  }
  const parcelEid =
    typeof payload?.parcelEid === "string" ? payload.parcelEid.trim() : ""
  if (!PARCEL_EID_RE.test(parcelEid)) {
    return NextResponse.json(
      { error: "Neveljavna oznaka parcele." },
      { status: 400 }
    )
  }
  const needsDeepOpn = payload?.deepOpn === true

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return NextResponse.json(
      { error: "Baza naročil trenutno ni dosegljiva." },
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
      { error: "Baza naročil trenutno ni dosegljiva." },
      { status: 503 }
    )
  }

  try {
    // Resolve tenant isolation via the active membership (B2B scope); personal
    // users (and pack redemptions) fall back to the user-scoped pool.
    const memberRes = await client.query(
      `SELECT cm.company_id
       FROM ops.company_member cm
       WHERE cm.user_id = $1 AND cm.status = 'active'
       ORDER BY (cm.role = 'owner') DESC, cm.accepted_at ASC NULLS FIRST
       LIMIT 1`,
      [session.user.id]
    )
    const companyId =
      (memberRes.rows[0] as undefined | { company_id: string })?.company_id ??
      null

    const result = await redeemVpogled(client as unknown as PaymentPoolLike, {
      userId: session.user.id,
      companyId,
      parcelEid,
      needsDeepOpn,
    })

    if (result.kind === "already_unlocked") {
      return NextResponse.json({
        unlocked: true,
        alreadyUnlocked: true,
        deducted: false,
      })
    }
    if (result.kind === "unlocked") {
      return NextResponse.json({
        unlocked: true,
        alreadyUnlocked: false,
        deducted: true,
        source: result.source,
        units: result.units,
        remainingCredits: result.remainingCredits,
        quotaUsed: result.quotaUsed,
        quotaLimit: result.quotaLimit,
        tier: result.tier,
      })
    }

    const failure = FAILURE_RESPONSES[result.failure ?? "no_entitlement"]

    return NextResponse.json(
      { unlocked: false, error: failure.error, code: result.failure },
      { status: failure.status }
    )
  } catch {
    return NextResponse.json(
      { error: "Odklepanje parcele trenutno ni mogoče. Poskusite znova." },
      { status: 503 }
    )
  }
}
