import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"

import {
  buildAnalizaReportPdf,
  formatBoundaryStatusLabelSl,
  formatFZ,
  formatParcelNo,
  normalizeHazardClassLabel,
  type DrsvHazardItem,
  type ElaborateV1,
  type OpnDecreeArticleItem,
  type ParcelReportV1,
} from "@itservant/mod-cadastre"
import fontkit from "@pdf-lib/fontkit"
import {
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  rgb,
} from "pdf-lib"

import type { GeoParcelFound } from "./analiza-export-gate"
import {
  computeMinPolygonToPolylinesDistM,
  type AtlasLayerSnapshots,
  type ZkgjiVectorFeature,
} from "./atlas-snapshots"
import {
  computeParcelSnapshotBbox,
  type ParcelBboxD96,
} from "./dof-parcel-snapshot"
import {
  formatAreaM2,
  formatDateSI,
  formatDateTimeSI,
  formatDecimalSI,
} from "./format-si"
import { formatMunicipalityDisplay } from "./gurs-wfs"
import { drawGeopodatkiVectorLogo, GP_PDF_PALETTE } from "./pdf-brand-logo"
import { renderReportPdfV4 } from "./pdf-v4/layout-engine"
import {
  buildReportV4CacheKey,
  lookupReportCache,
  upsertReportCache,
  type ReportCacheSqlClient,
} from "./pdf-v4/report-cache"
import { buildReportV4Sections } from "./pdf-v4/templates"
import type {
  PdfV4BuildResult,
  PdfWhiteLabelBranding,
  ReportV4Input,
} from "./pdf-v4/types"
import { drawWrappedLines, wrapTextToWidth } from "./pdf-v4/typography"

export {
  buildReportV4CacheKey,
  buildReportV4Sections,
  lookupReportCache,
  renderReportPdfV4,
  upsertReportCache,
  wrapTextToWidth,
}
export type {
  PdfV4BuildResult,
  PdfWhiteLabelBranding,
  ReportCacheSqlClient,
  ReportV4Input,
}

export interface PartnerBrandPdfConfig {
  mode: "standard" | "co_brand" | "white_label"
  displayName?: string | null
  subtitle?: string | null
  footerContact?: string | null
  accentHex?: string | null
  logoBytes?: Uint8Array | null
  logoMime?: string | null
  updatedAt?: string | null
}

type OpnParamValue = string | number | null

export interface UnicodeAnalizaPdfOptions {
  brand?: PartnerBrandPdfConfig
  parcelReport?: ParcelReportV1
  dofPngBytes?: Uint8Array | null
  dofBbox?: ParcelBboxD96 | null
  atlasSnapshots?: AtlasLayerSnapshots | null
  drsvHazards?: DrsvHazardItem[]
  opnDecreeArticles?: OpnDecreeArticleItem[]
  opnEupCode?: string | null
  opnEupName?: string | null
  opnParameters?: null | {
    fzMax?: OpnParamValue
    fiMax?: OpnParamValue
    heightMax?: string | null
    setbackMinM?: OpnParamValue
  }
}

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

const ROAD_CATEGORY_LABEL_SL: Record<string, string> = {
  drzavna_cesta: "državna cesta",
  obcinska_cesta: "občinska cesta",
  nekategorizirana: "nekategorizirana cesta",
  brez_neposrednega_stika: "brez neposrednega stika z javno cesto",
}

const TRANSIT_MODE_LABEL_SL: Record<string, string> = {
  bus: "avtobus",
  rail: "vlak",
  bus_rail: "avtobus in vlak",
}

function sanitizePdfText(raw: string): string {
  return raw
    .replaceAll("&", " in ")
    .replaceAll(/\belaborat[a-zčšž]*/gi, "poročilo")
    .replaceAll(/\bizvod[a-zčšž]*/gi, "dokument")
    .replaceAll(/\s{2,}/g, " ")
    .trim()
}

function cleanHazardLabel(
  rawCode: string | null | undefined,
  fallbackLabelSl: string
): string {
  return normalizeHazardClassLabel(rawCode, fallbackLabelSl)
    .replaceAll(/\(\s*\)/g, "")
    .replaceAll(/\[\s*\]/g, "")
    .replaceAll(/\s{2,}/g, " ")
    .trim()
}

function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]
    const yi = ring[i]![1]
    const xj = ring[j]![0]
    const yj = ring[j]![1]
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }

  return inside
}

function computeFreeInscribedRect(
  parcelRings: [number, number][][],
  buildingRings: [number, number][][]
): null | { widthM: number; heightM: number; areaM2: number } {
  if (parcelRings.length === 0 || buildingRings.length === 0) return null
  const pts = parcelRings.flat()
  if (pts.length < 3) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of pts) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const spanX = maxX - minX
  const spanY = maxY - minY
  if (spanX <= 1 || spanY <= 1) return null

  const cols = 48
  const rows = 48
  const cellW = spanX / cols
  const cellH = spanY / rows
  const heights = Array.from({ length: cols }, () => 0)
  let bestArea = 0
  let bestW = 0
  let bestH = 0

  for (let r = 0; r < rows; r++) {
    const cy = minY + (r + 0.5) * cellH
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * cellW
      const inParcel = parcelRings.some((ring) => pointInRing(cx, cy, ring))
      const inBldg =
        inParcel && buildingRings.some((ring) => pointInRing(cx, cy, ring))
      heights[c] = inParcel && !inBldg ? heights[c]! + 1 : 0
    }
    const stack: number[] = []
    for (let c = 0; c <= cols; c++) {
      const h = c === cols ? 0 : heights[c]!
      while (stack.length > 0 && h < heights[stack.at(-1)!]!) {
        const topH = heights[stack.pop()!]!
        const wCells = stack.length === 0 ? c : c - stack.at(-1)! - 1
        const wM = wCells * cellW
        const hM = topH * cellH
        const area = wM * hM
        if (area > bestArea) {
          bestArea = area
          bestW = Math.min(wM, hM)
          bestH = Math.max(wM, hM)
        }
      }
      stack.push(c)
    }
  }

  if (bestArea < 4) return null

  return {
    widthM: Math.round(bestW * 10) / 10,
    heightM: Math.round(bestH * 10) / 10,
    areaM2: Math.round(bestArea * 10) / 10,
  }
}

function clipSegmentToBbox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bbox: ParcelBboxD96
): [number, number, number, number] | null {
  const dx = x1 - x0
  const dy = y1 - y0
  let t0 = 0
  let t1 = 1
  const checks: [number, number][] = [
    [-dx, x0 - bbox.minX],
    [dx, bbox.maxX - x0],
    [-dy, y0 - bbox.minY],
    [dy, bbox.maxY - y0],
  ]
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }

  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy]
}

function parseHexRgb(hex: string | null | undefined): ReturnType<typeof rgb> {
  if (!hex) return GP_PDF_PALETTE.accent
  const cleaned = hex.trim().replace(/^#/, "")
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return GP_PDF_PALETTE.accent
  const r = Number.parseInt(cleaned.slice(0, 2), 16) / 255
  const g = Number.parseInt(cleaned.slice(2, 4), 16) / 255
  const b = Number.parseInt(cleaned.slice(4, 6), 16) / 255

  return rgb(r, g, b)
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const clean = sanitizePdfText(text)
  if (!clean) return [""]
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return [clean]
  const words = clean.split(/\s+/)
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

async function tryEmbedImage(
  doc: PDFDocument,
  bytes: Uint8Array | null | undefined,
  mime?: string | null
) {
  if (!bytes || bytes.byteLength < 8) return null
  const isWebp =
    mime?.includes("webp") ||
    (bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50)
  if (isWebp) {
    try {
      const sharpMod = await import("sharp")
      const pngBuf = await sharpMod.default(Buffer.from(bytes)).png().toBuffer()

      return await doc.embedPng(new Uint8Array(pngBuf))
    } catch {
      return null
    }
  }
  try {
    const isJpg =
      mime?.includes("jpeg") ||
      mime?.includes("jpg") ||
      (bytes[0] === 0xff && bytes[1] === 0xd8)
    if (isJpg) {
      return await doc.embedJpg(bytes)
    }

    return await doc.embedPng(bytes)
  } catch {
    try {
      const sharpMod = await import("sharp")
      const pngBuf = await sharpMod.default(Buffer.from(bytes)).png().toBuffer()

      return await doc.embedPng(new Uint8Array(pngBuf))
    } catch {
      return null
    }
  }
}

const ZKGJI_VECTOR_COLORS: Record<string, ReturnType<typeof rgb>> = {
  water: rgb(0.08, 0.45, 0.78),
  wastewater: rgb(0.55, 0.34, 0.16),
  electricity: rgb(0.84, 0.28, 0.14),
  road: rgb(0.32, 0.35, 0.38),
  gas: rgb(0.82, 0.62, 0.08),
  district_heating: rgb(0.76, 0.18, 0.32),
  telecom: rgb(0.45, 0.28, 0.68),
  other: rgb(0.45, 0.5, 0.54),
}

interface CadSitePlanExtras {
  extraOverlayImages?: PDFImage[]
  zkgjiFeatures?: ZkgjiVectorFeature[]
  fallbackBadges?: string[]
  isPhotoBase?: boolean
  parcelTintColor?: ReturnType<typeof rgb> | null
  forceParcelTint?: boolean
}

function drawCadSitePlan(
  page: PDFPage,
  summary: GeoParcelFound,
  fonts: { regular: PDFFont; bold: PDFFont },
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  dofImage: PDFImage | null,
  dofBbox: ParcelBboxD96 | null,
  accentColor: ReturnType<typeof rgb>,
  extras?: CadSitePlanExtras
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

  const fallbackBbox = computeParcelSnapshotBbox(
    summary,
    0.25,
    boxW / Math.max(1, boxH)
  )
  const activeBbox = dofBbox ?? fallbackBbox
  if (!activeBbox) return

  const spanX = Math.max(1, activeBbox.maxX - activeBbox.minX)
  const spanY = Math.max(1, activeBbox.maxY - activeBbox.minY)
  const scale = Math.min(boxW / spanX, boxH / spanY)
  const drawW = spanX * scale
  const drawH = spanY * scale
  const offsetX = boxX + (boxW - drawW) / 2
  const offsetY = boxY + (boxH - drawH) / 2

  const hasRaster =
    Boolean(dofImage) || (extras?.extraOverlayImages?.length ?? 0) > 0

  // Subtle metric cadastral grid on vector/transparent map backgrounds
  if (!extras?.isPhotoBase) {
    const gridStep = spanX > 180 ? 50 : spanX > 70 ? 20 : 10
    const startX = Math.ceil(activeBbox.minX / gridStep) * gridStep
    for (let gx = startX; gx < activeBbox.maxX; gx += gridStep) {
      const px = offsetX + (gx - activeBbox.minX) * scale
      page.drawLine({
        start: { x: px, y: boxY },
        end: { x: px, y: boxY + boxH },
        thickness: 0.4,
        color: rgb(0.9, 0.88, 0.84),
      })
    }
    const startY = Math.ceil(activeBbox.minY / gridStep) * gridStep
    for (let gy = startY; gy < activeBbox.maxY; gy += gridStep) {
      const py = offsetY + (gy - activeBbox.minY) * scale
      page.drawLine({
        start: { x: boxX, y: py },
        end: { x: boxX + boxW, y: py },
        thickness: 0.4,
        color: rgb(0.9, 0.88, 0.84),
      })
    }
  }

  if (dofImage) {
    page.drawImage(dofImage, {
      x: offsetX,
      y: offsetY,
      width: drawW,
      height: drawH,
      opacity: extras?.isPhotoBase ? 0.94 : 0.86,
    })
  }
  for (const extraImg of extras?.extraOverlayImages ?? []) {
    page.drawImage(extraImg, {
      x: offsetX,
      y: offsetY,
      width: drawW,
      height: drawH,
      opacity: 0.82,
    })
  }

  const mapPt = ([x, y]: [number, number]): [number, number] => [
    offsetX + (x - activeBbox.minX) * scale,
    offsetY + (y - activeBbox.minY) * scale,
  ]

  // Vector polygon tint for parcel when WMS fallback is active (or MNVP WMS is blank)
  if (
    (!hasRaster || extras?.forceParcelTint) &&
    extras?.parcelTintColor &&
    parcelRings.length > 0
  ) {
    for (const ring of parcelRings) {
      if (ring.length < 3) continue
      const pts = ring.map(mapPt)
      const svgPath =
        pts
          .map(
            (p, i) =>
              `${i === 0 ? "M" : "L"} ${p[0].toFixed(2)} ${(-p[1]).toFixed(2)}`
          )
          .join(" ") + " Z"
      page.drawSvgPath(svgPath, {
        x: 0,
        y: 0,
        color: extras.parcelTintColor,
        opacity: 0.2,
      })
    }
  }

  // Real ZKGJI vector utility lines clipped to map bbox
  if (extras?.zkgjiFeatures && extras.zkgjiFeatures.length > 0) {
    const drawZkgjiSegment = (
      p0: [number, number],
      p1: [number, number],
      lineColor: ReturnType<typeof rgb>
    ) => {
      const clipped = clipSegmentToBbox(p0[0], p0[1], p1[0], p1[1], activeBbox)
      if (!clipped) return
      const [sx, sy] = mapPt([clipped[0], clipped[1]])
      const [ex, ey] = mapPt([clipped[2], clipped[3]])
      page.drawLine({
        start: { x: sx, y: sy },
        end: { x: ex, y: ey },
        thickness: 1.4,
        color: lineColor,
      })
    }
    for (const feat of extras.zkgjiFeatures) {
      const lineColor =
        ZKGJI_VECTOR_COLORS[feat.kind] ?? ZKGJI_VECTOR_COLORS.other!
      for (const line of feat.coordsD96) {
        for (let i = 0; i < line.length - 1; i++) {
          drawZkgjiSegment(line[i]!, line[i + 1]!, lineColor)
        }
      }
    }
  }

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

  // Parcel boundaries
  for (const r of parcelRings) {
    strokeRing(
      r,
      extras?.isPhotoBase && dofImage ? rgb(0.98, 0.82, 0.2) : accentColor,
      2.1
    )
  }

  // Existing buildings
  for (const b of buildingRings) {
    strokeRing(b, GP_PDF_PALETTE.building, 1.4)
  }

  // Max inscribed rectangle (full parcel boundary)
  if (rectRing) {
    strokeRing(rectRing, GP_PDF_PALETTE.green, 1.5)
  }

  // High-contrast parcel number pill badge near centroid
  if (parcelRings[0] && parcelRings[0].length > 0) {
    const pts = parcelRings[0].map(mapPt)
    const cx = pts.reduce((acc, p) => acc + p[0], 0) / pts.length
    const cy = pts.reduce((acc, p) => acc + p[1], 0) / pts.length
    const labelText = sanitizePdfText(summary.parcelNumber)
    const tw = fonts.bold.widthOfTextAtSize(labelText, 8.2)
    const pillW = tw + 12
    const pillH = 15
    const pillX = Math.max(
      boxX + 8,
      Math.min(boxX + boxW - pillW - 8, cx - pillW / 2)
    )
    const pillY = Math.max(
      boxY + 34,
      Math.min(boxY + boxH - 42, cy - pillH / 2)
    )
    page.drawRectangle({
      x: pillX,
      y: pillY,
      width: pillW,
      height: pillH,
      color: rgb(1, 0.99, 0.97),
      borderColor: GP_PDF_PALETTE.stoneBorder,
      borderWidth: 0.7,
      opacity: 0.94,
    })
    page.drawText(labelText, {
      x: pillX + 6,
      y: pillY + 4.3,
      size: 8.2,
      font: fonts.bold,
      color: GP_PDF_PALETTE.ink,
    })
  }

  // Vector fallback status pills when external WMS is unavailable
  if (
    !hasRaster &&
    extras?.fallbackBadges &&
    extras.fallbackBadges.length > 0
  ) {
    let bx = boxX + 10
    const by = boxY + 36
    for (const badge of extras.fallbackBadges.slice(0, 3)) {
      const bText = sanitizePdfText(badge)
      const bw = Math.min(
        boxW - 24,
        fonts.bold.widthOfTextAtSize(bText, 7.2) + 12
      )
      if (bx + bw > boxX + boxW - 10) break
      page.drawRectangle({
        x: bx,
        y: by,
        width: bw,
        height: 15,
        color: rgb(1, 1, 1),
        borderColor: GP_PDF_PALETTE.stoneBorder,
        borderWidth: 0.6,
        opacity: 0.92,
      })
      page.drawText(bText, {
        x: bx + 6,
        y: by + 4.5,
        size: 7.2,
        font: fonts.bold,
        color: GP_PDF_PALETTE.ink,
      })
      bx += bw + 6
    }
  }

  // Vector North arrow (top right)
  const naX = boxX + boxW - 22
  const naY = boxY + boxH - 32
  page.drawRectangle({
    x: naX - 11,
    y: naY - 6,
    width: 22,
    height: 30,
    color: rgb(1, 1, 1),
    opacity: 0.88,
  })
  page.drawLine({
    start: { x: naX, y: naY - 2 },
    end: { x: naX, y: naY + 12 },
    thickness: 1.5,
    color: GP_PDF_PALETTE.ink,
  })
  page.drawLine({
    start: { x: naX, y: naY + 12 },
    end: { x: naX - 3.5, y: naY + 6.5 },
    thickness: 1.3,
    color: GP_PDF_PALETTE.ink,
  })
  page.drawLine({
    start: { x: naX, y: naY + 12 },
    end: { x: naX + 3.5, y: naY + 6.5 },
    thickness: 1.3,
    color: GP_PDF_PALETTE.ink,
  })
  page.drawText("N", {
    x: naX - 3,
    y: naY + 15,
    size: 8,
    font: fonts.bold,
    color: accentColor,
  })

  // Metric scale bar (bottom left)
  const targetMeters = spanX > 150 ? 50 : spanX > 60 ? 20 : 10
  const barPt = targetMeters * scale
  const sbX = boxX + 12
  const sbY = boxY + 12
  page.drawRectangle({
    x: sbX - 4,
    y: sbY - 4,
    width: barPt + 44,
    height: 18,
    color: rgb(1, 1, 1),
    opacity: 0.88,
  })
  page.drawLine({
    start: { x: sbX, y: sbY + 2 },
    end: { x: sbX + barPt, y: sbY + 2 },
    thickness: 2,
    color: rgb(0.1, 0.12, 0.15),
  })
  const scaleDenom = spanX > 120 ? "1:1000" : "1:500"
  page.drawText(`${String(targetMeters)} m (${scaleDenom})`, {
    x: sbX + barPt + 6,
    y: sbY,
    size: 7.5,
    font: fonts.bold,
    color: rgb(0.1, 0.12, 0.15),
  })
}

function buildDeterministicOpenQuestions(
  summary: GeoParcelFound,
  elaborate: ElaborateV1,
  drsvHazards: DrsvHazardItem[]
): { question: string; resolveHint: string }[] {
  const items: { question: string; resolveHint: string }[] = []

  if (elaborate.parcel.boundaryStatus !== "UREJENA") {
    items.push({
      question:
        "Ali je za parcelo potrebna geodetska ureditev meje pred vložitvijo projekta za gradbeno dovoljenje?",
      resolveHint:
        "Naročite elaboracijo meje pri pooblaščenem geodetu za vpis urejene meje v KN.",
    })
  }

  if (
    elaborate.legalizationReadiness.existenceTest2005 === "UNCERTAIN" ||
    elaborate.legalizationReadiness.existenceTest2005 === "FAIL_LIKELY"
  ) {
    items.push({
      question:
        "Ali obstajajo arhivski letalski posnetki ali računi, ki dokazujejo obstoj objekta pred 1. 1. 2005 (GZ-1C)?",
      resolveHint:
        "Pridobite uradni izpis ortofoto posnetkov GURS ali starejše geodetske načrte.",
    })
  }

  const missingUtilities = [
    "water",
    "electricity",
    "wastewater",
    "road",
  ].filter((k) => elaborate.utilities.every((u) => u.kind !== k))
  if (missingUtilities.length > 0) {
    const names = missingUtilities
      .map((k) => UTILITY_LABEL_SL[k] ?? k)
      .join(", ")
    items.push({
      question: `Kako bo zagotovljena minimalna komunalna oskrba za manjkajoče priključke (${names})?`,
      resolveHint:
        "Preverite projektne pogoje pri pristojnih upravljavcih gospodarske javne infrastrukture.",
    })
  }

  const highHazards = drsvHazards.filter((h) => h.severityRank >= 2)
  if (highHazards.length > 0) {
    items.push({
      question:
        "Kakšni so natančni projektni pogoji DRSV oziroma pristojnih mnenjedajalcev zaradi prekrivanja z varstvenimi ali nevarnimi območji?",
      resolveHint:
        "Vložite zahtevo za projektne pogoje na DRSV ali pridobite hidrološko-geološko presojo.",
    })
  }

  if (
    drsvHazards.some((h) => h.domain === "heritage") ||
    elaborate.legalizationReadiness.mnenjedajalci.some((m) =>
      m.agency.toLowerCase().includes("zvkd")
    )
  ) {
    items.push({
      question:
        "Ali območje kulturne dediščine (ZVKD) zahteva posebne oblikovne omejitve ali predhodne arheološke raziskave?",
      resolveHint:
        "Zaprosite za kulturno-varstvene pogoje pri območni enoti ZVKD.",
    })
  }

  for (const oq of elaborate.openQuestions) {
    items.push({
      question: sanitizePdfText(oq.question),
      resolveHint: sanitizePdfText(oq.whatWouldResolveIt),
    })
  }

  return items
}

export async function buildUnicodeAnalizaPdf(
  summary: GeoParcelFound,
  elaborate: ElaborateV1,
  options?: UnicodeAnalizaPdfOptions
): Promise<{ pdfBytes: Uint8Array; contentHash: string }> {
  const fallback = buildAnalizaReportPdf(elaborate)
  const fonts = await loadFontBytes()
  if (!fonts) {
    return { pdfBytes: fallback.pdfBytes, contentHash: fallback.contentHash }
  }

  const brand = options?.brand ?? { mode: "standard" }
  const drsvHazards = options?.drsvHazards ?? []
  const opnArticles = options?.opnDecreeArticles ?? []
  const accentColor = parseHexRgb(brand.accentHex)
  const textDark = GP_PDF_PALETTE.ink
  const textMuted = GP_PDF_PALETTE.slate
  const borderGray = GP_PDF_PALETTE.stoneBorder
  const warmBg = GP_PDF_PALETTE.warmBg

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(fonts.regular, { subset: false })
  const bold = await doc.embedFont(fonts.bold, { subset: false })
  regular.encodeText("0123456789")
  bold.encodeText("0123456789")

  const parcelRingsForGeom = (
    summary.linkedParcels?.length
      ? summary.linkedParcels.map((lp) => lp.ringD96)
      : [summary.parcelRingD96]
  ).filter((r): r is [number, number][] => Array.isArray(r) && r.length >= 3)
  const buildingRingsForGeom = (summary.buildingRingsD96 ?? []).filter(
    (r) => r.length >= 3
  )
  const freeInscribedRect = computeFreeInscribedRect(
    parcelRingsForGeom,
    buildingRingsForGeom
  )

  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 42
  const maxWidth = pageWidth - margin * 2
  const generatedDate = new Date(elaborate.generatedAt)
  const dateTimeSl = formatDateTimeSI(generatedDate)
  const dateOnlySl = formatDateSI(generatedDate)

  const partnerLogo = await tryEmbedImage(doc, brand.logoBytes, brand.logoMime)
  const dofImage = await tryEmbedImage(doc, options?.dofPngBytes, "image/png")

  // =========================================================================
  // PAGE 1: INSTITUTIONAL COVER
  // =========================================================================
  const cover = doc.addPage([pageWidth, pageHeight])
  let cy = pageHeight - 54

  cover.drawRectangle({
    x: 0,
    y: pageHeight - 8,
    width: pageWidth,
    height: 8,
    color: accentColor,
  })

  // Cover top brand band
  cover.drawRectangle({
    x: margin,
    y: cy - 42,
    width: maxWidth,
    height: 54,
    color: warmBg,
    borderColor: borderGray,
    borderWidth: 0.8,
  })

  if (
    partnerLogo &&
    (brand.mode === "co_brand" || brand.mode === "white_label")
  ) {
    const logoH = 34
    const logoW = Math.min(
      148,
      (partnerLogo.width / partnerLogo.height) * logoH
    )
    cover.drawImage(partnerLogo, {
      x: margin + 12,
      y: cy - 32,
      width: logoW,
      height: logoH,
    })
  }

  if (brand.mode === "standard") {
    drawGeopodatkiVectorLogo(cover, margin + 14, cy - 19, {
      fontSize: 17,
      boldFont: bold,
      accentColor,
    })
    cover.drawText("PROSTORSKO IN KATASTRSKO POROČILO", {
      x: pageWidth - margin - 208,
      y: cy - 17,
      size: 7.8,
      font: bold,
      color: accentColor,
    })
  } else {
    const titleX = margin + (partnerLogo ? 170 : 14)
    const brandTitle =
      brand.mode === "white_label"
        ? sanitizePdfText(brand.displayName || "Partner")
        : `${sanitizePdfText(brand.displayName || "Partner")} · geopodatki.si`

    cover.drawText(brandTitle, {
      x: titleX,
      y: cy - 15,
      size: 14,
      font: bold,
      color: accentColor,
    })
    if (brand.subtitle) {
      cover.drawText(sanitizePdfText(brand.subtitle), {
        x: titleX,
        y: cy - 30,
        size: 8.8,
        font: regular,
        color: textMuted,
      })
    }
  }

  cy -= 78
  cover.drawText("KATASTRSKA IN PROSTORSKA ANALIZA PARCELE", {
    x: margin,
    y: cy,
    size: 9.2,
    font: bold,
    color: accentColor,
  })
  cy -= 28
  const heroTitleText = sanitizePdfText(
    formatParcelNo(
      elaborate.parcel.koName,
      elaborate.parcel.koId,
      elaborate.parcel.parcelNumber
    )
  )
  const heroTitleLines = wrapTextToWidth(heroTitleText, bold, 19, maxWidth)
  cy = drawWrappedLines(cover, heroTitleLines, {
    x: margin,
    topY: cy,
    font: bold,
    size: 19,
    lineHeight: 23,
    color: textDark,
  })
  cy -= 4
  const muniSubtitleText = sanitizePdfText(
    `${formatMunicipalityDisplay(elaborate.parcel.municipality)} · EID: ${elaborate.parcel.eid}`
  )
  const muniSubtitleLines = wrapTextToWidth(
    muniSubtitleText,
    regular,
    10.5,
    maxWidth
  )
  cy = drawWrappedLines(cover, muniSubtitleLines, {
    x: margin,
    topY: cy,
    font: regular,
    size: 10.5,
    lineHeight: 14,
    color: textMuted,
  })
  cy -= 17
  cover.drawText(
    `Datum izdelave: ${dateTimeSl} · Koordinatni sistem: D96/TM (EPSG:3794)`,
    {
      x: margin,
      y: cy,
      size: 9,
      font: regular,
      color: textMuted,
    }
  )

  // 2x2 KPI Cards on Cover
  cy -= 28
  const kpiGap = 12
  const kpiW = (maxWidth - kpiGap) / 2
  const kpiH = 62
  const kpis = [
    {
      label: "URADNA POVRŠINA (GURS KN)",
      value: formatAreaM2(elaborate.parcel.areaOfficialM2),
      sub: `Grafična: ${formatAreaM2(elaborate.parcel.areaGeomM2)} · odstopanje ${formatDecimalSI(elaborate.parcel.areaDeltaPct, 1)} %`,
    },
    {
      label: "NAMENSKA RABA PROSTORA (NRP)",
      value: elaborate.zoning.nrpCode ?? "ni podatka",
      sub: elaborate.zoning.nrpLabel
        ? sanitizePdfText(elaborate.zoning.nrpLabel)
        : "Občinski akt ni v digitalni bazi",
    },
    {
      label: "UREJENOST PARCELNE MEJE",
      value: formatBoundaryStatusLabelSl(elaborate.parcel.boundaryStatus),
      sub: `Obstoječi FZ: ${formatFZ(options?.parcelReport?.existingFz ?? elaborate.geometry.existingFz)}`,
    },
    {
      label: "PRESOJA LEGALIZACIJE (GZ-1C)",
      value:
        LEGAL_STATUS_SL[elaborate.legalizationReadiness.existenceTest2005] ??
        elaborate.legalizationReadiness.evidenceClass,
      sub: `Dokazni razred: ${elaborate.legalizationReadiness.evidenceClass}`,
    },
  ]

  for (const [i, kpi] of kpis.entries()) {
    const tile = kpi!
    const col = i % 2
    const row = Math.floor(i / 2)
    const tx = margin + col * (kpiW + kpiGap)
    const ty = cy - row * (kpiH + 10)
    cover.drawRectangle({
      x: tx,
      y: ty - kpiH,
      width: kpiW,
      height: kpiH,
      color: GP_PDF_PALETTE.white,
      borderColor: borderGray,
      borderWidth: 0.8,
    })
    cover.drawRectangle({
      x: tx,
      y: ty - 3,
      width: kpiW,
      height: 3,
      color: accentColor,
    })
    cover.drawText(tile.label, {
      x: tx + 12,
      y: ty - 17,
      size: 7.4,
      font: bold,
      color: GP_PDF_PALETTE.muted,
    })
    const valLines = wrapText(tile.value, bold, 11, kpiW - 24)
    cover.drawText(valLines[0] ?? "", {
      x: tx + 12,
      y: ty - 35,
      size: 11,
      font: bold,
      color: textDark,
    })
    const subLines = wrapText(tile.sub, regular, 7.8, kpiW - 24)
    cover.drawText(subLines[0] ?? "", {
      x: tx + 12,
      y: ty - 51,
      size: 7.8,
      font: regular,
      color: textMuted,
    })
  }

  // Structured Metadata Table on Cover
  const metaY = cy - (kpiH * 2 + 26)
  const metaRows: [string, string][] = [
    [
      "Katastrska občina / parcela",
      `k. o. ${elaborate.parcel.koName} (${String(elaborate.parcel.koId)}) · parc. št. ${elaborate.parcel.parcelNumber}`,
    ],
    [
      "Občina in EID",
      `${elaborate.parcel.municipality} · ${elaborate.parcel.eid}`,
    ],
    [
      "Včrtani pravokotnik (parcela)",
      elaborate.geometry.maxInscribedRectWM !== null &&
      elaborate.geometry.maxInscribedRectHM !== null
        ? `${formatDecimalSI(elaborate.geometry.maxInscribedRectWM, 1)} m × ${formatDecimalSI(elaborate.geometry.maxInscribedRectHM, 1)} m (${formatDecimalSI(elaborate.geometry.maxInscribedRectAreaM2 ?? 0, 1)} m², celotna meja)${freeInscribedRect ? ` · prosti zunaj stavb: ${formatDecimalSI(freeInscribedRect.widthM, 1)} m × ${formatDecimalSI(freeInscribedRect.heightM, 1)} m (${formatDecimalSI(freeInscribedRect.areaM2, 1)} m²)` : ""}`
        : "ni podatka",
    ],
    [
      "Teren (GERK) in priključki",
      `Višina ${elaborate.terrain.elevM !== null ? `${formatDecimalSI(elaborate.terrain.elevM, 0)} m` : "—"} · naklon ${elaborate.terrain.slopeDeg !== null ? `${formatDecimalSI(elaborate.terrain.slopeDeg, 1)}°` : "—"} · ZKGJI: ${String(elaborate.utilities.length)}`,
    ],
  ]

  const wrappedMetaRows = metaRows.map(([k, v]) => ({
    label: k,
    lines: wrapText(v, regular, 8.1, maxWidth - 190).slice(0, 2),
  }))
  const metaH =
    26 +
    wrappedMetaRows.reduce((sum, row) => sum + 10 + row.lines.length * 11, 0)
  cover.drawRectangle({
    x: margin,
    y: metaY - metaH,
    width: maxWidth,
    height: metaH,
    color: warmBg,
    borderColor: borderGray,
    borderWidth: 0.8,
  })
  cover.drawText("TEHNIČNA IZKAZNICA PARCELE", {
    x: margin + 12,
    y: metaY - 15,
    size: 7.8,
    font: bold,
    color: accentColor,
  })
  let mRowY = metaY - 32
  for (const row of wrappedMetaRows) {
    cover.drawText(row.label, {
      x: margin + 12,
      y: mRowY,
      size: 8.1,
      font: bold,
      color: textMuted,
    })
    for (const [lIdx, lineText] of row.lines.entries()) {
      cover.drawText(lineText, {
        x: margin + 178,
        y: mRowY - lIdx * 11,
        size: 8.1,
        font: regular,
        color: textDark,
      })
    }
    mRowY -= 10 + row.lines.length * 11
  }

  // Framed Safe-Harbor Legal Notice Box on Cover
  const disclaimerLines = wrapText(
    elaborate.legalizationReadiness.safeHarborNoticeSl,
    regular,
    7.8,
    maxWidth - 24
  )
  const noticeH = 24 + Math.min(4, disclaimerLines.length) * 11
  cover.drawRectangle({
    x: margin,
    y: 52,
    width: maxWidth,
    height: noticeH,
    color: GP_PDF_PALETTE.accentSoft,
    borderColor: accentColor,
    borderWidth: 0.8,
  })
  cover.drawText("PRAVNO OBVESTILO IN OMEJITEV ODGOVORNOSTI", {
    x: margin + 12,
    y: 52 + noticeH - 14,
    size: 7.4,
    font: bold,
    color: accentColor,
  })
  let dy = 52 + noticeH - 27
  for (const dl of disclaimerLines.slice(0, 4)) {
    cover.drawText(dl, {
      x: margin + 12,
      y: dy,
      size: 7.8,
      font: regular,
      color: textDark,
    })
    dy -= 11
  }
  cover.drawText(
    sanitizePdfText(
      `Viri podatkov: GURS KN, GURS DOF025, GURS RPE, MNVP PIS, DRSV, GeoZS in ZVKD (${elaborate.attribution.license})${brand.footerContact ? ` · Kontakt: ${brand.footerContact}` : ""}`
    ),
    {
      x: margin,
      y: 30,
      size: 7.5,
      font: regular,
      color: textMuted,
    }
  )

  // =========================================================================
  // CONTENT PAGES (2..N)
  // =========================================================================
  let page = doc.addPage([pageWidth, pageHeight])
  let y = pageHeight - 66

  const ensureSpace = (needed: number) => {
    if (y - needed >= 54) {
      return
    }
    page = doc.addPage([pageWidth, pageHeight])
    y = pageHeight - 66
  }

  const drawHeading = (text: string, minBodyAfter = 28) => {
    const headingLines = wrapText(text, bold, 11, maxWidth)
    ensureSpace(22 + headingLines.length * 14 + minBodyAfter)
    y -= 6
    for (const hl of headingLines) {
      page.drawText(hl, {
        x: margin,
        y,
        size: 11,
        font: bold,
        color: accentColor,
      })
      y -= 14
    }
    y += 9
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.7,
      color: borderGray,
    })
    y -= 14
  }

  const drawLine = (
    text: string,
    lineOpts?: {
      isBold?: boolean
      size?: number
      indent?: number
      color?: ReturnType<typeof rgb>
      lineStep?: number
    }
  ) => {
    const size = lineOpts?.size ?? 9
    const indent = lineOpts?.indent ?? 0
    const font = lineOpts?.isBold ? bold : regular
    const wrapped = wrapText(text, font, size, maxWidth - indent)
    for (const line of wrapped) {
      ensureSpace(size + 6)
      page.drawText(line, {
        x: margin + indent,
        y,
        size,
        font,
        color: lineOpts?.color ?? textDark,
      })
      y -= lineOpts?.lineStep ?? size + 4.5
    }
  }

  // PAGE 2: Executive Q&A Summary
  drawHeading("Povzetek ključnih ugotovitev")
  const qaRows: [string, string][] = [
    [
      "Kakšna je uradna površina in urejenost meje?",
      `${formatAreaM2(elaborate.parcel.areaOfficialM2)} (grafična ${formatAreaM2(elaborate.parcel.areaGeomM2)}, odstopanje ${formatDecimalSI(elaborate.parcel.areaDeltaPct, 1)} %). Status meje: ${formatBoundaryStatusLabelSl(elaborate.parcel.boundaryStatus)}.`,
    ],
    [
      "Kakšna je namenska raba in gradbeni potencial?",
      elaborate.zoning.nrpCode
        ? `${elaborate.zoning.nrpCode} (${elaborate.zoning.nrpLabel ?? ""}). Obstoječi FZ: ${formatFZ(options?.parcelReport?.existingFz ?? elaborate.geometry.existingFz)}.${elaborate.geometry.maxInscribedRectWM !== null && elaborate.geometry.maxInscribedRectHM !== null ? ` Največji včrtani pravokotnik (v celotno parcelno mejo): ${formatDecimalSI(elaborate.geometry.maxInscribedRectWM, 1)} m × ${formatDecimalSI(elaborate.geometry.maxInscribedRectHM, 1)} m.` : ""}${freeInscribedRect ? ` Prosti včrtani pravokotnik (zunaj obstoječih stavb): ${formatDecimalSI(freeInscribedRect.widthM, 1)} m × ${formatDecimalSI(freeInscribedRect.heightM, 1)} m.` : ""}`
        : "Namenska raba v evidenci ni digitalizirana.",
    ],
    [
      "Kakšno je stanje legalizacije po GZ-1C?",
      `Test obstoja pred 1. 1. 2005: ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.existenceTest2005] ?? elaborate.legalizationReadiness.existenceTest2005}. Domneva dovoljenja (2006): ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.permitPresumption2006] ?? elaborate.legalizationReadiness.permitPresumption2006}.`,
    ],
    [
      "Kakšen je teren (GERK) in komunalna opremljenost?",
      `Nadmorska višina: ${elaborate.terrain.elevM !== null ? `${formatDecimalSI(elaborate.terrain.elevM, 0)} m` : "ni podatka"}, naklon: ${elaborate.terrain.slopeDeg !== null ? `${formatDecimalSI(elaborate.terrain.slopeDeg, 1)}°` : "ni podatka"}. Zaznanih priključkov ZKGJI: ${String(elaborate.utilities.length)}.`,
    ],
  ]

  for (const [q, a] of qaRows) {
    ensureSpace(34)
    drawLine(q, { isBold: true, size: 9.2 })
    drawLine(a, { indent: 8, size: 8.8 })
    y -= 4
  }

  // Callout Box: Ključne omejitve in tveganja
  const riskLines: string[] = Array.from(
    elaborate.legalizationReadiness.potentialBlockers,
    (pb) => `• ${pb.evidence}`
  )
  for (const h of drsvHazards) {
    if (h.severityRank < 2) continue
    riskLines.push(`• ${h.labelSl} (stopnja ${String(h.severityRank)})`)
  }
  if (riskLines.length === 0) {
    riskLines.push("• Kritične katastrske ali naravne ovire niso zaznane.")
  }

  const wrappedRisks = riskLines.flatMap((rl) =>
    wrapText(rl, regular, 8.5, maxWidth - 24)
  )
  const boxH = 26 + wrappedRisks.length * 12.5
  ensureSpace(boxH + 10)
  page.drawRectangle({
    x: margin,
    y: y - boxH,
    width: maxWidth,
    height: boxH,
    color: rgb(0.99, 0.95, 0.92),
    borderColor: rgb(0.71, 0.33, 0.16),
    borderWidth: 1,
  })
  page.drawText("Ključne omejitve in tveganja", {
    x: margin + 12,
    y: y - 16,
    size: 9.5,
    font: bold,
    color: rgb(0.71, 0.33, 0.16),
  })
  let ry = y - 31
  for (const rl of wrappedRisks) {
    page.drawText(rl, {
      x: margin + 12,
      y: ry,
      size: 8.5,
      font: regular,
      color: textDark,
    })
    ry -= 12.5
  }
  y -= boxH + 12

  // PAGE 3: Vector CAD Site Plan
  page = doc.addPage([pageWidth, pageHeight])
  y = pageHeight - 66
  drawHeading("Skica zazidljivosti (ortofoto DOF025 in vektorski sloj D96/TM)")
  const mapH = 400
  page.drawRectangle({
    x: margin,
    y: y - mapH,
    width: maxWidth,
    height: mapH,
    borderColor: borderGray,
    borderWidth: 0.9,
    color: rgb(0.98, 0.99, 0.985),
  })
  drawCadSitePlan(
    page,
    summary,
    { regular, bold },
    margin,
    y - mapH,
    maxWidth,
    mapH,
    dofImage,
    options?.dofBbox ?? null,
    accentColor,
    { isPhotoBase: true }
  )
  y -= mapH + 12
  drawLine(
    "Legenda: rumena/terakota črta = meja parcele (GURS KN), temno siva = obstoječe stavbe, zelena = največji včrtani pravokotnik (v celotno parcelno mejo).",
    { size: 8, color: textMuted }
  )

  // Detailed Chapters (Page 4+)
  page = doc.addPage([pageWidth, pageHeight])
  y = pageHeight - 66

  if (elaborate.linkedParcels && elaborate.linkedParcels.length > 1) {
    drawHeading("Združene parcele v sklopu")
    for (const lp of elaborate.linkedParcels) {
      drawLine(
        `• Parcela ${lp.parcelNumber}: ${formatAreaM2(lp.areaOfficialM2)}`,
        { indent: 6 }
      )
    }
  }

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

  // DRSV / MK Hazards Chapter (deduplicated by domain + normalized probability class)
  drawHeading("Naravne nevarnosti in varstveni režimi (DRSV / MK)")
  if (drsvHazards.length === 0) {
    drawLine(
      "Na obravnavani parceli ni bilo zaznanih prekrivanj z aktivnimi sloji naravnih nevarnosti ali varstvenih režimov."
    )
  } else {
    const groupedHazards = new Map<
      string,
      {
        labelSl: string
        severityRank: number
        intersectAreaM2: number | null
        intersectSharePct: number | null
        nearestDistanceM: number | null
        detailSl?: string | null
        count: number
      }
    >()
    for (const h of drsvHazards) {
      const cleanLabel = cleanHazardLabel(undefined, h.labelSl)
      const key = `${h.domain}::${cleanLabel}`
      const prev = groupedHazards.get(key)
      if (!prev) {
        groupedHazards.set(key, {
          labelSl: cleanLabel,
          severityRank: h.severityRank,
          intersectAreaM2: h.intersectAreaM2,
          intersectSharePct: h.intersectSharePct,
          nearestDistanceM: h.nearestDistanceM,
          detailSl: h.detailSl,
          count: 1,
        })
      } else {
        prev.count += 1
        prev.severityRank = Math.max(prev.severityRank, h.severityRank)
        if (h.intersectAreaM2 !== null) {
          prev.intersectAreaM2 = (prev.intersectAreaM2 ?? 0) + h.intersectAreaM2
        }
        if (h.intersectSharePct !== null) {
          prev.intersectSharePct = Math.min(
            100,
            (prev.intersectSharePct ?? 0) + h.intersectSharePct
          )
        }
        if (
          h.nearestDistanceM !== null &&
          (prev.nearestDistanceM === null ||
            h.nearestDistanceM < prev.nearestDistanceM)
        ) {
          prev.nearestDistanceM = h.nearestDistanceM
        }
      }
    }
    for (const h of groupedHazards.values()) {
      const areaStr =
        h.intersectAreaM2 !== null
          ? `${formatDecimalSI(h.intersectAreaM2, 1)} m²`
          : "brez podatka"
      const pctStr =
        h.intersectSharePct !== null
          ? `${formatDecimalSI(h.intersectSharePct, 1)} %`
          : "—"
      const distStr =
        h.nearestDistanceM !== null
          ? `, oddaljenost plazu GeoZS: ${formatDecimalSI(h.nearestDistanceM, 1)} m`
          : ""
      const countStr = h.count > 1 ? ` (${String(h.count)} poligonov)` : ""
      drawLine(
        `• ${h.labelSl}${countStr} | stopnja ${String(h.severityRank)} | presek: ${areaStr} (${pctStr})${distStr}`,
        { indent: 6, isBold: h.severityRank >= 2 }
      )
      if (h.detailSl) {
        drawLine(h.detailSl, { indent: 14, size: 8.2, color: textMuted })
      }
    }
  }

  // Mnenjedajalci
  drawHeading("Pristojni mnenjedajalci")
  for (const m of elaborate.legalizationReadiness.mnenjedajalci) {
    const sev = SEVERITY_LABEL_SL[m.severity] ?? m.severity
    drawLine(`• ${m.agency} [${sev}]: ${m.basis}`, { indent: 6 })
  }

  // Municipal OPN Chapter
  drawHeading("Prostorski akt — EUP in določila odloka")
  if (options?.opnEupCode || options?.opnEupName) {
    drawLine(
      `Enota urejanja prostora (EUP): ${options.opnEupCode ?? "—"}${options.opnEupName ? ` (${options.opnEupName})` : ""}`,
      { isBold: true }
    )
  }
  if (options?.opnParameters) {
    const p = options.opnParameters
    drawLine(
      `Parametri: FZ maks. ${p.fzMax ?? "—"} · FI maks. ${p.fiMax ?? "—"} · Višina/etažnost: ${p.heightMax ?? "—"} · Min. odmik: ${p.setbackMinM ?? "—"} m`,
      { size: 8.8 }
    )
  }
  if (opnArticles.length === 0) {
    drawLine(
      "Podrobna določila občinskega prostorskega akta (členi odloka) za to parcelo niso na voljo v digitalnem registru."
    )
  } else {
    for (const art of opnArticles) {
      drawLine(
        `• ${art.articleNo}${art.paragraphNo ? `, ${art.paragraphNo}. odst.` : ""} — ${art.titleSl} (${art.citationLocator}, ${art.uradniListRef})`,
        { isBold: true, indent: 4, size: 8.8 }
      )
      drawLine(art.verbatimText, { indent: 12, size: 8.2, color: textMuted })
    }
  }

  drawHeading("Preverjanje legalizacije po GZ-1 in GZ-1C")
  const before1968Status =
    elaborate.legalizationReadiness.existenceBefore1968 === "PASS_LIKELY"
      ? "izpolnjeno (zakonska domneva gradbenega in uporabnega dovoljenja glede na leto izgradnje v GURS KN)"
      : (LEGAL_STATUS_SL[
          elaborate.legalizationReadiness.existenceBefore1968 ?? "UNCERTAIN"
        ] ?? "ni podatka")
  drawLine(
    `• Objekt daljšega obstoja pred 31. 12. 1967 (GZ-1, 150. člen): ${before1968Status}`,
    { indent: 6, isBold: true }
  )
  drawLine(
    `• Test obstoja objekta pred 1. 1. 2005: ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.existenceTest2005] ?? elaborate.legalizationReadiness.existenceTest2005}`,
    { indent: 6, isBold: true }
  )
  drawLine(
    `• Domneva izdanega dovoljenja (pred 1. 1. 2006): ${LEGAL_STATUS_SL[elaborate.legalizationReadiness.permitPresumption2006] ?? elaborate.legalizationReadiness.permitPresumption2006}`,
    { indent: 6 }
  )
  drawLine(
    `• Dokazni razred in rok za vlogo: ${elaborate.legalizationReadiness.evidenceClass} (okvirni rok: ${elaborate.legalizationReadiness.filingHorizon})`,
    { indent: 6 }
  )

  // Deterministic Open Questions Checklist (keep all questions cleanly on Page 4 without 1-line orphan)
  const questions = buildDeterministicOpenQuestions(
    summary,
    elaborate,
    drsvHazards
  )
  drawHeading("Odprta vprašanja za občino in projektanta", 26)
  if (questions.length === 0) {
    drawLine("Ni zaznanih dodatnih odprtih vprašanj.")
  } else {
    for (const [i, question] of questions.entries()) {
      const q = question!
      const qLines = wrapText(
        `${String(i + 1)}. ${q.question}`,
        bold,
        8.6,
        maxWidth - 4
      )
      const hLines = wrapText(
        `Priporočen korak: ${q.resolveHint}`,
        regular,
        8,
        maxWidth - 14
      )
      const itemH = qLines.length * 11.8 + hLines.length * 11 + 3
      ensureSpace(itemH)
      for (const ql of qLines) {
        page.drawText(ql, {
          x: margin + 4,
          y,
          size: 8.6,
          font: bold,
          color: textDark,
        })
        y -= 11.8
      }
      for (const hl of hLines) {
        page.drawText(hl, {
          x: margin + 14,
          y,
          size: 8,
          font: regular,
          color: textMuted,
        })
        y -= 11
      }
      y -= 2
    }
  }

  // =========================================================================
  // GEOREFERENCED VISUAL MAP ATLAS (5 Thematic Map Pages)
  // =========================================================================
  const atlasBbox = options?.atlasSnapshots?.bbox ?? options?.dofBbox ?? null
  const [
    nrpImg,
    drsvImg,
    regimesImg,
    zkgjiImg,
    drsvExtraImgs,
    regimesExtraImgs,
  ] = await Promise.all([
    tryEmbedImage(doc, options?.atlasSnapshots?.nrpPngBytes, "image/png"),
    tryEmbedImage(doc, options?.atlasSnapshots?.drsvPngBytes, "image/png"),
    tryEmbedImage(doc, options?.atlasSnapshots?.regimesPngBytes, "image/png"),
    tryEmbedImage(doc, options?.atlasSnapshots?.zkgjiPngBytes, "image/png"),
    Promise.all(
      (options?.atlasSnapshots?.drsvExtraPngBytes ?? []).map((b) =>
        tryEmbedImage(doc, b, "image/png")
      )
    ),
    Promise.all(
      (options?.atlasSnapshots?.regimesExtraPngBytes ?? []).map((b) =>
        tryEmbedImage(doc, b, "image/png")
      )
    ),
  ])

  const nrpReadout =
    summary.nrpSplit.length > 0
      ? summary.nrpSplit
          .map((n) => `${n.code} (${n.label}): ${formatDecimalSI(n.pct, 1)} %`)
          .join(" · ")
      : "Podatek občinskega akta še ni digitaliziran."

  const drsvReadout =
    drsvHazards.length > 0
      ? drsvHazards
          .slice(0, 4)
          .map(
            (h) =>
              `${cleanHazardLabel(undefined, h.labelSl)} (${h.intersectSharePct !== null ? `${formatDecimalSI(h.intersectSharePct, 1)} %` : `stopnja ${String(h.severityRank)}`})`
          )
          .join(" · ")
      : "Na parceli ni zaznanih aktivnih prekrivanj s sloji DRSV, ARSO ali GeoZS."

  const vvoFromHazards = drsvHazards
    .filter(
      (h) =>
        h.domain === "water_protection" ||
        /\bvvo\b|vodovarstven/i.test(h.labelSl)
    )
    .map((h) => cleanHazardLabel(undefined, h.labelSl))
  const vvoLabel =
    summary.regimes?.waterProtectionVvo ??
    (vvoFromHazards.length > 0 ? vvoFromHazards.join(", ") : null)

  const naturaActive =
    Boolean(summary.regimes?.natura2000) ||
    drsvHazards.some(
      (h) => h.domain === "nature" || /natura\s*2000/i.test(h.labelSl)
    )

  const forestFromHazards = drsvHazards
    .filter((h) => /gozd/i.test(h.labelSl))
    .map((h) => cleanHazardLabel(undefined, h.labelSl))
  const forestLabel =
    summary.regimes?.zgsForestZone ??
    (forestFromHazards.length > 0 ? forestFromHazards.join(", ") : null)

  const heritageFromHazards = drsvHazards
    .filter((h) => h.domain === "heritage")
    .map((h) => cleanHazardLabel(undefined, h.labelSl))
  const heritageList = Array.from(
    new Set([...(summary.regimes?.evrdHeritage ?? []), ...heritageFromHazards])
  )

  const regimesReadout = [
    vvoLabel ? `VVO: ${vvoLabel}` : null,
    naturaActive ? "Natura 2000: zaznano" : null,
    forestLabel ? `Gozd: ${forestLabel}` : null,
    heritageList.length > 0 ? `eVRD: ${heritageList.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const zkgjiReadout =
    elaborate.utilities.length > 0
      ? elaborate.utilities
          .slice(0, 5)
          .map(
            (u) =>
              `${UTILITY_LABEL_SL[u.kind] ?? u.kind}: ${u.nearestDistanceM !== null ? `${formatDecimalSI(u.nearestDistanceM, 1)} m` : "v bližini"}`
          )
          .join(" · ")
      : "V evidenci ZKGJI na parceli ni zaznanih priključkov."

  const zkgjiVectorFeatures = options?.atlasSnapshots?.zkgjiFeatures ?? []

  const atlasCards: {
    id: string
    title: string
    img: PDFImage | null
    extraImgs?: PDFImage[]
    bbox: ParcelBboxD96 | null
    overlayBadge: string
    legend: string
    readout: string
    isPhotoBase?: boolean
    parcelTintColor?: ReturnType<typeof rgb> | null
    forceParcelTint?: boolean
    fallbackBadges?: string[]
    zkgjiFeatures?: ZkgjiVectorFeature[]
  }[] = [
    {
      id: "dof",
      title: "Karta 1: Situacija — Ortofoto DOF025 in katastrski načrt (GURS)",
      img: dofImage,
      bbox: options?.dofBbox ?? atlasBbox,
      overlayBadge: `Parcela ${elaborate.parcel.parcelNumber} · k. o. ${elaborate.parcel.koName}`,
      legend:
        "Ortofoto DOF025 (GURS) · meja parcele (GURS KN) · tlorisi stavb · največji včrtani pravokotnik.",
      readout: `Parcela ${elaborate.parcel.parcelNumber}, k. o. ${elaborate.parcel.koName} (${String(elaborate.parcel.koId)}) · uradna površina ${formatAreaM2(elaborate.parcel.areaOfficialM2)} · urejenost meje: ${formatBoundaryStatusLabelSl(elaborate.parcel.boundaryStatus)}.`,
      isPhotoBase: true,
    },
    {
      id: "nrp",
      title: "Karta 2: Namenska raba prostora (MNVP NRP_OPN in EUP)",
      img: nrpImg,
      bbox: atlasBbox,
      overlayBadge: `${options?.opnEupCode ? `EUP ${options.opnEupCode}` : "EUP v preverjanju"} · ${summary.nrpSplit[0]?.code ?? "NRP"}`,
      legend:
        "Sloj namenske rabe prostora MNVP PIS (EPSG:3794) · meja obravnavane parcele.",
      readout: `${options?.opnEupCode ? `EUP ${options.opnEupCode}${options.opnEupName ? ` (${options.opnEupName})` : ""} · ` : ""}${nrpReadout}`,
      parcelTintColor: rgb(0.84, 0.48, 0.22),
      forceParcelTint:
        !nrpImg ||
        (options?.atlasSnapshots?.nrpPngBytes?.byteLength ?? 0) < 15_000,
      fallbackBadges: [
        options?.opnEupCode
          ? `EUP: ${options.opnEupCode}`
          : "NRP vektorski prikaz",
        summary.nrpSplit[0]
          ? `${summary.nrpSplit[0].code} (${formatDecimalSI(summary.nrpSplit[0].pct, 0)} %)`
          : "NRP ni v bazi",
      ],
    },
    {
      id: "drsv",
      title:
        "Karta 3: Poplavna nevarnost, vodovarstvena območja in plazovitost (DRSV / GeoZS)",
      img: drsvImg,
      extraImgs: drsvExtraImgs.filter((im): im is PDFImage => im !== null),
      bbox: atlasBbox,
      overlayBadge:
        drsvHazards.length > 0
          ? `DRSV / GeoZS: ${String(drsvHazards.length)} slojev`
          : "DRSV / GeoZS: brez aktivnih prekrivanj",
      legend:
        "DRSV opozorilna karta poplav · vodovarstvena območja · GeoZS plazovi · meja parcele (EPSG:3794).",
      readout: drsvReadout,
      parcelTintColor: drsvHazards.some((h) => h.severityRank >= 2)
        ? rgb(0.78, 0.25, 0.16)
        : rgb(0.18, 0.52, 0.72),
      fallbackBadges:
        drsvHazards.length > 0
          ? drsvHazards
              .slice(0, 2)
              .map((h) => cleanHazardLabel(undefined, h.labelSl))
          : ["Brez zaznanih prekrivanj DRSV / GeoZS"],
    },
    {
      id: "regimes",
      title:
        "Karta 4: Varovani režimi in kulturna dediščina (GURS OMEJITVE in ZVKD eVRD)",
      img: regimesImg,
      extraImgs: regimesExtraImgs.filter((im): im is PDFImage => im !== null),
      bbox: atlasBbox,
      overlayBadge: regimesReadout
        ? "Zaznani varstveni režimi"
        : "Brez zaznanih varstvenih režimov",
      legend:
        "Vodovarstvena in zavarovana območja (VVO, ZON) · kulturna dediščina (eVRD) · meja parcele (EPSG:3794).",
      readout:
        regimesReadout ||
        "Na parceli v evidencah varovanih režimov in eVRD ni zaznanih omejitev.",
      parcelTintColor: regimesReadout
        ? rgb(0.16, 0.48, 0.76)
        : rgb(0.45, 0.55, 0.48),
      fallbackBadges: regimesReadout
        ? [
            vvoLabel ? `VVO: ${vvoLabel}` : null,
            heritageList.length > 0
              ? `eVRD (${String(heritageList.length)})`
              : null,
            naturaActive ? "Natura 2000" : null,
          ].filter((b): b is string => Boolean(b))
        : ["Brez varstvenih režimov in eVRD"],
    },
    {
      id: "zkgji",
      title: "Karta 5: Gospodarska javna infrastruktura (GURS ZKGJI)",
      img: zkgjiImg,
      bbox: atlasBbox,
      overlayBadge: `ZKGJI priključki: ${String(elaborate.utilities.length)}`,
      legend:
        "GURS ZKGJI (modra = vodovod, rjava = kanalizacija, rdeča = elektrika, siva = cesta, zlata = plin) · meja parcele.",
      readout: zkgjiReadout,
      zkgjiFeatures: zkgjiVectorFeatures,
      fallbackBadges:
        zkgjiVectorFeatures.length === 0
          ? ["Shematski prikaz bližine (glej preglednico spodaj)"]
          : undefined,
    },
  ]

  for (const card of atlasCards) {
    page = doc.addPage([pageWidth, pageHeight])
    y = pageHeight - 66
    drawHeading(card.title)
    const atlasMapH = 400
    page.drawRectangle({
      x: margin,
      y: y - atlasMapH,
      width: maxWidth,
      height: atlasMapH,
      borderColor: borderGray,
      borderWidth: 0.9,
      color: warmBg,
    })
    drawCadSitePlan(
      page,
      summary,
      { regular, bold },
      margin,
      y - atlasMapH,
      maxWidth,
      atlasMapH,
      card.img,
      card.bbox,
      accentColor,
      {
        extraOverlayImages: card.extraImgs,
        zkgjiFeatures: card.zkgjiFeatures,
        fallbackBadges: card.fallbackBadges,
        isPhotoBase: card.isPhotoBase,
        parcelTintColor: card.parcelTintColor,
        forceParcelTint: card.forceParcelTint,
      }
    )
    page.drawRectangle({
      x: margin + 10,
      y: y - 26,
      width: 248,
      height: 17,
      color: rgb(1, 1, 1),
      borderColor: borderGray,
      borderWidth: 0.6,
      opacity: 0.92,
    })
    page.drawText(sanitizePdfText(card.overlayBadge), {
      x: margin + 15,
      y: y - 20.5,
      size: 7.3,
      font: bold,
      color: card.img ? accentColor : textMuted,
    })
    y -= atlasMapH + 14
    drawLine(`Legenda: ${card.legend}`, { size: 8.2, color: textMuted })
    y -= 6

    if (card.id === "zkgji") {
      const zkgjiRows = (
        [
          "water",
          "wastewater",
          "electricity",
          "road",
          "gas",
          "telecom",
        ] as const
      ).map((k) => {
        const match = elaborate.utilities.find((u) => u.kind === k)
        const geomDistM = computeMinPolygonToPolylinesDistM(
          parcelRingsForGeom,
          zkgjiVectorFeatures,
          k
        )
        const resolvedDistM =
          match?.nearestDistanceM !== null &&
          match?.nearestDistanceM !== undefined
            ? match.nearestDistanceM
            : geomDistM

        const distText =
          resolvedDistM !== null
            ? resolvedDistM <= 0.5
              ? "na parceli"
              : `~${String(Math.round(resolvedDistM))} m`
            : match
              ? "v bližini"
              : "ni zaznano"

        return {
          label: UTILITY_LABEL_SL[k] ?? k,
          dist: distText,
          operator: match?.operator ?? "—",
          detected: Boolean(match) || geomDistM !== null,
        }
      })
      const tblH = 22 + zkgjiRows.length * 14
      ensureSpace(tblH + 8)
      page.drawRectangle({
        x: margin,
        y: y - tblH,
        width: maxWidth,
        height: tblH,
        color: warmBg,
        borderColor: borderGray,
        borderWidth: 0.8,
      })
      page.drawText("PREGLEDNICA ODDALJENOSTI ZKGJI", {
        x: margin + 10,
        y: y - 14,
        size: 7.6,
        font: bold,
        color: accentColor,
      })
      let ty = y - 29
      for (const row of zkgjiRows) {
        page.drawText(row.label, {
          x: margin + 10,
          y: ty,
          size: 8.1,
          font: bold,
          color: textDark,
        })
        page.drawText(row.dist, {
          x: margin + 195,
          y: ty,
          size: 8.1,
          font: row.detected ? bold : regular,
          color: row.detected ? GP_PDF_PALETTE.green : textMuted,
        })
        page.drawText(sanitizePdfText(row.operator).slice(0, 42), {
          x: margin + 285,
          y: ty,
          size: 7.9,
          font: regular,
          color: textMuted,
        })
        ty -= 14
      }
      y -= tblH + 8
    }

    if (card.id !== "zkgji") {
      const readoutLines = wrapText(
        card.readout,
        regular,
        8.6,
        maxWidth - 24
      ).slice(0, 5)
      const readoutH = 26 + readoutLines.length * 12.5
      ensureSpace(readoutH + 12)
      page.drawRectangle({
        x: margin,
        y: y - readoutH,
        width: maxWidth,
        height: readoutH,
        color: GP_PDF_PALETTE.accentSoft,
        borderColor: accentColor,
        borderWidth: 0.8,
      })
      page.drawText("NA PARCELI", {
        x: margin + 12,
        y: y - 15,
        size: 7.8,
        font: bold,
        color: accentColor,
      })
      let roY = y - 29
      for (const rl of readoutLines) {
        page.drawText(rl, {
          x: margin + 12,
          y: roY,
          size: 8.6,
          font: regular,
          color: textDark,
        })
        roY -= 12.5
      }
    }
  }

  // =========================================================================
  // EXECUTIVE SECTION: PROSTORSKI KAZALNIKI IN TRŽNI OKVIR
  // =========================================================================
  const waveB = options?.parcelReport?.waveB
  page = doc.addPage([pageWidth, pageHeight])
  y = pageHeight - 66
  drawHeading("Prostorski kazalniki in tržni okvir", 80)

  const CLEAN_FORMULA_BY_KEY: Record<string, string> = {
    gradbeni_potencial:
      "Namenska raba (35) + rezerva faktorja zazidanosti (25) + včrtani pravokotnik (20) + naklon terena (10) + urejenost meje (10)",
    komunalna_dostopnost:
      "Cestni dostop (25) + komunalni vodi (30) + optično omrežje AKOS (15) + dostopnost javnih storitev (30)",
    okoljska_varnost:
      "Osnova 100 − odbitki: poplavna nevarnost (do 40) − plazovitost in naklon (do 25) − vodovarstvena območja (do 15) − narava in dediščina (do 10) − radon (do 10)",
  }

  // 3 Composite Index Score Cards (0–100)
  const defaultIndices = [
    {
      titleSl: "Gradbeni potencial",
      score: null as number | null,
      coveragePct: 0,
      formulaSl: CLEAN_FORMULA_BY_KEY.gradbeni_potencial!,
    },
    {
      titleSl: "Komunalna opremljenost in dostopnost",
      score: null as number | null,
      coveragePct: 0,
      formulaSl: CLEAN_FORMULA_BY_KEY.komunalna_dostopnost!,
    },
    {
      titleSl: "Okoljska varnost",
      score: null as number | null,
      coveragePct: 0,
      formulaSl: CLEAN_FORMULA_BY_KEY.okoljska_varnost!,
    },
  ]
  const indicesToRender =
    waveB && waveB.compositeIndices.length > 0
      ? waveB.compositeIndices.slice(0, 3).map((idx) => ({
          titleSl: idx.titleSl,
          score: idx.score as number | null,
          coveragePct: idx.coveragePct,
          formulaSl: CLEAN_FORMULA_BY_KEY[idx.key] ?? idx.formulaSl,
        }))
      : defaultIndices

  const idxGap = 10
  const idxW = (maxWidth - idxGap * 2) / 3
  const idxH = 64
  ensureSpace(idxH + 10)
  for (const [cIdx, item] of indicesToRender.entries()) {
    const cx = margin + cIdx * (idxW + idxGap)
    page.drawRectangle({
      x: cx,
      y: y - idxH,
      width: idxW,
      height: idxH,
      color: GP_PDF_PALETTE.white,
      borderColor: borderGray,
      borderWidth: 0.8,
    })
    page.drawRectangle({
      x: cx,
      y: y - 3,
      width: idxW,
      height: 3,
      color: accentColor,
    })
    const titleLines = wrapText(item.titleSl, bold, 7.6, idxW - 16).slice(0, 2)
    for (const [tIdx, tl] of titleLines.entries()) {
      page.drawText(tl, {
        x: cx + 8,
        y: y - 14 - tIdx * 9,
        size: 7.6,
        font: bold,
        color: GP_PDF_PALETTE.muted,
      })
    }
    const hasTwoTitleLines = titleLines.length > 1
    const scoreText =
      item.score !== null ? `${String(item.score)} / 100` : "ni izračunano"
    page.drawText(scoreText, {
      x: cx + 8,
      y: y - (hasTwoTitleLines ? 37 : 31),
      size: 12,
      font: bold,
      color: item.score !== null ? textDark : textMuted,
    })
    const covText =
      item.score !== null
        ? `Pokritost podatkov: ${String(item.coveragePct)} %`
        : "Podatki v pripravi"
    page.drawText(covText, {
      x: cx + 8,
      y: y - (hasTwoTitleLines ? 52 : 46),
      size: 7.2,
      font: regular,
      color: textMuted,
    })
  }
  y -= idxH + 8

  for (const item of indicesToRender) {
    drawLine(`• ${item.titleSl}: ${item.formulaSl}`, {
      size: 7.6,
      lineStep: 10.2,
      color: textMuted,
      indent: 4,
    })
  }
  y -= 2

  const execLineOpts = { size: 8.2, lineStep: 11.2 }

  // Inscribed rectangle clarification (full parcel vs free of buildings)
  if (
    elaborate.geometry.maxInscribedRectWM !== null &&
    elaborate.geometry.maxInscribedRectHM !== null
  ) {
    drawLine(
      `• Največji včrtani pravokotnik (v celotno parcelno mejo): ${formatDecimalSI(elaborate.geometry.maxInscribedRectWM, 1)} m × ${formatDecimalSI(elaborate.geometry.maxInscribedRectHM, 1)} m (${formatDecimalSI(elaborate.geometry.maxInscribedRectAreaM2 ?? 0, 1)} m²).`,
      { ...execLineOpts, isBold: true }
    )
    if (freeInscribedRect) {
      drawLine(
        `• Prosti včrtani pravokotnik (zunaj obstoječih stavb): ${formatDecimalSI(freeInscribedRect.widthM, 1)} m × ${formatDecimalSI(freeInscribedRect.heightM, 1)} m (${formatDecimalSI(freeInscribedRect.areaM2, 1)} m²).`,
        { ...execLineOpts, indent: 8 }
      )
    }
  }

  // GURS REN / ETN Valuation Reference
  if (waveB?.landValueBand) {
    const lv = waveB.landValueBand
    const areaBase = elaborate.parcel.areaOfficialM2 || 1
    const medianPerM2 = lv.medianEur / areaBase
    drawLine(
      `• Tržna referenca (GURS ETN, n ≥ 5): ${formatDecimalSI(lv.p25Eur, 0)} € – ${formatDecimalSI(lv.p75Eur, 0)} € (mediana ${formatDecimalSI(lv.medianEur, 0)} €, tj. ~${formatDecimalSI(medianPerM2, 0)} €/m², faktor ${formatDecimalSI(lv.adjustmentFactor, 2)}). ${lv.disclaimerSl}.`,
      { ...execLineOpts, isBold: true }
    )
  } else if (
    waveB?.valuationRen &&
    waveB.valuationRen.generalizedValueEur !== null
  ) {
    const ren = waveB.valuationRen
    const genValEur = waveB.valuationRen.generalizedValueEur
    const m2Str =
      ren.valueEurM2 !== null
        ? ` (${formatDecimalSI(ren.valueEurM2, 0)} €/m²)`
        : ""
    drawLine(
      `• Vrednostna referenca (${ren.labelSl}): ${formatDecimalSI(genValEur, 0)} €${m2Str}${ren.valuationZone ? `, cona ${ren.valuationZone}` : ""}, vir: ${ren.sourceAttribution}.`,
      { ...execLineOpts, isBold: true }
    )
  } else {
    drawLine(
      "• Vrednostna referenca (GURS REN / ETN €/m²): Podatki množičnega vrednotenja GURS REN oz. primerljivih poslov ETN (n ≥ 5) za to parcelo trenutno niso na voljo v lokalnem sloju.",
      { ...execLineOpts, color: textMuted }
    )
  }

  // LiDAR / Solar Potential
  if (waveB?.lidarSolar) {
    const ls = waveB.lidarSolar
    drawLine(
      `• LiDAR / sončni potencial: naklon >15 %: ${ls.slopeGt15Pct ?? "—"} %, >25 %: ${ls.slopeGt25Pct ?? "—"} %, strešni PV potencial: ${ls.estimatedRoofPvKwp ?? "—"} kWp${ls.estimatedAnnualYieldKwh ? ` (${formatDecimalSI(ls.estimatedAnnualYieldKwh, 0)} kWh/leto)` : ""}.`,
      execLineOpts
    )
  } else {
    drawLine(
      `• LiDAR / sončni potencial: povprečni naklon terena ${elaborate.terrain.slopeDeg !== null ? `${formatDecimalSI(elaborate.terrain.slopeDeg, 1)}°` : "ni podatka"} · podrobna analiza sončnega obsevanja (LiDAR) ni na voljo v trenutnem naboru.`,
      { ...execLineOpts, color: textMuted }
    )
  }

  // AKOS / GTFS Accessibility & Road Access
  if (
    waveB?.accessibility &&
    waveB.accessibility.transitWalkMin !== null &&
    waveB.accessibility.transitWalkMin !== undefined
  ) {
    const acc = waveB.accessibility
    const walkMin = waveB.accessibility.transitWalkMin
    const modeLabel = acc.transitMode
      ? (TRANSIT_MODE_LABEL_SL[acc.transitMode] ?? acc.transitMode)
      : "JPP"
    drawLine(
      `• AKOS / GTFS dostopnost: ${acc.nearestTransitStopName ?? "postajališče"} (${modeLabel}, ${formatDecimalSI(walkMin, 1)} min peš${acc.dailyDepartures ? `, ${String(acc.dailyDepartures)} odhodov/dan` : ""}).`,
      execLineOpts
    )
  } else {
    drawLine(
      "• AKOS / GTFS dostopnost: Podatki o najbližjem postajališču javnega potniškega prometa (GTFS) in AKOS pokritosti za to parcelo niso na voljo.",
      { ...execLineOpts, color: textMuted }
    )
  }

  if (waveB?.knockoutFlags && waveB.knockoutFlags.length > 0) {
    drawLine(
      `• Izključitvene omejitve: ${waveB.knockoutFlags.map((f) => f.labelSl).join("; ")}`,
      { ...execLineOpts, isBold: true }
    )
  }
  if (waveB?.buildableHeadroom) {
    const bh = waveB.buildableHeadroom
    drawLine(
      `• Preostali dovoljeni tloris: ${bh.remainingFootprintM2 !== null ? formatAreaM2(bh.remainingFootprintM2) : "—"} · Preostali BTP: ${bh.remainingGfaM2 !== null ? formatAreaM2(bh.remainingGfaM2) : "—"}`,
      execLineOpts
    )
  }
  if (waveB?.roadAccess) {
    const ra = waveB.roadAccess
    const catLabel = ROAD_CATEGORY_LABEL_SL[ra.roadCategory] ?? ra.roadCategory
    const cautionText =
      ra.roadCategory === "brez_neposrednega_stika"
        ? " — Opozorilo: potrebna služnost dostopa"
        : ""
    drawLine(
      `• Javni cestni stik (GURS RPE): ${catLabel}${ra.roadName ? ` (${ra.roadName})` : ""}${ra.directPublicRoadFrontageM !== null ? `, dolžina stika ${formatDecimalSI(ra.directPublicRoadFrontageM, 1)} m` : ""}${ra.nearestPublicRoadM !== null ? `, najbližja javna cesta ${formatDecimalSI(ra.nearestPublicRoadM, 1)} m` : ""}${cautionText}.`,
      execLineOpts
    )
  }
  if (waveB?.spatialActs && waveB.spatialActs.length > 0) {
    for (const act of waveB.spatialActs) {
      drawLine(
        `• Veljavni prostorski akt (${act.actType} ${act.actCode}): ${act.actTitle} — status: ${act.status}${act.intersectSharePct !== null ? `, delež ${formatDecimalSI(act.intersectSharePct, 1)} %` : ""}${act.uradniListRef ? ` (${act.uradniListRef})` : ""}.`,
        execLineOpts
      )
    }
  }
  if (waveB?.utilityConnectionBand) {
    const uc = waveB.utilityConnectionBand
    drawLine(
      `• Okvirna ocena komunalnih priključkov (ZKGJI): ${formatDecimalSI(uc.totalMinEur, 0)} € – ${formatDecimalSI(uc.totalMaxEur, 0)} €${uc.komunalnoNeopremljeno ? " (Komunalno neopremljeno)" : ""}. ${uc.disclaimerSl}.`,
      execLineOpts
    )
  }

  // Running Header & Footer across all content pages (Pages 2..N)
  const pages = doc.getPages()
  const totalPages = pages.length
  const runningBrand =
    brand.mode === "white_label"
      ? sanitizePdfText(brand.displayName || "Partner")
      : "geopodatki.si"

  for (let idx = 1; idx < totalPages; idx += 1) {
    const p = pages[idx]!
    let headerTextX = margin
    if (brand.mode !== "white_label") {
      drawGeopodatkiVectorLogo(p, margin, pageHeight - 31, {
        markOnly: true,
        markSize: 10,
        accentColor,
      })
      headerTextX = margin + 14
    }
    const eidText = `EID: ${elaborate.parcel.eid}`
    const eidW = regular.widthOfTextAtSize(eidText, 7.5)
    const headerMaxW = pageWidth - margin - headerTextX - eidW - 12
    const headerLeftText = sanitizePdfText(
      `${runningBrand} · k. o. ${elaborate.parcel.koName} / parcela ${elaborate.parcel.parcelNumber}`
    )
    const headerLines = wrapTextToWidth(
      headerLeftText,
      bold,
      7.5,
      headerMaxW
    ).slice(0, 2)
    drawWrappedLines(p, headerLines, {
      x: headerTextX,
      topY: pageHeight - 22,
      font: bold,
      size: 7.5,
      lineHeight: 9.5,
      color: textMuted,
    })
    p.drawText(eidText, {
      x: pageWidth - margin - eidW,
      y: pageHeight - 22,
      size: 7.5,
      font: regular,
      color: textMuted,
    })
    p.drawLine({
      start: { x: margin, y: pageHeight - 36 },
      end: { x: pageWidth - margin, y: pageHeight - 36 },
      thickness: 0.5,
      color: borderGray,
    })

    p.drawLine({
      start: { x: margin, y: 36 },
      end: { x: pageWidth - margin, y: 36 },
      thickness: 0.5,
      color: borderGray,
    })
    p.drawText(`Datum: ${dateOnlySl}`, {
      x: margin,
      y: 23,
      size: 7.5,
      font: regular,
      color: textMuted,
    })
    const pageFooterText = `Stran ${String(idx + 1)} od ${String(totalPages)}`
    const pageFooterW = bold.widthOfTextAtSize(pageFooterText, 7.5)
    p.drawText(pageFooterText, {
      x: pageWidth - margin - pageFooterW,
      y: 23,
      size: 7.5,
      font: bold,
      color: textMuted,
    })
  }

  const pdfBytes = await doc.save()
  const contentHash = createHash("sha256")
    .update(fallback.contentHash)
    .update(brand.mode)
    .update(brand.displayName ?? "")
    .update("v2")
    .digest("hex")

  return { pdfBytes, contentHash }
}

/**
 * S52.2 Composable 3-Pass PDF v4 Entrypoint with content-addressed cadastre.report_cache.
 */
export async function buildReportPdfV4(
  input: ReportV4Input,
  options?: {
    cacheDb?: ReportCacheSqlClient | null
    artifactKeyPrefix?: string
    branding?: PdfWhiteLabelBranding | null
  }
): Promise<
  PdfV4BuildResult & { cacheHit: boolean; cachedArtifactKey: string | null }
> {
  const fonts = await loadFontBytes()
  if (!fonts) {
    throw new Error("DejaVuSans font bytes not found for PDF v4 rendering")
  }

  const effectiveInput: ReportV4Input =
    options?.branding && !input.branding
      ? { ...input, branding: options.branding }
      : input

  const { sections } = buildReportV4Sections(effectiveInput)
  const cacheKey = buildReportV4CacheKey(
    effectiveInput,
    sections.map((s) => s.id)
  )
  const existing = await lookupReportCache(options?.cacheDb, cacheKey)

  const rendered = await renderReportPdfV4(effectiveInput, fonts)

  const artifactKey =
    existing?.artifactKey ??
    `${options?.artifactKeyPrefix ?? "reports/v4"}/${input.subjectKey}/${rendered.contentHash.slice(0, 16)}.pdf`

  if (!existing && options?.cacheDb) {
    await upsertReportCache(
      options.cacheDb,
      cacheKey,
      artifactKey,
      rendered.contentHash
    )
  }

  return {
    ...rendered,
    cacheHit: existing !== null,
    cachedArtifactKey: artifactKey,
  }
}
