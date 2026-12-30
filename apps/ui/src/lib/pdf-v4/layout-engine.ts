import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

import type { DatasetKey } from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import {
  PDFDocument,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib"

import { drawGeopodatkiVectorLogo, GP_PDF_PALETTE } from "../pdf-brand-logo"
import {
  assertMapContainerDimensions,
  assertRasterNonBlank,
  capMapRasterAt200Dpi,
  computeScaleBarForExtent,
  fetchMapTilesWithRetry,
  type MapExtentBbox,
} from "./map-renderer"
import {
  getParcelAccentStyle,
  MAP_OVERLAY_STYLES,
  type MapOverlayStyle,
} from "./map-styles"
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
  decodeBase64Bytes,
  drawWrappedLines,
  sanitizePdfV4Text,
  wrapTextToWidth,
} from "./typography"

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 42
const BOTTOM_SAFE_Y = 48
const H2_SPACE_BEFORE = 22
const H2_SPACE_AFTER = 7
const H2_KEEP_WITH_NEXT_MIN_PT = 110
const H1_FONT_SIZE = 14.5
const H1_SPACE_BELOW = 12

let cachedDefaultLogoBytes: Uint8Array | null | undefined

function loadDefaultGeopodatkiLogoBytes(): Uint8Array | null {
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
    if (existsSync(p)) {
      cachedDefaultLogoBytes = new Uint8Array(readFileSync(p))

      return cachedDefaultLogoBytes
    }
  }
  cachedDefaultLogoBytes = null

  return null
}

function formatDateSlPravopis(isoOrDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoOrDate.trim())
  if (!m) return isoOrDate

  return `${Number(m[3])}. ${Number(m[2])}. ${m[1]}`
}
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
      11.2,
      CONTENT_W
    )

    return {
      block,
      sectionId,
      wrappedLines: lines,
      height: Math.max(20, lines.length * 14.5 + H2_SPACE_AFTER),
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
    const col2Lines = wrapTextToWidth(
      rightText,
      block.isBold ? bold : regular,
      8.6,
      col2W
    )
    const rowLines = Math.max(1, col1Lines.length, col2Lines.length)

    return {
      block,
      sectionId,
      wrappedLines: [...col1Lines, ...col2Lines],
      col1Lines,
      col2Lines,
      height: rowLines * 11.5 + 5,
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
  const regular = await doc.embedFont(fonts.regular, { subset: false })
  const bold = await doc.embedFont(fonts.bold, { subset: false })
  assertDigitsPreEncoded(regular, bold)

  const ink = GP_PDF_PALETTE.ink
  const muted = GP_PDF_PALETTE.muted
  const activeBrandHex =
    input.branding &&
    input.branding.mode !== "standard" &&
    input.branding.companyName?.trim() &&
    typeof input.branding.accentHex === "string"
      ? input.branding.accentHex.trim()
      : null
  const hexMatch = activeBrandHex
    ? /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(activeBrandHex)
    : null
  const accent = hexMatch
    ? rgb(
        Number.parseInt(hexMatch[1]!, 16) / 255,
        Number.parseInt(hexMatch[2]!, 16) / 255,
        Number.parseInt(hexMatch[3]!, 16) / 255
      )
    : GP_PDF_PALETTE.accent
  const border = GP_PDF_PALETTE.stoneBorder
  const warmBg = GP_PDF_PALETTE.warmBg
  const alertBg = GP_PDF_PALETTE.accentSoft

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
      ...appendixRegimes.map((r) => {
        const tierSl =
          r.tier === "spomenik"
            ? "kulturni spomenik"
            : r.tier === "vplivno_obmocje"
              ? "vplivno območje"
              : r.tier
                ? r.tier.replaceAll("_", " ")
                : null
        const sevRaw = String(r.severity)
        const sevSl =
          sevRaw === "high" || sevRaw === "blocking"
            ? "visoka omejitev"
            : sevRaw === "caution"
              ? "pozornost"
              : sevRaw === "info"
                ? "informativno"
                : sevRaw

        return {
          id: `appendix-regime-${r.id}`,
          kind: "table_row" as const,
          datasetKey: "ZVKD_EVRD_RNPD" as DatasetKey,
          tableCells: [
            `${r.source}${tierSl ? ` · ${tierSl}` : ""}`,
            `${r.nameSl}${r.esdId ? ` (EŠD ${r.esdId})` : ""}`,
            sevSl,
          ] as [string, string, string],
        }
      }),
    ]
    sections.push({
      id: "appendix_a_regimes",
      titleSl: "Priloga A",
      datasetKey: "ZVKD_EVRD_RNPD",
      blocks: appBlocks,
    })
  }

  // -------------------------------------------------------------------------
  // PASS 2: Organize sections into dynamic numbered Chapters (H1)
  // -------------------------------------------------------------------------
  type ChapterDef = {
    key: string
    titleSl: string
    sectionIds: string[]
  }
  const chapterDefs: ChapterDef[] = [
    {
      key: "buildability",
      titleSl:
        input.archetype === "STANOVANJE"
          ? "Profil stanovanja, stavba in tržna primerjava"
          : "Zazidljivost, stavbe in dovoljenja",
      sectionIds: [
        "user_bundle_notice",
        "apartment_unit_profile",
        "apartment_building_risks",
        "apartment_etn_comparables",
        "apartment_investor_analysis",
        "land_buildability_and_utilities",
        "registered_buildings",
        "market_etn_ren",
        "building_permit_comparison",
      ],
    },
    {
      key: "regimes",
      titleSl: "Varstveni režimi, tveganja in okolje",
      sectionIds: [
        "protection_regimes_unified",
        "j3a_register_facts",
        "j2_ev_emv_register",
        "statutory_preemption_rights",
        "s55_environmental_and_energy_perks",
        "appendix_a_regimes",
      ],
    },
    {
      key: "indices",
      titleSl: "Kompozitni indeksi in priporočeni koraki",
      sectionIds: ["composite_indices", "recommended_next_steps"],
    },
    {
      key: "deep_opn",
      titleSl: "Podrobni prostorski izvedbeni pogoji (OPN / EUP)",
      sectionIds: ["deep_opn_eup_articles"],
    },
    {
      key: "maps",
      titleSl: "Kartografske priloge",
      sectionIds: [],
    },
    {
      key: "provenance",
      titleSl: "Viri in osveževanje podatkov",
      sectionIds: ["dataset_provenance"],
    },
  ]

  const sectionById = new Map(sections.map((s) => [s.id, s]))
  const assignedSectionIds = new Set<string>()
  const chapters: {
    key: string
    number: number
    titleSl: string
    items: MeasuredBlock[]
    isMaps?: boolean
  }[] = []

  let nextChapterNum = 1
  for (const def of chapterDefs) {
    if (def.key === "maps") {
      if (plannedMaps.length > 0) {
        chapters.push({
          key: def.key,
          number: nextChapterNum++,
          titleSl: def.titleSl,
          items: [],
          isMaps: true,
        })
      }
    } else {
      const items: MeasuredBlock[] = []
      const normalizedChapterTitle = def.titleSl.trim().toLowerCase()
      for (const sid of def.sectionIds) {
        const sec = sectionById.get(sid)
        if (sec) {
          assignedSectionIds.add(sid)
          for (const blk of sec.blocks) {
            const isDuplicateChapterHeading =
              blk.kind === "heading" &&
              (blk.textLines ?? []).join(" ").trim().toLowerCase() ===
                normalizedChapterTitle
            if (!isDuplicateChapterHeading) {
              items.push(measureBlock(blk, sec.id, regular, bold))
            }
          }
        }
      }
      if (items.length > 0) {
        chapters.push({
          key: def.key,
          number: nextChapterNum++,
          titleSl: def.titleSl,
          items,
        })
      }
    }
  }

  // Fallback for any unexpected section ID so nothing is ever silently dropped
  const orphanItems: MeasuredBlock[] = []
  for (const sec of sections) {
    if (assignedSectionIds.has(sec.id)) continue
    for (const blk of sec.blocks) {
      orphanItems.push(measureBlock(blk, sec.id, regular, bold))
    }
  }
  if (orphanItems.length > 0) {
    chapters.push({
      key: "other",
      number: nextChapterNum,
      titleSl: "Dodatni podatki",
      items: orphanItems,
    })
  }

  interface TocEntry {
    labelSl: string
    bodyPageNumber: number
    isSub?: boolean
  }
  const tocEntries: TocEntry[] = []

  // Helper to draw a classic H1 Chapter Header (14.5 pt bold + terracotta underline + 12 pt below)
  const drawChapterH1 = (
    page: PDFPage,
    num: number,
    titleSl: string,
    yStart: number
  ): number => {
    const label = sanitizePdfV4Text(`${String(num)}. ${titleSl}`)
    const lines = wrapTextToWidth(label, bold, H1_FONT_SIZE, CONTENT_W)
    const yAfterText = drawWrappedLines(page, lines, {
      x: MARGIN,
      topY: yStart,
      font: bold,
      size: H1_FONT_SIZE,
      lineHeight: H1_FONT_SIZE + 4,
      color: ink,
    })
    page.drawLine({
      start: { x: MARGIN, y: yAfterText + 2 },
      end: { x: MARGIN + Math.min(CONTENT_W, 180), y: yAfterText + 2 },
      thickness: 1.8,
      color: accent,
    })
    page.drawLine({
      start: { x: MARGIN, y: yAfterText + 1.2 },
      end: { x: PAGE_W - MARGIN, y: yAfterText + 1.2 },
      thickness: 0.4,
      color: border,
    })
    pushText(label)

    return yAfterText - H1_SPACE_BELOW
  }

  // -------------------------------------------------------------------------
  // PASS 3: Render Page 1 (Hero + Limitations Box), Content Pages, Map Pages
  // -------------------------------------------------------------------------
  const pageFillRatios: number[] = []

  const embedRasterSafe = async (
    bytes: Uint8Array
  ): Promise<PDFImage | null> => {
    if (bytes.byteLength === 0) return null
    const isJpg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    const isWebp =
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P

    if (isWebp) {
      try {
        const sharpMod = await import("sharp")
        const sharpFn = sharpMod.default
        const pngBuf = await sharpFn(Buffer.from(bytes)).png().toBuffer()

        return await doc.embedPng(new Uint8Array(pngBuf))
      } catch {
        // Fall through to standard attempts if sharp unavailable
      }
    }

    const attempts: (() => Promise<PDFImage>)[] = isJpg
      ? [() => doc.embedJpg(bytes), () => doc.embedPng(bytes)]
      : [() => doc.embedPng(bytes), () => doc.embedJpg(bytes)]

    for (const attempt of attempts) {
      try {
        return await attempt()
      } catch {
        // Try alternate raster format before giving up
      }
    }

    try {
      const sharpMod = await import("sharp")
      const sharpFn = sharpMod.default
      const pngBuf = await sharpFn(Buffer.from(bytes)).png().toBuffer()

      return await doc.embedPng(new Uint8Array(pngBuf))
    } catch {
      return null
    }
  }

  // Resolve optional B2B white-label branding (Pro+ & Studio)
  const activeBranding =
    input.branding &&
    input.branding.mode !== "standard" &&
    input.branding.companyName?.trim()
      ? input.branding
      : null
  const brandHeaderName = activeBranding?.companyName?.trim() || "geopodatki.si"
  let brandLogoImg: PDFImage | null = null
  if (activeBranding) {
    let rawLogoBytes: Uint8Array | null = activeBranding.logoBytes ?? null
    if (!rawLogoBytes && activeBranding.logoDataUrl) {
      const m =
        /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
          activeBranding.logoDataUrl.trim()
        )
      if (m?.[1]) {
        rawLogoBytes = decodeBase64Bytes(m[1])
      }
    }
    if (!rawLogoBytes && activeBranding.logoUrl?.startsWith("https://")) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2500)
        const res = await fetch(activeBranding.logoUrl, {
          signal: controller.signal,
        })
        clearTimeout(timer)
        if (res.ok) {
          rawLogoBytes = new Uint8Array(await res.arrayBuffer())
        }
      } catch {
        rawLogoBytes = null
      }
    }
    if (rawLogoBytes) {
      brandLogoImg = await embedRasterSafe(rawLogoBytes)
    }
  }

  let defaultLogoImg: PDFImage | null = null
  if (!activeBranding) {
    const defLogoBytes = loadDefaultGeopodatkiLogoBytes()
    if (defLogoBytes) {
      defaultLogoImg = await embedRasterSafe(defLogoBytes)
    }
  }

  // Page 1: Cover / Hero
  const cover = doc.addPage([PAGE_W, PAGE_H])
  let cy = PAGE_H - 32
  cover.drawRectangle({
    x: 0,
    y: PAGE_H - 8,
    width: PAGE_W,
    height: 8,
    color: accent,
  })

  // Page 1 Top Brand Header
  let coverHeaderX = MARGIN
  if (activeBranding) {
    if (brandLogoImg) {
      const dims = brandLogoImg.scale(1)
      const maxH = 18
      const scale = Math.min(
        maxH / Math.max(1, dims.height),
        90 / Math.max(1, dims.width)
      )
      const lw = dims.width * scale
      const lh = dims.height * scale
      cover.drawImage(brandLogoImg, {
        x: coverHeaderX,
        y: cy - lh + 9,
        width: lw,
        height: lh,
      })
      coverHeaderX += lw + 8
    }
    const brandNameClean = sanitizePdfV4Text(brandHeaderName)
    const brandSubtitleClean = activeBranding.subtitle
      ? sanitizePdfV4Text(activeBranding.subtitle)
      : ""
    cover.drawText(brandNameClean, {
      x: coverHeaderX,
      y: brandSubtitleClean ? cy + 3 : cy,
      size: 10,
      font: bold,
      color: ink,
    })
    pushText(brandNameClean)
    if (brandSubtitleClean) {
      cover.drawText(brandSubtitleClean, {
        x: coverHeaderX,
        y: cy - 6,
        size: 7.5,
        font: regular,
        color: muted,
      })
      pushText(brandSubtitleClean)
    }
  } else {
    if (defaultLogoImg) {
      const dims = defaultLogoImg.scale(1)
      const maxH = 18
      const scale = Math.min(
        maxH / Math.max(1, dims.height),
        104 / Math.max(1, dims.width)
      )
      const lw = dims.width * scale
      const lh = dims.height * scale
      cover.drawImage(defaultLogoImg, {
        x: coverHeaderX,
        y: cy - lh + 11,
        width: lw,
        height: lh,
      })
    } else {
      drawGeopodatkiVectorLogo(cover, coverHeaderX, cy - 1, {
        fontSize: 13,
        boldFont: bold,
      })
    }
    pushText("geopodatki")
  }
  cover.drawLine({
    start: { x: MARGIN, y: cy - 8 },
    end: { x: PAGE_W - MARGIN, y: cy - 8 },
    thickness: 0.6,
    color: border,
  })
  cy -= 26

  const ARCHETYPE_TITLE_SL: Record<string, string> = {
    HISA: "HIŠA",
    STANOVANJE: "STANOVANJE",
    PARCELA: "PARCELA",
    KMETIJSKO: "KMETIJSKO ZEMLJIŠČE",
    POSLOVNO: "POSLOVNI OBJEKT",
  }
  const archetypeLabelSl =
    input.archetypeLabelOverrideSl?.trim() ||
    ARCHETYPE_TITLE_SL[input.archetype] ||
    input.archetype
  const subtitleLabel = `PROSTORSKO IN NEPREMIČNINSKO POROČILO · ${archetypeLabelSl}`
  cover.drawText(subtitleLabel, {
    x: MARGIN,
    y: cy,
    size: 8.5,
    font: bold,
    color: accent,
  })
  const coverEidText = `EID: ${input.eid}`
  const coverEidW = regular.widthOfTextAtSize(coverEidText, 8)
  cover.drawText(coverEidText, {
    x: PAGE_W - MARGIN - coverEidW,
    y: cy,
    size: 8,
    font: regular,
    color: muted,
  })
  pushText(subtitleLabel)
  cy -= 22

  const heroTitle = `k.o. ${input.koName} (${input.koId}) — ${input.parcelLabel}`
  let heroFontSize = 17
  while (
    heroFontSize > 11.5 &&
    bold.widthOfTextAtSize(heroTitle, heroFontSize) > CONTENT_W
  ) {
    heroFontSize -= 0.5
  }
  const heroTitleLines = wrapTextToWidth(
    heroTitle,
    bold,
    heroFontSize,
    CONTENT_W
  )
  cy = drawWrappedLines(cover, heroTitleLines, {
    x: MARGIN,
    topY: cy,
    font: bold,
    size: heroFontSize,
    lineHeight: heroFontSize + 5,
    color: ink,
  })
  for (const l of heroTitleLines) pushText(l)
  cy -= 4

  const muniLine = `Občina: ${input.municipalityName} · Predmet: ${input.parcelLabel} (k. o. ${input.koName})`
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
  const kpiGap = 8
  const kpiCount = Math.max(1, input.heroKpis.length)
  const kpiW = (CONTENT_W - kpiGap * (kpiCount - 1)) / kpiCount
  const kpiH = 68
  for (let i = 0; i < input.heroKpis.length; i++) {
    const kpi = input.heroKpis[i]!
    const kx = MARGIN + i * (kpiW + kpiGap)
    cover.drawRectangle({
      x: kx,
      y: cy - kpiH,
      width: kpiW,
      height: kpiH,
      color: warmBg,
      borderColor: border,
      borderWidth: 0.8,
    })
    cover.drawRectangle({
      x: kx,
      y: cy - 2.5,
      width: kpiW,
      height: 2.5,
      color: accent,
    })
    const lblLines = wrapTextToWidth(kpi.labelSl, bold, 7.8, kpiW - 12)
    drawWrappedLines(cover, lblLines.slice(0, 2), {
      x: kx + 6,
      topY: cy - 13,
      font: bold,
      size: 7.8,
      lineHeight: 10,
      color: muted,
    })
    const valLines = wrapTextToWidth(kpi.valueFormatted, bold, 10, kpiW - 12)
    drawWrappedLines(cover, valLines.slice(0, 2), {
      x: kx + 6,
      topY: cy - 34,
      font: bold,
      size: 10,
      lineHeight: 12.5,
      color: ink,
    })
    pushText(`${kpi.labelSl}: ${kpi.valueFormatted}`)
  }
  cy -= kpiH + 20

  const dateSl = formatDateSlPravopis(input.generatedAtIso.slice(0, 10))
  const issueLine = `Datum izdaje: ${dateSl}`
  cover.drawText(issueLine, {
    x: MARGIN,
    y: cy,
    size: 9,
    font: regular,
    color: muted,
  })
  pushText(issueLine)
  cy -= 20

  pageFillRatios.push(Math.min(1, (PAGE_H - 48 - cy) / USABLE_PAGE_H))

  // Reserve Zone A Page 2 (Front-Matter Kazalo vsebine + Omejitve poročila in opombe)
  const tocPage = doc.addPage([PAGE_W, PAGE_H])
  let frontMatterCount = 2 // Cover (1) + TOC/Notices (2)
  pageFillRatios.push(0.75)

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
          size: 11.2,
          lineHeight: 15,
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
        page.drawRectangle({
          x: MARGIN,
          y: yStart - item.height + 6,
          width: 3,
          height: item.height - 4,
          color: accent,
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
        if (b.isBold) {
          page.drawRectangle({
            x: MARGIN,
            y: yStart - item.height + 6,
            width: CONTENT_W,
            height: item.height - 2,
            color: warmBg,
          })
          page.drawLine({
            start: { x: MARGIN, y: yStart - item.height + 6 },
            end: { x: PAGE_W - MARGIN, y: yStart - item.height + 6 },
            thickness: 0.6,
            color: border,
          })
        }
        drawWrappedLines(page, c1, {
          x: MARGIN + (b.isBold ? 4 : 0),
          topY: yStart,
          font: bold,
          size: 8.6,
          lineHeight: 11.5,
          color: b.isBold ? muted : ink,
        })
        drawWrappedLines(page, c2, {
          x: MARGIN + CONTENT_W * 0.36,
          topY: yStart,
          font: b.isBold ? bold : regular,
          size: 8.6,
          lineHeight: 11.5,
          color: b.isBold ? muted : ink,
        })
        pushText(`${c1.join(" ")} ${c2.join(" ")}`)

        return yStart - (item.height + gap)
      }

      default:
        return yStart
    }
  }

  // -------------------------------------------------------------------------
  // ZONE B: Render Numbered Report Body (Stran 1 od N starts at Chapter 1)
  // -------------------------------------------------------------------------

  const computeBboxFromRings = (
    rings: [number, number][][],
    boxW: number,
    boxH: number
  ): MapExtentBbox | null => {
    const pts = rings.flat()
    if (pts.length < 3) return null
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [px, py] of pts) {
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue
      if (px < minX) minX = px
      if (py < minY) minY = py
      if (px > maxX) maxX = px
      if (py > maxY) maxY = py
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
    const rawSpanX = Math.max(10, maxX - minX)
    const rawSpanY = Math.max(10, maxY - minY)
    let spanX = rawSpanX * 1.5
    let spanY = rawSpanY * 1.5
    const targetAspect = boxW / Math.max(1, boxH)
    if (spanX / spanY < targetAspect) spanX = spanY * targetAspect
    else if (spanX / spanY > targetAspect) spanY = spanX / targetAspect
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2

    return {
      minX: cx - spanX / 2,
      minY: cy - spanY / 2,
      maxX: cx + spanX / 2,
      maxY: cy + spanY / 2,
    }
  }

  for (const ch of chapters) {
    if (ch.isMaps) {
      const firstMapBodyPage = doc.getPageCount() - frontMatterCount + 1
      tocEntries.push({
        labelSl: `${String(ch.number)}. ${ch.titleSl}`,
        bodyPageNumber: firstMapBodyPage,
      })

      for (const [mIdx, mapItem] of plannedMaps.entries()) {
        const mapBodyPage = doc.getPageCount() - frontMatterCount + 1
        tocEntries.push({
          labelSl: mapItem.titleSl,
          bodyPageNumber: mapBodyPage,
          isSub: true,
        })

        const mapPage = doc.addPage([PAGE_W, PAGE_H])
        let mapTopY = TOP_START_Y
        if (mIdx === 0) {
          mapTopY = drawChapterH1(mapPage, ch.number, ch.titleSl, mapTopY)
        }
        mapPage.drawText(sanitizePdfV4Text(mapItem.titleSl), {
          x: MARGIN,
          y: mapTopY,
          size: 12.2,
          font: bold,
          color: accent,
        })
        mapPage.drawText(sanitizePdfV4Text(mapItem.subtitleSl), {
          x: MARGIN,
          y: mapTopY - 15,
          size: 9,
          font: regular,
          color: muted,
        })

        const cardH = mIdx === 0 ? 410 : 440
        const cardY = mapTopY - 30 - cardH
        assertMapContainerDimensions(CONTENT_W, cardH, mapItem.titleSl)

        mapPage.drawRectangle({
          x: MARGIN,
          y: cardY,
          width: CONTENT_W,
          height: cardH,
          color: warmBg,
          borderColor: border,
          borderWidth: 1,
        })

        // Resolve raster tiles (await Promise.all + timeout + retry + pixel variance guard + 200 DPI cap)
        let primaryRasterBytes = mapItem.rasterBytes ?? null
        let extraRasters = mapItem.extraRasterBytes ?? []
        if (
          !primaryRasterBytes &&
          mapItem.tileUrls &&
          mapItem.tileUrls.length > 0
        ) {
          const fetched = await fetchMapTilesWithRetry(mapItem.tileUrls, {
            timeoutMs: 4500,
            maxRetries: 1,
          })
          const valid = fetched.filter((b): b is Uint8Array => b !== null)
          primaryRasterBytes = valid[0] ?? null
          extraRasters = valid.slice(1)
        }

        let validatedPrimaryImg: PDFImage | null = null
        if (primaryRasterBytes) {
          try {
            await assertRasterNonBlank(primaryRasterBytes, mapItem.titleSl)
            const capped = await capMapRasterAt200Dpi(
              primaryRasterBytes,
              CONTENT_W,
              cardH
            )
            validatedPrimaryImg = await embedRasterSafe(capped)
          } catch {
            if (mapItem.tileUrls && mapItem.tileUrls.length > 0) {
              const retried = await fetchMapTilesWithRetry(mapItem.tileUrls, {
                timeoutMs: 4500,
                maxRetries: 1,
              })
              const retryBytes = retried.find(
                (b): b is Uint8Array => b !== null
              )
              if (retryBytes) {
                try {
                  await assertRasterNonBlank(
                    retryBytes,
                    `${mapItem.titleSl} (retry)`
                  )
                  const cappedRetry = await capMapRasterAt200Dpi(
                    retryBytes,
                    CONTENT_W,
                    cardH
                  )
                  validatedPrimaryImg = await embedRasterSafe(cappedRetry)
                } catch {
                  validatedPrimaryImg = null
                }
              }
            }
          }
        }

        const activeBbox =
          mapItem.bbox ??
          computeBboxFromRings(
            [
              ...(mapItem.parcelRingsD96 ?? []),
              ...(mapItem.buildingRingsD96 ?? []),
            ],
            CONTENT_W,
            cardH
          )

        const spanX = activeBbox
          ? Math.max(1, activeBbox.maxX - activeBbox.minX)
          : 100
        const spanY = activeBbox
          ? Math.max(1, activeBbox.maxY - activeBbox.minY)
          : 80
        const mapScale = Math.min(CONTENT_W / spanX, cardH / spanY)
        const drawW = spanX * mapScale
        const drawH = spanY * mapScale
        const offsetX = MARGIN + (CONTENT_W - drawW) / 2
        const offsetY = cardY + (cardH - drawH) / 2

        if (!mapItem.isPhotoBase && activeBbox) {
          const gridStep = spanX > 180 ? 50 : spanX > 70 ? 20 : 10
          const startX = Math.ceil(activeBbox.minX / gridStep) * gridStep
          for (let gx = startX; gx < activeBbox.maxX; gx += gridStep) {
            const px = offsetX + (gx - activeBbox.minX) * mapScale
            mapPage.drawLine({
              start: { x: px, y: cardY },
              end: { x: px, y: cardY + cardH },
              thickness: 0.4,
              color: rgb(0.9, 0.88, 0.84),
            })
          }
          const startY = Math.ceil(activeBbox.minY / gridStep) * gridStep
          for (let gy = startY; gy < activeBbox.maxY; gy += gridStep) {
            const py = offsetY + (gy - activeBbox.minY) * mapScale
            mapPage.drawLine({
              start: { x: MARGIN, y: py },
              end: { x: MARGIN + CONTENT_W, y: py },
              thickness: 0.4,
              color: rgb(0.9, 0.88, 0.84),
            })
          }
        }

        if (validatedPrimaryImg) {
          mapPage.drawImage(validatedPrimaryImg, {
            x: offsetX,
            y: offsetY,
            width: drawW,
            height: drawH,
            opacity: mapItem.isPhotoBase ? 0.94 : 0.86,
          })
        }

        for (const extraBytes of extraRasters) {
          try {
            await assertRasterNonBlank(extraBytes, `${mapItem.titleSl} overlay`)
            const cappedExtra = await capMapRasterAt200Dpi(
              extraBytes,
              CONTENT_W,
              cardH
            )
            const extraImg = await embedRasterSafe(cappedExtra)
            if (extraImg) {
              mapPage.drawImage(extraImg, {
                x: offsetX,
                y: offsetY,
                width: drawW,
                height: drawH,
                opacity: 0.8,
              })
            }
          } catch {
            // Skip blank overlay layer
          }
        }

        if (activeBbox) {
          mapPage.pushOperators(
            pushGraphicsState(),
            rectangle(MARGIN, cardY, CONTENT_W, cardH),
            clip(),
            endPath()
          )
          const mapPt = ([px, py]: [number, number]): [number, number] => [
            offsetX + (px - activeBbox.minX) * mapScale,
            offsetY + (py - activeBbox.minY) * mapScale,
          ]
          const strokeRing = (
            ring: [number, number][],
            color: ReturnType<typeof rgb>,
            thickness: number
          ) => {
            const pts = ring.map(mapPt)
            for (let i = 0; i < pts.length; i++) {
              const a = pts[i]!
              const b = pts[(i + 1) % pts.length]!
              mapPage.drawLine({
                start: { x: a[0], y: a[1] },
                end: { x: b[0], y: b[1] },
                thickness,
                color,
              })
            }
          }

          const toRgb = ([r, g, b]: readonly [number, number, number]) =>
            rgb(r, g, b)

          if (mapItem.zkgjiFeatures?.length) {
            const zStyles = MAP_OVERLAY_STYLES.zkgji as Record<
              string,
              MapOverlayStyle
            >
            for (const feat of mapItem.zkgjiFeatures) {
              const c = toRgb(zStyles[feat.kind]?.rgb ?? zStyles.road!.rgb)
              for (const line of feat.coordsD96) {
                for (let i = 0; i < line.length - 1; i++) {
                  const [sx, sy] = mapPt(line[i]!)
                  const [ex, ey] = mapPt(line[i + 1]!)
                  mapPage.drawLine({
                    start: { x: sx, y: sy },
                    end: { x: ex, y: ey },
                    thickness: 1.3,
                    color: c,
                  })
                }
              }
            }
          }

          if (mapItem.hazardPolygons?.length) {
            const hStyles = MAP_OVERLAY_STYLES.hazards as Record<
              string,
              MapOverlayStyle
            >
            for (const hp of mapItem.hazardPolygons) {
              const hc = toRgb(hStyles[hp.domain]?.rgb ?? [0.75, 0.25, 0.25])
              for (const ring of hp.ringsD96) {
                if (ring.length >= 3) strokeRing(ring, hc, 1.5)
              }
            }
          }

          for (const r of mapItem.parcelRingsD96 ?? []) {
            if (r.length >= 3) {
              if (mapItem.purpose === "heritage" && input.regimes.length > 0) {
                strokeRing(r, toRgb(MAP_OVERLAY_STYLES.regimeHalo.rgb), 4)
              }
              strokeRing(
                r,
                mapItem.isPhotoBase && validatedPrimaryImg
                  ? toRgb(MAP_OVERLAY_STYLES.parcelPhoto.rgb)
                  : accent,
                2
              )
            }
          }
          for (const b of mapItem.buildingRingsD96 ?? []) {
            if (b.length >= 3) {
              strokeRing(b, toRgb(MAP_OVERLAY_STYLES.building.rgb), 1.3)
            }
          }
          if (
            mapItem.inscribedRectD96 &&
            mapItem.inscribedRectD96.length >= 3
          ) {
            strokeRing(
              mapItem.inscribedRectD96,
              toRgb(MAP_OVERLAY_STYLES.inscribedRect.rgb),
              1.5
            )
          }
          mapPage.pushOperators(popGraphicsState())
        }

        if (mapItem.cornerPillText) {
          let pillText = sanitizePdfV4Text(mapItem.cornerPillText)
          const maxPillTextW = CONTENT_W - 76
          if (bold.widthOfTextAtSize(pillText, 7.5) > maxPillTextW) {
            while (
              pillText.length > 4 &&
              bold.widthOfTextAtSize(`${pillText}…`, 7.5) > maxPillTextW
            ) {
              pillText = pillText.slice(0, -1).trimEnd()
            }
            pillText = `${pillText}…`
          }
          const pillW = Math.min(
            CONTENT_W - 60,
            bold.widthOfTextAtSize(pillText, 7.5) + 14
          )
          mapPage.drawRectangle({
            x: MARGIN + 10,
            y: cardY + cardH - 24,
            width: pillW,
            height: 16,
            color: rgb(1, 1, 1),
            borderColor: border,
            borderWidth: 0.5,
            opacity: 0.92,
          })
          mapPage.drawText(pillText, {
            x: MARGIN + 17,
            y: cardY + cardH - 19,
            size: 7.5,
            font: bold,
            color: ink,
          })
        }

        const scaleExtent: MapExtentBbox = activeBbox ?? {
          minX: 0,
          minY: 0,
          maxX: 100,
          maxY: 80,
        }
        const scaleInfo = computeScaleBarForExtent(scaleExtent, drawW)
        const sbX = MARGIN + 12
        const sbY = cardY + 14
        mapPage.drawRectangle({
          x: sbX - 4,
          y: sbY - 5,
          width: scaleInfo.barWidthPt + 12,
          height: 20,
          color: rgb(1, 1, 1),
          borderColor: border,
          borderWidth: 0.5,
          opacity: 0.92,
        })
        mapPage.drawLine({
          start: { x: sbX, y: sbY },
          end: { x: sbX + scaleInfo.barWidthPt, y: sbY },
          thickness: 1.5,
          color: ink,
        })
        mapPage.drawText(scaleInfo.labelSl, {
          x: sbX,
          y: sbY + 4,
          size: 7.2,
          font: bold,
          color: ink,
        })

        const naX = MARGIN + CONTENT_W - 22
        const naY = cardY + 18
        mapPage.drawRectangle({
          x: naX - 10,
          y: naY - 6,
          width: 20,
          height: 24,
          color: rgb(1, 1, 1),
          borderColor: border,
          borderWidth: 0.5,
          opacity: 0.92,
        })
        mapPage.drawText("N↑", {
          x: naX - 6,
          y: naY + 2,
          size: 8.5,
          font: bold,
          color: ink,
        })

        const accentTuple: [number, number, number] = [
          180 / 255,
          83 / 255,
          42 / 255,
        ]
        const parcelLegendStyle =
          mapItem.isPhotoBase && validatedPrimaryImg
            ? MAP_OVERLAY_STYLES.parcelPhoto
            : getParcelAccentStyle(accentTuple)
        const swatchItems: MapOverlayStyle[] = []
        if (mapItem.parcelRingsD96?.length) swatchItems.push(parcelLegendStyle)
        if (mapItem.buildingRingsD96?.length) {
          swatchItems.push(MAP_OVERLAY_STYLES.building)
        }
        if (
          mapItem.inscribedRectD96 &&
          mapItem.inscribedRectD96.length >= 3 &&
          (mapItem.purpose === "buildability" ||
            mapItem.purpose === "situation")
        ) {
          swatchItems.push(MAP_OVERLAY_STYLES.inscribedRect)
        }
        if (mapItem.purpose === "utilities") {
          const zStyles = MAP_OVERLAY_STYLES.zkgji as Record<
            string,
            MapOverlayStyle
          >
          const seenKinds = new Set(
            (mapItem.zkgjiFeatures ?? []).map((f) => f.kind)
          )
          if (seenKinds.size > 0) {
            for (const [k, st] of Object.entries(zStyles)) {
              if (seenKinds.has(k)) swatchItems.push(st)
            }
          } else if (validatedPrimaryImg) {
            for (const k of [
              "water",
              "wastewater",
              "electricity",
              "district_heating",
              "telecom",
              "road",
            ]) {
              const st = Object.hasOwn(zStyles, k) ? zStyles[k] : undefined
              if (st) swatchItems.push(st)
            }
          }
          // Always include the matching bright-green ZKGJI WMS swatch when Karta 3 raster is rendered
          if (
            validatedPrimaryImg &&
            swatchItems.every((s) => s.key !== "kgi_green")
          ) {
            swatchItems.push(MAP_OVERLAY_STYLES.zkgji.kgi_green)
          }
        }
        if (mapItem.purpose === "heritage") {
          if (input.regimes.length > 0) {
            swatchItems.push(MAP_OVERLAY_STYLES.regimeHalo)
          }
          const hStyles = MAP_OVERLAY_STYLES.hazards as Record<
            string,
            MapOverlayStyle
          >
          const seenDomains = new Set(
            (mapItem.hazardPolygons ?? []).map((hp) => hp.domain)
          )
          for (const [d, st] of Object.entries(hStyles)) {
            if (seenDomains.has(d)) swatchItems.push(st)
          }
        }

        let legX = MARGIN
        let legY = cardY - 14
        const legFontSize = 7.2
        const legLineStep = 10.5
        const legPrefix = sanitizePdfV4Text("Legenda: ")
        const legPrefixW = bold.widthOfTextAtSize(legPrefix, legFontSize)
        mapPage.drawText(legPrefix, {
          x: legX,
          y: legY,
          size: legFontSize,
          font: bold,
          color: muted,
        })
        legX += legPrefixW + 4

        const maxLegX = MARGIN + CONTENT_W - 2
        const minLegY = 42
        for (const sw of swatchItems) {
          const label = sanitizePdfV4Text(sw.labelSl)
          const labelW = regular.widthOfTextAtSize(label, legFontSize)
          const itemW = 12 + labelW + 10
          if (legX + itemW > maxLegX && legX > MARGIN + legPrefixW + 4) {
            legX = MARGIN
            legY -= legLineStep
          }
          if (legY >= minLegY) {
            const swColor = rgb(sw.rgb[0], sw.rgb[1], sw.rgb[2])
            if (sw.swatch === "line") {
              mapPage.drawLine({
                start: { x: legX, y: legY + 2.5 },
                end: { x: legX + 9, y: legY + 2.5 },
                thickness: 2,
                color: swColor,
              })
            } else {
              mapPage.drawRectangle({
                x: legX,
                y: legY - 0.5,
                width: 8,
                height: 6,
                borderColor: swColor,
                borderWidth: 1.4,
                color: rgb(1, 1, 1),
                opacity: 0.9,
              })
            }
            mapPage.drawText(label, {
              x: legX + 12,
              y: legY,
              size: legFontSize,
              font: regular,
              color: muted,
            })
            legX += itemW
          }
        }

        pushText(`${mapItem.titleSl} ${mapItem.subtitleSl}`)
        pageFillRatios.push(0.75)
      }
      continue
    }

    // Standard Content Chapter: ALWAYS start on a fresh page (H1 pageBreakBefore: true)
    const chapterBodyPage = doc.getPageCount() - frontMatterCount + 1
    tocEntries.push({
      labelSl: `${String(ch.number)}. ${ch.titleSl}`,
      bodyPageNumber: chapterBodyPage,
    })

    let page = doc.addPage([PAGE_W, PAGE_H])
    let y = drawChapterH1(page, ch.number, ch.titleSl, TOP_START_Y)
    let usedOnPage = TOP_START_Y - y
    let isFirstAfterH1 = true
    const defaultGap = 6

    for (const item of ch.items) {
      const isHeading = item.block.kind === "heading"

      // Classic ~3:1 proximity spacing around H2 headings + keep-with-next (>= 110 pt)
      if (isHeading) {
        if (!isFirstAfterH1) {
          y -= H2_SPACE_BEFORE
          usedOnPage += H2_SPACE_BEFORE
        }
        const remaining = y - BOTTOM_SAFE_Y
        if (usedOnPage > 0 && remaining < H2_KEEP_WITH_NEXT_MIN_PT) {
          pageFillRatios.push(Math.min(1, usedOnPage / USABLE_PAGE_H))
          page = doc.addPage([PAGE_W, PAGE_H])
          y = TOP_START_Y
          usedOnPage = 0
        }
      } else if (usedOnPage > 0 && y - item.height < BOTTOM_SAFE_Y) {
        pageFillRatios.push(Math.min(1, usedOnPage / USABLE_PAGE_H))
        page = doc.addPage([PAGE_W, PAGE_H])
        y = TOP_START_Y
        usedOnPage = 0
      }

      const itemGap =
        ch.key === "overview" && item.block.kind === "table_row"
          ? 4
          : defaultGap
      y = renderMeasuredBlock(page, item, y, itemGap)
      usedOnPage += item.height + itemGap
      isFirstAfterH1 = false
    }
    pageFillRatios.push(
      Math.max(MIN_FILL_RATIO, Math.min(1, usedOnPage / USABLE_PAGE_H))
    )
  }

  // -------------------------------------------------------------------------
  // ZONE A PAGE 2: Render Kazalo vsebine + Omejitve poročila in opombe
  // -------------------------------------------------------------------------
  let ty = TOP_START_Y
  const tocTitle = "Kazalo vsebine"
  tocPage.drawText(tocTitle, {
    x: MARGIN,
    y: ty,
    size: 14.5,
    font: bold,
    color: ink,
  })
  ty -= 8
  tocPage.drawLine({
    start: { x: MARGIN, y: ty },
    end: { x: MARGIN + 150, y: ty },
    thickness: 1.8,
    color: accent,
  })
  tocPage.drawLine({
    start: { x: MARGIN, y: ty - 0.8 },
    end: { x: PAGE_W - MARGIN, y: ty - 0.8 },
    thickness: 0.4,
    color: border,
  })
  pushText(tocTitle)
  ty -= 22

  for (const entry of tocEntries) {
    const labelStr = sanitizePdfV4Text(
      entry.isSub ? `    ${entry.labelSl}` : entry.labelSl
    )
    const numStr = String(entry.bodyPageNumber)
    const entryFont = entry.isSub ? regular : bold
    const entrySize = entry.isSub ? 9 : 10
    const numW = entryFont.widthOfTextAtSize(numStr, entrySize)
    const maxLabelW = CONTENT_W - numW - 24
    const displayLabel =
      entryFont.widthOfTextAtSize(labelStr, entrySize) > maxLabelW
        ? (wrapTextToWidth(labelStr, entryFont, entrySize, maxLabelW)[0] ??
          labelStr)
        : labelStr
    tocPage.drawText(displayLabel, {
      x: MARGIN,
      y: ty,
      size: entrySize,
      font: entryFont,
      color: entry.isSub ? muted : ink,
    })
    const labelW = entryFont.widthOfTextAtSize(displayLabel, entrySize)
    const dotsStartX = MARGIN + labelW + 6
    const dotsEndX = PAGE_W - MARGIN - numW - 6
    if (dotsEndX > dotsStartX + 10) {
      let dx = dotsStartX
      while (dx < dotsEndX) {
        tocPage.drawText(".", {
          x: dx,
          y: ty,
          size: 8.5,
          font: regular,
          color: border,
        })
        dx += 5.5
      }
    }
    tocPage.drawText(numStr, {
      x: PAGE_W - MARGIN - numW,
      y: ty,
      size: entrySize,
      font: bold,
      color: entry.isSub ? muted : accent,
    })
    pushText(`${displayLabel} ${numStr}`)
    ty -= entry.isSub ? 15 : 19
  }

  // Legal Disclaimer & Notices block on Zone A Page 2 (overflows to extra front-matter page if needed)
  const limTitle = "Omejitve poročila in opombe"
  const limParagraphs: string[] = [
    "To poročilo združuje uradne prostorske evidence (GURS KN, MNVP OPN, ZVKD eVRD, DRSV, ARSO, ETN) in je informativne narave. Ne predstavlja pravnega mnenja, uradne cenitve po ZUPPS ali zemljiškoknjižnega izpiska. Zaključki o ZVEtL, domnevi GD/UD po 150. čl. GZ-1 ter cenovni razponi ETN so informativni in označeni kot možni.",
    "Osveževanje podatkov: vsak podatek v poročilu izhaja iz datuma zadnje sinhronizacije posamezne javne evidence (podroben seznam virov in datumov je naveden v zadnjem poglavju Viri in osveževanje podatkov).",
  ]
  if (
    input.deepOpn &&
    typeof input.deepOpn.coveredParcelCount === "number" &&
    typeof input.deepOpn.totalParcelCount === "number" &&
    input.deepOpn.coveredParcelCount < input.deepOpn.totalParcelCount
  ) {
    limParagraphs.push(
      `Opomba o delni pokritosti OPN/EUP: podrobni izvedbeni pogoji pokrivajo ${String(input.deepOpn.coveredParcelCount)}/${String(input.deepOpn.totalParcelCount)} obravnavanih parcel.`
    )
  }

  const noticeWrapped = limParagraphs.flatMap((p) =>
    wrapTextToWidth(p, regular, 8.6, CONTENT_W - 24)
  )
  const noticeBoxH =
    32 + noticeWrapped.length * 12 + Math.max(0, limParagraphs.length - 1) * 4

  let activeNoticePage = tocPage
  let noticeTopY = Math.min(ty - 20, BOTTOM_SAFE_Y + noticeBoxH + 16)
  if (noticeTopY - noticeBoxH < BOTTOM_SAFE_Y) {
    activeNoticePage = doc.insertPage(frontMatterCount, [PAGE_W, PAGE_H])
    frontMatterCount += 1
    pageFillRatios.splice(frontMatterCount - 1, 0, 0.35)
    noticeTopY = TOP_START_Y
  }

  activeNoticePage.drawRectangle({
    x: MARGIN,
    y: noticeTopY - noticeBoxH,
    width: CONTENT_W,
    height: noticeBoxH,
    color: alertBg,
    borderColor: border,
    borderWidth: 0.8,
  })
  activeNoticePage.drawRectangle({
    x: MARGIN,
    y: noticeTopY - noticeBoxH,
    width: 3,
    height: noticeBoxH,
    color: accent,
  })
  activeNoticePage.drawText(limTitle, {
    x: MARGIN + 12,
    y: noticeTopY - 16,
    size: 9.5,
    font: bold,
    color: ink,
  })
  let ny = noticeTopY - 32
  for (const para of limParagraphs) {
    const pLines = wrapTextToWidth(para, regular, 8.6, CONTENT_W - 24)
    ny = drawWrappedLines(activeNoticePage, pLines, {
      x: MARGIN + 12,
      topY: ny,
      font: regular,
      size: 8.6,
      lineHeight: 12,
      color: ink,
    })
    ny -= 4
  }
  pushText(limTitle)
  for (const p of limParagraphs) pushText(p)

  // -------------------------------------------------------------------------
  // Running Header (Zone A Page 2+ & Zone B) & Footer (Zone B ONLY: Stran 1..N)
  // -------------------------------------------------------------------------
  const allPages: PDFPage[] = doc.getPages()
  const totalPages = allPages.length
  const totalBodyPages = Math.max(0, totalPages - frontMatterCount)
  assertDigitsPreEncoded(regular, bold)
  const legalAttribution = activeBranding
    ? `${brandHeaderName}${activeBranding.contactLine ? ` · ${activeBranding.contactLine}` : ""} · Podatkovna podlaga: geopodatki.si (GURS — Splošni pogoji / ZMVN-1)`
    : "Podatkovna podlaga: GURS (Splošni pogoji / ZMVN-1) / MNVP / DRSV / ZVKD"

  for (let idx = 0; idx < totalPages; idx++) {
    const p = allPages[idx]!
    const isZoneB = idx >= frontMatterCount
    if (idx > 0) {
      const eidText = `EID: ${input.eid}`
      const eidW = regular.widthOfTextAtSize(eidText, 7.5)
      let runningHeaderX = MARGIN
      let headerLeft = `${brandHeaderName} · k. o. ${input.koName} / parcela ${input.parcelLabel}`
      if (activeBranding) {
        if (brandLogoImg) {
          const dims = brandLogoImg.scale(1)
          const maxH = 12
          const scale = Math.min(
            maxH / Math.max(1, dims.height),
            54 / Math.max(1, dims.width)
          )
          const lw = dims.width * scale
          const lh = dims.height * scale
          p.drawImage(brandLogoImg, {
            x: runningHeaderX,
            y: PAGE_H - 25 - (lh - 9) / 2,
            width: lw,
            height: lh,
          })
          runningHeaderX += lw + 6
        }
      } else {
        if (defaultLogoImg) {
          const dims = defaultLogoImg.scale(1)
          const maxH = 12
          const scale = Math.min(
            maxH / Math.max(1, dims.height),
            64 / Math.max(1, dims.width)
          )
          const lw = dims.width * scale
          const lh = dims.height * scale
          p.drawImage(defaultLogoImg, {
            x: runningHeaderX,
            y: PAGE_H - 25 - (lh - 9) / 2,
            width: lw,
            height: lh,
          })
          runningHeaderX += lw + 6
        } else {
          const logoW = drawGeopodatkiVectorLogo(
            p,
            runningHeaderX,
            PAGE_H - 24,
            {
              fontSize: 9.2,
              boldFont: bold,
            }
          )
          runningHeaderX += logoW + 4
        }
        headerLeft = `· k. o. ${input.koName} / parcela ${input.parcelLabel}`
      }
      const headerLeftMaxW = PAGE_W - MARGIN - runningHeaderX - eidW - 14
      const headerLines = wrapTextToWidth(
        headerLeft,
        bold,
        7.5,
        headerLeftMaxW
      ).slice(0, 2)
      drawWrappedLines(p, headerLines, {
        x: runningHeaderX,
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
        thickness: activeBrandHex ? 1 : 0.5,
        color: activeBrandHex ? accent : border,
      })
    }

    p.drawLine({
      start: { x: MARGIN, y: 36 },
      end: { x: PAGE_W - MARGIN, y: 36 },
      thickness: 0.5,
      color: border,
    })
    const footerLeft = sanitizePdfV4Text(
      `Datum: ${dateSl} · ${legalAttribution}`
    )
    if (isZoneB) {
      const bodyPageNum = idx - frontMatterCount + 1
      const pageNumText = `Stran ${String(bodyPageNum)} od ${String(totalBodyPages)}`
      const pageNumW = regular.widthOfTextAtSize(pageNumText, 7.5)
      const footerMaxW = CONTENT_W - pageNumW - 12
      const footerLines = wrapTextToWidth(footerLeft, regular, 7, footerMaxW)
      p.drawText(footerLines[0] ?? `Datum: ${dateSl}`, {
        x: MARGIN,
        y: 23,
        size: 7,
        font: regular,
        color: muted,
      })
      p.drawText(pageNumText, {
        x: PAGE_W - MARGIN - pageNumW,
        y: 23,
        size: 7.5,
        font: regular,
        color: accent,
      })
      pushText(pageNumText)
    } else {
      // Zone A (unnumbered front matter): NO "Stran X od N"
      const footerLines = wrapTextToWidth(footerLeft, regular, 7, CONTENT_W)
      p.drawText(footerLines[0] ?? `Datum: ${dateSl}`, {
        x: MARGIN,
        y: 23,
        size: 7,
        font: regular,
        color: muted,
      })
    }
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
