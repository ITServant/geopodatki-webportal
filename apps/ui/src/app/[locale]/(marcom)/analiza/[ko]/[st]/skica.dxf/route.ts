import { computeArtifactSha256 } from "@itservant/mod-cadastre"
import { B2B_QUOTA_TIERS, type B2bQuotaSku } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { buildAnalizaDxf } from "@/lib/analiza-cad-export"
import {
  assertEntitlement,
  B2B_SUBSCRIPTION_SKUS,
  buildAnalizaFromSummary,
} from "@/lib/analiza-export-gate"
import { fetchAtlasLayerSnapshots } from "@/lib/atlas-snapshots"
import { getSessionSSR } from "@/lib/auth"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params
  const koId = Number(ko)
  const parcelNumber = safeDecode(st)
  const parcelsParam = req.nextUrl.searchParams.get("parcels")
  const rawBuffer = Number(req.nextUrl.searchParams.get("buffer") ?? "100")
  const bufferM =
    Number.isFinite(rawBuffer) && rawBuffer >= 20 && rawBuffer <= 500
      ? Math.round(rawBuffer)
      : 100

  const summary =
    Number.isSafeInteger(koId) && koId > 0
      ? await getMergedFreeParcelSummary(koId, parcelNumber, parcelsParam)
      : null

  if (!summary || summary.kind !== "found") {
    return NextResponse.json({ error: "Parcela ni najdena." }, { status: 404 })
  }

  let sessionUserId: string | null
  let sessionEmail: string | null = null
  let sessionEmailVerified = false
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
    sessionEmail = session?.user?.email ?? null
    sessionEmailVerified = Boolean(session?.user?.emailVerified)
  } catch {
    sessionUserId = null
  }

  const targetEids = Array.from(
    new Set(
      [
        summary.eid,
        ...(summary.linkedParcels ?? []).map((lp) => lp.eid),
      ].filter((eid): eid is string => Boolean(eid))
    )
  )

  const orderId =
    req.nextUrl.searchParams.get("orderId") ||
    req.nextUrl.searchParams.get("order")
  const orderToken =
    req.nextUrl.searchParams.get("token") ??
    req.cookies.get("gp_order_access")?.value ??
    null
  const entitlement = await assertEntitlement(
    {
      orderId,
      orderToken,
      parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
      alternateParcelEids: targetEids,
      entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
      sessionUserId,
      sessionEmail,
      sessionEmailVerified,
      consumeQuota: true,
    },
    "dxf",
    summary.eid
  )

  if (!entitlement.allowed) {
    if ((req.headers.get("accept") ?? "").includes("text/html")) {
      const redirParams = new URLSearchParams()
      redirParams.set("access_error", entitlement.reason ?? "PAYMENT_REQUIRED")
      if (orderId) redirParams.set("order", orderId)
      if (parcelsParam) redirParams.set("parcels", parcelsParam)
      const dest = new URL(
        `/sl/analiza/${encodeURIComponent(ko)}/${encodeURIComponent(st)}?${redirParams.toString()}`,
        req.nextUrl.origin
      )

      return NextResponse.redirect(dest, 303)
    }

    return NextResponse.json(
      {
        error:
          entitlement.upgradePromptSl ??
          "Plačilo je potrebno za prenos DXF (EPSG:3794).",
        code: entitlement.reason,
        checkoutUrl: `/cenik/zasebniki?sku=dxf_only&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: entitlement.status }
    )
  }

  // Enforce monthly DXF export quota (60 / 200 / 500) for active B2B subscriptions
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (sessionUserId && conn) {
    try {
      const db = getAppDb(conn) as unknown as {
        $client?: {
          query: <T = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[]
          ) => Promise<{ rows: T[] }>
        }
        session?: {
          client?: {
            query: <T = Record<string, unknown>>(
              text: string,
              params?: readonly unknown[]
            ) => Promise<{ rows: T[] }>
          }
        }
      }
      const sqlClient = db.$client ?? db.session?.client
      if (sqlClient) {
        const subRes = await sqlClient.query<{
          company_id: string | null
          sku: string
        }>(
          `SELECT o.company_id, pv.sku
           FROM ops.order_ext o
           JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.payment_state = 'paid'
             AND o.access_revoked_at IS NULL
             AND (o.subscription_status IS NULL OR o.subscription_status IN ('active', 'trialing'))
             AND (o.current_period_end IS NULL OR o.current_period_end > now())
             AND pv.sku = ANY($2)
             AND (
               o.user_id = $1
               OR o.claimed_user_id = $1
               OR ($3::text IS NOT NULL AND o.buyer_email_normalized = lower(trim($3::text)))
               OR o.company_id IN (
                 SELECT cm.company_id
                 FROM ops.company_member cm
                 WHERE cm.user_id = $1 AND cm.status = 'active'
               )
             )
           ORDER BY o.created_at DESC
           LIMIT 1`,
          [
            sessionUserId,
            [...B2B_SUBSCRIPTION_SKUS],
            sessionEmailVerified ? sessionEmail : null,
          ]
        )
        const sub = subRes.rows[0]
        if (sub?.company_id && Object.hasOwn(B2B_QUOTA_TIERS, sub.sku)) {
          const limits = B2B_QUOTA_TIERS[sub.sku as B2bQuotaSku]
          const now = new Date()
          const periodYm = now.toISOString().slice(0, 7)
          const usageRes = await sqlClient.query<{
            dxf_used: number | string | null
          }>(
            `SELECT COALESCE(dxf_overage_count, 0) AS dxf_used
             FROM ops.b2b_usage_monthly
             WHERE company_id = $1 AND period_ym = $2
             LIMIT 1`,
            [sub.company_id, periodYm]
          )
          const currentDxfUsed = Number(usageRes.rows[0]?.dxf_used ?? 0)
          if (currentDxfUsed >= limits.monthlyDxfIncluded) {
            return NextResponse.json(
              {
                error: `Dosežena je mesečna kvota DXF izvozov (${String(limits.monthlyDxfIncluded)}/mes).`,
                code: "DXF_MONTHLY_QUOTA_EXCEEDED",
                used: currentDxfUsed,
                limit: limits.monthlyDxfIncluded,
              },
              { status: 429 }
            )
          }
          await sqlClient.query(
            `INSERT INTO ops.b2b_usage_monthly (company_id, period_ym, dxf_overage_count)
             VALUES ($1, $2, 1)
             ON CONFLICT (company_id, period_ym) DO UPDATE
               SET dxf_overage_count = COALESCE(ops.b2b_usage_monthly.dxf_overage_count, 0) + 1,
                   updated_at = now()`,
            [sub.company_id, periodYm]
          )
        }
      }
    } catch {
      // Fail-open on optional usage counter DB errors so already-entitled users keep downloading
    }
  }

  const atlasSnapshots = await fetchAtlasLayerSnapshots(summary)
  const elaborate = await buildAnalizaFromSummary(summary, {
    zkgjiFeatures: atlasSnapshots.zkgjiFeatures,
  })
  const contentHash = computeArtifactSha256(elaborate, "1.0.0")
  const dxfContent = buildAnalizaDxf(
    summary,
    elaborate,
    bufferM,
    atlasSnapshots.zkgjiFeatures
  )
  const safeFileParcel = summary.parcelNumber.replaceAll(/[^a-zA-Z0-9_-]/g, "_")

  const response = new NextResponse(dxfContent, {
    status: 200,
    headers: {
      "Content-Type": "application/dxf; charset=utf-8",
      "Content-Disposition": `attachment; filename="skica-${String(koId)}-${safeFileParcel}.dxf"`,
      ETag: `"${contentHash}"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  })
  if (entitlement.updatedPromoCookie) {
    response.cookies.set(
      BETA_ENTITLEMENT_COOKIE,
      entitlement.updatedPromoCookie,
      {
        httpOnly: true,
        secure:
          process.env.NODE_ENV === "production" &&
          process.env.DISABLE_HTTPS_REDIRECT !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      }
    )
  }

  return response
}
