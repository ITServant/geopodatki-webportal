import { NextResponse, type NextRequest } from "next/server"

import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"

const statusLimiter = new BoundedRateLimiter(40, 60_000)

export async function GET(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!statusLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { paid: false, error: "Preveč zahtevkov." },
      { status: 429 }
    )
  }

  const orderId = req.nextUrl.searchParams.get("order")?.trim() || null
  const sessionId = req.nextUrl.searchParams.get("session_id")?.trim() || null

  if (!orderId && !sessionId) {
    return NextResponse.json({ paid: false, orderId: null })
  }

  try {
    const res = await reconcileOrderOnReturn(orderId, {
      sessionId,
      requestHeaders: req.headers,
    })

    return NextResponse.json(
      { paid: res.paid, orderId: res.orderId ?? orderId },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
        },
      }
    )
  } catch (err) {
    console.error("[checkout/status] failed", err)

    return NextResponse.json({ paid: false, orderId })
  }
}
