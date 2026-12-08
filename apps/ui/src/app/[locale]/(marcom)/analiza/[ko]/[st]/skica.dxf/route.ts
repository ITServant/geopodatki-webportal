import { computeArtifactSha256 } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { buildAnalizaDxf } from "@/lib/analiza-cad-export"
import {
  buildAnalizaFromSummary,
  checkAnalizaEntitlement,
} from "@/lib/analiza-export-gate"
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
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }

  const orderId = req.nextUrl.searchParams.get("orderId")
  const entitlement = await checkAnalizaEntitlement({
    orderId,
    parcelEid: summary.eid,
    parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
    entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
    sessionUserId,
    consumeQuota: true,
    allowedSkus: [
      "dxf_only",
      "bundle_pdf_dxf",
      "bundle_deep_opn",
      "b2b_pro_monthly",
      "b2b_pro_plus_monthly",
      "b2b_studio_monthly",
      "b2b_pro_annual",
      "b2b_pro_plus_annual",
      "b2b_studio_annual",
      "b2b_pro_prepaid_6m",
      "topup_pro_single",
      "topup_pro_plus_single",
      "topup_studio_single",
    ],
  })

  if (!entitlement.unlocked) {
    return NextResponse.json(
      {
        error: "Plačilo je potrebno za prenos DXF (EPSG:3794).",
        checkoutUrl: `/cenik/zasebniki?sku=dxf_only&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: 402 }
    )
  }

  const elaborate = await buildAnalizaFromSummary(summary)
  const contentHash = computeArtifactSha256(elaborate, "1.0.0")
  const dxfContent = buildAnalizaDxf(summary, elaborate, bufferM)
  const safeFileParcel = summary.parcelNumber.replaceAll(/[^a-zA-Z0-9_-]/g, "_")

  const response = new NextResponse(dxfContent, {
    status: 200,
    headers: {
      "Content-Type": "application/dxf; charset=utf-8",
      "Content-Disposition": `attachment; filename="skica-${String(koId)}-${safeFileParcel}.dxf"`,
      ETag: `"${contentHash}"`,
      "Cache-Control": "private, no-store",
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
