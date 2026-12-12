import {
  B2B_QUOTA_TIERS,
  ENTITLEMENT_MATRIX,
  type B2bQuotaSku,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"
import { getGeoPool } from "@/lib/geo-db"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const B2B_PLAN_SKUS = new Set([
  "b2b_pro_monthly",
  "b2b_pro_annual",
  "b2b_pro_prepaid_6m",
  "b2b_pro_plus_monthly",
  "b2b_pro_plus_annual",
  "b2b_studio_monthly",
  "b2b_studio_annual",
])

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const userId = session.user.id
  const userEmail = session.user.email ?? null
  const verifiedEmail =
    userEmail && (session.user.emailVerified ?? false) ? userEmail : null

  const orders: {
    orderId: string
    sku: string | null
    productName: string | null
    parcelEid: string | null
    paymentMethod: string
    paymentState: string
    amountEur: number | null
    invoiceNumber: string | null
    billingSnapshot: Record<string, unknown> | null
    isTestMode: boolean
    createdAt: string
    koId?: number
    parcelNumber?: string
  }[] = []

  let activePlan: {
    code: string
    tier: "free" | "pro" | "pro_plus" | "studio"
    nameSl: string
    monthlyLimit: number
    monthlyUsed: number
    seatsLimit: number
    subscriptionStatus: string | null
    currentPeriodEnd: string | null
    cancelAtPeriodEnd: boolean
    hasStripeCustomer: boolean
  } = {
    code: "free",
    tier: "free",
    nameSl: "Brezplačni",
    monthlyLimit: ENTITLEMENT_MATRIX.free.monthlyReports,
    monthlyUsed: 0,
    seatsLimit: ENTITLEMENT_MATRIX.free.seats,
    subscriptionStatus: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    hasStripeCustomer: false,
  }

  let brandSummary: null | {
    mode: "co_brand" | "white_label"
    displayName: string
    subtitle: string | null
    footerContact: string | null
    accentHex: string
    hasLogo: boolean
    logoPreviewUrl: string | null
  } = null

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      if (client) {
        const [ordersRes, brandRes] = await Promise.all([
          client.query(
            `SELECT o.order_id,
                    o.parcel_eid,
                    o.payment_method,
                    o.payment_state,
                    o.company_id,
                    o.billing_snapshot_json,
                    o.is_test_mode,
                    o.stripe_customer_id,
                    o.stripe_subscription_id,
                    o.subscription_status,
                    o.current_period_end,
                    o.cancel_at_period_end,
                    o.created_at,
                    pv.sku,
                    pv.amount::float8 AS amount_eur,
                    p.name_sl,
                    ao.invoice_number
             FROM ops.order_ext o
             LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
             LEFT JOIN pricing.product p ON p.sku = pv.sku
             LEFT JOIN ops.accounting_outbox ao ON ao.order_id = o.order_id
             WHERE o.user_id = $1
                OR ($2::text IS NOT NULL AND lower(o.acquisition->>'buyerEmail') = lower($2))
             ORDER BY o.created_at DESC
             LIMIT 25`,
            [userId, verifiedEmail]
          ),
          (async () => {
            try {
              return await client.query(
                `SELECT mode, display_name, subtitle, footer_contact, accent_hex,
                        logo_s3_key, updated_at
                 FROM ops.partner_brand
                 WHERE user_id = $1
                 LIMIT 1`,
                [userId]
              )
            } catch {
              return { rows: [] }
            }
          })(),
        ])

        const orderRows = ordersRes.rows as {
          order_id: string
          parcel_eid: string | null
          payment_method: string
          payment_state: string
          company_id: string | null
          billing_snapshot_json: Record<string, unknown> | null
          is_test_mode: boolean | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          current_period_end: string | null
          cancel_at_period_end: boolean | null
          created_at: string
          sku: string | null
          amount_eur: number | null
          name_sl: string | null
          invoice_number: string | null
        }[]

        const eids = Array.from(
          new Set(
            orderRows
              .map((r) => r.parcel_eid)
              .filter((e): e is string => Boolean(e))
          )
        )
        const parcelMap = new Map<
          string,
          { koId: number; parcelNumber: string }
        >()
        const geoPool = getGeoPool()
        if (geoPool && eids.length > 0) {
          try {
            const geoRes = await geoPool.query<{
              eid: string
              ko_id: number
              parcel_number: string
            }>(
              `SELECT eid, ko_id, parcel_number
               FROM cadastre.parcels
               WHERE eid = ANY($1)`,
              [eids]
            )
            for (const g of geoRes.rows) {
              parcelMap.set(g.eid, {
                koId: g.ko_id,
                parcelNumber: g.parcel_number,
              })
            }
          } catch {
            // Non-fatal
          }
        }

        for (const row of orderRows) {
          const pInfo = row.parcel_eid
            ? parcelMap.get(row.parcel_eid)
            : undefined
          orders.push({
            orderId: row.order_id,
            sku: row.sku,
            productName: row.name_sl,
            parcelEid: row.parcel_eid,
            paymentMethod: row.payment_method,
            paymentState: row.payment_state,
            amountEur: row.amount_eur,
            invoiceNumber: row.invoice_number,
            billingSnapshot: row.billing_snapshot_json,
            isTestMode: Boolean(row.is_test_mode),
            createdAt: row.created_at,
            koId: pInfo?.koId,
            parcelNumber: pInfo?.parcelNumber,
          })
        }

        const activeSub = orderRows.find(
          (r) =>
            r.payment_state === "paid" &&
            r.sku !== null &&
            B2B_PLAN_SKUS.has(r.sku) &&
            r.subscription_status !== "canceled"
        )
        if (activeSub && activeSub.sku) {
          const tier = activeSub.sku.startsWith("b2b_studio")
            ? ("studio" as const)
            : activeSub.sku.startsWith("b2b_pro_plus")
              ? ("pro_plus" as const)
              : ("pro" as const)

          const monthlyLimit =
            activeSub.sku === "b2b_pro_prepaid_6m"
              ? 30
              : (B2B_QUOTA_TIERS[activeSub.sku as B2bQuotaSku]
                  ?.monthlyReports ?? ENTITLEMENT_MATRIX[tier].monthlyReports)

          let monthlyUsed = 0
          if (activeSub.company_id) {
            const nowDate = new Date()
            const ym = nowDate.toISOString().slice(0, 7)
            const usageRes = await client.query(
              `SELECT reports_used
               FROM ops.b2b_usage_monthly
               WHERE company_id = $1 AND period_ym = $2
               LIMIT 1`,
              [activeSub.company_id, ym]
            )
            monthlyUsed = Number(
              (usageRes.rows[0] as undefined | { reports_used?: number })
                ?.reports_used ?? 0
            )
          }

          activePlan = {
            code: activeSub.sku,
            tier,
            nameSl: activeSub.name_sl ?? tier.toUpperCase(),
            monthlyLimit,
            monthlyUsed,
            seatsLimit: ENTITLEMENT_MATRIX[tier].seats,
            subscriptionStatus: activeSub.subscription_status ?? "active",
            currentPeriodEnd: activeSub.current_period_end,
            cancelAtPeriodEnd: Boolean(activeSub.cancel_at_period_end),
            hasStripeCustomer: Boolean(activeSub.stripe_customer_id),
          }
        }

        const bRow = brandRes.rows[0] as
          | undefined
          | {
              mode: "co_brand" | "white_label"
              display_name: string
              subtitle: string | null
              footer_contact: string | null
              accent_hex: string
              logo_s3_key: string | null
              updated_at: string
            }
        if (bRow) {
          brandSummary = {
            mode: bRow.mode,
            displayName: bRow.display_name,
            subtitle: bRow.subtitle,
            footerContact: bRow.footer_contact,
            accentHex: bRow.accent_hex,
            hasLogo: Boolean(bRow.logo_s3_key),
            logoPreviewUrl: bRow.logo_s3_key
              ? `/api/account/brand?logo=1&v=${encodeURIComponent(bRow.updated_at)}`
              : null,
          }
        }
      }
    } catch {
      // DB unavailable; return empty orders cleanly
    }
  }

  return NextResponse.json({
    signedIn: true,
    user: {
      id: userId,
      email: userEmail,
      name: session.user.name ?? null,
    },
    plan: activePlan,
    brand: brandSummary,
    orders,
  })
}

export function DELETE() {
  const response = NextResponse.json({ ok: true })
  response.cookies.set("gp_account_email", "", {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.DISABLE_HTTPS_REDIRECT !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  })

  return response
}
