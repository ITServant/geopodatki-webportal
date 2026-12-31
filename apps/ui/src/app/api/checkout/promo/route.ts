import { randomUUID } from "node:crypto"

import {
  createCheckoutOrder,
  NON_VAT_PRICE_LABEL,
  type PaymentPoolLike,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import {
  BETA_ENTITLEMENT_COOKIE,
  createEntitlementCookieValue,
  validatePromoCode,
} from "@/lib/promo-entitlement"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const promoRateLimiter = new BoundedRateLimiter(10, 60_000)

const PromoSchema = z.object({
  code: z.string().min(1).max(64),
  sku: z.string().min(1).max(64).optional(),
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

  const effectiveSku = parsed.data.sku?.trim() || "bundle_pdf_dxf"
  const preview = await validatePromoCode(parsed.data.code, {
    sku: effectiveSku,
    consume: false,
  })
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

  const check = await validatePromoCode(parsed.data.code, {
    sku: effectiveSku,
    consume: true,
  })
  if (!check.valid || check.discountPct < 100) {
    return NextResponse.json(
      {
        error:
          check.errorMessage ?? "Promocijska koda ni veljavna ali je potekla.",
      },
      { status: 400 }
    )
  }

  // Persist the promo_100 unlock as an ops.order_ext audit row (blueprint §1.1)
  // routing every unlock through createCheckoutOrder. Best-effort: the coupon
  // consumption + cookie unlock must never be blocked by a DB hiccup.
  let persistedOrderId: string | null = null
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: {
          query: (
            text: string,
            params?: unknown[]
          ) => Promise<{
            rows: unknown[]
          }>
        }
        session?: {
          client?: {
            query: (
              text: string,
              params?: unknown[]
            ) => Promise<{
              rows: unknown[]
            }>
          }
        }
      }
      const client = db.$client ?? db.session?.client
      if (client) {
        let sessionUserId: string | null = null
        try {
          const session = await getSessionSSR(req.headers)
          sessionUserId = session?.user?.id ?? null
        } catch {
          sessionUserId = null
        }
        const promoOrderId = randomUUID()
        const pvRes = await client.query(
          `SELECT id
           FROM pricing.price_version
           WHERE sku = $1 AND effective_from <= now()
           ORDER BY effective_from DESC
           LIMIT 1`,
          [effectiveSku]
        )
        const priceVersionId = (
          (pvRes.rows[0] ?? undefined) as undefined | { id?: string }
        )?.id
        if (priceVersionId) {
          await createCheckoutOrder(client as unknown as PaymentPoolLike, {
            orderId: promoOrderId,
            buyerType: "b2c",
            paymentMethod: "promo_100",
            effectiveSku,
            priceVersionId,
            amountChargedCents: 0,
            taxRegime: "non_vat",
            isTestMode:
              process.env.PAYMENT_MODE?.trim().toLowerCase() !== "live",
            userId: sessionUserId,
            acquisition: {
              channel: "promo_100",
              promoCode: check.code,
              buyerEmail: null,
            },
            billingSnapshot: { billingMode: "personal", buyerEmail: null },
            promoCodeId: check.promoCodeId ?? null,
            promoCode: check.code,
          })
          persistedOrderId = promoOrderId
        }
      }
    } catch {
      // Non-fatal: promo unlock proceeds without the audit row
    }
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
    orderId: persistedOrderId,
    taxClause: NON_VAT_PRICE_LABEL,
    message: "Koda sprejeta: 100 % popust za promocijski dostop (0,00 €)",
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
