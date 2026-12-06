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

const CheckoutRequestSchema = z.object({
  sku: z.string().min(1),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  companyId: z.string().uuid().optional().nullable(),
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

const ALL_SKUS = [
  ...CONSUMER_RATE_CARD,
  ...BUSINESS_RATE_CARD,
  ...CREDITS_RATE_CARD,
]

export async function POST(req: NextRequest) {
  const parsed = CheckoutRequestSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki za naročilo." },
      { status: 400 }
    )
  }

  const { sku, paymentMethod, companyId, acquisition } = parsed.data
  const catalogItem = ALL_SKUS.find((item) => item.sku === sku)
  if (!catalogItem) {
    return NextResponse.json({ error: "Neznan artikel." }, { status: 404 })
  }

  const orderId = randomUUID()
  let priceVersionId: string = randomUUID()
  let amountEur = catalogItem.amountEur

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (conn) {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (client) {
      const pvRes = await client.query(
        `SELECT id, amount::float8 AS amount_eur
         FROM pricing.price_version
         WHERE sku = $1 AND effective_from <= now()
         ORDER BY effective_from DESC
         LIMIT 1`,
        [sku]
      )
      const row = pvRes.rows[0] as
        | undefined
        | { id: string; amount_eur: number }
      if (row) {
        priceVersionId = row.id
        amountEur = row.amount_eur
      }

      const paymentState =
        paymentMethod === "bank_transfer" ? "awaiting_bank_transfer" : "pending"

      await client.query(
        `INSERT INTO ops.order_ext (
           order_id, tax_regime, payment_method, payment_state, price_version_id, acquisition, company_id
         ) VALUES ($1, 'non_vat', $2, $3, $4, $5::jsonb, $6)`,
        [
          orderId,
          paymentMethod,
          paymentState,
          priceVersionId,
          JSON.stringify(acquisition),
          companyId ?? null,
        ]
      )
    }
  }

  if (paymentMethod === "bank_transfer") {
    return NextResponse.json({
      orderId,
      priceVersionId,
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
    paymentMethod: "card",
    paymentState: "pending",
    amountEur,
    taxClause: NON_VAT_PRICE_LABEL,
    stripeMetadata: {
      order_id: orderId,
      price_version_id: priceVersionId,
      acquisition: JSON.stringify(acquisition),
    },
  })
}
