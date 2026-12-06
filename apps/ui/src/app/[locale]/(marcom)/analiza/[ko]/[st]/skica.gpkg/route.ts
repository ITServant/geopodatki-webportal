import { computeArtifactSha256 } from "@itservant/mod-cadastre"
import { NextResponse, type NextRequest } from "next/server"

import {
  buildAnalizaFromSummary,
  getFreeParcelSummary,
  verifyPaidParcelEntitlement,
} from "@/lib/analiza-export-gate"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params
  const koId = Number(ko)
  const parcelNumber = decodeURIComponent(st)
  const summary =
    Number.isSafeInteger(koId) && koId > 0
      ? await getFreeParcelSummary(koId, parcelNumber)
      : null

  if (!summary || summary.kind !== "found") {
    return NextResponse.json({ error: "Parcela ni najdena." }, { status: 404 })
  }

  const orderId = req.nextUrl.searchParams.get("orderId")
  const paid = await verifyPaidParcelEntitlement({
    orderId,
    parcelEid: summary.eid,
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

  return NextResponse.json({
    status: "queued",
    format: "gpkg",
    srs: "EPSG:3794",
    contentHash,
    objectKey: `geopodatki-exports/gpkg/${contentHash}.gpkg`,
  })
}
