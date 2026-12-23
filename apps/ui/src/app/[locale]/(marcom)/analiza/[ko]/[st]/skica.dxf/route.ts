import { computeArtifactSha256 } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { buildAnalizaDxf } from "@/lib/analiza-cad-export"
import {
  assertEntitlement,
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
