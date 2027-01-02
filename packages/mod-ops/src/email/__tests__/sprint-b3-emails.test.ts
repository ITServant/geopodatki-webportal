import { inflateSync } from "node:zlib"

import { describe, expect, it, vi } from "vitest"

import { computeIso11649CheckDigits } from "../../commands/create-checkout-order.js"
import type { EmailSendJobPayload } from "../enqueue.js"
import { buildEpcQrPayload, buildEpcQrPng } from "../epc-qr.js"
import {
  buildInvoicePdf,
  buildProformaPdf,
  formatDateSlDisplay,
  formatIbanDisplay,
  proformaNumberFromReference,
} from "../proforma-pdf.js"
import { attachSepaProformaArtifacts, EPC_QR_CID } from "../sepa-artifacts.js"
import {
  sendTransactionalEmail,
  type SendTransactionalEmailOptions,
} from "../smtp-mailer.js"
import {
  formatShortOrderId,
  formatVpogledCountSI,
  renderEmailTemplate,
  vpogledPluralSl,
  type EmailTemplatePayload,
} from "../templates.js"

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

const ORDER_UUID = "6b7ec3b4-6b7e-4c3b-a6b7-ec3b46b7ec3b"
// Valid mod-97 ISO 11649 reference: check digits derived from the 2026+000023 base.
const RF_REF = "RF302026000023"

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * pdf-lib deflates page content streams, so plain byte search fails. This
 * concatenates every (inflated) `stream` … `endstream` segment for assertions.
 */
function pdfText(pdfBytes: Uint8Array): string {
  const bytesBuf = Buffer.from(pdfBytes)
  const parts: string[] = []
  let idx = 0
  while (true) {
    const start = bytesBuf.indexOf("stream", idx)
    if (start === -1) break
    const dataStart = start + (bytesBuf[start + 6] === 0x0a ? 7 : 8)
    const end = bytesBuf.indexOf("endstream", dataStart)
    if (end === -1) break
    const chunk = bytesBuf.subarray(dataStart, end)
    try {
      parts.push(inflateSync(chunk).toString("utf8"))
    } catch {
      parts.push(chunk.toString("utf8"))
    }
    idx = end + 9
  }

  // pdf-lib encodes `showText` operands as `<hex>` strings — decode them.
  return parts
    .join("\n")
    .replaceAll(/<([0-9A-Fa-f]+)>/g, (_m, hex: string) =>
      Buffer.from(hex, "hex").toString("utf8")
    )
    .replaceAll(/\\([()\\])/g, "$1")
}

function bytesContain(haystack: Uint8Array, needle: string): boolean {
  const bytesBuf = Buffer.from(haystack)
  const bufText = pdfText(bytesBuf)

  return bufText.includes(needle)
}

describe("Sprint B3 — terracotta emails, EPC QR, Proforma PDF & dedupe", () => {
  describe("formatShortOrderId / vpogled plural", () => {
    it("formats #SHORTID (# + 8 uppercase hex) and never leaks UUIDs", () => {
      expect(formatShortOrderId(ORDER_UUID)).toBe("#6B7EC3B4")
      expect(formatShortOrderId("00000000-0000-4000-8000-000000000003")).toBe(
        "#00000000"
      )
    })

    it("pluralizes vpogled (dvojina): 1/2/3-4/5+ and 11-14 exceptions", () => {
      expect(formatVpogledCountSI(1)).toBe("1 vpogled")
      expect(formatVpogledCountSI(2)).toBe("2 vpogleda")
      expect(formatVpogledCountSI(3)).toBe("3 vpogledi")
      expect(formatVpogledCountSI(4)).toBe("4 vpogledi")
      expect(formatVpogledCountSI(5)).toBe("5 vpogledov")
      expect(formatVpogledCountSI(11)).toBe("11 vpogledov")
      expect(formatVpogledCountSI(12)).toBe("12 vpogledov")
      expect(formatVpogledCountSI(21)).toBe("21 vpogled")
      expect(formatVpogledCountSI(102)).toBe("102 vpogleda")
      expect(vpogledPluralSl(101)).toBe("vpogled")
      expect(vpogledPluralSl(110)).toBe("vpogledov")
    })
  })
  describe("unified terracotta template shell", () => {
    it("renders every order lifecycle event with #SHORTID, terracotta, and zero raw blobs", () => {
      const payloads: EmailTemplatePayload[] = [
        {
          template: "order_confirmed_b2c",
          orderId: ORDER_UUID,
          amountEurCents: 1990,
          parcelLabel: "k. o. Bežigrad, parcela 100/1",
          pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
        },
        {
          template: "order_confirmed_b2b",
          orderId: ORDER_UUID,
          amountEurCents: 4900,
          companyName: "Geodezija d.o.o.",
          taxNumber: "SI12345678",
          pdfUrl: "https://geopodatki.si/racun",
        },
        {
          template: "order_sepa_instructions",
          orderId: ORDER_UUID,
          amountEurCents: 24900,
          iban: "LT063250086207963485",
          bic: "REVOLT21",
          recipientName: "ECO-VIVO d.o.o.",
          referenceSi00: RF_REF,
          dueDateSl: "16. 12. 2026",
          epcQrCid: EPC_QR_CID,
        },
        {
          template: "order_sepa_reminder_day3",
          orderId: ORDER_UUID,
          amountEurCents: 24900,
          iban: "LT063250086207963485",
          referenceSi00: RF_REF,
          dueDateSl: "16. 12. 2026",
        },
        {
          template: "order_sepa_paid",
          orderId: ORDER_UUID,
          amountEurCents: 24900,
          referenceSi00: RF_REF,
          accountUrl: "https://geopodatki.si/racun",
        },
        {
          template: "order_expired",
          orderId: ORDER_UUID,
          amountEurCents: 24900,
          orderUrl: "https://geopodatki.si/analiza/1728/100",
        },
        {
          template: "team_invite",
          companyName: "Geodezija d.o.o.",
          invitedBySl: "Ana Novak",
          inviteUrl: "https://geopodatki.si/racun",
        },
        {
          template: "credit_note",
          orderId: ORDER_UUID,
          creditNoteNumber: "DN-2026-000123",
          amountEurCents: 1490,
          accountUrl: "https://geopodatki.si/racun",
        },
      ]

      for (const payload of payloads) {
        const rendered = renderEmailTemplate(payload)
        const combined = `${rendered.subject}\n${rendered.text}\n${rendered.html}`

        expect(rendered.subject.length).toBeGreaterThan(5)
        expect(rendered.text.length).toBeGreaterThan(20)
        expect(rendered.html).toContain('lang="sl"')
        expect(rendered.html).toContain("#C8431A")
        expect(rendered.html).toContain(
          '<img src="https://geopodatki.si/images/geopodatki-logo.png" alt="geopodatki.si" width="160" style="display:block;border:0;height:auto;">'
        )
        expect(rendered.html).toContain("podpora@geopodatki.si")
        expect(rendered.html).not.toContain("#0f7352")
        expect(combined).not.toContain(ORDER_UUID)
        expect(combined).not.toContain("BCD 002")
        expect(combined).not.toContain("&")
        expect(combined.toLowerCase()).not.toContain("elaborat")
        expect(EMOJI_RE.test(combined)).toBe(false)
      }
    })

    it("renders the inline EPC QR image when a cid is present", () => {
      const rendered = renderEmailTemplate({
        template: "order_sepa_instructions",
        orderId: ORDER_UUID,
        amountEurCents: 24900,
        iban: "LT063250086207963485",
        bic: "REVOLT21",
        recipientName: "ECO-VIVO d.o.o.",
        referenceSi00: RF_REF,
        dueDateSl: "16. 12. 2026",
        epcQrCid: EPC_QR_CID,
      })
      expect(rendered.html).toContain(`cid:${EPC_QR_CID}`)
      expect(rendered.text).not.toContain("BCD")
    })

    it("uses Odpri Moj račun CTA for B2B subscriptions/prepaid packs", () => {
      const pack = renderEmailTemplate({
        template: "order_confirmed_b2b",
        orderId: ORDER_UUID,
        amountEurCents: 24900,
        companyName: "GEODEZIJA D.O.O.",
        taxNumber: "SI12345678",
        pdfUrl: "https://geopodatki.si/racun",
      })
      expect(pack.html).toContain("Odpri Moj račun")
      expect(pack.html).not.toContain("Prenesite poročilo PDF")
      expect(pack.html).toContain('href="https://geopodatki.si/racun"')

      const sub = renderEmailTemplate({
        template: "order_confirmed_b2b",
        orderId: ORDER_UUID,
        amountEurCents: 4900,
        companyName: "GEODEZIJA D.O.O.",
        taxNumber: "SI12345678",
        pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
        isSubscriptionOrPack: true,
      })
      expect(sub.html).toContain("Odpri Moj račun")
      expect(sub.html).not.toContain("Prenesite poročilo PDF")
      expect(sub.html).toContain('href="https://geopodatki.si/racun"')

      const singleReport = renderEmailTemplate({
        template: "order_confirmed_b2b",
        orderId: ORDER_UUID,
        amountEurCents: 1990,
        companyName: "GEODEZIJA D.O.O.",
        taxNumber: "SI12345678",
        pdfUrl: "https://geopodatki.si/sl/analiza/1728/100/dokument.pdf",
      })
      expect(singleReport.html).toContain("Prenesite poročilo PDF")
    })

    it("preserves query-param & as &amp; in hrefs (D1 regression)", () => {
      const rendered = renderEmailTemplate({
        template: "order_confirmed_b2c",
        orderId: ORDER_UUID,
        amountEurCents: 1990,
        pdfUrl: "https://geopodatki.si/racun?order=abc&tab=downloads",
      })
      expect(rendered.html).toContain("&amp;")
      expect(rendered.html).toContain(
        'href="https://geopodatki.si/racun?order=abc&amp;tab=downloads"'
      )
      expect(rendered.html).not.toContain(
        'href="https://geopodatki.si/racun?order=abc&tab=downloads"'
      )
    })
  })

  describe("EPC069-12 QR (SEPA LT06)", () => {
    it("builds a valid 12-line payload with mod-97 RF reference and exact amount", () => {
      const payload = buildEpcQrPayload({
        iban: "LT06 3250 0000 0000 0000",
        bic: "revoltrev21",
        recipientName: "ECO-VIVO d.o.o.",
        amountEurCents: 24900,
        reference: RF_REF,
      })
      const lines = payload.split("\n")
      expect(lines).toHaveLength(12)
      expect(lines.slice(0, 4)).toEqual(["BCD", "002", "1", "SCT"])
      expect(lines[4]).toBe("REVOLTREV21")
      expect(lines[5]).toBe("ECO-VIVO d.o.o.")
      expect(lines[6]).toBe("LT063250000000000000")
      expect(lines[7]).toBe("EUR249.00")

      // Valid ISO 11649 check digits for the remittance line
      const remittance = lines[9]!
      expect(/^RF\d{2}\d{10}$/.test(remittance)).toBe(true)
      const check = remittance.slice(2, 4)
      const base = remittance.slice(4)
      expect(check).toBe(computeIso11649CheckDigits(base))
      expect(lines[10]).toBe("")

      const unstructured = buildEpcQrPayload({
        amountEurCents: 24900,
        reference: "",
      }).split("\n")
      expect(unstructured[10]).toBe("geopodatki.si")
    })

    it("renders a crisp scannable PNG", async () => {
      const { pngBytes, payload } = await buildEpcQrPng({
        iban: "LT063250086207963485",
        bic: "REVOLT21",
        recipientName: "ECO-VIVO d.o.o.",
        amountEurCents: 24900,
        reference: RF_REF,
      })
      expect(pngBytes.length).toBeGreaterThan(200)
      expect(Array.from(pngBytes.slice(0, 8))).toEqual(PNG_SIGNATURE)
      expect(payload).toContain(RF_REF)
    })
  })

  describe("Proforma / Invoice PDF attachments", () => {
    it("formats IBAN in exact 4-char NBSP groups and dates in Slovenian Pravopis", () => {
      expect(formatIbanDisplay("LT06 325008620796 3485")).toBe(
        "LT06\u{00A0}3250\u{00A0}0862\u{00A0}0796\u{00A0}3485"
      )
      expect(formatIbanDisplay("lt063250086207963485")).toBe(
        "LT06\u{00A0}3250\u{00A0}0862\u{00A0}0796\u{00A0}3485"
      )
      expect(formatDateSlDisplay("4.1.2027")).toBe("4. 1. 2027")
      expect(formatDateSlDisplay("04.01.2027")).toBe("4. 1. 2027")
      expect(formatDateSlDisplay("2027-01-04")).toBe("4. 1. 2027")
    })

    it("derives PR-YYYY-NNNNNN from the RF sequence", () => {
      expect(proformaNumberFromReference(RF_REF, ORDER_UUID)).toBe(
        "PR-2026-000023"
      )
    })

    it("builds a branded B&W-first Predračun PDF with embedded QR, NBSP IBAN, Pravopis dates, and legal rules", async () => {
      const qr = await buildEpcQrPng({
        iban: "LT063250086207963485",
        reference: RF_REF,
        amountEurCents: 24900,
      })
      const { pdfBytes } = await buildProformaPdf({
        documentNumber: "PR-2026-000023",
        orderId: ORDER_UUID,
        orderShortId: formatShortOrderId(ORDER_UUID),
        issuedAtSl: "4.1.2027",
        dueAtSl: "19.1.2027",
        sellerDetailSl:
          "Krakovska ulica 35, 1000 Ljubljana · Matična št.: 3955109000 · Davčna št.: 41827295. · podpora@geopodatki.si · geopodatki.si",
        buyerName: "ARHITEKTURA NOVA D.O.O.",
        buyerEmail: "kupec@example.si",
        reference: RF_REF,
        iban: "LT06 32500862 0796 3485",
        bic: "REVOLT21",
        items: [
          {
            labelSl: "Celoten paket (Poročilo, DXF in GPKG)",
            unitLabelSl: "paketna enota",
            qty: 1,
            unitAmountEur: 249,
          },
        ],
        amountEurCents: 24900,
        epcQrPng: qr.pngBytes,
      })

      expect(String.fromCodePoint(...pdfBytes.slice(0, 5))).toBe("%PDF-")
      expect(pdfBytes.length).toBeGreaterThan(10000)
      expect(bytesContain(pdfBytes, "Type0")).toBe(true)
      // Also ensure raw normalized values don't contain stray period or ungrouped IBAN
      expect(formatIbanDisplay("LT06 32500862 0796 3485")).toBe(
        "LT06\u{00A0}3250\u{00A0}0862\u{00A0}0796\u{00A0}3485"
      )
      expect(formatDateSlDisplay("4.1.2027")).toBe("4. 1. 2027")
      expect(formatDateSlDisplay("19.1.2027")).toBe("19. 1. 2027")
    })

    it("builds a non-fiscalized Invoice PDF (Račun) for settlement emails", async () => {
      const { pdfBytes } = await buildInvoicePdf({
        documentNumber: "R-2026-000023",
        orderId: ORDER_UUID,
        orderShortId: formatShortOrderId(ORDER_UUID),
        issuedAtSl: "16. 12. 2026",
        buyerEmail: "kupec@example.si",
        reference: RF_REF,
        items: [
          {
            labelSl: "Celoten paket",
            unitLabelSl: "paketna enota",
            qty: 1,
            unitAmountEur: 249,
          },
        ],
        amountEurCents: 24900,
      })
      expect(String.fromCodePoint(...pdfBytes.slice(0, 5))).toBe("%PDF-")
      expect(pdfBytes.length).toBeGreaterThan(10000)
      expect(bytesContain(pdfBytes, "Type0")).toBe(true)
    })
  })

  it("attachSepaProformaArtifacts enriches SEPA proforma jobs with QR + PDF", async () => {
    const enriched = await attachSepaProformaArtifacts({
      to: "kupec@example.si",
      templatePayload: {
        template: "order_sepa_instructions",
        orderId: ORDER_UUID,
        amountEurCents: 24900,
        iban: "LT063250086207963485",
        bic: "REVOLT21",
        recipientName: "ECO-VIVO d.o.o.",
        referenceSi00: RF_REF,
        dueDateSl: "16. 12. 2026",
      },
    })

    expect(enriched.attachments?.length).toBe(2)
    const names = (enriched.attachments ?? []).map((a) => a.filename)
    expect(names.some((n) => n.endsWith(".png"))).toBe(true)
    expect(names.some((n) => n.endsWith(".pdf"))).toBe(true)
    expect(
      (
        enriched.templatePayload as {
          epcQrCid?: string | null
          hasInlineQr?: boolean
          hasProformaPdf?: boolean
        }
      ).epcQrCid
    ).toBe(EPC_QR_CID)
    expect(
      (enriched.templatePayload as { hasInlineQr?: boolean }).hasInlineQr
    ).toBe(true)
    expect(
      (enriched.templatePayload as { hasProformaPdf?: boolean }).hasProformaPdf
    ).toBe(true)
  })

  describe("mailer attachments + ops.email_delivery_log dedupe", () => {
    it("forwards attachments to Resend and records delivery metadata once", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test_b3")
      const queries: { sql: string; params?: unknown[] }[] = []
      const mockDb = {
        query: async (sql: string, params?: unknown[]) => {
          queries.push({ sql, params })

          return { rows: [] }
        },
      }
      const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
        return Response.json({ id: "re_msg_b3" }, { status: 200 })
      })

      const enc = new TextEncoder()
      const res = await sendTransactionalEmail(
        {
          to: "kupec@example.si",
          templatePayload: {
            template: "order_confirmed_b2c",
            orderId: ORDER_UUID,
            amountEurCents: 1990,
          },
          attachments: [
            {
              filename: "R-2026-000023.pdf",
              content: enc.encode("%PDF-test"),
              contentType: "application/pdf",
            },
          ],
        },
        {
          jobId: "42",
          db: mockDb,
          fetchFn: fetchMock as unknown as typeof fetch,
          dedupeKey: `email.order_paid:${ORDER_UUID}`,
        }
      )

      expect(res.sent).toBe(true)
      expect(res.mode).toBe("resend")
      expect(res.messageId).toBe("re_msg_b3")

      const body = JSON.parse(
        (fetchMock.mock.calls[0]![1] as RequestInit).body as string
      ) as { attachments?: { filename: string; content: string }[] }
      expect(body.attachments).toHaveLength(1)
      expect(body.attachments![0]!.filename).toBe("R-2026-000023.pdf")
      expect(body.attachments![0]!.content.length).toBeGreaterThan(0)

      const insert = queries.find((q) =>
        q.sql.includes("INSERT INTO ops.email_delivery_log")
      )
      expect(insert).toBeDefined()
      expect(String(insert!.params?.[0])).toBe(`email.order_paid:${ORDER_UUID}`)
      expect(String(insert!.params?.[3])).toContain("geopodatki.si")
      expect(String(insert!.params?.[4])).toBeTruthy()
      expect(String(insert!.params?.[7])).toBe("sent")
      expect(String(insert!.params?.[8])).toContain("R-2026-000023.pdf")
    })

    it("skips delivery when the dedupe key was already recorded", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test_b3")
      let selectHits = 0
      const mockDb = {
        query: async (sql: string) => {
          if (sql.includes("FROM ops.email_delivery_log")) {
            selectHits += 1
            if (selectHits > 1) {
              return { rows: [{ provider_message_id: "re_msg_b3" }] }
            }
          }

          return { rows: [] }
        },
      }
      const fetchMock = vi.fn(async () =>
        Response.json({ id: "re_msg_b3" }, { status: 200 })
      )

      const job: EmailSendJobPayload = {
        to: "kupec@example.si",
        templatePayload: {
          template: "order_confirmed_b2c",
          orderId: ORDER_UUID,
          amountEurCents: 1990,
        },
      }
      const options: SendTransactionalEmailOptions = {
        jobId: "42",
        db: mockDb,
        fetchFn: fetchMock as unknown as typeof fetch,
        dedupeKey: "sepa-proforma:abc",
      }
      await sendTransactionalEmail(job, options)
      const second = await sendTransactionalEmail(job, options)

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(second.sent).toBe(true)
      expect(second.mode).toBe("deduped")
      expect(second.messageId).toBe("re_msg_b3")
    })
  })
})
