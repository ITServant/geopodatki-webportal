import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  BETA_ENTITLEMENT_COOKIE,
  createEntitlementCookieValue,
  validatePromoCode,
} from "@/lib/promo-entitlement"

const PromoSchema = z.object({
  code: z.string().min(1).max(64),
  ko: z.number().int().positive().optional(),
  st: z.string().max(64).optional(),
})

export async function POST(req: NextRequest) {
  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = PromoSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vnesite veljavno promocijsko kodo." },
      { status: 400 }
    )
  }

  const check = await validatePromoCode(parsed.data.code)
  if (!check.valid || check.discountPct < 100) {
    return NextResponse.json(
      { error: "Promocijska koda ni veljavna ali je potekla." },
      { status: 400 }
    )
  }

  const token = createEntitlementCookieValue(check.code, "all")
  const response = NextResponse.json({
    ok: true,
    code: check.code,
    discountPct: check.discountPct,
    amountEur: 0,
    message: "Koda sprejeta: 100 % popust za testni dostop (0,00 €)",
  })

  response.cookies.set(BETA_ENTITLEMENT_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  })

  return response
}
