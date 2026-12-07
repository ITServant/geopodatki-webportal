import { NextResponse, type NextRequest } from "next/server"

import {
  buildAnalizaFromSummary,
  verifyPaidParcelEntitlement,
} from "@/lib/analiza-export-gate"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { buildUnicodeAnalizaPdf } from "@/lib/unicode-analiza-pdf"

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
  const { pdfBytes, contentHash } = await buildUnicodeAnalizaPdf(
    summary,
    elaborate
  )
  const safeFileParcel = summary.parcelNumber.replaceAll(/[^a-zA-Z0-9_-]/g, "_")

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="porocilo-${String(koId)}-${safeFileParcel}.pdf"`,
      ETag: `"${contentHash}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
