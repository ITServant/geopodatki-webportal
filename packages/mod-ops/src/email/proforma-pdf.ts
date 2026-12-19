import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib"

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
const BAND_HEIGHT = 104

const TERRACOTTA = rgb(0.784, 0.263, 0.102) // #C8431A
const INK = rgb(0.059, 0.09, 0.137) // #0F172A
const MUTED = rgb(0.353, 0.396, 0.44) // #5A6570
const LINE = rgb(0.898, 0.871, 0.855) // #E5DEDA
const WHITE = rgb(1, 1, 1)

const DIACRITIC_MAP: Readonly<Record<string, string>> = {
  č: "c",
  Č: "C",
  š: "s",
  Š: "S",
  ž: "z",
  Ž: "Z",
  "–": "-",
  "—": "-",
  "€": "EUR",
}

/** ASCII-transliterated PDF text (repo precedent: `buildAnalizaReportPdf`). */
function pdfAscii(input: string): string {
  return String(input).replaceAll(
    /[čČšŠžŽ–—€]/g,
    (ch) => DIACRITIC_MAP[ch] ?? ch
  )
}

function formatEur(cents: number): string {
  return `${(Math.max(0, cents) / 100).toFixed(2).replace(".", ",")} EUR`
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
  buyerTaxNumber?: string
  reference: string
  iban?: string
  bic?: string
  items: BillingDocumentLineItem[]
  amountEurCents: number
  epcQrPng?: Uint8Array
  graceNoteSl?: string
  isTestMode?: boolean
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
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])

  // Terracotta brand band
  page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - BAND_HEIGHT,
    width: PAGE_WIDTH,
    height: BAND_HEIGHT,
    color: TERRACOTTA,
  })

  page.drawText(pdfAscii("geopodatki.si"), {
    x: MARGIN,
    y: PAGE_HEIGHT - 66,
    size: 15,
    font: fontBold,
    color: WHITE,
  })
  page.drawText(pdfAscii(input.kind === "proforma" ? "PREDRAČUN" : "RAČUN"), {
    x: MARGIN,
    y: PAGE_HEIGHT - 100,
    size: 24,
    font: fontBold,
    color: WHITE,
  })

  let y = PAGE_HEIGHT - BAND_HEIGHT - 48

  const drawLabelValue = (label: string, value: string | null | undefined) => {
    if (!value) return
    page.drawText(pdfAscii(label), {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: MUTED,
    })
    page.drawText(pdfAscii(value), {
      x: MARGIN + 92,
      y,
      size: 8.5,
      font: fontBold,
      color: INK,
    })
    y -= 14
  }

  drawLabelValue("Številka", input.documentNumber)
  drawLabelValue("Datum izdaje", input.issuedAtSl ?? null)
  if (input.kind === "proforma") {
    drawLabelValue("Rok plačila", input.dueAtSl ?? null)
  }

  const sellerName = input.sellerName ?? "ECO-VIVO d.o.o."
  const sellerDetail =
    input.sellerDetailSl ?? "info@geopodatki.si · geopodatki.si"
  const buyerLine = input.buyerName
    ? input.buyerName
    : input.buyerEmail
      ? `Kupec ${input.buyerEmail}`
      : "Kupec"
  const buyerDetailRaw = [
    input.buyerEmail ? input.buyerEmail : "",
    input.buyerTaxNumber ? `ID za DDV: ${input.buyerTaxNumber}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
  const buyerDetail =
    buyerDetailRaw || (input.kind === "proforma" ? "Predračun za naročilo" : "")

  const blockY = y - 8
  page.drawText(pdfAscii("Izdajatelj"), {
    x: MARGIN,
    y: blockY,
    size: 8,
    font,
    color: MUTED,
  })
  page.drawText(pdfAscii(sellerName), {
    x: MARGIN,
    y: blockY - 14,
    size: 9.5,
    font: fontBold,
    color: INK,
  })
  let sellerRowY = blockY - 28
  for (const line of wrapLines(font, pdfAscii(sellerDetail), 240, 8.5)) {
    page.drawText(line, {
      x: MARGIN,
      y: sellerRowY,
      size: 8,
      font,
      color: MUTED,
    })
    sellerRowY -= 11
  }

  page.drawText(pdfAscii(input.kind === "proforma" ? "Kupec" : "Prejemnik"), {
    x: MARGIN + 300,
    y: blockY,
    size: 8,
    font,
    color: MUTED,
  })
  page.drawText(pdfAscii(buyerLine), {
    x: MARGIN + 300,
    y: blockY - 14,
    size: 9.5,
    font: fontBold,
    color: INK,
  })
  if (buyerDetail) {
    page.drawText(pdfAscii(buyerDetail), {
      x: MARGIN + 300,
      y: blockY - 28,
      size: 8,
      font,
      color: MUTED,
    })
  }

  // Line items table header
  y = blockY - 64
  page.drawRectangle({
    x: MARGIN,
    y: y - 4,
    width: PAGE_WIDTH - 2 * MARGIN,
    height: 18,
    color: rgb(0.962, 0.949, 0.937),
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
    const labelLines = wrapLines(font, pdfAscii(item.labelSl), 292, 8.5)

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
    page.drawText(pdfAscii(item.unitLabelSl ?? "paketna enota"), {
      x: MARGIN + 338,
      y,
      size: 8.5,
      font,
      color: INK,
    })
    page.drawText(formatEur(unitAmount), {
      x: MARGIN + 404,
      y,
      size: 8.5,
      font,
      color: INK,
    })
    page.drawText(formatEur(lineTotal), {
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
    pdfAscii(input.kind === "proforma" ? "SKUPAJ ZA PLAČILO" : "SKUPAJ"),
    { x: MARGIN + 340, y, size: 9.5, font: fontBold, color: INK }
  )
  page.drawText(formatEur(totalAmount), {
    x: MARGIN + 454,
    y,
    size: 10,
    font: fontBold,
    color: TERRACOTTA,
  })
  y -= 30

  // Payment details
  page.drawText(pdfAscii("Podatki za plačilo"), {
    x: MARGIN,
    y,
    size: 9,
    font: fontBold,
    color: INK,
  })
  y -= 18
  const fieldRows: readonly (readonly [string, string])[] = [
    ["Sklic", input.reference],
    ["IBAN", input.iban ?? "LT063250086207963485"],
    ["BIC", input.bic ?? "REVOLT21"],
  ]
  for (const [label, value] of fieldRows) {
    page.drawText(pdfAscii(label), {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: MUTED,
    })
    page.drawText(pdfAscii(value), {
      x: MARGIN + 68,
      y,
      size: 8.5,
      font: fontBold,
      color: INK,
    })
    y -= 15
  }

  // EPC QR PNG embedded directly on the Proforma document
  if (
    input.kind === "proforma" &&
    input.epcQrPng &&
    input.epcQrPng.length > 0
  ) {
    try {
      const image = await doc.embedPng(input.epcQrPng)
      const size = 132
      const rectWidth = Math.min(size, image.width)
      const rectHeight = Math.min(size, image.height)
      page.drawImage(image, {
        x: PAGE_WIDTH - MARGIN - rectWidth,
        y: Math.max(58, y - 8 - rectHeight),
        width: rectWidth,
        height: rectHeight,
      })
      page.drawText(pdfAscii("Skenirajte QR kodo za plačilo"), {
        x: PAGE_WIDTH - MARGIN - 156,
        y: Math.max(42, y - 34),
        size: 7.5,
        font,
        color: MUTED,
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
    "Cena je končna. Nismo zavezanci za DDV (1. odstavek 94. člena ZDDV-1).",
    input.kind === "proforma"
      ? `Rok plačila: ${input.dueAtSl ?? "15 dni"}. ${
          input.graceNoteSl ?? "Po 15 dneh mirovanja predračun preneha veljati."
        }`
      : "",
    input.isTestMode ? "TESTNA IZDAJA — ni veljaven račun." : "",
  ].filter(Boolean)
  let footerRowY = footerY
  for (const line of footerLines) {
    for (const l of wrapLines(
      font,
      pdfAscii(line),
      PAGE_WIDTH - 2 * MARGIN,
      7.5
    )) {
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
