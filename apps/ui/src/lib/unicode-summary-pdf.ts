import fs from "node:fs/promises"
import path from "node:path"

import {
  buildSummaryPdf,
  formatBoundaryStatusLabelSl,
  type SummaryPdfInput,
} from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import {
  PDFDocument,
  PDFName,
  PDFString,
  type PDFFont,
  type PDFPage,
  rgb,
} from "pdf-lib"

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

function wrapTextToWidth(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return [text]
  const indent = text.startsWith("  ") ? "  " : ""
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let current = indent
  for (const word of words) {
    const next = current === indent ? `${current}${word}` : `${current} ${word}`
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next
    } else {
      if (current.trim().length > 0) lines.push(current)
      current = `${indent}${word}`
    }
  }
  if (current.trim().length > 0) lines.push(current)

  return lines
}

function drawPolygonOutline(
  page: PDFPage,
  ring: [number, number][],
  toPdf: (x: number, y: number) => [number, number],
  color: ReturnType<typeof rgb>,
  thickness: number
) {
  if (ring.length < 3) return
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = toPdf(ring[i]![0], ring[i]![1])
    const [x2, y2] = toPdf(ring[i + 1]![0], ring[i + 1]![1])
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness,
      color,
    })
  }
  const [fx, fy] = toPdf(ring[0]![0], ring[0]![1])
  const [lx, ly] = toPdf(ring.at(-1)![0], ring.at(-1)![1])
  if (Math.hypot(fx - lx, fy - ly) > 0.2) {
    page.drawLine({
      start: { x: lx, y: ly },
      end: { x: fx, y: fy },
      thickness,
      color,
    })
  }
}

function drawVectorMapBox(
  page: PDFPage,
  input: SummaryPdfInput,
  regular: PDFFont,
  bold: PDFFont
) {
  const boxX = 315
  const boxY = 560
  const boxW = 240
  const boxH = 180

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: rgb(0.97, 0.98, 0.99),
    borderColor: rgb(0.82, 0.85, 0.89),
    borderWidth: 0.8,
  })
  page.drawText("Katastrski izris (EPSG:3794)", {
    x: boxX + 10,
    y: boxY + boxH - 14,
    size: 8.5,
    font: bold,
    color: rgb(0.25, 0.3, 0.38),
  })

  const allPts: [number, number][] = [
    ...(input.parcelRingD96 ?? []),
    ...(input.linkedParcels ?? []).flatMap((lp) => lp.ringD96 ?? []),
    ...(input.buildingRingsD96 ?? []).flat(),
  ]

  if (allPts.length < 3) {
    page.drawRectangle({
      x: boxX + 44,
      y: boxY + 42,
      width: boxW - 88,
      height: boxH - 84,
      borderColor: rgb(0.91, 0.35, 0.05),
      borderWidth: 1.5,
    })
    page.drawText("Geometrija parcele ni bila posredovana", {
      x: boxX + 42,
      y: boxY + 86,
      size: 7.5,
      font: regular,
      color: rgb(0.4, 0.45, 0.52),
    })

    return
  }

  const pad = 16
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of allPts) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const availW = boxW - pad * 2
  const availH = boxH - pad * 2 - 22
  const scale = Math.min(availW / spanX, availH / spanY)
  const offsetX = boxX + pad + (availW - spanX * scale) / 2
  const offsetY = boxY + pad + 14 + (availH - spanY * scale) / 2

  const toPdf = (x: number, y: number): [number, number] => [
    offsetX + (x - minX) * scale,
    offsetY + (y - minY) * scale,
  ]

  for (const lp of input.linkedParcels ?? []) {
    if (lp.ringD96 && lp.ringD96.length >= 3) {
      drawPolygonOutline(page, lp.ringD96, toPdf, rgb(0.85, 0.42, 0.12), 1.1)
    }
  }
  if (input.parcelRingD96 && input.parcelRingD96.length >= 3) {
    drawPolygonOutline(
      page,
      input.parcelRingD96,
      toPdf,
      rgb(0.92, 0.35, 0.05),
      1.8
    )
  }
  for (const bRing of input.buildingRingsD96 ?? []) {
    if (bRing.length >= 3) {
      drawPolygonOutline(page, bRing, toPdf, rgb(0.2, 0.25, 0.33), 1.2)
    }
  }
  if (
    input.inscribedRect?.polygonD96 &&
    input.inscribedRect.polygonD96.length >= 4
  ) {
    drawPolygonOutline(
      page,
      input.inscribedRect.polygonD96,
      toPdf,
      rgb(0.09, 0.64, 0.29),
      1.4
    )
  }

  const targetMeters = spanX > 60 ? 20 : spanX > 25 ? 10 : 5
  const barPt = Math.max(18, Math.min(70, targetMeters * scale))
  page.drawLine({
    start: { x: boxX + 10, y: boxY + 10 },
    end: { x: boxX + 10 + barPt, y: boxY + 10 },
    thickness: 1.2,
    color: rgb(0.2, 0.25, 0.33),
  })
  page.drawText(`${String(targetMeters)} m`, {
    x: boxX + 10,
    y: boxY + 14,
    size: 7,
    font: regular,
    color: rgb(0.25, 0.3, 0.38),
  })
  page.drawText("N", {
    x: boxX + boxW - 18,
    y: boxY + boxH - 14,
    size: 8,
    font: bold,
    color: rgb(0.25, 0.3, 0.38),
  })
  page.drawText("Oranžna: parcela · Zelena: včrtani okvir", {
    x: boxX + 76,
    y: boxY + 12,
    size: 6.5,
    font: regular,
    color: rgb(0.35, 0.4, 0.48),
  })
}

export async function buildUnicodeSummaryPdf(
  input: SummaryPdfInput
): Promise<Uint8Array> {
  const fonts = await loadFontBytes()
  if (!fonts) {
    return buildSummaryPdf(input)
  }

  const doc = await PDFDocument.create()
  doc.setTitle(`Povzetek parcele ${input.parcelNumber}`)
  doc.setSubject("informativni povzetek")
  doc.setKeywords(["informativni povzetek", "CC BY 4.0", "GURS KN"])
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: true })
  const bold = await doc.embedFont(fonts.bold, { subset: true })

  const page1 = doc.addPage([595, 842])
  const page2 = doc.addPage([595, 842])

  // Page 1 header
  page1.drawRectangle({
    x: 40,
    y: 786,
    width: 515,
    height: 28,
    color: rgb(0.96, 0.97, 0.98),
  })
  page1.drawText(
    `Povzetek parcele ${input.parcelNumber} – k.o. ${input.koName} (${String(input.koId)})`,
    { x: 48, y: 796, size: 11.5, font: bold, color: rgb(0.06, 0.09, 0.16) }
  )
  page1.drawText(
    "informativni povzetek · geopodatki.si · brezplačni vpogled brez prijave",
    { x: 40, y: 770, size: 8, font: regular, color: rgb(0.4, 0.45, 0.52) }
  )

  const statusLabel = formatBoundaryStatusLabelSl(input.boundaryStatus)
  const leftLines = [
    `Katastrska občina: ${input.koName} (${String(input.koId)})`,
    `Parcelna številka: ${input.parcelNumber}`,
    `Občina: ${input.municipality}`,
    `EID: ${input.eid}`,
    `Uradna površina: ${String(input.areaOfficialM2)} m²`,
    `Geometrijska površina: ${String(input.areaGeomM2)} m²`,
    `Odstopanje: ${input.areaDeltaPct.toFixed(2).replace(".", ",")} %`,
    `Urejenost meje: ${statusLabel}`,
    `Obstoječi FZ: ${input.existingFz === null ? "ni podatka" : `${(input.existingFz * 100).toFixed(1).replace(".", ",")} %`}`,
  ].flatMap((l) => wrapTextToWidth(l, regular, 9, 260))

  let y1 = 742
  for (const line of leftLines.slice(0, 12)) {
    page1.drawText(line, {
      x: 42,
      y: y1,
      size: 9,
      font: regular,
      color: rgb(0.08, 0.11, 0.17),
    })
    y1 -= 15
  }

  drawVectorMapBox(page1, input, regular, bold)

  page1.drawLine({
    start: { x: 40, y: 542 },
    end: { x: 555, y: 542 },
    thickness: 0.7,
    color: rgb(0.85, 0.88, 0.91),
  })

  const bodyLines: string[] = []
  if (input.linkedParcels && input.linkedParcels.length > 1) {
    bodyLines.push(
      `Povezane parcele stavbe (${String(input.linkedParcels.length)}): ${input.linkedParcels.map((p) => `${p.parcelNumber} (${String(p.areaOfficialM2)} m²)`).join(", ")}`
    )
  }
  if (input.inscribedRect) {
    const r = input.inscribedRect
    bodyLines.push(
      `Geometrija parcele: največji včrtani pravokotnik ${r.widthM.toFixed(1).replace(".", ",")} m × ${r.heightM.toFixed(1).replace(".", ",")} m (${r.areaM2.toFixed(1).replace(".", ",")} m² · izkoristek ${r.rectFillPct.toFixed(1).replace(".", ",")} % · orientacija ${r.orientationDeg.toFixed(1).replace(".", ",")}°)`
    )
  }
  bodyLines.push("Namenska raba prostora (NRP):")
  if (input.nrpSplit.length > 0) {
    for (const n of input.nrpSplit) {
      bodyLines.push(`  · ${n.code} (${n.label}): ${String(n.pct)} %`)
    }
  } else {
    bodyLines.push("  · Podatek občinskega akta še ni digitaliziran")
  }
  if (input.dejanskaRaba && input.dejanskaRaba.length > 0) {
    bodyLines.push("Dejanska raba zemljišča (GURS KN):")
    for (const dr of input.dejanskaRaba) {
      bodyLines.push(
        `  · ${dr.label}: ${String(dr.pct).replace(".", ",")} % (${String(dr.areaM2)} m²)`
      )
    }
  }
  if (input.buildings && input.buildings.length > 0) {
    bodyLines.push("Stavbe na parceli:")
    for (const b of input.buildings) {
      const info = [
        b.typeLabel ?? "Stavba",
        b.yearBuilt ? `zgrajena ${String(b.yearBuilt)}` : null,
        b.floors ? `${String(b.floors)} etaž` : null,
        b.areaM2 ? `tloris ${String(b.areaM2)} m²` : null,
      ]
        .filter(Boolean)
        .join(" · ")
      bodyLines.push(`  · Št. ${b.stStavbe}: ${info}`)
    }
  }
  if (input.bonitete && input.bonitete.length > 0) {
    bodyLines.push(
      `Boniteta zemljišča: ${input.bonitete.map((b) => `${String(b.boniteta)} (${String(b.areaM2)} m²)`).join(", ")}`
    )
  }

  let bodyY = 524
  for (const line of bodyLines.flatMap((l) =>
    wrapTextToWidth(l, regular, 9.5, 510)
  )) {
    if (bodyY < 56) break
    page1.drawText(line, {
      x: 42,
      y: bodyY,
      size: 9.5,
      font: regular,
      color: rgb(0.08, 0.11, 0.17),
    })
    bodyY -= 14.5
  }

  page1.drawText(
    `Stran 1/2 · Datum priprave: ${input.generatedDateSl} · Vir: GURS KN, RPE, MNVP PIS (CC BY 4.0)`,
    { x: 40, y: 34, size: 8, font: regular, color: rgb(0.45, 0.48, 0.54) }
  )

  // Page 2
  page2.drawRectangle({
    x: 40,
    y: 786,
    width: 515,
    height: 28,
    color: rgb(0.96, 0.97, 0.98),
  })
  page2.drawText(
    `Teren, infrastruktura in nadaljnji koraki – parcela ${input.parcelNumber}`,
    { x: 48, y: 796, size: 11.5, font: bold, color: rgb(0.06, 0.09, 0.16) }
  )
  page2.drawText("informativni povzetek · geopodatki.si", {
    x: 40,
    y: 770,
    size: 8,
    font: regular,
    color: rgb(0.4, 0.45, 0.52),
  })

  const activeUtilities = input.utilities.filter((u) => !u.opuscenost)
  const slug = input.parcelNumber.replaceAll("/", "-")
  const page2Lines = [
    `Teren in relief: parcela ${input.parcelNumber} (k.o. ${input.koName})`,
    `  · Nadmorska višina: ${input.elevM === null ? "ni podatka" : `${String(input.elevM)} m`}`,
    `  · Naklon: ${input.slopeDeg === null ? "ni podatka" : `${String(input.slopeDeg).replace(".", ",")}°`}`,
    `  · Ekspozicija: ${input.aspect ?? "ni podatka"}`,
    "",
    "Bližina komunalne infrastrukture (aktivni vodi ZKGJI, opuščenost = false):",
    ...(activeUtilities.length > 0
      ? activeUtilities.map(
          (u) =>
            `  · ${u.kind}: ${u.nearestDistanceM === null ? "ni podatka" : `${String(u.nearestDistanceM)} m`} (${u.operator ?? "ni podatka"})`
        )
      : ["  · Podatki komunalnih vodov za to parcelo še niso vključeni"]),
    "",
    "Kaj je vključeno v celotnem poročilu o nepremičnini:",
    "  · Preverjanje pogojev gradnje, legalizacije in občinskih pravil OPN s citati",
    "  · Preverjanje poplavne, plazovite, potresne in varovalne cone (ARSO, ZVKD, ZGS)",
    "  · Georeferenciran CAD načrt (DXF v EPSG:3794) in GPKG za projektante",
    `  · Celotna analiza: https://geopodatki.si/analiza/${String(input.koId)}/${slug}`,
    "",
    "Viri podatkov: GURS Kataster nepremičnin, DOF025, RPE in MNVP PIS (CC BY 4.0).",
    `Datum priprave: ${input.generatedDateSl} · Ta dokument je informativni povzetek.`,
  ]

  let y2 = 740
  for (const line of page2Lines.flatMap((l) =>
    wrapTextToWidth(l, regular, 9.5, 510)
  )) {
    if (y2 < 56) break
    page2.drawText(line, {
      x: 42,
      y: y2,
      size: 9.5,
      font: regular,
      color: rgb(0.08, 0.11, 0.17),
    })
    y2 -= 15
  }

  page2.drawText(
    `Stran 2/2 · Datum priprave: ${input.generatedDateSl} · Vir: GURS KN, RPE, MNVP PIS (CC BY 4.0)`,
    { x: 40, y: 34, size: 8, font: regular, color: rgb(0.45, 0.48, 0.54) }
  )

  doc.catalog.set(
    PDFName.of("Notice"),
    PDFString.of("informativni povzetek · CC BY 4.0")
  )

  return doc.save({ useObjectStreams: false })
}
