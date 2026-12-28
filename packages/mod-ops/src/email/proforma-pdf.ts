import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

import fontkit from "@pdf-lib/fontkit"
import { PDFDocument, rgb, type PDFFont } from "pdf-lib"

import { formatRfReferenceDisplay } from "../commands/create-checkout-order.js"
import {
  ANNUAL_BUSINESS_RATE_CARD,
  BUSINESS_RATE_CARD,
  CONSUMER_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  PREPAID_PRO_SEPA_OPTION,
  SUBSCRIBER_TOPUP_OPTIONS,
} from "../pricing/catalog.js"

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 48
const HEADER_RULE_Y_OFFSET = 76

const TERRACOTTA = rgb(0.784, 0.263, 0.102) // #C8431A
const INK = rgb(0.067, 0.094, 0.153) // #111827
const MUTED = rgb(0.353, 0.396, 0.44) // #5A6570
const LINE = rgb(0.898, 0.906, 0.922) // #E5E7EB
const TABLE_HEADER_BG = rgb(0.976, 0.98, 0.984) // #F9FAFB
const WHITE = rgb(1, 1, 1)

let cachedFontPair: null | undefined | { regular: Uint8Array; bold: Uint8Array }
let cachedLogoPngBytes: null | undefined | Uint8Array

function loadLogoPngBytes(): null | Uint8Array {
  if (cachedLogoPngBytes !== undefined) return cachedLogoPngBytes
  const candidates = [
    path.resolve(process.cwd(), "assets/geopodatki-logo.png"),
    path.resolve(process.cwd(), "packages/mod-ops/assets/geopodatki-logo.png"),
    path.resolve(
      process.cwd(),
      "../../packages/mod-ops/assets/geopodatki-logo.png"
    ),
    path.resolve(process.cwd(), "public/images/geopodatki-logo.png"),
    path.resolve(process.cwd(), "apps/ui/public/images/geopodatki-logo.png"),
  ]
  for (const p of candidates) {
    if (existsSync(p)) {
      cachedLogoPngBytes = new Uint8Array(readFileSync(p))

      return cachedLogoPngBytes
    }
  }
  cachedLogoPngBytes = null

  return null
}

function loadDejaVuFontBytes(): null | {
  regular: Uint8Array
  bold: Uint8Array
} {
  if (cachedFontPair !== undefined) return cachedFontPair
  const dirs = [
    path.resolve(process.cwd(), "public/fonts"),
    path.resolve(process.cwd(), "apps/ui/public/fonts"),
    path.resolve(process.cwd(), "../../apps/ui/public/fonts"),
    "/usr/share/fonts/truetype/dejavu",
  ]
  for (const dir of dirs) {
    const regPath = path.join(dir, "DejaVuSans.ttf")
    const boldPath = path.join(dir, "DejaVuSans-Bold.ttf")
    if (existsSync(regPath) && existsSync(boldPath)) {
      cachedFontPair = {
        regular: new Uint8Array(readFileSync(regPath)),
        bold: new Uint8Array(readFileSync(boldPath)),
      }

      return cachedFontPair
    }
  }
  cachedFontPair = null

  return null
}

/** Formats an IBAN into uppercase 4-character groups with NBSP (`LT06\u00A03250\u00A00862\u00A00796\u00A03485`). */
export function formatIbanDisplay(iban: string): string {
  return iban
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .replaceAll(/(.{4})(?=.)/g, "$1\u{00A0}")
}

/** Normalizes dotted Slovenian dates (`4.1.2027` or `04.01.2027` -> `4. 1. 2027`) and ISO `YYYY-MM-DD`. */
export function formatDateSlDisplay(value: string): string {
  const trimmed = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(trimmed)
  if (iso) {
    return `${Number(iso[3])}. ${Number(iso[2])}. ${iso[1]}`
  }
  const m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\.?$/.exec(trimmed)
  if (!m) return trimmed

  return `${Number(m[1])}. ${Number(m[2])}. ${m[3]}`
}

function formatEur(cents: number, unicode: boolean): string {
  const num = (Math.max(0, cents) / 100).toFixed(2).replace(".", ",")

  return unicode ? `${num} €` : `${num} EUR`
}

export interface BillingDocumentLineItem {
  labelSl: string
  qty?: number
  unitLabelSl?: string
  unitAmountEur: number
}

export interface BillingDocumentInput {
  kind: "proforma" | "invoice"
  /** `PR-YYYY-NNNNNN` (proforma) or invoice number, e.g. `R-2026-000001`. */
  documentNumber: string
  orderId: string
  orderShortId: string
  issuedAtSl?: string
  dueAtSl?: string | null
  sellerName?: string
  sellerDetailSl?: string
  buyerName?: string
  buyerEmail?: string
  buyerAddress?: string
  buyerPostalCode?: string
  buyerCity?: string
  buyerTaxNumber?: string
  reference: string
  iban?: string
  bic?: string
  items: BillingDocumentLineItem[]
  amountEurCents: number
  epcQrPng?: Uint8Array
  graceNoteSl?: string
  isTestMode?: boolean
  /** Payment method on the order (e.g. `"card"`, `"stripe"`, `"bank_transfer"`, `"sepa"`). */
  paymentMethod?: string | null
  /** True when the order has already been settled (paid). */
  isPaid?: boolean
}

/**
 * Derives a sequential `PR-YYYY-NNNNNN` proforma number from the order's ISO
 * 11649 `RF<cc><YYYY><NNNNNN>` reference (backed by the monotonic
 * `ops.payment_reference_seq`), falling back to a deterministic hex suffix.
 */
export function proformaNumberFromReference(
  reference: string,
  fallbackOrderId: string,
  issuedOn: Date = new Date()
): string {
  const rf = /^RF\d{2}(\d{4})(\d{6})$/.exec(
    reference.replaceAll(/\s+/g, "").toUpperCase()
  )
  if (rf) return `PR-${rf[1]}-${rf[2]}`
  const hex = fallbackOrderId
    .replaceAll(/[^0-9A-Fa-f]/g, "")
    .toUpperCase()
    .slice(-6)
    .padStart(6, "0")

  return `PR-${String(issuedOn.getFullYear())}-${hex}`
}

/** Canonical Slovenian line-item label for a known SKU ("paketna enota"). */
export function lookupSkuLabelSl(sku: string | null | undefined): string {
  if (!sku) return "Celoten paket"
  for (const card of [
    CONSUMER_RATE_CARD,
    CREDIT_PACK_RATE_CARD,
    BUSINESS_RATE_CARD,
    ANNUAL_BUSINESS_RATE_CARD,
  ]) {
    const entry = card.find((c) => c.sku === sku)
    if (entry) return entry.nameSl
  }
  if (Object.hasOwn(SUBSCRIBER_TOPUP_OPTIONS, sku)) {
    return SUBSCRIBER_TOPUP_OPTIONS[
      sku as keyof typeof SUBSCRIBER_TOPUP_OPTIONS
    ].nameSl
  }
  if (sku === PREPAID_PRO_SEPA_OPTION.sku) return PREPAID_PRO_SEPA_OPTION.nameSl

  return "Celoten paket"
}

function wrapLines(
  font: PDFFont,
  text: string,
  maxWidth: number,
  size: number
): string[] {
  const out: string[] = []
  let current = ""
  for (const word of text.split(/\s+/)) {
    const candidate = current === "" ? word : `${current} ${word}`
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate
    } else {
      if (current !== "") out.push(current)
      current = word
    }
  }
  if (current !== "") out.push(current)

  return out
}

export async function buildBillingDocumentPdf(
  input: BillingDocumentInput
): Promise<{ pdfBytes: Uint8Array }> {
  const doc = await PDFDocument.create()
  const fontBytes = loadDejaVuFontBytes()
  if (!fontBytes) {
    throw new Error(
      "Missing DejaVuSans.ttf / DejaVuSans-Bold.ttf font files required for Unicode proforma PDF generation."
    )
  }
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(fontBytes.regular)
  const fontBold = await doc.embedFont(fontBytes.bold)
  const isUnicode = true
  const txt = (s: string): string => s
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])

  // B&W-first header: pure white background, `ge◎podatki` brand mark top-left,
  // document title top-right, and a single thin terracotta accent rule beneath.
  page.drawRectangle({
    x: 0,
    y: 0,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    color: WHITE,
  })

  const logoBytes = loadLogoPngBytes()
  let brandPng = null
  if (logoBytes) {
    try {
      brandPng = await doc.embedPng(logoBytes)
    } catch {
      brandPng = null
    }
  }

  const brandSize = 16
  const brandY = PAGE_HEIGHT - 56
  if (brandPng) {
    const dims = brandPng.scale(1)
    const maxH = 22
    const scale = Math.min(
      maxH / Math.max(1, dims.height),
      132 / Math.max(1, dims.width)
    )
    const lw = dims.width * scale
    const lh = dims.height * scale
    page.drawImage(brandPng, {
      x: MARGIN,
      y: brandY - 5,
      width: lw,
      height: lh,
    })
  } else {
    const geWidth = fontBold.widthOfTextAtSize("ge", brandSize)
    page.drawText(txt("ge"), {
      x: MARGIN,
      y: brandY,
      size: brandSize,
      font: fontBold,
      color: INK,
    })

    // Vector-drawn terracotta target `◎` mark fallback between `ge` and `podatki`
    const markRadius = 5.4
    const markCenterX = MARGIN + geWidth + markRadius + 1.4
    const markCenterY = brandY + 4.9
    page.drawCircle({
      x: markCenterX,
      y: markCenterY,
      size: markRadius,
      borderColor: TERRACOTTA,
      borderWidth: 1.6,
    })
    page.drawCircle({
      x: markCenterX,
      y: markCenterY,
      size: 2.1,
      color: TERRACOTTA,
    })

    page.drawText(txt("podatki"), {
      x: markCenterX + markRadius + 1.4,
      y: brandY,
      size: brandSize,
      font: fontBold,
      color: INK,
    })
  }

  const docTitle = input.kind === "proforma" ? "PREDRAČUN" : "RAČUN"
  const docTitleSize = 20
  const docTitleWidth = fontBold.widthOfTextAtSize(docTitle, docTitleSize)
  page.drawText(txt(docTitle), {
    x: PAGE_WIDTH - MARGIN - docTitleWidth,
    y: brandY - 1,
    size: docTitleSize,
    font: fontBold,
    color: INK,
  })

  const ruleY = PAGE_HEIGHT - HEADER_RULE_Y_OFFSET
  page.drawLine({
    start: { x: MARGIN, y: ruleY },
    end: { x: PAGE_WIDTH - MARGIN, y: ruleY },
    thickness: 1.2,
    color: TERRACOTTA,
  })

  let y = ruleY - 26

  const drawLabelValue = (label: string, value: string | null | undefined) => {
    if (!value) return
    page.drawText(txt(label), {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: MUTED,
    })
    page.drawText(txt(value), {
      x: MARGIN + 92,
      y,
      size: 8.5,
      font: fontBold,
      color: INK,
    })
    y -= 14
  }

  drawLabelValue("Številka", input.documentNumber)
  drawLabelValue(
    "Datum izdaje",
    input.issuedAtSl ? formatDateSlDisplay(input.issuedAtSl) : null
  )
  if (input.kind === "proforma") {
    drawLabelValue(
      "Rok plačila",
      input.dueAtSl ? formatDateSlDisplay(input.dueAtSl) : null
    )
  }

  const sellerName = input.sellerName ?? "ECO-VIVO d.o.o."
  const sellerDetail = (
    input.sellerDetailSl ??
    "Krakovska ulica 35, 1000 Ljubljana · Matična št.: 3955109000 · Davčna št.: 41827295 · podpora@geopodatki.si · geopodatki.si"
  ).replaceAll(/\b(41827295)\.(?=\s|$|·)/g, "$1")
  const trimmedBuyerName = input.buyerName?.trim() || ""
  const trimmedBuyerEmail = input.buyerEmail?.trim() || ""
  const buyerLine = trimmedBuyerName || trimmedBuyerEmail || "Kupec"
  const buyerPostalCity = [
    input.buyerPostalCode?.trim() || "",
    input.buyerCity?.trim() || "",
  ]
    .filter(Boolean)
    .join(" ")
  const buyerDetailLines = (
    trimmedBuyerName
      ? [
          input.buyerAddress?.trim() || "",
          buyerPostalCity,
          input.buyerTaxNumber?.trim()
            ? `Davčna št.: ${input.buyerTaxNumber.trim()}`
            : "",
        ]
      : [
          input.buyerTaxNumber?.trim()
            ? `Davčna št.: ${input.buyerTaxNumber.trim()}`
            : "",
        ]
  ).filter(Boolean)

  const blockY = y - 8
  page.drawText(txt("Izdajatelj"), {
    x: MARGIN,
    y: blockY,
    size: 8,
    font,
    color: MUTED,
  })
  page.drawText(txt(sellerName), {
    x: MARGIN,
    y: blockY - 14,
    size: 9.5,
    font: fontBold,
    color: INK,
  })
  let sellerRowY = blockY - 28
  for (const line of wrapLines(font, txt(sellerDetail), 240, 8)) {
    page.drawText(line, {
      x: MARGIN,
      y: sellerRowY,
      size: 8,
      font,
      color: MUTED,
    })
    sellerRowY -= 11
  }

  page.drawText(txt(input.kind === "proforma" ? "Kupec" : "Prejemnik"), {
    x: MARGIN + 300,
    y: blockY,
    size: 8,
    font,
    color: MUTED,
  })
  page.drawText(txt(buyerLine), {
    x: MARGIN + 300,
    y: blockY - 14,
    size: 9.5,
    font: fontBold,
    color: INK,
  })
  let buyerRowY = blockY - 28
  for (const detailLine of buyerDetailLines) {
    for (const wrapped of wrapLines(font, txt(detailLine), 199, 8)) {
      page.drawText(wrapped, {
        x: MARGIN + 300,
        y: buyerRowY,
        size: 8,
        font,
        color: MUTED,
      })
      buyerRowY -= 11
    }
  }

  // Line items table header
  y = Math.min(sellerRowY, buyerRowY, blockY - 52) - 14
  page.drawRectangle({
    x: MARGIN,
    y: y - 4,
    width: PAGE_WIDTH - 2 * MARGIN,
    height: 18,
    color: TABLE_HEADER_BG,
  })
  page.drawLine({
    start: { x: MARGIN, y: y + 14 },
    end: { x: PAGE_WIDTH - MARGIN, y: y + 14 },
    thickness: 0.7,
    color: LINE,
  })
  page.drawLine({
    start: { x: MARGIN, y: y - 4 },
    end: { x: PAGE_WIDTH - MARGIN, y: y - 4 },
    thickness: 0.7,
    color: LINE,
  })
  page.drawText("Opis", {
    x: MARGIN + 4,
    y,
    size: 8,
    font: fontBold,
    color: INK,
  })
  page.drawText("Kol.", {
    x: MARGIN + 300,
    y,
    size: 8,
    font: fontBold,
    color: INK,
  })
  page.drawText("Enota", {
    x: MARGIN + 338,
    y,
    size: 8,
    font: fontBold,
    color: INK,
  })
  page.drawText("Cena", {
    x: MARGIN + 404,
    y,
    size: 8,
    font: fontBold,
    color: INK,
  })
  page.drawText("Znesek", {
    x: MARGIN + 454,
    y,
    size: 8,
    font: fontBold,
    color: INK,
  })
  y -= 26

  const totalAmount = Math.max(0, input.amountEurCents)
  for (const item of input.items) {
    const qty = Math.max(1, Math.trunc(item.qty ?? 1))
    const unitAmount = Math.max(0, Math.round(item.unitAmountEur * 100))
    const lineTotal = unitAmount * qty
    const labelLines = wrapLines(font, txt(item.labelSl), 292, 8.5)

    for (const l of labelLines) {
      page.drawText(l, { x: MARGIN + 4, y, size: 8.5, font, color: INK })
      y -= 13
    }
    y += 4
    page.drawText(String(qty), {
      x: MARGIN + 300,
      y,
      size: 8.5,
      font,
      color: INK,
    })
    page.drawText(txt(item.unitLabelSl ?? "paketna enota"), {
      x: MARGIN + 338,
      y,
      size: 8.5,
      font,
      color: INK,
    })
    page.drawText(formatEur(unitAmount, isUnicode), {
      x: MARGIN + 404,
      y,
      size: 8.5,
      font,
      color: INK,
    })
    page.drawText(formatEur(lineTotal, isUnicode), {
      x: MARGIN + 454,
      y,
      size: 8.5,
      font: fontBold,
      color: INK,
    })
    y -= 24
  }

  // Total
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_WIDTH - MARGIN, y },
    thickness: 0.8,
    color: LINE,
  })
  y -= 24
  page.drawText(
    txt(input.kind === "proforma" ? "SKUPAJ ZA PLAČILO" : "SKUPAJ"),
    { x: MARGIN + 300, y, size: 9.5, font: fontBold, color: INK }
  )
  page.drawText(formatEur(totalAmount, isUnicode), {
    x: MARGIN + 454,
    y,
    size: 10,
    font: fontBold,
    color: TERRACOTTA,
  })
  y -= 30

  // Payment details
  const normalizedPm = (input.paymentMethod ?? "").trim().toLowerCase()
  const isPaidCardInvoice =
    input.kind === "invoice" &&
    input.isPaid !== false &&
    ["card", "stripe", "kartica"].includes(normalizedPm)

  if (isPaidCardInvoice) {
    page.drawText(txt("Status plačila"), {
      x: MARGIN,
      y,
      size: 9,
      font: fontBold,
      color: INK,
    })
    y -= 18
    page.drawText(txt("PLAČANO (kartica / Stripe)"), {
      x: MARGIN,
      y,
      size: 10,
      font: fontBold,
      color: rgb(0.086, 0.396, 0.204),
    })
    y -= 16
    page.drawText(
      txt(
        "Naročilo je v celoti plačano s plačilno kartico prek Stripe. Nadaljnje plačilo ali bančno nakazilo ni potrebno."
      ),
      {
        x: MARGIN,
        y,
        size: 8,
        font,
        color: MUTED,
      }
    )
    y -= 18
  } else {
    page.drawText(txt("Podatki za plačilo"), {
      x: MARGIN,
      y,
      size: 9,
      font: fontBold,
      color: INK,
    })
    y -= 18
    const displayReference = formatRfReferenceDisplay(input.reference)
    const displayIban = formatIbanDisplay(input.iban ?? "LT063250086207963485")
    const fieldRows: readonly (readonly [string, string])[] = [
      ["Sklic", displayReference],
      ["IBAN", displayIban],
      ["BIC", input.bic ?? "REVOLT21"],
    ]
    for (const [label, value] of fieldRows) {
      page.drawText(txt(label), {
        x: MARGIN,
        y,
        size: 8,
        font,
        color: MUTED,
      })
      page.drawText(txt(value), {
        x: MARGIN + 68,
        y,
        size: 8.5,
        font: fontBold,
        color: INK,
      })
      y -= 15
    }
    const revolutExplainer =
      "Prejemnik: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana · Banka: Revolut Bank UAB (LT IBAN) · SEPA nakazilo v EUR brez dodatnih stroškov."
    for (const line of wrapLines(
      font,
      txt(revolutExplainer),
      input.kind === "proforma" && input.epcQrPng?.length
        ? PAGE_WIDTH - 2 * MARGIN - 128
        : PAGE_WIDTH - 2 * MARGIN,
      7.5
    )) {
      page.drawText(line, {
        x: MARGIN,
        y,
        size: 7.5,
        font,
        color: MUTED,
      })
      y -= 11
    }
  }

  // EPC QR PNG embedded directly on the Proforma document
  if (
    input.kind === "proforma" &&
    input.epcQrPng &&
    input.epcQrPng.length > 0
  ) {
    try {
      const image = await doc.embedPng(input.epcQrPng)
      const size = 112
      const rectWidth = Math.min(size, image.width)
      const rectHeight = Math.min(size, image.height)
      const labelY = Math.max(84 + rectHeight + 8, y - 4)
      const imgY = labelY - 8 - rectHeight
      page.drawText(txt("Skenirajte QR kodo za plačilo"), {
        x: PAGE_WIDTH - MARGIN - rectWidth,
        y: labelY,
        size: 7.5,
        font,
        color: MUTED,
      })
      page.drawImage(image, {
        x: PAGE_WIDTH - MARGIN - rectWidth,
        y: imgY,
        width: rectWidth,
        height: rectHeight,
      })
    } catch {
      // QR embedding is best-effort: the Proforma PDF remains valid without it
    }
  }

  // Legal + grace footer
  const footerY = 56
  page.drawLine({
    start: { x: MARGIN, y: footerY + 18 },
    end: { x: PAGE_WIDTH - MARGIN, y: footerY + 18 },
    thickness: 0.6,
    color: LINE,
  })
  const footerLines = [
    "DDV ni obračunan na podlagi 1. odstavka 94. člena ZDDV-1.",
    input.kind === "proforma"
      ? `Rok plačila: ${input.dueAtSl ? formatDateSlDisplay(input.dueAtSl) : "15 dni"}. ${
          input.graceNoteSl ?? "Po 15 dneh mirovanja predračun preneha veljati."
        }`
      : "",
    input.isTestMode ? "TESTNA IZDAJA — ni veljaven račun." : "",
  ].filter(Boolean)
  let footerRowY = footerY
  for (const line of footerLines) {
    for (const l of wrapLines(font, txt(line), PAGE_WIDTH - 2 * MARGIN, 7.5)) {
      page.drawText(l, {
        x: MARGIN,
        y: footerRowY,
        size: 7.5,
        font,
        color: MUTED,
      })
      footerRowY -= 10
    }
  }

  return { pdfBytes: await doc.save() }
}

export async function buildProformaPdf(
  input: Omit<BillingDocumentInput, "kind">
): Promise<{ pdfBytes: Uint8Array }> {
  return buildBillingDocumentPdf({ ...input, kind: "proforma" })
}

export async function buildInvoicePdf(
  input: Omit<BillingDocumentInput, "kind">
): Promise<{ pdfBytes: Uint8Array }> {
  return buildBillingDocumentPdf({ ...input, kind: "invoice" })
}
