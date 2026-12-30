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

import { formatDecimalSI } from "./format-si"
import { formatMunicipalityDisplay } from "./gurs-wfs"
import { drawGeopodatkiVectorLogo, GP_PDF_PALETTE } from "./pdf-brand-logo"
import type { PdfWhiteLabelBranding } from "./pdf-v4/types"
import { decodeBase64Bytes } from "./pdf-v4/typography"

let cachedRegularFont: Uint8Array | null = null
let cachedBoldFont: Uint8Array | null = null
let cachedDefaultLogoBytes: Uint8Array | null | undefined

async function loadDefaultGeopodatkiLogoBytes(): Promise<Uint8Array | null> {
  if (cachedDefaultLogoBytes !== undefined) return cachedDefaultLogoBytes
  const candidates = [
    path.resolve(process.cwd(), "public/images/geopodatki-logo.png"),
    path.resolve(process.cwd(), "apps/ui/public/images/geopodatki-logo.png"),
    path.resolve(
      process.cwd(),
      "../../packages/mod-ops/assets/geopodatki-logo.png"
    ),
    path.resolve(process.cwd(), "packages/mod-ops/assets/geopodatki-logo.png"),
  ]
  for (const p of candidates) {
    try {
      cachedDefaultLogoBytes = new Uint8Array(await fs.readFile(p))

      return cachedDefaultLogoBytes
    } catch {
      // Try next logo candidate
    }
  }
  cachedDefaultLogoBytes = null

  return null
}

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

function sanitizeSummaryText(raw: string): string {
  return raw
    .replaceAll("&", " in ")
    .replaceAll(/\belaborat[a-zčšž]*/gi, "poročilo")
    .replaceAll(/\bizvod[a-zčšž]*/gi, "dokument")
    .replaceAll(/\s{2,}/g, " ")
    .trim()
}

function wrapTextToWidth(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const clean = sanitizeSummaryText(text)
  if (!clean) return [""]
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return [clean]
  const indent = text.startsWith("  ") ? "  " : ""
  const words = clean.trim().split(/\s+/)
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
  const boxX = 318
  const boxY = 452
  const boxW = 239
  const boxH = 192

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: GP_PDF_PALETTE.warmBg,
    borderColor: GP_PDF_PALETTE.stoneBorder,
    borderWidth: 0.9,
  })
  page.drawRectangle({
    x: boxX,
    y: boxY + boxH - 22,
    width: boxW,
    height: 22,
    color: GP_PDF_PALETTE.white,
    borderColor: GP_PDF_PALETTE.stoneBorder,
    borderWidth: 0.6,
  })
  page.drawText("Katastrski izris (EPSG:3794)", {
    x: boxX + 10,
    y: boxY + boxH - 14.5,
    size: 8.2,
    font: bold,
    color: GP_PDF_PALETTE.ink,
  })
  page.drawText("N", {
    x: boxX + boxW - 17,
    y: boxY + boxH - 14.5,
    size: 8.2,
    font: bold,
    color: GP_PDF_PALETTE.accent,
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
      height: boxH - 96,
      borderColor: GP_PDF_PALETTE.accent,
      borderWidth: 1.4,
    })
    page.drawText("Geometrija parcele ni bila posredovana", {
      x: boxX + 38,
      y: boxY + 86,
      size: 7.5,
      font: regular,
      color: GP_PDF_PALETTE.muted,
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
  const availH = boxH - pad * 2 - 36
  const scale = Math.min(availW / spanX, availH / spanY)
  const offsetX = boxX + pad + (availW - spanX * scale) / 2
  const offsetY = boxY + pad + 14 + (availH - spanY * scale) / 2

  const toPdf = (x: number, y: number): [number, number] => [
    offsetX + (x - minX) * scale,
    offsetY + (y - minY) * scale,
  ]

  for (const lp of input.linkedParcels ?? []) {
    if (lp.ringD96 && lp.ringD96.length >= 3) {
      drawPolygonOutline(page, lp.ringD96, toPdf, rgb(0.84, 0.52, 0.36), 1)
    }
  }
  if (input.parcelRingD96 && input.parcelRingD96.length >= 3) {
    drawPolygonOutline(
      page,
      input.parcelRingD96,
      toPdf,
      GP_PDF_PALETTE.accent,
      2
    )
  }
  for (const bRing of input.buildingRingsD96 ?? []) {
    if (bRing.length >= 3) {
      drawPolygonOutline(page, bRing, toPdf, GP_PDF_PALETTE.building, 1.2)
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
      GP_PDF_PALETTE.green,
      1.3
    )
  }

  const targetMeters = spanX > 60 ? 20 : spanX > 25 ? 10 : 5
  const barPt = Math.max(18, Math.min(64, targetMeters * scale))
  page.drawLine({
    start: { x: boxX + 10, y: boxY + 9 },
    end: { x: boxX + 10 + barPt, y: boxY + 9 },
    thickness: 1.3,
    color: GP_PDF_PALETTE.ink,
  })
  page.drawText(`${String(targetMeters)} m`, {
    x: boxX + 10,
    y: boxY + 13,
    size: 6.8,
    font: bold,
    color: GP_PDF_PALETTE.slate,
  })
  page.drawText("Terakota: meja · Siva: stavba · Zelena: okvir", {
    x: boxX + 68,
    y: boxY + 11,
    size: 6.3,
    font: regular,
    color: GP_PDF_PALETTE.muted,
  })
}

export interface UnicodeSummaryPdfExtras {
  drsvSummaryText?: string
  opnEupSummaryText?: string
  regimesSummaryText?: string
  parcelsParam?: string | null
  branding?: PdfWhiteLabelBranding | null
}

export function formatFloorsSl(floors: number): string {
  const n = Math.abs(Math.trunc(floors))
  const mod100 = n % 100
  if (mod100 === 1) return `${String(n)} etaža`
  if (mod100 === 2) return `${String(n)} etaži`
  if (mod100 === 3 || mod100 === 4) return `${String(n)} etaže`

  return `${String(n)} etaž`
}

export async function buildUnicodeSummaryPdf(
  input: SummaryPdfInput,
  extras?: UnicodeSummaryPdfExtras
): Promise<Uint8Array> {
  const fonts = await loadFontBytes()
  if (!fonts) {
    return buildSummaryPdf(input)
  }

  const doc = await PDFDocument.create()
  doc.setTitle(`Povzetek parcele ${input.parcelNumber}`)
  doc.setSubject("informativni povzetek")
  doc.setKeywords([
    "informativni povzetek",
    "GURS — Splošni pogoji",
    "GURS KN",
    "ZMVN-1",
  ])
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: false })
  const bold = await doc.embedFont(fonts.bold, { subset: false })

  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 38
  const contentW = pageWidth - margin * 2
  const page1 = doc.addPage([pageWidth, pageHeight])

  // Top terracotta accent bar
  page1.drawRectangle({
    x: 0,
    y: pageHeight - 6,
    width: pageWidth,
    height: 6,
    color: GP_PDF_PALETTE.accent,
  })

  // Warm Alabaster header band
  page1.drawRectangle({
    x: margin,
    y: 734,
    width: contentW,
    height: 86,
    color: GP_PDF_PALETTE.warmBg,
    borderColor: GP_PDF_PALETTE.stoneBorder,
    borderWidth: 0.8,
  })

  const activeBranding =
    extras?.branding &&
    extras.branding.mode !== "standard" &&
    extras.branding.companyName?.trim()
      ? extras.branding
      : null

  if (activeBranding) {
    let brandX = margin + 14
    let logoBytes: Uint8Array | null = activeBranding.logoBytes ?? null
    if (!logoBytes && activeBranding.logoDataUrl) {
      const m = /^data:image\/(?:png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(
        activeBranding.logoDataUrl.trim()
      )
      if (m?.[1]) {
        logoBytes = decodeBase64Bytes(m[1])
      }
    }
    if (logoBytes) {
      try {
        const isPng =
          logoBytes.length >= 4 &&
          logoBytes[0] === 0x89 &&
          logoBytes[1] === 0x50
        const img = isPng
          ? await doc.embedPng(logoBytes)
          : await doc.embedJpg(logoBytes)
        const dims = img.scale(1)
        const maxH = 18
        const scale = Math.min(
          maxH / Math.max(1, dims.height),
          90 / Math.max(1, dims.width)
        )
        const lw = dims.width * scale
        const lh = dims.height * scale
        page1.drawImage(img, {
          x: brandX,
          y: 794 - lh + 13,
          width: lw,
          height: lh,
        })
        brandX += lw + 8
      } catch {
        // Ignore invalid logo bytes
      }
    }
    page1.drawText(sanitizeSummaryText(activeBranding.companyName!), {
      x: brandX,
      y: 794,
      size: 15,
      font: bold,
      color: GP_PDF_PALETTE.ink,
    })
  } else {
    const defaultLogoBytes = await loadDefaultGeopodatkiLogoBytes()
    let logoDrawn = false
    if (defaultLogoBytes) {
      try {
        const img = await doc.embedPng(defaultLogoBytes)
        const dims = img.scale(1)
        const maxH = 19
        const scale = Math.min(
          maxH / Math.max(1, dims.height),
          112 / Math.max(1, dims.width)
        )
        const lw = dims.width * scale
        const lh = dims.height * scale
        page1.drawImage(img, {
          x: margin + 14,
          y: 794 - lh + 13,
          width: lw,
          height: lh,
        })
        logoDrawn = true
      } catch {
        // Fallback to aligned inline vector wordmark
      }
    }
    if (!logoDrawn) {
      drawGeopodatkiVectorLogo(page1, margin + 14, 794, {
        fontSize: 17,
        boldFont: bold,
      })
    }
  }
  page1.drawText("BREZPLAČNI INFORMATIVNI POVZETEK", {
    x: pageWidth - margin - 188,
    y: 798,
    size: 7.5,
    font: bold,
    color: GP_PDF_PALETTE.accent,
  })
  page1.drawText(
    sanitizeSummaryText(
      `Parcela ${input.parcelNumber} · k. o. ${input.koName} (${String(input.koId)})`
    ),
    {
      x: margin + 14,
      y: 771,
      size: 13.5,
      font: bold,
      color: GP_PDF_PALETTE.ink,
    }
  )
  page1.drawText(
    sanitizeSummaryText(
      `${formatMunicipalityDisplay(input.municipality)} · EID: ${input.eid} · Pripravljeno: ${input.generatedDateSl}`
    ),
    {
      x: margin + 14,
      y: 749,
      size: 8.2,
      font: regular,
      color: GP_PDF_PALETTE.slate,
    }
  )

  // 3 KPI Cards
  const statusLabel = formatBoundaryStatusLabelSl(input.boundaryStatus)
  const kpiCards = [
    {
      label: "Uradna površina (GURS)",
      value: `${formatDecimalSI(input.areaOfficialM2, 0)} m²`,
      sub: `Grafična: ${formatDecimalSI(input.areaGeomM2, 0)} m² (${formatDecimalSI(input.areaDeltaPct, 1)} %)`,
    },
    {
      label: "Urejenost meje",
      value: statusLabel,
      sub:
        input.existingFz === null
          ? "Obstoječi FZ: ni podatka"
          : `Obstoječi FZ: ${formatDecimalSI(input.existingFz * 100, 1)} %`,
    },
    {
      label: "Teren in relief",
      value:
        input.elevM === null
          ? "Podatek ni na voljo"
          : `${formatDecimalSI(input.elevM, 0)} m n. v.`,
      sub:
        input.slopeDeg === null
          ? "Naklon: ni podatka"
          : `Naklon ${formatDecimalSI(input.slopeDeg, 1)}°${input.aspect ? ` · ekspozicija ${input.aspect}` : ""}`,
    },
  ]

  const cardGap = 10
  const cardW = (contentW - cardGap * 2) / 3
  const cardY = 660
  const cardH = 60

  for (const [idx, card] of kpiCards.entries()) {
    const cx = margin + idx * (cardW + cardGap)
    page1.drawRectangle({
      x: cx,
      y: cardY,
      width: cardW,
      height: cardH,
      color: GP_PDF_PALETTE.white,
      borderColor: GP_PDF_PALETTE.stoneBorder,
      borderWidth: 0.8,
    })
    page1.drawRectangle({
      x: cx,
      y: cardY + cardH - 3,
      width: cardW,
      height: 3,
      color: GP_PDF_PALETTE.accent,
    })
    page1.drawText(card.label, {
      x: cx + 10,
      y: cardY + cardH - 16,
      size: 7.4,
      font: bold,
      color: GP_PDF_PALETTE.muted,
    })
    const valLines = wrapTextToWidth(card.value, bold, 9.8, cardW - 20)
    page1.drawText(valLines[0] ?? "", {
      x: cx + 10,
      y: cardY + cardH - 33,
      size: 9.8,
      font: bold,
      color: GP_PDF_PALETTE.ink,
    })
    const subLines = wrapTextToWidth(card.sub, regular, 7.2, cardW - 20)
    page1.drawText(subLines[0] ?? "", {
      x: cx + 10,
      y: cardY + 10,
      size: 7.2,
      font: regular,
      color: GP_PDF_PALETTE.slate,
    })
  }

  // Left Summary Column beside Vector Map Box
  const resolvedMuniDisplay = formatMunicipalityDisplay(input.municipality)
  const muniLineValue = /^mestna\s+občina\s+/i.test(resolvedMuniDisplay)
    ? resolvedMuniDisplay
    : resolvedMuniDisplay.replace(/^občina\s+/i, "")
  const leftLines: { text: string; isBold?: boolean }[] = [
    { text: "Osnovni katastrski podatki", isBold: true },
    { text: `Katastrska občina: ${input.koName} (${String(input.koId)})` },
    { text: `Parcelna številka: ${input.parcelNumber}` },
    {
      text: `Občina: ${muniLineValue}`,
    },
    { text: `EID: ${input.eid}` },
    { text: `Urejenost meje: ${statusLabel}` },
  ]
  if (input.inscribedRect) {
    const r = input.inscribedRect
    leftLines.push({
      text: `Včrtani okvir: ${formatDecimalSI(r.widthM, 1)} m × ${formatDecimalSI(r.heightM, 1)} m (${formatDecimalSI(r.areaM2, 1)} m²)`,
    })
  }
  if (input.linkedParcels && input.linkedParcels.length > 1) {
    leftLines.push({
      text: `Združene parcele (${String(input.linkedParcels.length)}): ${input.linkedParcels.map((p) => p.parcelNumber).join(", ")}`,
    })
  }
  leftLines.push({ text: "Namenska raba prostora (NRP)", isBold: true })
  if (input.nrpSplit.length > 0) {
    for (const n of input.nrpSplit.slice(0, 4)) {
      leftLines.push({
        text: `• ${n.code} (${n.label}): ${formatDecimalSI(n.pct, 1)} %`,
      })
    }
  } else {
    leftLines.push({
      text: "• Podatek občinskega akta še ni digitaliziran.",
    })
  }

  let leftY = 634
  const renderedLeftLines = leftLines.flatMap((item) => {
    const font = item.isBold ? bold : regular
    const size = item.isBold ? 9 : 8.2
    const color = GP_PDF_PALETTE[item.isBold ? "accent" : "ink"]

    return wrapTextToWidth(item.text, font, size, 268).map((line, idx) => ({
      line,
      font,
      size,
      color,
      extraGapBefore: idx === 0 && item.isBold ? 4 : 0,
      step: 11.8 + (item.isBold ? 1.2 : 0),
    }))
  })
  for (const row of renderedLeftLines) {
    if (row.extraGapBefore && leftY < 630) leftY -= row.extraGapBefore
    if (leftY < 454) break
    page1.drawText(row.line, {
      x: margin,
      y: leftY,
      size: row.size,
      font: row.font,
      color: row.color,
    })
    leftY -= row.step
  }

  drawVectorMapBox(page1, input, regular, bold)

  // Divider above full-width details
  page1.drawLine({
    start: { x: margin, y: 438 },
    end: { x: pageWidth - margin, y: 438 },
    thickness: 0.7,
    color: GP_PDF_PALETTE.stoneBorder,
  })

  const activeUtilities = input.utilities.filter((u) => !u.opuscenost)
  const primaryParcelForUrl =
    input.linkedParcels && input.linkedParcels.length > 0
      ? input.linkedParcels[0]!.parcelNumber
      : input.parcelNumber.split("+", 1)[0]!.trim()
  const resolvedParcelsParam =
    extras?.parcelsParam?.trim() ||
    (input.linkedParcels && input.linkedParcels.length > 1
      ? input.linkedParcels.map((lp) => lp.parcelNumber).join(",")
      : "")
  const ctaUrl = `https://geopodatki.si/analiza/${String(input.koId)}/${encodeURIComponent(primaryParcelForUrl.replaceAll("/", "-"))}${resolvedParcelsParam ? `?parcels=${encodeURIComponent(resolvedParcelsParam)}` : ""}`
  const drawSectionBlock = (
    block: { heading: string; lines: string[] },
    x: number,
    startY: number,
    maxW: number,
    minY: number
  ): number => {
    let y = startY
    if (y < minY + 14) return y
    page1.drawText(sanitizeSummaryText(block.heading), {
      x,
      y,
      size: 9.2,
      font: bold,
      color: GP_PDF_PALETTE.accent,
    })
    y -= 13
    for (const rawLine of block.lines) {
      const wrapped = wrapTextToWidth(rawLine, regular, 8.3, maxW - 4)
      for (const line of wrapped) {
        if (y < minY) return y
        page1.drawText(line, {
          x: x + 4,
          y,
          size: 8.3,
          font: regular,
          color: GP_PDF_PALETTE.ink,
        })
        y -= 11.8
      }
    }

    return y - 5
  }

  let bodyY = 420
  if (input.dejanskaRaba && input.dejanskaRaba.length > 0) {
    const hasTlorisStavbe = input.dejanskaRaba.some((dr) =>
      dr.label.toLowerCase().includes("tloris stavbe")
    )
    const drLines = input.dejanskaRaba
      .slice(0, 4)
      .map(
        (dr) =>
          `• ${dr.label}: ${formatDecimalSI(dr.pct, 1)} % (${formatDecimalSI(dr.areaM2, 0)} m²)`
      )
    if (hasTlorisStavbe) {
      drLines.push(
        "Opomba: Dejanska raba – tloris stavbe lahko presega evidentirane tlorise stavb zaradi nadstreškov, napuščev ali neevidentiranih objektov."
      )
    }
    bodyY = drawSectionBlock(
      {
        heading: "Dejanska raba zemljišča (GURS KN)",
        lines: drLines,
      },
      margin,
      bodyY,
      contentW,
      138
    )
  }

  const hasBuildings = Boolean(input.buildings && input.buildings.length > 0)
  const hasBonitete = Boolean(input.bonitete && input.bonitete.length > 0)
  if (hasBuildings || hasBonitete) {
    const colGap = 16
    const colW = (contentW - colGap) / 2
    const rowStartY = bodyY
    let leftColY = rowStartY
    let rightColY = rowStartY

    if (hasBuildings) {
      leftColY = drawSectionBlock(
        {
          heading: "Evidentirane stavbe na parceli",
          lines: input.buildings!.slice(0, 4).map((b) => {
            const info = [
              b.typeLabel ?? "Stavba",
              b.yearBuilt ? `zgrajena ${String(b.yearBuilt)}` : null,
              b.floors ? formatFloorsSl(b.floors) : null,
              b.areaM2 ? `tloris ${formatDecimalSI(b.areaM2, 0)} m²` : null,
            ]
              .filter(Boolean)
              .join(" · ")

            return `• Št. ${b.stStavbe}: ${info}`
          }),
        },
        margin,
        rowStartY,
        hasBonitete ? colW : contentW,
        138
      )
    }

    if (hasBonitete) {
      rightColY = drawSectionBlock(
        {
          heading: "Boniteta zemljišča",
          lines: input
            .bonitete!.slice(0, 4)
            .map(
              (b) =>
                `• Boniteta ${String(b.boniteta)} (${formatDecimalSI(b.areaM2, 0)} m²)`
            ),
        },
        hasBuildings ? margin + colW + colGap : margin,
        rowStartY,
        hasBuildings ? colW : contentW,
        138
      )
    }

    bodyY = Math.min(leftColY, rightColY)
  }

  bodyY = drawSectionBlock(
    {
      heading: "Varstveni režimi, OPN / EUP in komunalna infrastruktura",
      lines: [
        ...(extras?.opnEupSummaryText
          ? [
              `• Občinski prostorski akt (OPN / EUP): ${extras.opnEupSummaryText}`,
            ]
          : []),
        ...(extras?.regimesSummaryText
          ? [`• Varstveni režimi: ${extras.regimesSummaryText}`]
          : []),
        ...(extras?.drsvSummaryText
          ? [`• Naravne nevarnosti (DRSV / GeoZS): ${extras.drsvSummaryText}`]
          : []),
        `• Teren: višina ${input.elevM === null ? "ni podatka" : `${formatDecimalSI(input.elevM, 0)} m`} · naklon ${input.slopeDeg === null ? "ni podatka" : `${formatDecimalSI(input.slopeDeg, 1)}°`} · ekspozicija ${input.aspect ?? "ni podatka"}`,
        activeUtilities.length > 0
          ? `• Vodi ZKGJI: ${activeUtilities
              .map((u) => `${u.kind} (zaznano v bližini)`)
              .join(" · ")}`
          : "• Vodi ZKGJI: podatki vodov za to parcelo še niso vključeni.",
      ],
    },
    margin,
    bodyY,
    contentW,
    126
  )

  // Bottom upgrade callout box to /analiza/[ko]/[slug] placed cleanly below details
  const ctaPaddingX = 12
  const ctaInnerW = contentW - ctaPaddingX * 2
  const ctaTitleLines = wrapTextToWidth(
    "Potrebujete polno prostorsko poročilo, pravno preverbo dovoljenj (GZ-1 / GZ-1C), DRSV in CAD izvoz (DXF)?",
    bold,
    8.6,
    ctaInnerW
  )
  const ctaUrlLines = wrapTextToWidth(
    `Odprite celotno analizo za parcelo ${input.parcelNumber}: ${ctaUrl}`,
    bold,
    7.8,
    ctaInnerW
  )
  const ctaSubLines = wrapTextToWidth(
    "Vključuje DOF025 ortofoto, vektorsko skico D96/TM, člene OPN ter seznam mnenjedajalcev. Cena je končna. Nismo zavezanci za DDV.",
    regular,
    7.5,
    ctaInnerW
  )
  const ctaH =
    14 +
    ctaTitleLines.length * 11 +
    4 +
    ctaUrlLines.length * 10.5 +
    4 +
    ctaSubLines.length * 10 +
    6
  const ctaY = Math.max(46, Math.min(260, bodyY - ctaH - 10))
  page1.drawRectangle({
    x: margin,
    y: ctaY,
    width: contentW,
    height: ctaH,
    color: GP_PDF_PALETTE.accentSoft,
    borderColor: GP_PDF_PALETTE.accent,
    borderWidth: 1,
  })
  let ctaLineY = ctaY + ctaH - 15
  for (const line of ctaTitleLines) {
    page1.drawText(line, {
      x: margin + ctaPaddingX,
      y: ctaLineY,
      size: 8.6,
      font: bold,
      color: GP_PDF_PALETTE.accent,
    })
    ctaLineY -= 11
  }
  ctaLineY -= 3
  for (const line of ctaUrlLines) {
    page1.drawText(line, {
      x: margin + ctaPaddingX,
      y: ctaLineY,
      size: 7.8,
      font: bold,
      color: GP_PDF_PALETTE.ink,
    })
    ctaLineY -= 10.5
  }
  ctaLineY -= 3
  for (const line of ctaSubLines) {
    page1.drawText(line, {
      x: margin + ctaPaddingX,
      y: ctaLineY,
      size: 7.5,
      font: regular,
      color: GP_PDF_PALETTE.slate,
    })
    ctaLineY -= 10
  }

  // Footer
  const footerText = activeBranding
    ? `Datum priprave: ${input.generatedDateSl} · Podatkovna podlaga: geopodatki.si (GURS — Splošni pogoji / ZMVN-1)${activeBranding.contactLine ? ` · ${activeBranding.contactLine}` : ""}`
    : `Datum priprave: ${input.generatedDateSl} · Vir: GURS KN, RPE, MNVP PIS (GURS — Splošni pogoji / ZMVN-1) · Ta dokument je informativni povzetek.`
  page1.drawText(
    wrapTextToWidth(footerText, regular, 7.2, contentW)[0] ?? footerText,
    {
      x: margin,
      y: 26,
      size: 7.2,
      font: regular,
      color: GP_PDF_PALETTE.muted,
    }
  )

  doc.catalog.set(
    PDFName.of("Notice"),
    PDFString.of("informativni povzetek · GURS — Splošni pogoji / ZMVN-1")
  )

  return doc.save({ useObjectStreams: false })
}
