import { LineCapStyle, type PDFFont, type PDFPage, rgb } from "pdf-lib"

export const GP_PDF_PALETTE = {
  ink: rgb(20 / 255, 23 / 255, 26 / 255), // #14171A
  slate: rgb(75 / 255, 85 / 255, 99 / 255), // #4B5563
  muted: rgb(107 / 255, 114 / 255, 128 / 255), // #6B7280
  accent: rgb(180 / 255, 83 / 255, 42 / 255), // #B4532A terracotta
  accentSoft: rgb(252 / 255, 244 / 255, 239 / 255),
  warmBg: rgb(247 / 255, 245 / 255, 240 / 255), // #F7F5F0 warm alabaster
  stoneBorder: rgb(226 / 255, 221 / 255, 213 / 255), // #E2DDD5 warm stone
  white: rgb(1, 1, 1),
  green: rgb(22 / 255, 163 / 255, 74 / 255), // #16A34A inscribed buildable rect
  building: rgb(55 / 255, 65 / 255, 81 / 255), // #374151
} as const

/**
 * Draws the exact ge◎podatki datum-ring vector mark matching Logo.tsx
 * (24x24 viewBox scaled to `size` pt, positioned with bottom-left at `(x, y)`).
 */
export function drawGeopodatkiMark(
  page: PDFPage,
  x: number,
  y: number,
  size: number,
  accentColor: ReturnType<typeof rgb> = GP_PDF_PALETTE.accent
): void {
  const s = size / 24
  const topY = y + size

  page.drawSvgPath("M 20.42 13.18 A 8.5 8.5 0 1 1 10.82 3.58", {
    x,
    y: topY,
    scale: s,
    borderColor: GP_PDF_PALETTE.ink,
    borderWidth: 2.4 * s,
    borderLineCap: LineCapStyle.Round,
  })
  page.drawSvgPath("M 13.18 3.58 A 8.5 8.5 0 0 1 20.42 10.82", {
    x,
    y: topY,
    scale: s,
    borderColor: accentColor,
    borderWidth: 2.4 * s,
    borderLineCap: LineCapStyle.Round,
  })
  page.drawCircle({
    x: x + 12 * s,
    y: y + 12 * s,
    size: 2.5 * s,
    color: accentColor,
  })
}

/**
 * Draws the `ge◎podatki` wordmark with inline vector datum-ring replacing the first "o".
 * Returns total rendered width in points.
 */
export function drawGeopodatkiWordmark(
  page: PDFPage,
  x: number,
  baselineY: number,
  fontSize: number,
  boldFont: PDFFont,
  accentColor: ReturnType<typeof rgb> = GP_PDF_PALETTE.accent
): number {
  const geWidth = boldFont.widthOfTextAtSize("ge", fontSize)
  const markSize = fontSize * 0.86
  const gap = fontSize * 0.06

  page.drawText("ge", {
    x,
    y: baselineY,
    size: fontSize,
    font: boldFont,
    color: GP_PDF_PALETTE.ink,
  })

  const markX = x + geWidth + gap
  const markY = baselineY - fontSize * 0.04
  drawGeopodatkiMark(page, markX, markY, markSize, accentColor)

  const podatkiX = markX + markSize + gap
  page.drawText("podatki", {
    x: podatkiX,
    y: baselineY,
    size: fontSize,
    font: boldFont,
    color: GP_PDF_PALETTE.ink,
  })

  return (
    geWidth +
    gap * 2 +
    markSize +
    boldFont.widthOfTextAtSize("podatki", fontSize)
  )
}
