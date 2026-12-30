import {
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  type PriceVersionDisplay,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function loadActivePricingSegment(
  segment: "consumer" | "business" | "credits"
): Promise<readonly PriceVersionDisplay[]> {
  const fallback =
    segment === "consumer"
      ? CONSUMER_RATE_CARD
      : segment === "credits"
        ? CREDIT_PACK_RATE_CARD
        : BUSINESS_RATE_CARD

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return [...fallback].sort((a, b) => a.amountEur - b.amountEur)
  }

  try {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (!client) return [...fallback].sort((a, b) => a.amountEur - b.amountEur)

    const res = await client.query(
      `SELECT DISTINCT ON (p.sku)
         pv.id::text AS price_version_id,
         p.sku,
         p.segment,
         p.name_sl,
         pv.amount::float8 AS amount_eur,
         pv.tax_regime,
         pv.vat_rate::float8 AS vat_rate,
         pv.billing_period
       FROM pricing.product p
       JOIN pricing.price_version pv ON pv.sku = p.sku
       WHERE p.active = true AND p.segment = $1 AND pv.effective_from <= now()
       ORDER BY p.sku, pv.effective_from DESC`,
      [segment]
    )

    if (res.rows.length === 0) {
      return [...fallback].sort((a, b) => a.amountEur - b.amountEur)
    }

    const bySku = new Map(fallback.map((f) => [f.sku, f]))

    return (
      res.rows as {
        price_version_id: string
        sku: string
        segment: "consumer" | "business" | "credits"
        name_sl: string
        amount_eur: number
        tax_regime: "non_vat" | "vat"
        vat_rate: number | null
        billing_period: "one_off" | "monthly" | "annual"
      }[]
    )
      .filter((r) => bySku.has(r.sku))
      .map((r) => {
        const base = bySku.get(r.sku)

        return {
          sku: r.sku,
          segment: r.segment,
          nameSl: r.name_sl || base?.nameSl || r.sku,
          amountEur: Number.isFinite(r.amount_eur)
            ? r.amount_eur
            : (base?.amountEur ?? 0),
          annualMonthlyEur: base?.annualMonthlyEur,
          taxRegime: r.tax_regime,
          vatRate: r.vat_rate,
          billingPeriod: r.billing_period,
          featuresSl: base?.featuresSl ?? [],
          highlighted: base?.highlighted,
          highlightBadgeSl: base?.highlightBadgeSl,
          creditsTotal: base?.creditsTotal,
          validityMonths: base?.validityMonths,
          priceVersionId: r.price_version_id,
        }
      })
      .sort((a, b) => a.amountEur - b.amountEur)
  } catch {
    return [...fallback].sort((a, b) => a.amountEur - b.amountEur)
  }
}

export interface CustomOfferView {
  token: string
  status: string
  validUntil: string
  companyName: string | null
  lines: {
    sku: string
    nameSl: string
    quantity: number
    unitAmountEur: number
    customNote: string | null
  }[]
}

export async function loadOfferByToken(
  token: string
): Promise<CustomOfferView | null> {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    if (
      token === "demo-studio" &&
      process.env.PAYMENT_MODE?.trim().toLowerCase() !== "live"
    ) {
      return {
        token,
        status: "sent",
        validUntil: "2026-12-31T23:59:59.000Z",
        companyName: "Geo Projekt d.o.o.",
        lines: [
          {
            sku: "b2b_studio_monthly",
            nameSl: "Studio (mesečno)",
            quantity: 1,
            unitAmountEur: 199,
            customNote: "Vključena predloga za poročilo in .docx izvoz",
          },
        ],
      }
    }

    return null
  }

  try {
    const db = getAppDb(conn) as unknown as {
      $client?: DrizzleSessionClient
      session?: { client?: DrizzleSessionClient }
    }
    const client = db.$client ?? db.session?.client
    if (!client) return null

    const offerRes = await client.query(
      `SELECT o.id, o.token, o.status, o.valid_until::text, c.legal_name
       FROM ops.offer o
       LEFT JOIN ops.company c ON c.id = o.company_id
       WHERE o.token = $1
       LIMIT 1`,
      [token]
    )
    const offer = offerRes.rows[0] as
      | undefined
      | {
          id: string
          token: string
          status: string
          valid_until: string
          legal_name: string | null
        }
    if (!offer) return null

    const lineRes = await client.query(
      `SELECT p.sku, p.name_sl, ol.quantity, pv.amount::float8 AS unit_amount_eur, ol.custom_note
       FROM ops.offer_line ol
       JOIN pricing.price_version pv ON pv.id = ol.price_version_id
       JOIN pricing.product p ON p.sku = pv.sku
       WHERE ol.offer_id = $1`,
      [offer.id]
    )

    return {
      token: offer.token,
      status: offer.status,
      validUntil: offer.valid_until,
      companyName: offer.legal_name,
      lines: (
        lineRes.rows as {
          sku: string
          name_sl: string
          quantity: number
          unit_amount_eur: number
          custom_note: string | null
        }[]
      ).map((l) => ({
        sku: l.sku,
        nameSl: l.name_sl,
        quantity: l.quantity,
        unitAmountEur: l.unit_amount_eur,
        customNote: l.custom_note,
      })),
    }
  } catch {
    return null
  }
}
