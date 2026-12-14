import { createHash } from "node:crypto"

import type { DatasetKey } from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib"

import { buildReportV4CacheKey } from "./report-cache"
import { buildReportV4Sections } from "./templates"
import type {
  MapPlanItem,
  PdfBlock,
  PdfV4BuildResult,
  ReportV4Input,
} from "./types"
import {
  assertDigitsPreEncoded,
  drawWrappedLines,
  sanitizePdfV4Text,
  wrapTextToWidth,
} from "./typography"

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 42
const CONTENT_W = PAGE_W - MARGIN * 2
const TOP_START_Y = PAGE_H - 64
const BOTTOM_LIMIT_Y = 56
const USABLE_PAGE_H = TOP_START_Y - BOTTOM_LIMIT_Y
const MIN_FILL_RATIO = 0.2

interface MeasuredBlock {
  block: PdfBlock
  sectionId: string
  height: number
  wrappedLines: string[]
  col1Lines?: string[]
  col2Lines?: string[]
}

function measureBlock(
  block: PdfBlock,
  sectionId: string,
  regular: PDFFont,
  bold: PDFFont
): MeasuredBlock {
  if (block.kind === "heading") {
    const lines = wrapTextToWidth(
      (block.textLines ?? []).join(" "),
      bold,
      12,
      CONTENT_W
    )

    return {
      block,
      sectionId,
      wrappedLines: lines,
      height: Math.max(22, lines.length * 16 + 10),
    }
  }

  if (block.kind === "paragraph") {
    const font = block.isBold ? bold : regular
    const size = block.fontSize ?? 9.5
    const lines = wrapTextToWidth(
      (block.textLines ?? []).join(" "),
      font,
      size,
      CONTENT_W
    )

    return {
      block,
      sectionId,
      wrappedLines: lines,
      height: Math.max(14, lines.length * 13 + 6),
    }
  }

  if (block.kind === "callout") {
    const titleLines = wrapTextToWidth(
      block.calloutTitle ?? "",
      bold,
      9.5,
      CONTENT_W - 20
    )
    const bodyLines = wrapTextToWidth(
      block.calloutBody ?? "",
      regular,
      8.8,
      CONTENT_W - 20
    )
    const claimLines = block.claim
      ? wrapTextToWidth(block.claim.disclaimer, regular, 7.8, CONTENT_W - 20)
      : []
    const h =
      14 +
      titleLines.length * 13 +
      bodyLines.length * 12 +
      (claimLines.length > 0 ? claimLines.length * 10 + 4 : 0) +
      10

    return {
      block,
      sectionId,
      wrappedLines: [...titleLines, ...bodyLines, ...claimLines],
      height: h,
    }
  }

  if (block.kind === "table_row") {
    const [c1, c2, c3] = block.tableCells ?? ["", ""]
    const col1W = CONTENT_W * 0.34
    const col2W = CONTENT_W * 0.62
    const col1Lines = wrapTextToWidth(c1, bold, 8.6, col1W)
    const rightText = c3 ? `${c2} (${c3})` : c2
    const col2Lines = wrapTextToWidth(rightText, regular, 8.6, col2W)
    const rowLines = Math.max(1, col1Lines.length, col2Lines.length)

    return {
      block,
      sectionId,
      wrappedLines: [...col1Lines, ...col2Lines],
      col1Lines,
      col2Lines,
      height: rowLines * 12 + 8,
    }
  }

  return {
    block,
    sectionId,
    wrappedLines: [],
    height: 24,
  }
}

/**
 * 3-Pass Composable PDF v4 Renderer:
 * - Pass 1: Allocate distinct full-page map blocks
 * - Pass 2: Measure heights, keepWithNext, Appendix A overflow, minFillRatio >= 0.20
 * - Pass 3: Render PDF pages with width-wrapped multi-parcel headers/titles and Stran X od Y footers
 */
export async function renderReportPdfV4(
  input: ReportV4Input,
  fonts: { regular: Uint8Array; bold: Uint8Array }
): Promise<PdfV4BuildResult> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: true })
  const bold = await doc.embedFont(fonts.bold, { subset: true })
  assertDigitsPreEncoded(regular, bold)

  const ink = rgb(0.11, 0.14, 0.19)
  const muted = rgb(0.38, 0.43, 0.5)
  const accent = rgb(0.08, 0.36, 0.32)
  const border = rgb(0.84, 0.86, 0.89)
  const warmBg = rgb(0.97, 0.97, 0.95)
  const alertBg = rgb(0.99, 0.96, 0.91)

  const extractedChunks: string[] = []
  const pushText = (t: string) => {
    const clean = sanitizePdfV4Text(t)
    if (clean) extractedChunks.push(clean)
  }

  // -------------------------------------------------------------------------
  // PASS 1: Plan full-page map blocks & deduplicate map content_hashes (INV-04)
  // -------------------------------------------------------------------------
  const plannedMaps: MapPlanItem[] = []
  const seenMapHashes = new Set<string>()
  for (const m of input.maps) {
    if (!seenMapHashes.has(m.contentHash)) {
      seenMapHashes.add(m.contentHash)
      plannedMaps.push(m)
    }
  }

  // -------------------------------------------------------------------------
  // Build Sections + Appendix A overflow
  // -------------------------------------------------------------------------
  const { sections, appendixRegimes } = buildReportV4Sections(input)

  if (appendixRegimes.length > 0) {
    const appBlocks: PdfBlock[] = [
      {
        id: "appendix-a-heading",
        kind: "heading",
        datasetKey: "ZVKD_EVRD_RNPD",
        keepWithNext: true,
        textLines: ["Priloga A — Celoten seznam varstvenih režimov"],
      },
      ...appendixRegimes.map((r) => ({
        id: `appendix-regime-${r.id}`,
        kind: "table_row" as const,
        datasetKey: "ZVKD_EVRD_RNPD" as DatasetKey,
        tableCells: [
          `${r.source}${r.tier ? ` [${r.tier}]` : ""}`,
          `${r.nameSl}${r.esdId ? ` (EŠD ${r.esdId})` : ""}`,
          r.severity,
        ] as [string, string, string],
      })),
    ]
    sections.push({
      id: "appendix_a_regimes",
      titleSl: "Priloga A",
      datasetKey: "ZVKD_EVRD_RNPD",
      blocks: appBlocks,
    })
  }

  // -------------------------------------------------------------------------
  // PASS 2: Measure blocks & paginate with keepWithNext + minFillRatio >= 0.20
  // -------------------------------------------------------------------------
  const measuredItems: MeasuredBlock[] = []
  for (const sec of sections) {
    for (const blk of sec.blocks) {
      measuredItems.push(measureBlock(blk, sec.id, regular, bold))
    }
  }

  interface ContentPagePlan {
    items: MeasuredBlock[]
    usedHeight: number
    gap: number
  }

  const defaultGap = 6
  const contentPages: ContentPagePlan[] = []
  let currentItems: MeasuredBlock[] = []
  let currentH = 0

  for (let i = 0; i < measuredItems.length; i++) {
    const item = measuredItems[i]!
    const nextItem = measuredItems[i + 1]
    const extraKeepHeight =
      item.block.keepWithNext && nextItem ? nextItem.height + defaultGap : 0
    const needed =
      (currentItems.length > 0 ? defaultGap : 0) + item.height + extraKeepHeight

    if (currentItems.length > 0 && currentH + needed > USABLE_PAGE_H) {
      contentPages.push({
        items: currentItems,
        usedHeight: currentH,
        gap: defaultGap,
      })
      currentItems = [item]
      currentH = item.height
    } else {
      currentItems.push(item)
      currentH += (currentItems.length > 1 ? defaultGap : 0) + item.height
    }
  }
  if (currentItems.length > 0) {
    contentPages.push({
      items: currentItems,
      usedHeight: currentH,
      gap: defaultGap,
    })
  }

  // Enforce minFillRatio >= 0.20 on trailing content page (INV-05)
  if (contentPages.length >= 2) {
    const last = contentPages.at(-1)!
    const prev = contentPages.at(-2)!
    const lastFill = last.usedHeight / USABLE_PAGE_H
    if (lastFill < MIN_FILL_RATIO) {
      const reducedGap = 3
      const prevReducedH =
        prev.items.reduce((s, it) => s + it.height, 0) +
        Math.max(0, prev.items.length - 1) * reducedGap
      const lastBlockH =
        last.items.reduce((s, it) => s + it.height, 0) +
        Math.max(0, last.items.length - 1) * reducedGap
      if (prevReducedH + reducedGap + lastBlockH <= USABLE_PAGE_H) {
        prev.items.push(...last.items)
        prev.gap = reducedGap
        prev.usedHeight = prevReducedH + reducedGap + lastBlockH
        contentPages.pop()
      } else if (prev.items.length >= 2) {
        // Pull last block from prev onto last so trailing page >= 20% fill
        const pulled = prev.items.pop()!
        prev.usedHeight -= pulled.height + prev.gap
        last.items.unshift(pulled)
        last.usedHeight += pulled.height + last.gap
      }
    }
  }

  // -------------------------------------------------------------------------
  // PASS 3: Render Page 1 (Hero + Limitations Box), Content Pages, Map Pages
  // -------------------------------------------------------------------------
  const pageFillRatios: number[] = []

  // Page 1: Cover / Hero
  const cover = doc.addPage([PAGE_W, PAGE_H])
  let cy = PAGE_H - 48
  cover.drawRectangle({
    x: 0,
    y: PAGE_H - 8,
    width: PAGE_W,
    height: 8,
    color: accent,
  })

  const subtitleLabel = `PROSTORSKO IN NEPREMIČNINSKO POROČILO · ${input.archetype}`
  cover.drawText(subtitleLabel, {
    x: MARGIN,
    y: cy,
    size: 8.5,
    font: bold,
    color: accent,
  })
  pushText(subtitleLabel)
  cy -= 22

  const heroTitle = `k.o. ${input.koName} (${input.koId}) — ${input.parcelLabel}`
  const heroTitleLines = wrapTextToWidth(heroTitle, bold, 17, CONTENT_W)
  cy = drawWrappedLines(cover, heroTitleLines, {
    x: MARGIN,
    topY: cy,
    font: bold,
    size: 17,
    lineHeight: 22,
    color: ink,
  })
  for (const l of heroTitleLines) pushText(l)
  cy -= 4

  const muniLine = `Občina: ${input.municipalityName} · Ključ predmeta: ${input.subjectKey}`
  const muniLines = wrapTextToWidth(muniLine, regular, 9.5, CONTENT_W)
  cy = drawWrappedLines(cover, muniLines, {
    x: MARGIN,
    topY: cy,
    font: regular,
    size: 9.5,
    lineHeight: 13,
    color: muted,
  })
  for (const l of muniLines) pushText(l)
  cy -= 14

  // Archetype Hero KPIs (ADR-01: never legalizationReadiness)
  const kpiW = (CONTENT_W - 16) / Math.max(1, input.heroKpis.length)
  const kpiH = 62
  for (let i = 0; i < input.heroKpis.length; i++) {
    const kpi = input.heroKpis[i]!
    const kx = MARGIN + i * (kpiW + 8)
    cover.drawRectangle({
      x: kx,
      y: cy - kpiH,
      width: kpiW,
      height: kpiH,
      color: warmBg,
      borderColor: border,
      borderWidth: 0.8,
    })
    const lblLines = wrapTextToWidth(kpi.labelSl, bold, 8, kpiW - 12)
    drawWrappedLines(cover, lblLines.slice(0, 2), {
      x: kx + 6,
      topY: cy - 14,
      font: bold,
      size: 8,
      lineHeight: 10,
      color: muted,
    })
    const valLines = wrapTextToWidth(kpi.valueFormatted, bold, 11, kpiW - 12)
    drawWrappedLines(cover, valLines.slice(0, 2), {
      x: kx + 6,
      topY: cy - 36,
      font: bold,
      size: 11,
      lineHeight: 13,
      color: ink,
    })
    pushText(`${kpi.labelSl}: ${kpi.valueFormatted}`)
  }
  cy -= kpiH + 20

  // Page 1 Legal Limitations & Data Freshness Box (ADR-08)
  const limTitle = "Omejitve poročila in svežina podatkov"
  const limBody =
    "To poročilo združuje uradne prostorske evidence (GURS KN, MNVP OPN, ZVKD eVRD, DRSV, ARSO, ETN) in je informativne narave. Ne predstavlja pravnega mnenja, uradne cenitve po ZUPPS ali zemljiškoknjižnega izpiska. Zaključki o ZVEtL, domnevi GD/UD po 150. čl. GZ-1 ter cenovni razponi ETN so informativni in označeni kot možni."
  const limLines = wrapTextToWidth(limBody, regular, 8.8, CONTENT_W - 24)
  const limBoxH = 34 + limLines.length * 12
  cover.drawRectangle({
    x: MARGIN,
    y: cy - limBoxH,
    width: CONTENT_W,
    height: limBoxH,
    color: alertBg,
    borderColor: border,
    borderWidth: 0.8,
  })
  cover.drawText(limTitle, {
    x: MARGIN + 12,
    y: cy - 16,
    size: 9.5,
    font: bold,
    color: ink,
  })
  drawWrappedLines(cover, limLines, {
    x: MARGIN + 12,
    topY: cy - 32,
    font: regular,
    size: 8.8,
    lineHeight: 12,
    color: ink,
  })
  pushText(limTitle)
  pushText(limBody)
  cy -= limBoxH + 16

  pageFillRatios.push(Math.min(1, (PAGE_H - 48 - cy) / USABLE_PAGE_H))

  const renderMeasuredBlock = (
    page: PDFPage,
    item: MeasuredBlock,
    yStart: number,
    gap: number
  ): number => {
    const b = item.block
    switch (b.kind) {
      case "heading": {
        const yNext = drawWrappedLines(page, item.wrappedLines, {
          x: MARGIN,
          topY: yStart,
          font: bold,
          size: 12,
          lineHeight: 16,
          color: accent,
        })
        page.drawLine({
          start: { x: MARGIN, y: yNext + 4 },
          end: { x: PAGE_W - MARGIN, y: yNext + 4 },
          thickness: 0.6,
          color: border,
        })
        pushText(item.wrappedLines.join(" "))

        return yNext - (4 + gap)
      }
      case "paragraph": {
        const yNext = drawWrappedLines(page, item.wrappedLines, {
          x: MARGIN,
          topY: yStart,
          font: b.isBold ? bold : regular,
          size: b.fontSize ?? 9.5,
          lineHeight: 13,
          color: ink,
        })
        pushText(item.wrappedLines.join(" "))

        return yNext - gap
      }
      case "callout": {
        page.drawRectangle({
          x: MARGIN,
          y: yStart - item.height + 6,
          width: CONTENT_W,
          height: item.height - 4,
          color: alertBg,
          borderColor: border,
          borderWidth: 0.6,
        })
        const titleLines = wrapTextToWidth(
          b.calloutTitle ?? "",
          bold,
          9.5,
          CONTENT_W - 20
        )
        const bodyLines = wrapTextToWidth(
          b.calloutBody ?? "",
          regular,
          8.8,
          CONTENT_W - 20
        )
        let cyInner = drawWrappedLines(page, titleLines, {
          x: MARGIN + 10,
          topY: yStart - 10,
          font: bold,
          size: 9.5,
          lineHeight: 13,
          color: ink,
        })
        cyInner = drawWrappedLines(page, bodyLines, {
          x: MARGIN + 10,
          topY: cyInner - 2,
          font: regular,
          size: 8.8,
          lineHeight: 12,
          color: ink,
        })
        if (b.claim) {
          const cLines = wrapTextToWidth(
            b.claim.disclaimer,
            regular,
            7.8,
            CONTENT_W - 20
          )
          drawWrappedLines(page, cLines, {
            x: MARGIN + 10,
            topY: cyInner - 2,
            font: regular,
            size: 7.8,
            lineHeight: 10,
            color: muted,
          })
        }
        pushText(`${b.calloutTitle ?? ""} ${b.calloutBody ?? ""}`)

        return yStart - (item.height + gap)
      }
      case "table_row": {
        const c1 = item.col1Lines ?? []
        const c2 = item.col2Lines ?? []
        drawWrappedLines(page, c1, {
          x: MARGIN,
          topY: yStart,
          font: bold,
          size: 8.6,
          lineHeight: 12,
          color: ink,
        })
        drawWrappedLines(page, c2, {
          x: MARGIN + CONTENT_W * 0.36,
          topY: yStart,
          font: regular,
          size: 8.6,
          lineHeight: 12,
          color: ink,
        })
        pushText(`${c1.join(" ")} ${c2.join(" ")}`)

        return yStart - (item.height + gap)
      }

      default:
        return yStart
    }
  }

  // Render Content Pages
  for (const plan of contentPages) {
    const page = doc.addPage([PAGE_W, PAGE_H])
    let y = TOP_START_Y
    for (const item of plan.items) {
      y = renderMeasuredBlock(page, item, y, plan.gap)
    }
    pageFillRatios.push(Math.min(1, plan.usedHeight / USABLE_PAGE_H))
  }

  // Render Dedicated Map Pages (Pass 1 plan -> fixed aspect ratio card)
  for (const mapItem of plannedMaps) {
    const mapPage = doc.addPage([PAGE_W, PAGE_H])
    mapPage.drawText(sanitizePdfV4Text(mapItem.titleSl), {
      x: MARGIN,
      y: TOP_START_Y,
      size: 13,
      font: bold,
      color: accent,
    })
    mapPage.drawText(sanitizePdfV4Text(mapItem.subtitleSl), {
      x: MARGIN,
      y: TOP_START_Y - 16,
      size: 9,
      font: regular,
      color: muted,
    })

    const cardH = 440
    const cardY = TOP_START_Y - 32 - cardH
    mapPage.drawRectangle({
      x: MARGIN,
      y: cardY,
      width: CONTENT_W,
      height: cardH,
      color: warmBg,
      borderColor: border,
      borderWidth: 1,
    })

    // Wrapped corner pill (never overflows right margin)
    const pillMaxW = CONTENT_W - 24
    const pillLines = wrapTextToWidth(
      mapItem.cornerPillText,
      bold,
      8.2,
      pillMaxW - 16
    )
    const pillH = 12 + pillLines.length * 11
    mapPage.drawRectangle({
      x: MARGIN + 12,
      y: cardY + cardH - 12 - pillH,
      width: pillMaxW,
      height: pillH,
      color: rgb(1, 1, 1),
      borderColor: border,
      borderWidth: 0.6,
    })
    drawWrappedLines(mapPage, pillLines, {
      x: MARGIN + 20,
      topY: cardY + cardH - 22,
      font: bold,
      size: 8.2,
      lineHeight: 11,
      color: ink,
    })

    pushText(
      `${mapItem.titleSl} ${mapItem.subtitleSl} ${mapItem.cornerPillText}`
    )
    pageFillRatios.push(0.75)
  }

  // Running Header & Footer across ALL pages (Pages 1..N) with width-wrapped parcel label
  const allPages: PDFPage[] = doc.getPages()
  const totalPages = allPages.length
  const dateSl = input.generatedAtIso.slice(0, 10)

  for (let idx = 0; idx < totalPages; idx++) {
    const p = allPages[idx]!
    if (idx > 0) {
      const eidText = `EID: ${input.eid}`
      const eidW = regular.widthOfTextAtSize(eidText, 7.5)
      const headerLeftMaxW = CONTENT_W - eidW - 14
      const headerLeft = `geopodatki.si · k. o. ${input.koName} / parcela ${input.parcelLabel}`
      const headerLines = wrapTextToWidth(
        headerLeft,
        bold,
        7.5,
        headerLeftMaxW
      ).slice(0, 2)
      drawWrappedLines(p, headerLines, {
        x: MARGIN,
        topY: PAGE_H - 22,
        font: bold,
        size: 7.5,
        lineHeight: 9.5,
        color: muted,
      })
      p.drawText(eidText, {
        x: PAGE_W - MARGIN - eidW,
        y: PAGE_H - 22,
        size: 7.5,
        font: regular,
        color: muted,
      })
      p.drawLine({
        start: { x: MARGIN, y: PAGE_H - 38 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - 38 },
        thickness: 0.5,
        color: border,
      })
    }

    p.drawLine({
      start: { x: MARGIN, y: 36 },
      end: { x: PAGE_W - MARGIN, y: 36 },
      thickness: 0.5,
      color: border,
    })
    p.drawText(`Datum: ${dateSl}`, {
      x: MARGIN,
      y: 23,
      size: 7.5,
      font: regular,
      color: muted,
    })
    const pageNumText = `Stran ${String(idx + 1)} od ${String(totalPages)}`
    const pageNumW = bold.widthOfTextAtSize(pageNumText, 7.5)
    p.drawText(pageNumText, {
      x: PAGE_W - MARGIN - pageNumW,
      y: 23,
      size: 7.5,
      font: bold,
      color: muted,
    })
    pushText(pageNumText)
  }

  const pdfBytes = await doc.save()
  const sectionIds = sections.map((s) => s.id)
  const cacheKey = buildReportV4CacheKey(input, sectionIds)
  const contentHash = createHash("sha256").update(pdfBytes).digest("hex")
  const renderedDatasetKeys = Array.from(
    new Set(sections.map((s) => s.datasetKey))
  )

  return {
    pdfBytes,
    contentHash,
    cacheKey,
    pageCount: totalPages,
    pageFillRatios,
    mapContentHashes: plannedMaps.map((m) => m.contentHash),
    appendixRegimeCount: appendixRegimes.length,
    renderedSectionIds: sectionIds,
    renderedDatasetKeys,
    extractedText: extractedChunks.join("\n"),
  }
}
