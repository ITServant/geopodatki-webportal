import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import {
  BETA_ENTITLEMENT_COOKIE,
  createEntitlementCookieValue,
  validatePromoCode,
} from "@/lib/promo-entitlement"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const promoRateLimiter = new BoundedRateLimiter(10, 60_000)

const PromoSchema = z.object({
  code: z.string().min(1).max(64),
  ko: z.number().int().positive().optional(),
  st: z.string().max(64).optional(),
})

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!promoRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč poskusov. Počakajte minuto in poskusite znova." },
      { status: 429 }
    )
  }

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

  const preview = await validatePromoCode(parsed.data.code, { consume: false })
  if (!preview.valid) {
    return NextResponse.json(
      {
        error:
          preview.errorMessage ??
          "Promocijska koda ni veljavna ali je potekla.",
      },
      { status: 400 }
    )
  }
  if (preview.discountPct < 100) {
    return NextResponse.json(
      {
        error:
          "Ta promocijska koda prinaša delni popust; vnesite jo pri zaključku naročila.",
      },
      { status: 400 }
    )
  }

  const check = await validatePromoCode(parsed.data.code, { consume: true })
  if (!check.valid || check.discountPct < 100) {
    return NextResponse.json(
      {
        error:
          check.errorMessage ?? "Promocijska koda ni veljavna ali je potekla.",
      },
      { status: 400 }
    )
  }

  let token: string
  try {
    const parcelKey =
      parsed.data.ko && parsed.data.st
        ? `${String(parsed.data.ko)}:${parsed.data.st}`
        : null
    token = createEntitlementCookieValue(
      check.code,
      "all",
      parcelKey ? [parcelKey] : [],
      3
    )
  } catch {
    return NextResponse.json(
      { error: "Strežnik ni pravilno konfiguriran za promocijske kode." },
      { status: 503 }
    )
  }

  const response = NextResponse.json({
    ok: true,
    code: check.code,
    discountPct: check.discountPct,
    amountEur: 0,
    message: "Koda sprejeta: 100 % popust za testni dostop (0,00 €)",
  })

  response.cookies.set(BETA_ENTITLEMENT_COOKIE, token, {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.DISABLE_HTTPS_REDIRECT !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  })

  return response
}
