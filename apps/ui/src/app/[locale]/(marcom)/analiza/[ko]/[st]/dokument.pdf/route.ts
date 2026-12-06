import { buildAnalizaReportPdf } from "@itservant/mod-cadastre"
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
      "pdf_report",
      "bundle_pdf_dxf",
      "b2b_pro_monthly",
      "b2b_pro_plus_monthly",
      "b2b_studio_monthly",
    ],
  })

  if (!paid) {
    return NextResponse.json(
      {
        error: "Plačilo je potrebno za prenos poročila (PDF).",
        checkoutUrl: `/cenik/zasebniki?sku=pdf_report&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: 402 }
    )
  }

  const elaborate = await buildAnalizaFromSummary(summary)
  const { pdfBytes, contentHash } = buildAnalizaReportPdf(elaborate)

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="porocilo-${String(koId)}-${parcelNumber.replaceAll("/", "_")}.pdf"`,
      ETag: `"${contentHash}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
