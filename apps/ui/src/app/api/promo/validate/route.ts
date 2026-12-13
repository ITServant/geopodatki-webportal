import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { validatePromoCode } from "@/lib/promo-entitlement"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const validateRateLimiter = new BoundedRateLimiter(30, 60_000)

const ValidatePromoSchema = z.object({
  code: z.string().min(1).max(64),
  sku: z.string().max(64).optional(),
})

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!validateRateLimiter.check(clientIp).allowed) {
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
      { valid: false, error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = ValidatePromoSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { valid: false, error: "Vnesite veljavno promocijsko kodo." },
      { status: 400 }
    )
  }

  const result = await validatePromoCode(parsed.data.code, {
    sku: parsed.data.sku,
    consume: false,
  })

  if (!result.valid) {
    return NextResponse.json(
      {
        valid: false,
        code: result.code,
        reason: result.reason,
        error: result.errorMessage ?? "Promocijska koda ni veljavna.",
      },
      { status: 400 }
    )
  }

  return NextResponse.json({
    valid: true,
    code: result.code,
    discountType: result.discountType,
    discountValue: result.discountValue,
    discountPct: result.discountPct,
    allowedSkus: result.allowedSkus ?? null,
  })
}
