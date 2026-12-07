import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  BETA_ENTITLEMENT_COOKIE,
  trackParcelInEntitlementCookie,
} from "@/lib/promo-entitlement"

const TrackSchema = z.object({
  parcelKey: z.string().min(1).max(80),
})

export async function POST(req: NextRequest) {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }
  const parsed = TrackSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const rawCookie = req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value
  const res = trackParcelInEntitlementCookie(rawCookie, parsed.data.parcelKey)
  if (!res.valid) {
    return NextResponse.json({ ok: false }, { status: 402 })
  }

  const response = NextResponse.json({ ok: true })
  if (res.updatedCookieValue) {
    response.cookies.set(BETA_ENTITLEMENT_COOKIE, res.updatedCookieValue, {
      httpOnly: true,
      secure:
        process.env.NODE_ENV === "production" &&
        process.env.DISABLE_HTTPS_REDIRECT !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    })
  }

  return response
}
