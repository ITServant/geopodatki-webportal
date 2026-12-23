import { afterEach, describe, expect, it, vi } from "vitest"

import {
  resolveResendSenderAddress,
  sendTransactionalEmail,
} from "../smtp-mailer.js"
import {
  formatLjubljanaDueDate15Days,
  renderEmailTemplate,
  signInvoiceLinkToken,
  verifyInvoiceLinkToken,
  type EmailTemplatePayload,
} from "../templates.js"

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const ALL_19_PAYLOADS: {
  payload: EmailTemplatePayload
  commercial: boolean
}[] = [
  {
    commercial: false,
    payload: {
      template: "auth_user_magic_link",
      magicLinkUrl:
        "https://geopodatki.si/api/auth/magic-link/verify?token=abc",
      recipientName: "Ana Novak",
    },
  },
  {
    commercial: false,
    payload: {
      template: "auth_admin_magic_link",
      magicLinkUrl:
        "https://admin.geopodatki.si/api/auth/magic-link/verify?token=xyz",
    },
  },
  {
    commercial: false,
    payload: {
      template: "auth_admin_invite",
      name: "Marko",
      roleLabelSl: "Administrator",
      inviteUrl:
        "https://admin.geopodatki.si/api/auth/magic-link/verify?token=inv",
      isAdminPortal: true,
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_confirmed_b2c",
      orderId: "00000000-0000-4000-8000-000000000001",
      amountEurCents: 1490,
      parcelLabel: "k. o. Bežigrad, parcela 100/1",
      pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
      dxfUrl: "https://geopodatki.si/sl/analiza/1728/100/skica.dxf",
      gpkgUrl: "https://geopodatki.si/sl/analiza/1728/100/skica.gpkg",
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_confirmed_b2b",
      orderId: "00000000-0000-4000-8000-000000000002",
      amountEurCents: 3900,
      companyName: "Geodezija d.o.o.",
      taxNumber: "SI12345678",
      parcelLabel: "k. o. Bežigrad, parcela 100/1",
      pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_sepa_instructions",
      orderId: "00000000-0000-4000-8000-000000000003",
      amountEurCents: 24900,
      iban: "LT003250000000000000",
      bic: "REVOLT21",
      recipientName: "ECO-VIVO d.o.o.",
      referenceSi00: "SI00 00000003",
      dueDateSl: formatLjubljanaDueDate15Days(new Date("2026-12-01T10:00:00Z")),
      epcQrPayload:
        "BCD\n002\n1\nSCT\nREVOLT21\nECO-VIVO d.o.o.\nLT003250000000000000\nEUR249.00\n\nSI00 00000003",
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_sepa_reminder_day3",
      orderId: "00000000-0000-4000-8000-000000000003",
      amountEurCents: 24900,
      iban: "LT003250000000000000",
      referenceSi00: "SI00 00000003",
      dueDateSl: "16. 12. 2026",
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_sepa_paid",
      orderId: "00000000-0000-4000-8000-000000000003",
      amountEurCents: 24900,
      referenceSi00: "SI00 00000003",
      accountUrl: "https://geopodatki.si/racun",
    },
  },
  {
    commercial: true,
    payload: {
      template: "invoice_minimax_issued",
      orderId: "00000000-0000-4000-8000-000000000003",
      invoiceNumber: "2026-0001",
      eorCode: "EOR-998877",
      amountEurCents: 1490,
      invoiceUrl: "https://geopodatki.si/racun/00000000?t=abc",
    },
  },
  {
    commercial: true,
    payload: {
      template: "order_refunded",
      orderId: "00000000-0000-4000-8000-000000000004",
      amountEurCents: 1490,
      reasonSl: "Zahteva stranke",
    },
  },
  {
    commercial: true,
    payload: {
      template: "subscription_activated",
      tierLabelSl: "Pro",
      monthlyCredits: 7,
      accountUrl: "https://geopodatki.si/racun",
      amountEurCents: 4900,
    },
  },
  {
    commercial: true,
    payload: {
      template: "subscription_dunning",
      orderId: "00000000-0000-4000-8000-000000000005",
      stage: 2,
      amountEurCents: 9900,
      billingPortalUrl: "https://geopodatki.si/racun",
    },
  },
  {
    commercial: true,
    payload: {
      template: "subscription_canceled",
      tierLabelSl: "Pro",
      accessUntilSl: "31. 12. 2026",
      accountUrl: "https://geopodatki.si/racun",
    },
  },
  {
    commercial: false,
    payload: {
      template: "contact_user_receipt",
      senderName: "Ana Novak",
      senderEmail: "ana@example.si",
      topic: "Povpraševanje za B2B paket",
      messagePreview: "Zanima nas paket Studio.",
    },
  },
  {
    commercial: false,
    payload: {
      template: "contact_admin_alert",
      senderName: "Ana Novak",
      senderEmail: "ana@example.si",
      topic: "Povpraševanje za B2B paket",
      messagePreview: "Zanima nas paket Studio.",
      isAdminAlert: true,
    },
  },
  {
    commercial: false,
    payload: {
      template: "feedback_suggestion_receipt",
      senderName: "Ana Novak",
      subjectKey: "parcel:99990001",
      messagePreview: "Dodajte še preglednost cest.",
    },
  },
  {
    commercial: false,
    payload: {
      template: "partner_application_receipt",
      companyName: "Arhitektura d.o.o.",
      contactEmail: "info@example.si",
      isAdminAlert: false,
    },
  },
  {
    commercial: false,
    payload: {
      template: "account_deleted_gdpr",
      email: "ana@example.si",
      deletedAtSl: "8. 12. 2026",
    },
  },
  {
    commercial: false,
    payload: {
      template: "admin_ops_alert",
      alertKind: "paid_no_artifact_sla",
      titleSl: "Plačano naročilo brez dokumenta > 10 min",
      detailsSl: "Naročilo čaka na generiranje PDF.",
      orderId: "00000000-0000-4000-8000-000000000009",
    },
  },
]

describe("mod-ops transactional email templates (S56 19-template suite)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("renders all 19 formal Slovenian templates without &, emojis, elaborat, or izvod", () => {
    expect(ALL_19_PAYLOADS).toHaveLength(19)
    for (const { payload, commercial } of ALL_19_PAYLOADS) {
      const rendered = renderEmailTemplate(payload)
      const combined = `${rendered.subject}\n${rendered.text}\n${rendered.html}`

      expect(rendered.subject.length).toBeGreaterThan(5)
      expect(rendered.text.length).toBeGreaterThan(20)
      expect(rendered.html).toContain('lang="sl"')
      if (commercial) {
        // B4: ZDDV-1 boilerplate lives on attached Proforma/Invoice PDFs —
        // email bodies are DDV-clean.
        expect(rendered.html).not.toContain("Nismo zavezanci za DDV")
      }
      expect(combined).not.toContain("&")
      expect(combined.toLowerCase()).not.toContain("elaborat")
      expect(combined.toLowerCase()).not.toContain("izvod")
      expect(EMOJI_RE.test(combined)).toBe(false)
    }

    const invite = renderEmailTemplate(ALL_19_PAYLOADS[2]!.payload)
    expect(invite.html).toContain("Odprite račun in se prijavite")
    expect(invite.html).not.toContain("Odpri račun in se prijavi")
  })

  it("sends via Resend primary transport with Idempotency-Key and classifies 4xx/429/5xx", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_123")
    const queries: { sql: string; params?: unknown[] }[] = []
    const mockDb = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params })

        return { rows: [] }
      },
    }

    // 200 OK
    const okFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>
      expect(headers["Idempotency-Key"]).toBe("job-42")

      return Response.json({ id: "re_msg_1" }, { status: 200 })
    })
    const okRes = await sendTransactionalEmail(
      { to: "kupec@example.si", templatePayload: ALL_19_PAYLOADS[3]!.payload },
      { jobId: "42", db: mockDb, fetchFn: okFetch as unknown as typeof fetch }
    )
    expect(okRes).toMatchObject({
      sent: true,
      mode: "resend",
      messageId: "re_msg_1",
    })

    // 429 Retry-After
    const rateFetch = vi.fn(
      async () =>
        new Response("rate limit", {
          status: 429,
          headers: { "Retry-After": "17" },
        })
    )
    const rateRes = await sendTransactionalEmail(
      { to: "kupec@example.si", templatePayload: ALL_19_PAYLOADS[3]!.payload },
      { jobId: "43", db: mockDb, fetchFn: rateFetch as unknown as typeof fetch }
    )
    expect(rateRes).toMatchObject({
      sent: false,
      statusCode: 429,
      retryable: true,
      retryAfterSeconds: 17,
    })

    // 4xx -> deadLetter + ops.email_suppressions
    const badFetch = vi.fn(
      async () => new Response("invalid email", { status: 422 })
    )
    const badRes = await sendTransactionalEmail(
      { to: "bad@example.si", templatePayload: ALL_19_PAYLOADS[3]!.payload },
      { jobId: "44", db: mockDb, fetchFn: badFetch as unknown as typeof fetch }
    )
    expect(badRes).toMatchObject({
      sent: false,
      statusCode: 422,
      retryable: false,
      deadLetter: true,
      suppressed: true,
    })
    expect(queries.some((q) => q.sql.includes("ops.email_suppressions"))).toBe(
      true
    )

    // 5xx -> retryable
    const errFetch = vi.fn(
      async () => new Response("upstream error", { status: 503 })
    )
    const errRes = await sendTransactionalEmail(
      { to: "kupec@example.si", templatePayload: ALL_19_PAYLOADS[3]!.payload },
      { jobId: "45", db: mockDb, fetchFn: errFetch as unknown as typeof fetch }
    )
    expect(errRes).toMatchObject({
      sent: false,
      statusCode: 503,
      retryable: true,
    })
  })

  it("signs and verifies expiring invoice links", () => {
    const token = signInvoiceLinkToken("ord_123", "secret_key", 3600)
    expect(verifyInvoiceLinkToken("ord_123", token, "secret_key")).toBe(true)
    expect(verifyInvoiceLinkToken("ord_999", token, "secret_key")).toBe(false)
    expect(verifyInvoiceLinkToken("ord_123", token, "wrong_secret")).toBe(false)
  })

  it("logs structured JSON gracefully without throwing when neither RESEND_API_KEY nor SMTP_HOST is set", async () => {
    vi.stubEnv("RESEND_API_KEY", "")
    vi.stubEnv("SMTP_HOST", "")
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {})

    const res = await sendTransactionalEmail({
      to: "kupec@example.si",
      templatePayload: ALL_19_PAYLOADS[3]!.payload,
    })

    expect(res).toEqual({ sent: false, mode: "noop_unconfigured" })
    expect(infoSpy).toHaveBeenCalledTimes(1)
    infoSpy.mockRestore()
  })

  it("uses unified RESEND_FROM -> EMAIL_FROM -> Geopodatki.si <podpora@geopodatki.si> fallback", () => {
    vi.stubEnv("RESEND_FROM", "")
    vi.stubEnv("EMAIL_FROM", "")
    expect(resolveResendSenderAddress()).toBe(
      "Geopodatki.si <podpora@geopodatki.si>"
    )

    vi.stubEnv("EMAIL_FROM", "podpora@geopodatki.si")
    expect(resolveResendSenderAddress()).toBe("podpora@geopodatki.si")

    vi.stubEnv("RESEND_FROM", "Geopodatki.si <podpora@geopodatki.si>")
    expect(resolveResendSenderAddress()).toBe(
      "Geopodatki.si <podpora@geopodatki.si>"
    )
  })

  it("does not suppress recipient on Resend 403 and includes response body in error", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_123")
    const queries: { sql: string; params?: unknown[] }[] = []
    const mockDb = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params })

        return { rows: [] }
      },
    }

    const forbiddenFetch = vi.fn(
      async () =>
        new Response('{"message":"The domain is not verified"}', {
          status: 403,
        })
    )
    const res = await sendTransactionalEmail(
      { to: "kupec@example.si", templatePayload: ALL_19_PAYLOADS[3]!.payload },
      {
        jobId: "46",
        db: mockDb,
        fetchFn: forbiddenFetch as unknown as typeof fetch,
      }
    )

    expect(res).toMatchObject({
      sent: false,
      mode: "resend",
      statusCode: 403,
      retryable: true,
      deadLetter: false,
      suppressed: false,
    })
    expect(res.error).toContain("The domain is not verified")
    expect(queries.some((q) => q.sql.includes("ops.email_suppressions"))).toBe(
      false
    )
  })

  it("renders magicLoginUrl in both B2C and B2B confirmation templates without falling back to plain /racun", () => {
    const b2cMagic =
      "https://geopodatki.si/api/auth/magic-link/verify?token=tok_b2c&callbackURL=%2Fsl%2Fanaliza%2F1735%2F117-1"
    const b2c = renderEmailTemplate({
      template: "order_confirmed_b2c",
      orderId: "00000000-0000-4000-8000-000000000011",
      amountEurCents: 1990,
      parcelLabel: "k.o. 1735 · parcela 117/1",
      pdfUrl: "https://geopodatki.si/analiza/1735/117-1?order=00000000",
      magicLoginUrl: b2cMagic,
    })
    expect(b2c.html).toContain(
      "https://geopodatki.si/api/auth/magic-link/verify?token=tok_b2c&amp;callbackURL=%2Fsl%2Fanaliza%2F1735%2F117-1"
    )
    expect(b2c.text).toContain(b2cMagic)
    expect(b2c.html).not.toContain('href="https://geopodatki.si/racun"')

    const b2bMagic =
      "https://geopodatki.si/api/auth/magic-link/verify?token=tok_b2b&callbackURL=%2Fsl%2Fracun"
    const b2b = renderEmailTemplate({
      template: "order_confirmed_b2b",
      orderId: "00000000-0000-4000-8000-000000000012",
      amountEurCents: 4900,
      companyName: "Geodezija d.o.o.",
      taxNumber: "SI12345678",
      isSubscriptionOrPack: true,
      magicLoginUrl: b2bMagic,
    })
    expect(b2b.html).toContain(
      "https://geopodatki.si/api/auth/magic-link/verify?token=tok_b2b&amp;callbackURL=%2Fsl%2Fracun"
    )
    expect(b2b.text).toContain(b2bMagic)
    expect(b2b.html).not.toContain('href="https://geopodatki.si/racun"')
  })

  it("omits raw token URLs from HTML across all templates and renders dynamic SEPA attachment copy", () => {
    for (const { payload } of ALL_19_PAYLOADS) {
      const rendered = renderEmailTemplate(payload)
      const visibleText = rendered.html
        .replaceAll(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
        .replaceAll(/<[^>]+>/g, " ")
      expect(visibleText).not.toMatch(/https?:\/\/\S+/)
      expect(rendered.html).toContain(
        'src="https://geopodatki.si/images/geopodatki-logo.png"'
      )
      expect(rendered.html).toContain('width="160"')
      expect(rendered.html).toContain("podpora@geopodatki.si")
    }

    const baseSepa = {
      template: "order_sepa_instructions" as const,
      orderId: "00000000-0000-4000-8000-000000000003",
      amountEurCents: 24900,
      iban: "LT003250000000000000",
      bic: "REVOLT21",
      recipientName: "ECO-VIVO d.o.o.",
      referenceSi00: "SI00 00000003",
      dueDateSl: "16. 12. 2026",
      accountUrl:
        "https://geopodatki.si/api/auth/magic-link/verify?token=sepa1",
    }

    const both = renderEmailTemplate({
      ...baseSepa,
      hasProformaPdf: true,
      hasInlineQr: true,
      epcQrCid: "epc-qr",
    })
    expect(both.html).toContain("Odpri Moj račun in predračun")
    expect(both.html).toContain(
      "Predračun je v priponki; plačilno QR kodo najdete zgoraj."
    )

    const pdfOnly = renderEmailTemplate({
      ...baseSepa,
      hasProformaPdf: true,
      hasInlineQr: false,
    })
    expect(pdfOnly.html).toContain(
      "Predračun najdete v priponki tega sporočila."
    )

    const none = renderEmailTemplate({
      ...baseSepa,
      hasProformaPdf: false,
      hasInlineQr: false,
    })
    expect(none.html).not.toContain("v priponki")
  })
})
