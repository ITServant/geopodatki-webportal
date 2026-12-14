import { NextResponse, type NextRequest } from "next/server"

import { assertEntitlement } from "@/lib/analiza-export-gate"
import { getSessionSSR } from "@/lib/auth"
import {
  buildReportV4InputFromBuilding,
  resolveBuildingSubject,
} from "@/lib/canonical-subject"
import { getGeoPool } from "@/lib/geo-db"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import {
  buildReportPdfV4,
  type ReportCacheSqlClient,
} from "@/lib/unicode-analiza-pdf"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; stavba: string }> }
) {
  const { ko, stavba } = await context.params
  const koId = Number(ko)
  const stavbaId = Number(stavba)
  if (
    !Number.isSafeInteger(koId) ||
    koId <= 0 ||
    !Number.isSafeInteger(stavbaId) ||
    stavbaId <= 0
  ) {
    return NextResponse.json(
      { error: "Neveljaven identifikator stavbe." },
      { status: 400 }
    )
  }

  const parcelsRaw = req.nextUrl.searchParams.get("parcels")?.trim() ?? ""
  const bundleParcels = parcelsRaw
    ? parcelsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  const subject = await resolveBuildingSubject(koId, stavbaId, bundleParcels)
  if (!subject) {
    return NextResponse.json({ error: "Stavba ni najdena." }, { status: 404 })
  }

  let sessionUserId: string | null
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }

  const orderId = req.nextUrl.searchParams.get("orderId")?.trim() || null
  const entitlementCookie =
    req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value ?? null
  const gate = await assertEntitlement(
    {
      orderId,
      parcelKey: subject.subjectKey,
      entitlementCookie,
      sessionUserId,
    },
    "pdf_report",
    subject.stavbaEid,
    subject.archetype
  )

  if (!gate.allowed) {
    return NextResponse.json(
      {
        error:
          gate.upgradePromptSl ?? "Za prenos PDF poročila odklenite analizo.",
      },
      { status: gate.status }
    )
  }

  const geoPool = getGeoPool() as unknown as ReportCacheSqlClient | null
  const v4Input = buildReportV4InputFromBuilding(subject)
  const built = await buildReportPdfV4(v4Input, { cacheDb: geoPool })

  return new NextResponse(Buffer.from(built.pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="stavba-${String(koId)}-${String(stavbaId)}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Report-Cache-Hit": built.cacheHit ? "1" : "0",
    },
  })
}
