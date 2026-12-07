import fs from "node:fs/promises"
import path from "node:path"

import {
  buildAnalizaReportPdf,
  formatBoundaryStatusLabelSl,
  type ElaborateV1,
} from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import { PDFDocument, type PDFFont, type PDFPage, rgb } from "pdf-lib"

import type { GeoParcelFound } from "./analiza-export-gate"
import {
  formatAreaM2,
  formatDateSI,
  formatDateTimeSI,
  formatDecimalSI,
} from "./format-si"

let cachedRegularFont: Uint8Array | null = null
let cachedBoldFont: Uint8Array | null = null

async function loadFontBytes(): Promise<null | {
  regular: Uint8Array
  bold: Uint8Array
}> {
  if (cachedRegularFont && cachedBoldFont) {
    return { regular: cachedRegularFont, bold: cachedBoldFont }
  }
  const candidates = [
    path.resolve(process.cwd(), "public/fonts"),
    path.resolve(process.cwd(), "apps/ui/public/fonts"),
    "/usr/share/fonts/truetype/dejavu",
  ]
  for (const dir of candidates) {
    try {
      const [reg, bold] = await Promise.all([
        fs.readFile(path.join(dir, "DejaVuSans.ttf")),
        fs.readFile(path.join(dir, "DejaVuSans-Bold.ttf")),
      ])
      cachedRegularFont = new Uint8Array(reg)
      cachedBoldFont = new Uint8Array(bold)

      return { regular: cachedRegularFont, bold: cachedBoldFont }
    } catch {
      // Try next font directory
    }
  }

  return null
}

const CUTOFF_STATUS_SL: Record<"proposed" | "enacted" | "superseded", string> =
  {
    proposed: "predlagani rok (GZ-1C EPA 0256-X)",
    enacted: "veljavni rok (GZ-1C)",
    superseded: "nadomeščeni rok",
  }

const LEGAL_STATUS_SL: Record<string, string> = {
  PASS_LIKELY: "verjetno izpolnjen",
  UNCERTAIN: "negotov / zahteva preveritev",
  FAIL_LIKELY: "verjetno ni izpolnjen",
  NOT_APPLICABLE: "ni relevantno (brez stavb)",
}

const REG_STATUS_SL: Record<string, string> = {
  REGISTERED: "vpisana z deli stavbe",
  REGISTERED_NO_PARTS: "vpisana brez evidentiranih delov",
  UNREGISTERED_LIKELY: "ni vpisana v KN",
}

const UTILITY_LABEL_SL: Record<string, string> = {
  water: "Vodovod",
  electricity: "Elektroenergetsko omrežje",
  wastewater: "Kanalizacija",
  road: "Javni cestni dostop",
  gas: "Plinovod",
  district_heating: "Vročevod / toplovod",
  telecom: "Elektronske komunikacije",
}

const SEVERITY_LABEL_SL: Record<string, string> = {
  info: "obvestilo",
  caution: "opozorilo",
  blocking: "omejitev",
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return [text]
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let current = ""
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)

  return lines
}

function drawVectorSketch(
  page: PDFPage,
  summary: GeoParcelFound,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  const parcelRings = (
    summary.linkedParcels?.length
      ? summary.linkedParcels.map((lp) => lp.ringD96)
      : [summary.parcelRingD96]
  ).filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)

  const buildingRings = (summary.buildingRingsD96 ?? []).filter(
    (r) => r.length >= 3
  )
  const rectRing =
    summary.inscribedRect?.polygonD96 &&
    summary.inscribedRect.polygonD96.length >= 3
      ? summary.inscribedRect.polygonD96
      : null

  const allPts = [
    ...parcelRings.flat(),
    ...buildingRings.flat(),
    ...(rectRing ?? []),
  ]
  if (allPts.length < 3) return

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of allPts) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const pad = 10
  const scale = Math.min((boxW - pad * 2) / spanX, (boxH - pad * 2) / spanY)
  const offsetX = boxX + (boxW - spanX * scale) / 2
  const offsetY = boxY + (boxH - spanY * scale) / 2

  const mapPt = ([x, y]: [number, number]): [number, number] => [
    offsetX + (x - minX) * scale,
    offsetY + (y - minY) * scale,
  ]

  const strokeRing = (
    ring: [number, number][],
    color: ReturnType<typeof rgb>,
    thickness: number
  ) => {
    const pts = ring.map(mapPt)
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i]!
      const b = pts[(i + 1) % pts.length]!
      page.drawLine({
        start: { x: a[0], y: a[1] },
        end: { x: b[0], y: b[1] },
        thickness,
        color,
      })
    }
  }

  for (const r of parcelRings) {
    strokeRing(r, rgb(0.06, 0.45, 0.32), 1.5)
  }
  for (const b of buildingRings) {
    strokeRing(b, rgb(0.22, 0.25, 0.31), 1.2)
  }
  if (rectRing) {
    strokeRing(rectRing, rgb(0.75, 0.42, 0.05), 1)
  }
}

export async function buildUnicodeAnalizaPdf(
  summary: GeoParcelFound,
  elaborate: ElaborateV1
): Promise<{ pdfBytes: Uint8Array; contentHash: string }> {
  const fallback = buildAnalizaReportPdf(elaborate)
  const fonts = await loadFontBytes()
  if (!fonts) {
    return { pdfBytes: fallback.pdfBytes, contentHash: fallback.contentHash }
  }

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: true })
  const bold = await doc.embedFont(fonts.bold, { subset: true })

  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 42
  const maxWidth = pageWidth - margin * 2

  let page = doc.addPage([pageWidth, pageHeight])
  let y = pageHeight - margin

  const ensureSpace = (needed: number) => {
    if (y - needed >= margin + 24) {
      return
    }

    page = doc.addPage([pageWidth, pageHeight])
    y = pageHeight - margin
  }

  const drawHeading = (text: string) => {
    ensureSpace(24)
    y -= 6
    page.drawText(text, {
      x: margin,
      y,
      size: 10.5,
      font: bold,
      color: rgb(0.06, 0.45, 0.32),
    })
    y -= 4
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.6,
      color: rgb(0.84, 0.87, 0.86),
    })
    y -= 13
  }

  const drawLine = (
    text: string,
    options?: { isBold?: boolean; size?: number; indent?: number }
  ) => {
    const size = options?.size ?? 9
    const indent = options?.indent ?? 0
    const font = options?.isBold ? bold : regular
    const wrapped = wrapText(text, font, size, maxWidth - indent)
    for (const line of wrapped) {
      ensureSpace(size + 5)
      page.drawText(line, {
        x: margin + indent,
        y,
        size,
        font,
        color: rgb(0.11, 0.14, 0.17),
      })
      y -= size + 4
    }
  }

  // Header
  page.drawText("geopodatki.si · Poročilo o nepremičnini (GZ-1C)", {
    x: margin,
    y,
    size: 14,
    font: bold,
    color: rgb(0.06, 0.45, 0.32),
  })
  y -= 18

  const generatedDate = new Date(elaborate.generatedAt)
  const dateSl = formatDateTimeSI(generatedDate)
  drawLine(
    `k.o. ${elaborate.parcel.koName} (${String(elaborate.parcel.koId)}) · Parcela ${elaborate.parcel.parcelNumber} · Občina ${elaborate.parcel.municipality}`,
    { isBold: true, size: 10 }
  )
  drawLine(
    `Datum: ${dateSl} · EID: ${elaborate.parcel.eid} · Viri: ${elaborate.attribution.sources.join(", ")} (${elaborate.attribution.license})`,
    { size: 8 }
  )
  y -= 6

  // Vector sketch box on the right + parcel overview on the left
  const sketchW = 180
  const sketchH = 110
  const sketchX = pageWidth - margin - sketchW
  const sketchY = y - sketchH + 10
  page.drawRectangle({
    x: sketchX,
    y: sketchY,
    width: sketchW,
    height: sketchH,
    borderColor: rgb(0.82, 0.85, 0.84),
    borderWidth: 0.7,
    color: rgb(0.98, 0.99, 0.985),
  })
  drawVectorSketch(page, summary, sketchX, sketchY, sketchW, sketchH)

  const leftMaxW = maxWidth - sketchW - 14
  const drawLeft = (text: string, isBold = false) => {
    const font = isBold ? bold : regular
    for (const line of wrapText(text, font, 9, leftMaxW)) {
      page.drawText(line, {
        x: margin,
        y,
        size: 9,
        font,
        color: rgb(0.11, 0.14, 0.17),
      })
      y -= 13
    }
  }

  drawLeft(
    `Uradna površina: ${formatAreaM2(elaborate.parcel.areaOfficialM2)} (grafična: ${formatAreaM2(elaborate.parcel.areaGeomM2)}, odstopanje ${formatDecimalSI(elaborate.parcel.areaDeltaPct, 1)} %)`,
    true
  )
  drawLeft(
    `Status meje v KN: ${formatBoundaryStatusLabelSl(elaborate.parcel.boundaryStatus)}`
  )
  drawLeft(
    `Obstoječi FZ: ${
      elaborate.geometry.obstojecFzPct !== null
        ? `${formatDecimalSI(elaborate.geometry.obstojecFzPct, 1)} %`
        : "ni podatka"
    }`
  )
  if (
    elaborate.geometry.maxInscribedRectWM !== null &&
    elaborate.geometry.maxInscribedRectHM !== null &&
    elaborate.geometry.maxInscribedRectAreaM2 !== null
  ) {
    drawLeft(
      `Največji včrtani pravokotnik: ${formatDecimalSI(elaborate.geometry.maxInscribedRectWM, 1)} m × ${formatDecimalSI(elaborate.geometry.maxInscribedRectHM, 1)} m (${formatDecimalSI(elaborate.geometry.maxInscribedRectAreaM2, 1)} m²)`
    )
  }
  drawLeft(
    `Namenska raba (NRP): ${
      elaborate.zoning.nrpCode
        ? `${elaborate.zoning.nrpCode} — ${elaborate.zoning.nrpLabel ?? ""}`
        : "ni digitalizirano"
    }`
  )
  drawLeft(
    `Teren (GERK): nadm. višina ${
      elaborate.terrain.elevM !== null
        ? `${formatDecimalSI(elaborate.terrain.elevM, 0)} m`
        : "ni podatka"
    } · naklon ${
      elaborate.terrain.slopeDeg !== null
        ? `${formatDecimalSI(elaborate.terrain.slopeDeg, 1)}°`
        : "ni podatka"
    }`
  )
  y = Math.min(y, sketchY - 12)

  // Merged parcels breakdown if applicable
  if (elaborate.linkedParcels && elaborate.linkedParcels.length > 1) {
    drawHeading("Združene parcele v sklopu")
    for (const lp of elaborate.linkedParcels) {
      drawLine(
        `• Parcela ${lp.parcelNumber}: ${formatAreaM2(lp.areaOfficialM2)}`,
        { indent: 6 }
      )
    }
  }

  // GZ-1C Legalization Status
  drawHeading("GZ-1C presoja legalizacije")
  drawLine(
    `Status predpisa: ${CUTOFF_STATUS_SL[elaborate.legalizationReadiness.cutoffStatus]} · Rok za vložitev: ${formatDateSI(elaborate.legalizationReadiness.filingHorizon)} · Razred dokazil: ${elaborate.legalizationReadiness.evidenceClass}`,
    { isBold: true }
  )
  drawLine(
    `• Test obstoja pred 1. 1. 2005: ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.existenceTest2005] ?? elaborate.legalizationReadiness.existenceTest2005}`,
    { indent: 6 }
  )
  drawLine(
    `• Domneva gradbenega dovoljenja (2006): ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.permitPresumption2006] ?? elaborate.legalizationReadiness.permitPresumption2006}`,
    { indent: 6 }
  )
  for (const ev of elaborate.legalizationReadiness.evidence) {
    drawLine(`• ${ev.label}: ${ev.note}`, { indent: 6, size: 8.5 })
  }

  // Buildings
  drawHeading("Stavbe na parceli (GURS KN: STAVBE in DELI_STAVB)")
  if (elaborate.buildings.length === 0) {
    drawLine("Na obravnavani parceli v katastru stavb ni evidentiranih stavb.")
  } else {
    for (const b of elaborate.buildings) {
      const label = b.stStavbe ? `Stavba ${b.stStavbe}` : b.stavbaEid
      const yr =
        b.yearBuilt !== null && b.yearBuilt !== undefined
          ? `leto izgradnje ${String(b.yearBuilt)}`
          : "leto izgradnje ni vpisano"
      const area =
        b.footprintAreaM2 !== null
          ? `tloris ${formatAreaM2(b.footprintAreaM2)}`
          : "tloris ni podatka"
      const status = REG_STATUS_SL[b.registrationStatus] ?? b.registrationStatus
      drawLine(
        `• ${label}${b.typeLabel ? ` (${b.typeLabel})` : ""}: ${yr}, ${area}, deli stavbe: ${String(b.partsCount)}, status: ${status}`,
        { indent: 6 }
      )
    }
  }

  // 4-pillar ZKGJI utilities
  drawHeading("Minimalna komunalna oskrba (ZKGJI)")
  const pillarOrder: ("water" | "electricity" | "wastewater" | "road")[] = [
    "water",
    "electricity",
    "wastewater",
    "road",
  ]
  for (const pKind of pillarOrder) {
    const match = elaborate.utilities.find((u) => u.kind === pKind)
    const label = UTILITY_LABEL_SL[pKind] ?? pKind
    if (match) {
      const dist =
        match.nearestDistanceM !== null
          ? `${formatDecimalSI(match.nearestDistanceM, 1)} m`
          : "v bližini"
      drawLine(
        `• ${label}: zaznano (${dist}${match.operator ? `, ${match.operator}` : ""})`,
        { indent: 6 }
      )
    } else {
      drawLine(`• ${label}: ni zaznano v evidenci ZKGJI`, { indent: 6 })
    }
  }
  for (const u of elaborate.utilities) {
    if (["water", "electricity", "wastewater", "road"].includes(u.kind)) {
      continue
    }
    const label = UTILITY_LABEL_SL[u.kind] ?? u.kind
    const dist =
      u.nearestDistanceM !== null
        ? `${formatDecimalSI(u.nearestDistanceM, 1)} m`
        : "v bližini"
    drawLine(`• ${label}: ${dist}${u.operator ? ` (${u.operator})` : ""}`, {
      indent: 6,
    })
  }

  // Mnenjedajalci
  drawHeading("Pristojni mnenjedajalci in varstveni režimi")
  for (const m of elaborate.legalizationReadiness.mnenjedajalci) {
    const sev = SEVERITY_LABEL_SL[m.severity] ?? m.severity
    drawLine(`• ${m.agency} [${sev}]: ${m.basis}`, { indent: 6 })
  }

  // Potential blockers & Cost warnings
  drawHeading("Opozorila glede ovir in stroškov")
  for (const pb of elaborate.legalizationReadiness.potentialBlockers) {
    drawLine(`• Ovira: ${pb.evidence}`, { indent: 6 })
  }
  for (const cw of elaborate.legalizationReadiness.costWarnings) {
    drawLine(`• Strošek: ${cw}`, { indent: 6 })
  }

  // Recommended next steps
  drawHeading("Priporočeni naslednji koraki")
  for (const ns of elaborate.legalizationReadiness.recommendedNextSteps) {
    drawLine(`• ${ns.step} (${ns.legalBasis})`, { indent: 6 })
  }

  if (elaborate.openQuestions.length > 0) {
    drawHeading("Odprta vprašanja za preveritev")
    for (const oq of elaborate.openQuestions) {
      drawLine(`• ${oq.question} — ${oq.whatWouldResolveIt}`, { indent: 6 })
    }
  }

  // Safe harbor footer
  ensureSpace(34)
  y -= 6
  drawLine(elaborate.legalizationReadiness.safeHarborNoticeSl, { size: 7.5 })

  const pdfBytes = await doc.save()

  return { pdfBytes, contentHash: fallback.contentHash }
}
