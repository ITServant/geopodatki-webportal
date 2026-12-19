import QRCode from "qrcode"

export const ECO_VIVO_SEPA_IBAN = "LT063250086207963485"
export const ECO_VIVO_SEPA_BIC = "REVOLT21"
export const ECO_VIVO_BENEFICIARY = "ECO-VIVO d.o.o."

export interface EpcQrInput {
  iban?: string
  bic?: string
  recipientName?: string
  amountEurCents: number
  /** ISO 11649 `RF` reference (normalized) — legacy `SI00 <hex>` tolerated. */
  reference: string
  remittanceText?: string
  infoLine1?: string
  infoLine2?: string
}

export interface EpcQrResult {
  pngBytes: Uint8Array
  payload: string
  mimeType: "image/png"
}

/**
 * Builds the canonical 12-line EPC069-12 SEPA payment payload (blueprint §4.2).
 *
 * `BCD / 002 / 1 / SCT / <BIC> / <name> / <IBAN> / EUR<amount> / <purpose> /
 * <remittance> / <info1> / <info2>` — amount uses the exact `amount_charged_cents`
 * and the remittance line carries the order's ISO 11649 `RF` reference.
 */
export function buildEpcQrPayload(input: EpcQrInput): string {
  const iban = (input.iban ?? ECO_VIVO_SEPA_IBAN)
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .slice(0, 34)
  const bic = (input.bic ?? ECO_VIVO_SEPA_BIC)
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .slice(0, 11)
  const recipient = (input.recipientName ?? ECO_VIVO_BENEFICIARY).slice(0, 70)
  const eur = (Math.max(0, input.amountEurCents) / 100).toFixed(2)
  const reference = input.reference
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .slice(0, 35)

  return [
    "BCD",
    "002",
    "1",
    "SCT",
    bic,
    recipient,
    iban,
    `EUR${eur}`,
    "",
    reference,
    reference ? "" : (input.infoLine1 ?? "geopodatki.si"),
    input.infoLine2 ?? "SEPA nakazilo na račun podjetja",
  ].join("\n")
}

/**
 * Renders the EPC payload as a crisp, scannable PNG (QR version auto-selected,
 * error correction level M as recommended by the EPC Quick Response Code spec).
 */
export async function buildEpcQrPng(input: EpcQrInput): Promise<EpcQrResult> {
  const payload = buildEpcQrPayload(input)
  const buf = await QRCode.toBuffer(payload, {
    type: "png",
    width: 640,
    margin: 1,
    scale: 4,
    errorCorrectionLevel: "M",
  })

  return { pngBytes: new Uint8Array(buf), payload, mimeType: "image/png" }
}
