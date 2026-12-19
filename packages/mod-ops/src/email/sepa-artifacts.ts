import type { EmailAttachment, EmailSendJobPayload } from "./enqueue.js"
import { buildEpcQrPng, type EpcQrResult } from "./epc-qr.js"
import {
  buildProformaPdf,
  proformaNumberFromReference,
} from "./proforma-pdf.js"
import { formatLjubljanaDateSl, formatShortOrderId } from "./templates.js"

/** Content-ID shared by the inline EPC QR PNG and the `<img src="cid:...">`. */
export const EPC_QR_CID = "epc-qr"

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
  const templatePayload = { ...tp } as typeof tp & { epcQrCid?: string | null }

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
  } catch {
    // QR generation is best-effort — the plain payment-details email survives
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
        {
          labelSl: `Naročilo ${orderShortId}`,
          unitLabelSl: "paketna enota",
          qty: 1,
          unitAmountEur: amountEurCents / 100,
        },
      ],
      amountEurCents,
      epcQrPng: qr?.pngBytes,
    })
  } catch {
    // Proforma is best-effort — the payment-details email survives without it
  }

  if (proforma) {
    attachments.push({
      filename: `${proformaNumber}.pdf`,
      content: proforma.pdfBytes,
      contentType: "application/pdf",
    })
  }

  return { ...job, attachments, templatePayload }
}
