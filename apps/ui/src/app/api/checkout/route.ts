import { randomUUID } from "node:crypto"

import { isCityMunicipalityName } from "@itservant/mod-cadastre"
import {
  ANNUAL_BUSINESS_RATE_CARD,
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  enqueueEmailJob,
  NON_VAT_PRICE_LABEL,
  PREPAID_PRO_SEPA_OPTION,
  SUBSCRIBER_TOPUP_OPTIONS,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { getGeoPool } from "@/lib/geo-db"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

const checkoutRateLimiter = new BoundedRateLimiter(20, 60_000)
const SINGLE_PARCEL_SKUS = new Set([
  "pdf_report",
  "dxf_only",
  "bundle_pdf_dxf",
  "bundle_deep_opn",
  "topup_pro_single",
  "topup_pro_plus_single",
  "topup_studio_single",
])

const TOPUP_BY_SKU = SUBSCRIBER_TOPUP_OPTIONS as Record<
  string,
  {
    sku: string
    requiredTier: string
    allowedParentSkus: readonly string[]
    nameSl: string
    amountEur: number
  }
>

const CheckoutRequestSchema = z.object({
  sku: z.string().min(1),
  paymentMethod: z.enum(["card", "bank_transfer"]),
  billingCycle: z.enum(["monthly", "annual"]).optional(),
  buyerEmail: z.string().email().max(254).optional(),
  companyName: z.string().max(180).optional(),
  taxNumber: z.string().max(32).optional(),
  companyId: z.string().uuid().optional().nullable(),
  parcelEid: z.string().max(64).optional().nullable(),
  municipality: z.string().max(160).optional().nullable(),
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
  ...ANNUAL_BUSINESS_RATE_CARD,
  ...Object.values(SUBSCRIBER_TOPUP_OPTIONS).map((t) => ({
    sku: t.sku,
    segment: "business" as const,
    nameSl: t.nameSl,
    amountEur: t.amountEur,
    taxRegime: "non_vat" as const,
    vatRate: null,
    billingPeriod: "one_off" as const,
    featuresSl: [],
  })),
  {
    sku: PREPAID_PRO_SEPA_OPTION.sku,
    segment: "business" as const,
    nameSl: PREPAID_PRO_SEPA_OPTION.nameSl,
    amountEur: PREPAID_PRO_SEPA_OPTION.amountEur,
    taxRegime: "non_vat" as const,
    vatRate: null,
    billingPeriod: "one_off" as const,
    featuresSl: [],
  },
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
      { error: "Neveljavna oblika JSON zahtevka.", code: "VALIDATION_ERROR" },
      { status: 400 }
    )
  }

  const parsed = CheckoutRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki za naročilo.", code: "VALIDATION_ERROR" },
      { status: 400 }
    )
  }

  const {
    sku,
    paymentMethod,
    billingCycle,
    buyerEmail,
    companyName,
    taxNumber,
    companyId,
    parcelEid,
    municipality,
    acquisition,
  } = parsed.data

  let sessionUserId: string | null
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }
  const catalogItem = PAID_SKUS.find((item) => item.sku === sku)
  if (!catalogItem) {
    return NextResponse.json(
      { error: "Neznan plačljivi artikel." },
      { status: 404 }
    )
  }

  if (SINGLE_PARCEL_SKUS.has(sku) && !parcelEid?.trim()) {
    return NextResponse.json(
      {
        error: "Za posamezno parcelo je obvezen identifikator parcelEid.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 }
    )
  }

  const topupRule = TOPUP_BY_SKU[sku]
  if (topupRule) {
    if (!sessionUserId) {
      return NextResponse.json(
        {
          error:
            "Dokup paketa po znižani ceni je na voljo izključno prijavljenim naročnikom poslovnih paketov.",
          code: "FORBIDDEN_TOPUP",
        },
        { status: 403 }
      )
    }
    const appConn = process.env.DATABASE_URL_APP?.trim()
    if (!appConn) {
      return NextResponse.json(
        {
          error: "Baza naročil trenutno ni na voljo.",
          code: "DB_UNAVAILABLE",
        },
        { status: 503 }
      )
    }
    try {
      const db = getAppDb(appConn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      const subRes = client
        ? await client.query(
            `SELECT o.order_id
             FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             WHERE o.user_id = $1
               AND o.payment_state = 'paid'
               AND pv.sku = ANY($2)
               AND o.created_at >= now() - interval '366 days'
             LIMIT 1`,
            [sessionUserId, [...topupRule.allowedParentSkus]]
          )
        : { rows: [] }
      if (subRes.rows.length === 0) {
        return NextResponse.json(
          {
            error:
              "Za ta dokup potrebujete aktivno ustrezno poslovno naročnino.",
            code: "FORBIDDEN_TOPUP",
          },
          { status: 403 }
        )
      }
    } catch {
      return NextResponse.json(
        {
          error: "Preverjanje aktivne naročnine ni uspelo.",
          code: "FORBIDDEN_TOPUP",
        },
        { status: 403 }
      )
    }
  }

  let deepOpnApplied = false
  if (sku === "bundle_deep_opn") {
    let resolvedMuni = municipality?.trim() || ""
    let hasCoverage = false
    const geoPool = getGeoPool()
    if (geoPool && parcelEid?.trim()) {
      try {
        const parcelRes = await geoPool.query<{
          municipality: string
          centroid_d96_x: number
          centroid_d96_y: number
        }>(
          `SELECT municipality, centroid_d96_x, centroid_d96_y
           FROM cadastre.parcels
           WHERE eid = $1
           LIMIT 1`,
          [parcelEid.trim()]
        )
        const pRow = parcelRes.rows[0]
        if (pRow) {
          resolvedMuni = pRow.municipality
          const covRes = await geoPool.query<{ cnt: string | number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM cadastre.opn_eup_zones z
             JOIN cadastre.opn_decree_articles a
               ON a.municipality_code = z.municipality_code
             WHERE ST_Intersects(z.geom, ST_SetSRID(ST_Point($1, $2), 3794))
               AND z.is_city_municipality = true`,
            [pRow.centroid_d96_x, pRow.centroid_d96_y]
          )
          hasCoverage = Number(covRes.rows[0]?.cnt ?? 0) > 0
        }
      } catch {
        hasCoverage = false
      }
    } else if (resolvedMuni) {
      hasCoverage = isCityMunicipalityName(resolvedMuni)
    }

    if (!isCityMunicipalityName(resolvedMuni) || !hasCoverage) {
      return NextResponse.json(
        {
          error:
            "Globinski OPN za izbrano parcelo ni na voljo; izberite standardni paket (19,90 €).",
          code: "DEEP_OPN_UNAVAILABLE",
        },
        { status: 400 }
      )
    }
    deepOpnApplied = true
  }

  const isProd = process.env.NODE_ENV === "production"
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (isProd && !conn) {
    return NextResponse.json(
      {
        error:
          "Baza naročil trenutno ni nastavljena. Pišite nam na podpora@geopodatki.si.",
        code: "DB_UNAVAILABLE",
      },
      { status: 503 }
    )
  }
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim()
  if (isProd && paymentMethod === "card" && !stripeSecret) {
    return NextResponse.json(
      {
        error:
          "Kartično plačilo Stripe trenutno ni konfigurirano. Uporabite nakazilo na TRR ali pišite na podpora@geopodatki.si.",
        code: "STRIPE_ERROR",
      },
      { status: 503 }
    )
  }
  const orderId = randomUUID()
  let priceVersionId: string | null = null
  const isAnnual =
    billingCycle === "annual" &&
    "annualMonthlyEur" in catalogItem &&
    typeof catalogItem.annualMonthlyEur === "number"
  const amountEur = isAnnual
    ? (catalogItem.annualMonthlyEur as number) * 12
    : catalogItem.amountEur
  let taxRegime: "non_vat" | "vat" = "non_vat"

  const enrichedAcquisition = {
    ...acquisition,
    buyerEmail: buyerEmail ?? null,
    companyName: companyName ?? null,
    taxNumber: taxNumber ?? null,
    billingCycle: billingCycle ?? "monthly",
  }

  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      if (!client) {
        return NextResponse.json(
          {
            error:
              "Povezava z bazo naročil trenutno ni na voljo. Pišite nam na podpora@geopodatki.si.",
            code: "DB_UNAVAILABLE",
          },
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
          {
            error: "Cenik za izbrani artikel trenutno ni aktiven.",
            code: "VALIDATION_ERROR",
          },
          { status: 409 }
        )
      }
      priceVersionId = row.id
      taxRegime = row.tax_regime

      const paymentState =
        paymentMethod === "bank_transfer" ? "awaiting_bank_transfer" : "pending"

      await client.query(
        `INSERT INTO ops.order_ext (
           order_id, user_id, parcel_eid, tax_regime, payment_method, payment_state, price_version_id, acquisition, company_id, deep_opn_applied
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
        [
          orderId,
          sessionUserId,
          parcelEid ?? null,
          taxRegime,
          paymentMethod,
          paymentState,
          priceVersionId,
          JSON.stringify(enrichedAcquisition),
          companyId ?? null,
          deepOpnApplied,
        ]
      )
    } catch (err) {
      console.error(
        "[checkout] DB error:",
        err instanceof Error ? err.message : "unknown"
      )

      return NextResponse.json(
        {
          error:
            "Baza naročil trenutno ni dosegljiva. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
          code: "DB_UNAVAILABLE",
        },
        { status: 503 }
      )
    }
  }

  if (paymentMethod === "bank_transfer") {
    const referenceSi00 = `SI00 ${orderId.slice(0, 8).toUpperCase()}`
    const due = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)
    const dueDateSl = `${String(due.getDate())}. ${String(due.getMonth() + 1)}. ${String(due.getFullYear())}`
    const iban =
      process.env.SEPA_RECIPIENT_IBAN?.trim() || "LT00 3250 0000 0000 0000"
    const bic = process.env.SEPA_RECIPIENT_BIC?.trim() || "REVOLT21"
    const recipientName =
      process.env.SEPA_RECIPIENT_NAME?.trim() || "geopodatki.si"
    const epcQrPayload = [
      "BCD",
      "002",
      "1",
      "SCT",
      bic,
      recipientName,
      iban.replaceAll(/\s+/g, ""),
      `EUR${amountEur.toFixed(2)}`,
      "",
      referenceSi00,
      `Plačilo ${catalogItem.nameSl}`,
    ].join("\n")

    if (buyerEmail && conn) {
      const pgClient = (
        getAppDb(conn) as unknown as { $client?: MinimalPgQueryClient }
      ).$client
      await enqueueEmailJob(
        pgClient,
        {
          to: buyerEmail,
          templatePayload: {
            template: "order_sepa_instructions",
            orderId,
            amountEurCents: Math.round(amountEur * 100),
            iban,
            bic,
            recipientName,
            referenceSi00,
            dueDateSl,
            epcQrPayload,
          },
        },
        `sepa-instructions:${orderId}`
      )
    }

    return NextResponse.json({
      orderId,
      priceVersionId,
      taxRegime,
      paymentMethod: "bank_transfer",
      paymentState: "awaiting_bank_transfer",
      amountEur,
      taxClause: NON_VAT_PRICE_LABEL,
      upn: {
        reference: referenceSi00,
        purpose: `Plačilo ${catalogItem.nameSl}`,
        termDays: 15,
      },
    })
  }

  if (stripeSecret) {
    try {
      const appUrl =
        process.env.APP_PUBLIC_URL?.trim() || "https://geopodatki.si"
      const isSubscription =
        catalogItem.segment === "business" &&
        sku !== PREPAID_PRO_SEPA_OPTION.sku &&
        !topupRule
      const params = new URLSearchParams({
        mode: isSubscription ? "subscription" : "payment",
        success_url: `${appUrl}/racun?checkout=success&order=${orderId}`,
        cancel_url: `${appUrl}/cenik?checkout=cancelled`,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "eur",
        "line_items[0][price_data][unit_amount]": String(
          Math.round(amountEur * 100)
        ),
        "line_items[0][price_data][product_data][name]": catalogItem.nameSl,
        "metadata[order_id]": orderId,
        "metadata[sku]": sku,
      })
      if (buyerEmail) {
        params.set("customer_email", buyerEmail)
      }
      if (isSubscription) {
        params.set(
          "line_items[0][price_data][recurring][interval]",
          isAnnual || billingCycle === "annual" || sku.endsWith("_annual")
            ? "year"
            : "month"
        )
        params.set("subscription_data[metadata][order_id]", orderId)
      }

      const stripeRes = await fetch(
        "https://api.stripe.com/v1/checkout/sessions",
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${stripeSecret}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
          signal: AbortSignal.timeout(8000),
        }
      )
      if (stripeRes.ok) {
        const session = (await stripeRes.json()) as {
          url?: string
          customer?: string | null
          subscription?: string | null
        }
        if (conn && (session.customer || session.subscription)) {
          try {
            const db = getAppDb(conn) as unknown as {
              $client?: DrizzleSessionClient
              session?: { client?: DrizzleSessionClient }
            }
            const client = db.$client ?? db.session?.client
            await client?.query(
              `UPDATE ops.order_ext
               SET stripe_customer_id = COALESCE($2, stripe_customer_id),
                   stripe_subscription_id = COALESCE($3, stripe_subscription_id)
               WHERE order_id = $1`,
              [orderId, session.customer ?? null, session.subscription ?? null]
            )
          } catch {
            // Webhook will also backfill customer/subscription IDs
          }
        }
        if (session.url) {
          return NextResponse.json({
            orderId,
            priceVersionId,
            taxRegime,
            paymentMethod: "card",
            paymentState: "pending",
            amountEur,
            taxClause: NON_VAT_PRICE_LABEL,
            checkoutUrl: session.url,
          })
        }
      } else {
        let stripeErrText = ""
        try {
          stripeErrText = await stripeRes.text()
        } catch {
          stripeErrText = ""
        }
        console.error(
          "[checkout] Stripe session error:",
          stripeRes.status,
          stripeErrText.slice(0, 200)
        )

        return NextResponse.json(
          {
            error:
              "Plačilni sistem Stripe trenutno ni odziven. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
            code: "STRIPE_ERROR",
          },
          { status: 502 }
        )
      }
    } catch (err) {
      console.error(
        "[checkout] Stripe request failed:",
        err instanceof Error ? err.message : "unknown"
      )

      return NextResponse.json(
        {
          error:
            "Povezava s plačilnim sistemom Stripe ni uspela. Poskusite znova ali nam pišite na podpora@geopodatki.si.",
          code: "STRIPE_ERROR",
        },
        { status: 502 }
      )
    }
  }

  return NextResponse.json({
    orderId,
    priceVersionId,
    taxRegime,
    paymentMethod: "card",
    paymentState: "pending",
    amountEur,
    taxClause: NON_VAT_PRICE_LABEL,
    demoMode: true,
    message:
      "Testni način (Stripe ključ ni aktiven): naročilo je zabeleženo za pregled.",
    stripeMetadata: {
      order_id: orderId,
      price_version_id: priceVersionId,
      parcel_eid: parcelEid ?? null,
      acquisition: JSON.stringify(enrichedAcquisition),
    },
  })
}
