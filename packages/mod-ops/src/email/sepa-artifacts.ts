import type { EmailAttachment, EmailSendJobPayload } from "./enqueue.js"
import { buildEpcQrPng, type EpcQrResult } from "./epc-qr.js"
import {
  buildProformaPdf,
  lookupSkuLabelSl,
  proformaNumberFromReference,
} from "./proforma-pdf.js"
import { formatLjubljanaDateSl, formatShortOrderId } from "./templates.js"

/** Content-ID shared by the inline EPC QR PNG and the `<img src="cid:...">`. */
export const EPC_QR_CID = "epc-qr"

function buildAccountingLineItem(input: {
  orderShortId: string
  amountEurCents: number
  sku?: string | null
  billingCycle?: "monthly" | "annual" | null
  parcelLabel?: string | null
  koName?: string | null
}): {
  labelSl: string
  unitLabelSl: string
  qty: number
  unitAmountEur: number
} {
  const unitAmountEur = input.amountEurCents / 100
  const sku = input.sku?.trim() || ""

  // B2B prepaid packs
  if (sku === "pack_5" || sku === "pack_10") {
    const count = sku === "pack_10" ? "10" : "5"

    return {
      labelSl: `Predplačniški paket ${count} vpogledov (Naročilo ${input.orderShortId})`,
      unitLabelSl: "paket",
      qty: 1,
      unitAmountEur,
    }
  }

  const name = lookupSkuLabelSl(sku)

  // B2B subscriptions (monthly / annual)
  if (
    sku.startsWith("sub_") ||
    sku.startsWith("pro_") ||
    sku.startsWith("studio_") ||
    sku.endsWith("_monthly") ||
    sku.endsWith("_annual") ||
    input.billingCycle === "monthly" ||
    input.billingCycle === "annual"
  ) {
    const isAnnual = input.billingCycle === "annual" || sku.includes("annual")
    const cycleLabel = isAnnual ? "letna naročnina" : "mesečna naročnina"

    return {
      labelSl: `Paket ${name} – ${cycleLabel} (Naročilo ${input.orderShortId})`,
      unitLabelSl: isAnnual ? "leto" : "mesec",
      qty: 1,
      unitAmountEur,
    }
  }

  // B2C parcel order
  if (input.parcelLabel?.trim()) {
    const koPart = input.koName?.trim() ? `, k.o. ${input.koName.trim()}` : ""

    return {
      labelSl: `${name} – parcela ${input.parcelLabel.trim()}${koPart} (${input.orderShortId})`,
      unitLabelSl: "kos",
      qty: 1,
      unitAmountEur,
    }
  }

  return {
    labelSl: `${name} (${input.orderShortId})`,
    unitLabelSl: "kos",
    qty: 1,
    unitAmountEur,
  }
}

/**
 * Augments an `order_sepa_instructions` job with the scannable EPC QR PNG and
 * the branded Proforma PDF (`Predračun`, PR-YYYY-NNNNNN, 15-day due + grace).
 * The QR PNG is attached inline (cid) so the template renders it, and both
 * artifacts are exposed as regular attachments for download. Any failure here
 * degrades gracefully — the plain payment-details email is still sent.
 */
export async function attachSepaProformaArtifacts(
  job: EmailSendJobPayload
): Promise<EmailSendJobPayload> {
  const tp = job.templatePayload
  if (tp.template !== "order_sepa_instructions") return job

  const orderShortId = formatShortOrderId(tp.orderId)
  const reference = tp.referenceSi00 ?? ""
  const amountEurCents = tp.amountEurCents
  const attachments: EmailAttachment[] = []
  const templatePayload = { ...tp } as typeof tp & {
    epcQrCid?: string | null
    hasProformaPdf?: boolean
    hasInlineQr?: boolean
  }

  let qr: EpcQrResult | null = null
  try {
    qr = await buildEpcQrPng({
      iban: tp.iban,
      bic: tp.bic,
      recipientName: tp.recipientName,
      amountEurCents,
      reference,
      infoLine2: "SEPA nakazilo na račun podjetja",
    })
  } catch (err) {
    console.warn("[sepa-artifacts] EPC QR generation failed:", {
      orderId: tp.orderId,
      error: err instanceof Error ? err.message : String(err),
    })
  }

  if (qr) {
    templatePayload.epcQrCid = EPC_QR_CID
    attachments.push({
      filename: `epc-qr-${orderShortId.slice(1)}.png`,
      content: qr.pngBytes,
      contentType: "image/png",
      cid: EPC_QR_CID,
    })
  }

  const proformaNumber = proformaNumberFromReference(reference, tp.orderId)
  let proforma: null | { pdfBytes: Uint8Array } = null
  try {
    proforma = await buildProformaPdf({
      documentNumber: proformaNumber,
      orderId: tp.orderId,
      orderShortId,
      issuedAtSl: formatLjubljanaDateSl(new Date()),
      dueAtSl: tp.dueDateSl,
      buyerName: tp.buyerName ?? undefined,
      buyerEmail: job.to,
      buyerAddress: tp.buyerAddress ?? undefined,
      buyerPostalCode: tp.buyerPostalCode ?? undefined,
      buyerCity: tp.buyerCity ?? undefined,
      buyerTaxNumber: tp.buyerTaxNumber ?? undefined,
      reference,
      iban: tp.iban,
      bic: tp.bic,
      items: [
        buildAccountingLineItem({
          orderShortId,
          amountEurCents,
          sku: tp.sku,
          billingCycle: tp.billingCycle,
          parcelLabel: tp.parcelLabel,
          koName: tp.koName,
        }),
      ],
      amountEurCents,
      epcQrPng: qr?.pngBytes,
    })
  } catch (err) {
    console.warn("[sepa-artifacts] Proforma PDF generation failed:", {
      orderId: tp.orderId,
      proformaNumber,
      error: err instanceof Error ? err.message : String(err),
    })
  }

  if (proforma) {
    attachments.push({
      filename: `${proformaNumber}.pdf`,
      content: proforma.pdfBytes,
      contentType: "application/pdf",
    })
  }

  templatePayload.hasInlineQr = Boolean(qr)
  templatePayload.hasProformaPdf = Boolean(proforma)

  return { ...job, attachments, templatePayload }
}
