import { afterEach, describe, expect, it, vi } from "vitest"

import { sendTransactionalEmail } from "../smtp-mailer.js"
import { renderEmailTemplate, type EmailTemplatePayload } from "../templates.js"

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const ALL_PAYLOADS: EmailTemplatePayload[] = [
  {
    template: "order_confirmed",
    orderId: "00000000-0000-4000-8000-000000000001",
    amountEurCents: 3900,
    parcelLabel: "k. o. Bežigrad, parcela 100/1",
    pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
    dxfUrl: "https://geopodatki.si/sl/analiza/1728/100/skica.dxf",
    gpkgUrl: "https://geopodatki.si/sl/analiza/1728/100/skica.gpkg",
  },
  {
    template: "order_sepa_instructions",
    orderId: "00000000-0000-4000-8000-000000000002",
    amountEurCents: 24900,
    iban: "LT003250000000000000",
    bic: "REVOLT21",
    recipientName: "geopodatki.si",
    referenceSi00: "SI00 00000002",
    dueDateSl: "23. 12. 2026",
    epcQrPayload:
      "BCD\n002\n1\nSCT\nREVOLT21\ngeopodatki.si\nLT003250000000000000\nEUR249.00\n\nSI00 00000002",
  },
  {
    template: "order_sepa_paid",
    orderId: "00000000-0000-4000-8000-000000000002",
    amountEurCents: 24900,
    referenceSi00: "SI00 00000002",
    accountUrl: "https://geopodatki.si/racun",
  },
  {
    template: "subscription_dunning",
    orderId: "00000000-0000-4000-8000-000000000003",
    stage: 2,
    amountEurCents: 19900,
    billingPortalUrl: "https://geopodatki.si/racun",
  },
  {
    template: "contact_received",
    senderName: "Ana Novak",
    senderEmail: "ana@example.si",
    topic: "Povpraševanje za B2B paket",
    messagePreview: "Zanima nas paket Studio.",
    isAdminAlert: false,
  },
  {
    template: "account_deleted_gdpr",
    email: "ana@example.si",
    deletedAtSl: "8. 12. 2026",
  },
]

describe("mod-ops transactional email templates (S33)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("renders all 6 formal Slovenian templates without &, emojis, elaborat, or izvod", () => {
    for (const payload of ALL_PAYLOADS) {
      const rendered = renderEmailTemplate(payload)
      const combined = `${rendered.subject}\n${rendered.text}\n${rendered.html}`

      expect(rendered.subject.length).toBeGreaterThan(5)
      expect(rendered.text.length).toBeGreaterThan(20)
      expect(rendered.html).toContain("Cena je končna. Nismo zavezanci za DDV.")
      expect(combined).not.toContain("&")
      expect(combined.toLowerCase()).not.toContain("elaborat")
      expect(combined.toLowerCase()).not.toContain("izvod")
      expect(EMOJI_RE.test(combined)).toBe(false)
    }
  })

  it("logs structured JSON gracefully without throwing when SMTP_HOST is unset", async () => {
    vi.stubEnv("SMTP_HOST", "")
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {})

    const res = await sendTransactionalEmail({
      to: "kupec@example.si",
      templatePayload: ALL_PAYLOADS[0]!,
    })

    expect(res).toEqual({ sent: false, mode: "noop_unconfigured" })
    expect(infoSpy).toHaveBeenCalledTimes(1)
    infoSpy.mockRestore()
  })
})
