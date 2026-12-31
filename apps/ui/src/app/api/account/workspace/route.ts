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
    paymentReferenceRf: string | null
    dueDate: string | null
    invoiceNumber: string | null
    billingSnapshot: Record<string, unknown> | null
    isTestMode: boolean
    createdAt: string
    koId?: number
    parcelNumber?: string
  }[] = []

  let hasPassword = false
  let billingCompanyId: string | null = null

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
    pendingSku: string | null
    scheduledChangeAt: string | null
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
    pendingSku: null,
    scheduledChangeAt: null,
  }

  let creditPacks: {
    id: string
    sku: string
    creditsTotal: number
    creditsRemaining: number
    expiresAt: string | null
  }[] = []

  let brandSummary: null | {
    mode: "co_brand" | "white_label"
    displayName: string
    subtitle: string | null
    footerContact: string | null
    accentHex: string
    hasLogo: boolean
    logoPreviewUrl: string | null
  } = null

  let pendingPlan: null | {
    orderId: string
    sku: string
    productName: string
    paymentState: string
    paymentMethod: string
    createdAt: string
  } = null

  let companySummary: null | {
    companyId: string
    legalName: string
    role: "owner" | "admin" | "moderator" | "member"
    seatsLimit: number
    seatsUsed: number
    tier: "free" | "pro" | "pro_plus" | "studio"
    members: {
      id: string
      email: string
      role: string
      status: string
    }[]
  } = null

  const conn = process.env.DATABASE_URL_APP?.trim()
  const sectionErrors: string[] = []
  if (conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: DrizzleSessionClient
        session?: { client?: DrizzleSessionClient }
      }
      const client = db.$client ?? db.session?.client
      if (client) {
        // One-off claim for verified sessions only (no Gmail dot/+tag stripping)
        if (verifiedEmail) {
          try {
            await client.query(
              `UPDATE ops.order_ext
               SET claimed_user_id = $1
               WHERE buyer_email_normalized = lower(trim($2))
                 AND claimed_user_id IS NULL`,
              [userId, verifiedEmail]
            )
          } catch (err) {
            console.error("[workspace] claim orders failed:", err)
            sectionErrors.push("claim")
          }
        }

        const safeQuery = async (
          label: string,
          sql: string,
          params: unknown[]
        ): Promise<{ rows: unknown[] }> => {
          try {
            return await client.query(sql, params)
          } catch (err) {
            console.error(`[workspace] query ${label} failed:`, err)
            sectionErrors.push(label)

            return { rows: [] }
          }
        }

        const [
          ordersRes,
          pendingRes,
          brandRes,
          memberRes,
          companySubRes,
          passwordRes,
          billingSubRes,
          creditPacksRes,
        ] = await Promise.all([
          safeQuery(
            "orders",
            `SELECT o.order_id,
                    o.parcel_eid,
                    o.payment_method,
                    o.payment_state,
                    o.payment_reference_rf,
                    o.amount_charged_cents,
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
                OR o.claimed_user_id = $1
                OR o.company_id IN (
                  SELECT cm.company_id
                  FROM ops.company_member cm
                  WHERE cm.user_id = $1
                    AND cm.status = 'active'
                )
             ORDER BY o.created_at DESC
             LIMIT 25`,
            [userId]
          ),
          safeQuery(
            "pending_plan",
            `SELECT o.order_id,
                    o.payment_state,
                    o.payment_method,
                    o.created_at,
                    pv.sku,
                    p.name_sl
             FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             JOIN pricing.product p ON p.sku = pv.sku
             WHERE (o.user_id = $1 OR o.claimed_user_id = $1)
               AND o.payment_state IN ('pending', 'awaiting_bank_transfer')
               AND p.segment = 'business'
             ORDER BY o.created_at DESC
             LIMIT 5`,
            [userId]
          ),
          safeQuery(
            "brand",
            `SELECT mode, display_name, subtitle, footer_contact, accent_hex,
                      logo_s3_key, updated_at
               FROM ops.partner_brand
               WHERE user_id = $1
                  OR company_id IN (
                    SELECT cm.company_id
                    FROM ops.company_member cm
                    WHERE cm.user_id = $1
                      AND cm.status = 'active'
                  )
               ORDER BY (user_id = $1) DESC, updated_at DESC
               LIMIT 1`,
            [userId]
          ),
          safeQuery(
            "company_member",
            `SELECT cm.id, cm.company_id, cm.role, c.legal_name
             FROM ops.company_member cm
             JOIN ops.company c ON c.id = cm.company_id
             WHERE cm.user_id = $1 AND cm.status = 'active'
             ORDER BY (cm.role = 'owner') DESC, cm.accepted_at ASC
             LIMIT 1`,
            [userId]
          ),
          safeQuery(
            "company_subscription",
            `SELECT o.order_id, o.company_id, pv.sku, p.name_sl,
                    o.subscription_status, o.current_period_end,
                    o.cancel_at_period_end, o.stripe_customer_id
             FROM ops.order_ext o
             JOIN pricing.price_version pv ON pv.id = o.price_version_id
             JOIN pricing.product p ON p.sku = pv.sku
             JOIN ops.company_member cm
               ON cm.company_id = o.company_id AND cm.user_id = $1
              AND cm.status = 'active'
             WHERE o.payment_state = 'paid'
               AND COALESCE(o.subscription_status, 'active') <> 'canceled'
               AND pv.sku = ANY($2)
               AND o.created_at >= now() - interval '366 days'
             ORDER BY o.created_at DESC
             LIMIT 1`,
            [userId, Array.from(B2B_PLAN_SKUS)]
          ),
          safeQuery(
            "has_password",
            `SELECT 1 AS ok
               FROM "account"
               WHERE "userId" = $1
                 AND "providerId" = 'credential'
                 AND password IS NOT NULL
                 AND length(password) > 0
               LIMIT 1`,
            [userId]
          ),
          safeQuery(
            "billing_company",
            `SELECT billing_company_id, pending_sku, scheduled_change_at, cancel_at_period_end
               FROM ops.subscription
               WHERE user_id = $1
                 AND status IN ('active', 'trialing', 'past_due')
               ORDER BY updated_at DESC
               LIMIT 1`,
            [userId]
          ),
          safeQuery(
            "credit_packs",
            `SELECT id, sku, credits_total, credits_remaining, expires_at
               FROM ops.credit_pack_balance
               WHERE credits_remaining > 0
                 AND (expires_at IS NULL OR expires_at > now())
                 AND (
                   user_id = $1
                   OR company_id IN (
                     SELECT cm.company_id
                     FROM ops.company_member cm
                     WHERE cm.user_id = $1 AND cm.status = 'active'
                   )
                 )
               ORDER BY expires_at ASC NULLS LAST, created_at ASC`,
            [userId]
          ),
        ])

        creditPacks = (
          (creditPacksRes?.rows ?? []) as {
            id?: string
            sku?: string
            credits_total?: number | string
            credits_remaining?: number | string
            expires_at?: string | null
          }[]
        )
          .filter(
            (r) =>
              typeof r.id === "string" &&
              typeof r.sku === "string" &&
              Number(r.credits_remaining ?? 0) > 0
          )
          .map((r) => ({
            id: r.id!,
            sku: r.sku!,
            creditsTotal: Number(r.credits_total ?? 0),
            creditsRemaining: Number(r.credits_remaining ?? 0),
            expiresAt: r.expires_at ?? null,
          }))

        hasPassword = passwordRes.rows.length > 0
        const subMetaRow = billingSubRes.rows[0] as
          | undefined
          | {
              billing_company_id?: string | null
              pending_sku?: string | null
              scheduled_change_at?: string | null
              cancel_at_period_end?: boolean | null
            }
        billingCompanyId = subMetaRow?.billing_company_id ?? null

        const orderRows = ordersRes.rows as {
          order_id: string
          parcel_eid: string | null
          payment_method: string
          payment_state: string
          payment_reference_rf: string | null
          amount_charged_cents: number | null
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
          const isSepa =
            row.payment_method === "bank_transfer" ||
            row.payment_state === "awaiting_bank_transfer"
          const createdDate = new Date(row.created_at)
          const dueDateMs = createdDate.getTime() + 15 * 24 * 60 * 60 * 1000
          const dueDateObj = new Date(dueDateMs)
          const dueDate =
            isSepa && Number.isFinite(createdDate.getTime())
              ? dueDateObj.toISOString()
              : null
          const resolvedAmountEur =
            row.amount_charged_cents !== null &&
            row.amount_charged_cents !== undefined
              ? row.amount_charged_cents / 100
              : row.amount_eur
          orders.push({
            orderId: row.order_id,
            sku: row.sku,
            productName: row.name_sl,
            parcelEid: row.parcel_eid,
            paymentMethod: row.payment_method,
            paymentState: row.payment_state,
            amountEur: resolvedAmountEur,
            paymentReferenceRf: row.payment_reference_rf,
            dueDate,
            invoiceNumber: row.invoice_number,
            billingSnapshot: row.billing_snapshot_json,
            isTestMode: Boolean(row.is_test_mode),
            createdAt: row.created_at,
            koId: pInfo?.koId,
            parcelNumber: pInfo?.parcelNumber,
          })
        }

        const pendingRows = pendingRes.rows as {
          order_id: string
          payment_state: string
          payment_method: string
          created_at: string
          sku: string | null
          name_sl: string | null
        }[]
        // SEPA / pending B2B orders must surface a "Čaka na potrditev" banner
        // instead of the silent "Brezplačni" state (blueprint §2.4 root cause 3).
        const pendingOrder = pendingRows[0]
        if (pendingOrder?.sku) {
          pendingPlan = {
            orderId: pendingOrder.order_id,
            sku: pendingOrder.sku,
            productName: pendingOrder.name_sl ?? pendingOrder.sku,
            paymentState: pendingOrder.payment_state,
            paymentMethod: pendingOrder.payment_method,
            createdAt: pendingOrder.created_at,
          }
        }

        const memberRow = memberRes.rows[0] as
          | undefined
          | {
              id: string
              company_id: string
              role: "owner" | "admin" | "moderator" | "member"
              legal_name: string
            }
        const companySubRow = companySubRes.rows[0] as
          | undefined
          | {
              order_id: string
              company_id: string
              sku: string | null
              name_sl: string | null
              subscription_status: string | null
              current_period_end: string | null
              cancel_at_period_end: boolean | null
              stripe_customer_id: string | null
            }

        // Shared plan resolution: a B2B seat member benefits from the company's
        // active subscription via ops.company_member; personal orders stay the
        // fallback for users without an active membership (blueprint §3.2).
        const activeSub =
          companySubRow && companySubRow.sku
            ? {
                sku: companySubRow.sku,
                name_sl: companySubRow.name_sl,
                company_id: companySubRow.company_id,
                subscription_status: companySubRow.subscription_status,
                current_period_end: companySubRow.current_period_end,
                cancel_at_period_end: companySubRow.cancel_at_period_end,
                stripe_customer_id: companySubRow.stripe_customer_id,
              }
            : (orderRows.find(
                (r) =>
                  r.payment_state === "paid" &&
                  r.sku !== null &&
                  B2B_PLAN_SKUS.has(r.sku) &&
                  r.subscription_status !== "canceled"
              ) ?? null)
        if (activeSub && activeSub.sku) {
          const tier = activeSub.sku.startsWith("b2b_studio")
            ? ("studio" as const)
            : activeSub.sku.startsWith("b2b_pro_plus")
              ? ("pro_plus" as const)
              : ("pro" as const)

          // Single source of truth: ENTITLEMENT_MATRIX via B2B_QUOTA_TIERS
          // (D10 — b2b_pro_prepaid_6m now resolves to 7/mo, no hardcoded 30).
          const monthlyLimit =
            B2B_QUOTA_TIERS[activeSub.sku as B2bQuotaSku]?.monthlyReports ??
            ENTITLEMENT_MATRIX[tier].monthlyReports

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
            cancelAtPeriodEnd: Boolean(
              activeSub.cancel_at_period_end || subMetaRow?.cancel_at_period_end
            ),
            hasStripeCustomer: Boolean(activeSub.stripe_customer_id),
            pendingSku: subMetaRow?.pending_sku ?? null,
            scheduledChangeAt: subMetaRow?.scheduled_change_at ?? null,
          }
        } else if (memberRow) {
          // B2B membership without a paid subscription: keep the free plan but
          // still surface the team/company context the user belongs to.
          activePlan = {
            ...activePlan,
            seatsLimit: ENTITLEMENT_MATRIX.free.seats,
          }
        }

        if (memberRow) {
          const companyTier = activeSub?.sku
            ? activeSub.sku.startsWith("b2b_studio")
              ? ("studio" as const)
              : activeSub.sku.startsWith("b2b_pro_plus")
                ? ("pro_plus" as const)
                : ("pro" as const)
            : ("free" as const)
          const seatsLimit = ENTITLEMENT_MATRIX[companyTier].seats
          const membersRes = await client.query(
            `SELECT id, invited_email, role, status
           FROM ops.company_member
           WHERE company_id = $1
           ORDER BY (status = 'active') DESC, invited_at ASC`,
            [memberRow.company_id]
          )
          const members = (
            membersRes.rows as {
              id: string
              invited_email: string
              role: string
              status: string
            }[]
          ).map((r) => ({
            id: r.id,
            email: r.invited_email,
            role: r.role,
            status: r.status,
          }))
          companySummary = {
            companyId: memberRow.company_id,
            legalName: memberRow.legal_name,
            role: memberRow.role,
            seatsLimit,
            seatsUsed: members.filter(
              (m) => m.status === "active" || m.status === "invited"
            ).length,
            tier: companyTier,
            members,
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
    } catch (err) {
      console.error("[workspace] DB error:", err)
      sectionErrors.push("database")
    }
  }

  return NextResponse.json({
    signedIn: true,
    hasPassword,
    user: {
      id: userId,
      email: userEmail,
      name: session.user.name ?? null,
    },
    plan: activePlan,
    pendingPlan,
    brand: brandSummary,
    company: companySummary,
    billingCompanyId,
    creditPacks,
    orders,
    ...(sectionErrors.length > 0 && {
      sectionErrors,
      error: "Nekaterih podatkov računa trenutno ni bilo mogoče naložiti.",
    }),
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
