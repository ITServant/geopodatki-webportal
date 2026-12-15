import { NextResponse, type NextRequest } from "next/server"

import { formatDateSI } from "@/lib/format-si"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { resolveAdministrativeMunicipality } from "@/lib/gurs-wfs"
import { loadParcelSpatialExtras } from "@/lib/parcel-spatial-extras"
import { getTrustedClientIp } from "@/lib/rate-limit"
import { buildUnicodeSummaryPdf } from "@/lib/unicode-summary-pdf"

const HOUR_MS = 60 * 60 * 1000
const HOURLY_PDF_LIMIT = 10
const MAX_PDF_RATE_ENTRIES = 5000
const pdfRateBucket = new Map<string, number[]>()

export function resetSummaryPdfRateLimiter(): void {
  pdfRateBucket.clear()
}

function getClientIp(req: NextRequest): string {
  return getTrustedClientIp(req.headers)
}

function checkPdfRateLimit(ip: string): {
  limited: boolean
  retryAfterSec: number
} {
  const now = Date.now()
  const cutoff = now - HOUR_MS
  const recent = (pdfRateBucket.get(ip) ?? []).filter((ts) => ts > cutoff)

  if (recent.length >= HOURLY_PDF_LIMIT) {
    pdfRateBucket.set(ip, recent)
    const oldest = recent[0] ?? now
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + HOUR_MS - now) / 1000)
    )

    return { limited: true, retryAfterSec }
  }

  recent.push(now)
  if (!pdfRateBucket.has(ip) && pdfRateBucket.size >= MAX_PDF_RATE_ENTRIES) {
    const oldestIp = pdfRateBucket.keys().next().value
    if (oldestIp !== undefined) pdfRateBucket.delete(oldestIp)
  }
  pdfRateBucket.set(ip, recent)

  return { limited: false, retryAfterSec: 0 }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ locale: string; ko: string; st: string }> }
) {
  const ip = getClientIp(req)
  const rate = checkPdfRateLimit(ip)
  if (rate.limited) {
    return NextResponse.json(
      {
        error:
          "Dosegli ste urno omejitev 10 brezplačnih prenosov PDF povzetka.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    )
  }

  const { ko, st } = await context.params
  const koId = Number(ko)
  if (!Number.isSafeInteger(koId) || koId <= 0) {
    return NextResponse.json({ error: "Neveljavna k.o." }, { status: 400 })
  }

  let parcelNumber: string
  try {
    parcelNumber = decodeURIComponent(st)
  } catch {
    parcelNumber = st
  }
  const parcelsParam = req.nextUrl.searchParams.get("parcels")
  const summary = await getMergedFreeParcelSummary(
    koId,
    parcelNumber,
    parcelsParam
  )
  if (!summary) {
    return NextResponse.json({ error: "Parcela ni najdena." }, { status: 404 })
  }

  if (summary.kind === "redirect") {
    const slug = encodeURIComponent(
      summary.newParcelNumber.replaceAll("/", "-")
    )

    return NextResponse.redirect(
      new URL(`/povzetek/${String(summary.newKoId)}/${slug}/pdf`, req.url),
      301
    )
  }

  const [spatialExtras, resolvedMunicipality] = await Promise.all([
    loadParcelSpatialExtras(summary),
    resolveAdministrativeMunicipality({
      koId: summary.koId,
      koName: summary.koName,
      centroidD96: [summary.centroidD96X, summary.centroidD96Y],
      currentMunicipality: summary.municipality,
    }),
  ])
  const drsvSummaryText =
    spatialExtras.drsvHazards.length > 0
      ? spatialExtras.drsvHazards
          .slice(0, 2)
          .map((h) => h.labelSl.replaceAll(/\(\s*\)/g, "").trim())
          .join(", ")
      : "brez zaznanih aktivnih prekrivanj"
  const opnEupSummaryText = spatialExtras.opnEupCode
    ? `EUP ${spatialExtras.opnEupCode}${spatialExtras.opnEupName ? ` (${spatialExtras.opnEupName})` : ""}`
    : "v preverjanju"

  const regimeParts: string[] = []
  if (summary.regimes?.evrdHeritage?.length) {
    regimeParts.push(
      `kulturna dediščina eVRD (${summary.regimes.evrdHeritage.slice(0, 2).join(", ")})`
    )
  }
  if (summary.regimes?.waterProtectionVvo) {
    regimeParts.push(
      `vodovarstveno območje (${summary.regimes.waterProtectionVvo})`
    )
  }
  if (summary.regimes?.natura2000) {
    regimeParts.push("Natura 2000")
  }
  if (summary.regimes?.roadCorridor) {
    regimeParts.push(`varovalni pas ceste (${summary.regimes.roadCorridor})`)
  }
  if (summary.regimes?.zgsForestZone) {
    regimeParts.push(`gozdni prostor (${summary.regimes.zgsForestZone})`)
  }
  const regimesSummaryText =
    regimeParts.length > 0
      ? regimeParts.join(" · ")
      : "brez zaznanih varstvenih režimov"

  const pdfBytes = await buildUnicodeSummaryPdf(
    {
      eid: summary.eid,
      koId: summary.koId,
      koName: summary.koName,
      parcelNumber: summary.parcelNumber,
      municipality: resolvedMunicipality,
      areaOfficialM2: summary.areaOfficialM2,
      areaGeomM2: summary.areaGeomM2,
      areaDeltaPct: summary.areaDeltaPct,
      boundaryStatus: summary.boundaryStatus,
      existingFz: summary.existingFz,
      elevM: summary.elevM,
      slopeDeg: summary.slopeDeg,
      aspect: summary.aspect,
      nrpSplit: summary.nrpSplit,
      utilities: summary.utilities,
      generatedDateSl: formatDateSI(new Date()),
      dejanskaRaba: summary.dejanskaRaba,
      buildings: summary.buildings,
      bonitete: summary.bonitete,
      inscribedRect: summary.inscribedRect,
      linkedParcels: summary.linkedParcels,
      parcelRingD96: summary.parcelRingD96,
      buildingRingsD96: summary.buildingRingsD96,
    },
    { drsvSummaryText, opnEupSummaryText, regimesSummaryText, parcelsParam }
  )

  const safeSlug = parcelNumber.replaceAll("/", "-")

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="povzetek-${String(summary.koId)}-${safeSlug}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  })
}
