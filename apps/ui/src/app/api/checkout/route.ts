import { randomUUID } from "node:crypto"

import {
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  CREDITS_RATE_CARD,
  NON_VAT_PRICE_LABEL,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const checkoutRateLimiter = new BoundedRateLimiter(20, 60_000)
const SINGLE_PARCEL_SKUS = new Set(["pdf_report", "dxf_only", "bundle_pdf_dxf"])

const CheckoutRequestSchema = z.object({
  sku: z.string().min(1),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  companyId: z.string().uuid().optional().nullable(),
  userId: z.string().max(128).optional().nullable(),
  parcelEid: z.string().max(64).optional().nullable(),
  acquisition: z
    .object({
      utmSource: z.string().max(120).optional(),
      utmMedium: z.string().max(120).optional(),
      utmCampaign: z.string().max(120).optional(),
      referrer: z.string().max(300).optional(),
    })
    .default({}),
})

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const PAID_SKUS = [
  ...CONSUMER_RATE_CARD.filter((item) => item.amountEur > 0),
  ...BUSINESS_RATE_CARD,
  ...CREDITS_RATE_CARD,
]

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!checkoutRateLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtevkov za naročilo. Počakajte minuto." },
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

  const parsed = CheckoutRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki za naročilo." },
      { status: 400 }
    )
  }

  const { sku, paymentMethod, companyId, userId, parcelEid, acquisition } =
    parsed.data
  const catalogItem = PAID_SKUS.find((item) => item.sku === sku)
  if (!catalogItem) {
    return NextResponse.json(
      { error: "Neznan plačljivi artikel." },
      { status: 404 }
    )
  }

  if (SINGLE_PARCEL_SKUS.has(sku) && !parcelEid?.trim()) {
    return NextResponse.json(
      { error: "Za posamezno parcelo je obvezen identifikator parcelEid." },
      { status: 400 }
    )
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Povezava z bazo naročil ni nastavljena." },
      { status: 503 }
    )
  }

  const orderId = randomUUID()
  let priceVersionId: string | null = null
  let amountEur = catalogItem.amountEur
  let taxRegime: "non_vat" | "vat" = "non_vat"

  if (conn) {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (!client) {
      return NextResponse.json(
        { error: "Povezava z bazo naročil ni na voljo." },
        { status: 503 }
      )
    }

    const pvRes = await client.query(
      `SELECT id, amount::float8 AS amount_eur, tax_regime
       FROM pricing.price_version
       WHERE sku = $1 AND effective_from <= now()
       ORDER BY effective_from DESC
       LIMIT 1`,
      [sku]
    )
    const row = pvRes.rows[0] as
      | undefined
      | { id: string; amount_eur: number; tax_regime: "non_vat" | "vat" }
    if (!row) {
      return NextResponse.json(
        { error: "Cenik za izbrani artikel ni aktiven." },
        { status: 409 }
      )
    }

    priceVersionId = row.id
    amountEur = row.amount_eur
    taxRegime = row.tax_regime

    const paymentState =
      paymentMethod === "bank_transfer" ? "awaiting_bank_transfer" : "pending"

    await client.query(
      `INSERT INTO ops.order_ext (
         order_id, user_id, parcel_eid, tax_regime, payment_method, payment_state, price_version_id, acquisition, company_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        orderId,
        userId ?? null,
        parcelEid ?? null,
        taxRegime,
        paymentMethod,
        paymentState,
        priceVersionId,
        JSON.stringify(acquisition),
        companyId ?? null,
      ]
    )
  }

  if (paymentMethod === "bank_transfer") {
    return NextResponse.json({
      orderId,
      priceVersionId,
      taxRegime,
      paymentMethod: "bank_transfer",
      paymentState: "awaiting_bank_transfer",
      amountEur,
      taxClause: NON_VAT_PRICE_LABEL,
      upn: {
        reference: `SI00 ${orderId.slice(0, 8).toUpperCase()}`,
        purpose: `Plačilo ${catalogItem.nameSl}`,
        termDays: 15,
      },
    })
  }

  return NextResponse.json({
    orderId,
    priceVersionId,
    taxRegime,
    paymentMethod: "card",
    paymentState: "pending",
    amountEur,
    taxClause: NON_VAT_PRICE_LABEL,
    stripeMetadata: {
      order_id: orderId,
      price_version_id: priceVersionId,
      parcel_eid: parcelEid ?? null,
      acquisition: JSON.stringify(acquisition),
    },
  })
}
