import { NextResponse, type NextRequest } from "next/server"

import { assertEntitlement } from "@/lib/analiza-export-gate"
import { getSessionSSR } from "@/lib/auth"
import {
  buildReportV4InputFromUnit,
  resolveUnitSubject,
} from "@/lib/canonical-subject"
import { getGeoPool } from "@/lib/geo-db"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import {
  buildReportPdfV4,
  type ReportCacheSqlClient,
} from "@/lib/unicode-analiza-pdf"

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; stavba: string; del: string }> }
) {
  const { ko, stavba, del } = await context.params
  const koId = Number(ko)
  const stavbaId = Number(stavba)
  const delId = Number(del)
  if (
    !Number.isSafeInteger(koId) ||
    koId <= 0 ||
    !Number.isSafeInteger(stavbaId) ||
    stavbaId <= 0 ||
    !Number.isSafeInteger(delId) ||
    delId <= 0
  ) {
    return NextResponse.json(
      { error: "Neveljaven identifikator dela stavbe." },
      { status: 400 }
    )
  }

  const subject = await resolveUnitSubject(koId, stavbaId, delId)
  if (!subject) {
    return NextResponse.json(
      { error: "Del stavbe ni najden." },
      { status: 404 }
    )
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
    subject.unitEid,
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
  const v4Input = buildReportV4InputFromUnit(subject)
  const built = await buildReportPdfV4(v4Input, { cacheDb: geoPool })

  return new NextResponse(Buffer.from(built.pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="stanovanje-${String(koId)}-${String(stavbaId)}-${String(delId)}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Report-Cache-Hit": built.cacheHit ? "1" : "0",
    },
  })
}
