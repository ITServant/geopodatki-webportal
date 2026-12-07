import { computeArtifactSha256 } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import { buildAnalizaGpkg } from "@/lib/analiza-cad-export"
import {
  buildAnalizaFromSummary,
  verifyPaidParcelEntitlement,
} from "@/lib/analiza-export-gate"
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
  const summary =
    Number.isSafeInteger(koId) && koId > 0
      ? await getMergedFreeParcelSummary(koId, parcelNumber, parcelsParam)
      : null

  if (!summary || summary.kind !== "found") {
    return NextResponse.json({ error: "Parcela ni najdena." }, { status: 404 })
  }

  const orderId = req.nextUrl.searchParams.get("orderId")
  const paid = await verifyPaidParcelEntitlement({
    orderId,
    parcelEid: summary.eid,
    parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
    entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
    allowedSkus: [
      "dxf_only",
      "bundle_pdf_dxf",
      "b2b_pro_monthly",
      "b2b_pro_plus_monthly",
      "b2b_studio_monthly",
    ],
  })

  if (!paid) {
    return NextResponse.json(
      {
        error: "Plačilo je potrebno za prenos GeoPackage (.gpkg).",
        checkoutUrl: `/cenik/zasebniki?sku=dxf_only&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: 402 }
    )
  }

  const elaborate = await buildAnalizaFromSummary(summary)
  const contentHash = computeArtifactSha256(elaborate, "1.0.0")
  const gpkgBuffer = await buildAnalizaGpkg(summary, elaborate)
  const safeFileParcel = summary.parcelNumber.replaceAll(/[^a-zA-Z0-9_-]/g, "_")

  return new NextResponse(new Uint8Array(gpkgBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/geopackage+sqlite3",
      "Content-Disposition": `attachment; filename="skica-${String(koId)}-${safeFileParcel}.gpkg"`,
      ETag: `"${contentHash}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
