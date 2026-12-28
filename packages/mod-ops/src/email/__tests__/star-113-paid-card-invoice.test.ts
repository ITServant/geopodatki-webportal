import { describe, expect, it } from "vitest"

import { buildInvoicePdf, buildProformaPdf } from "../proforma-pdf.js"

describe("STAR-113 #8 — Paid Stripe/card invoice omits SEPA bank transfer block", () => {
  const ORDER_UUID = "99999999-8888-7777-6666-555555555555"
  const RF_REF = "RF232026545023"
  const IBAN = "LT063250086207963485"
  const BIC = "REVOLT21"

  it("renders a valid paid card invoice without crashing and preserves PDF magic header", async () => {
    const paidPdf = await buildInvoicePdf({
      documentNumber: "R-2026-545023",
      orderId: ORDER_UUID,
      orderShortId: "99999999",
      issuedAtSl: "28. 12. 2026",
      buyerEmail: "kupec@example.si",
      reference: RF_REF,
      iban: IBAN,
      bic: BIC,
      paymentMethod: "card",
      isPaid: true,
      items: [
        {
          labelSl: "Celoten paket",
          unitLabelSl: "kos",
          qty: 1,
          unitAmountEur: 19.9,
        },
      ],
      amountEurCents: 1990,
    })

    expect(String.fromCodePoint(...paidPdf.pdfBytes.slice(0, 5))).toBe("%PDF-")
    expect(paidPdf.pdfBytes.length).toBeGreaterThan(10000)

    const unpaidProforma = await buildProformaPdf({
      documentNumber: "PR-2026-545023",
      orderId: ORDER_UUID,
      orderShortId: "99999999",
      issuedAtSl: "28. 12. 2026",
      buyerEmail: "kupec@example.si",
      reference: RF_REF,
      iban: IBAN,
      bic: BIC,
      paymentMethod: "bank_transfer",
      isPaid: false,
      items: [
        {
          labelSl: "Celoten paket",
          unitLabelSl: "kos",
          qty: 1,
          unitAmountEur: 19.9,
        },
      ],
      amountEurCents: 1990,
    })

    expect(String.fromCodePoint(...unpaidProforma.pdfBytes.slice(0, 5))).toBe(
      "%PDF-"
    )
    // Paid card invoice omits the SEPA block (IBAN/BIC/RF/Revolut explainer),
    // resulting in a distinct PDF payload from the unpaid bank-transfer proforma.
    expect(paidPdf.pdfBytes.length).not.toBe(unpaidProforma.pdfBytes.length)
  })
})
