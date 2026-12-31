import { createHmac, timingSafeEqual } from "node:crypto"

import { formatRfReferenceDisplay } from "../commands/create-checkout-order.js"

const REVOLUT_SEPA_EXPLAINER =
  "Prejemnik: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana · Banka: Revolut Bank UAB (LT IBAN) · SEPA nakazilo v EUR brez dodatnih stroškov."

function formatIbanGroups(iban: string): string {
  return iban
    .replaceAll(/\s+/g, "")
    .toUpperCase()
    .replaceAll(/(.{4})(?=.)/g, "$1 ")
}

export type EmailTemplateKind =
  | "auth_user_magic_link"
  | "auth_admin_magic_link"
  | "auth_admin_invite"
  | "order_confirmed"
  | "order_confirmed_b2c"
  | "order_confirmed_b2b"
  | "order_sepa_instructions"
  | "order_sepa_reminder_day3"
  | "order_sepa_paid"
  | "order_expired"
  | "team_invite"
  | "credit_note"
  | "invoice_minimax_issued"
  | "order_refunded"
  | "subscription_activated"
  | "subscription_dunning"
  | "subscription_canceled"
  | "contact_received"
  | "contact_user_receipt"
  | "contact_admin_alert"
  | "feedback_suggestion_receipt"
  | "partner_application_receipt"
  | "account_deleted_gdpr"
  | "gz1c_decree_alert_confirmation"
  | "admin_ops_alert"

export interface RenderedEmailTemplate {
  subject: string
  text: string
  html: string
}

/**
 * Unified terracotta brand contract for every transactional email
 * (blueprint §4.1): primary `#C8431A`, hover `#A83612`, warm paper `#FAFAF9`,
 * slate ink `#0F172A`.
 */
export const EMAIL_PALETTE = {
  primary: "#C8431A",
  primaryHover: "#A83612",
  paper: "#FAFAF9",
  ink: "#0F172A",
  muted: "#5A6570",
  line: "#E5DEDA",
} as const

export type EmailTemplatePayload =
  | {
      template: "auth_user_magic_link"
      magicLinkUrl: string
      recipientName?: string | null
    }
  | {
      template: "auth_admin_magic_link"
      magicLinkUrl: string
    }
  | {
      template: "auth_admin_invite"
      name: string
      roleLabelSl: string
      inviteUrl: string
      isAdminPortal?: boolean
    }
  | {
      template: "order_confirmed" | "order_confirmed_b2c"
      orderId: string
      amountEurCents: number
      parcelLabel?: string | null
      parcelNumbers?: readonly string[] | null
      koId?: string | number | null
      totalAreaM2?: number | null
      packageType?: string | null
      sku?: string | null
      pdfUrl?: string | null
      dxfUrl?: string | null
      gpkgUrl?: string | null
      accountUrl?: string | null
      magicLoginUrl?: string | null
    }
  | {
      template: "order_confirmed_b2b"
      orderId: string
      amountEurCents: number
      companyName: string
      taxNumber: string
      parcelLabel?: string | null
      parcelNumbers?: readonly string[] | null
      koId?: string | number | null
      totalAreaM2?: number | null
      pdfUrl?: string | null
      dxfUrl?: string | null
      gpkgUrl?: string | null
      accountUrl?: string | null
      invoiceUrl?: string | null
      magicLoginUrl?: string | null
      /** True when the B2B order is a subscription or prepaid pack (shows `Odpri Moj račun` CTA). */
      isSubscriptionOrPack?: boolean
    }
  | {
      template: "order_sepa_instructions"
      orderId: string
      amountEurCents: number
      iban: string
      bic: string
      recipientName: string
      referenceSi00: string
      dueDateSl: string
      epcQrPayload?: string | null
      /**
       * Content-ID of the inline EPC QR PNG attachment
       * (`<img src="cid:...">`), set by `attachSepaProformaArtifacts`.
       */
      epcQrCid?: string | null
      /** Explicit flag set by `attachSepaProformaArtifacts` when Proforma PDF is attached. */
      hasProformaPdf?: boolean | null
      /** Explicit flag set by `attachSepaProformaArtifacts` when inline EPC QR PNG is attached. */
      hasInlineQr?: boolean | null
      accountUrl?: string | null
      buyerName?: string | null
      buyerAddress?: string | null
      buyerPostalCode?: string | null
      buyerCity?: string | null
      buyerTaxNumber?: string | null
      sku?: string | null
      billingCycle?: "monthly" | "annual" | null
      parcelLabel?: string | null
      koName?: string | null
    }
  | {
      template: "order_expired"
      orderId: string
      amountEurCents: number
      orderUrl: string
    }
  | {
      template: "team_invite"
      companyName: string
      invitedBySl: string
      inviteUrl: string
    }
  | {
      template: "credit_note"
      orderId: string
      creditNoteNumber: string
      amountEurCents: number
      reasonSl?: string | null
      accountUrl: string
    }
  | {
      template: "order_sepa_reminder_day3"
      orderId: string
      amountEurCents: number
      iban: string
      referenceSi00: string
      dueDateSl: string
    }
  | {
      template: "order_sepa_paid"
      orderId: string
      amountEurCents: number
      referenceSi00?: string | null
      accountUrl: string
    }
  | {
      template: "invoice_minimax_issued"
      orderId: string
      invoiceNumber: string
      eorCode?: string | null
      amountEurCents: number
      invoiceUrl: string
    }
  | {
      template: "order_refunded"
      orderId: string
      amountEurCents: number
      reasonSl?: string | null
    }
  | {
      template: "subscription_activated"
      tierLabelSl: string
      monthlyCredits: number
      accountUrl: string
      amountEurCents: number
    }
  | {
      template: "subscription_dunning"
      orderId: string
      stage: 1 | 2 | 3
      amountEurCents: number
      billingPortalUrl: string
      timestampSl?: string
    }
  | {
      template: "subscription_canceled"
      tierLabelSl: string
      accessUntilSl: string
      accountUrl: string
    }
  | {
      template:
        | "contact_received"
        | "contact_user_receipt"
        | "contact_admin_alert"
      senderName: string
      senderEmail: string
      topic: string
      messagePreview: string
      isAdminAlert?: boolean
    }
  | {
      template: "feedback_suggestion_receipt"
      senderName?: string | null
      subjectKey?: string | null
      messagePreview: string
    }
  | {
      template: "partner_application_receipt"
      companyName: string
      contactEmail: string
      isAdminAlert?: boolean
    }
  | {
      template: "account_deleted_gdpr"
      email: string
      deletedAtSl: string
    }
  | {
      template: "gz1c_decree_alert_confirmation"
      consentAuditId: string
      consentDateSl: string
      parcelRef?: string | null
      privacyUrl: string
      unsubscribeUrl: string
    }
  | {
      template: "admin_ops_alert"
      alertKind:
        | "paid_order"
        | "eor_outage"
        | "sepa_mismatch"
        | "paid_no_artifact_sla"
        | "legislation_change"
      titleSl: string
      detailsSl: string
      orderId?: string | null
      timestampSl?: string | null
    }

export function formatLjubljanaDateTime(date: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("sl-SI", {
    timeZone: "Europe/Ljubljana",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })

  return fmt.format(date)
}

export function formatLjubljanaDueDate15Days(from: Date = new Date()): string {
  const due = new Date(from.getTime() + 15 * 24 * 60 * 60 * 1000)
  const fmt = new Intl.DateTimeFormat("sl-SI", {
    timeZone: "Europe/Ljubljana",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  })

  return fmt.format(due).replaceAll(/\.\s*/g, ". ").replace(/\. $/, "")
}

export function signInvoiceLinkToken(
  orderId: string,
  secret: string,
  ttlSeconds = 7 * 24 * 60 * 60
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const payload = `${orderId}.${String(exp)}`
  const sig = createHmac("sha256", secret).update(payload).digest("base64url")

  return `${String(exp)}.${sig}`
}

export function verifyInvoiceLinkToken(
  orderId: string,
  token: string,
  secret: string
): boolean {
  const parts = token.split(".")
  if (parts.length !== 2) return false
  const [expStr, sig] = parts as [string, string]
  const exp = Number(expStr)
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false
  }
  const expected = createHmac("sha256", secret)
    .update(`${orderId}.${expStr}`)
    .digest("base64url")
  const a = Buffer.from(sig, "utf8")
  const b = Buffer.from(expected, "utf8")

  return a.length === b.length && timingSafeEqual(a, b)
}

function formatEurCentsSl(cents: number): string {
  const eur = cents / 100

  return `${eur.toFixed(2).replace(".", ",")} €`
}

function formatOrderParcelLineSl(payload: {
  parcelLabel?: string | null
  parcelNumbers?: readonly string[] | null
  koId?: string | number | null
  totalAreaM2?: number | null
}): string | null {
  const dedupedParcels = Array.from(
    new Set(
      (payload.parcelNumbers ?? [])
        .flatMap((raw) => raw.split(/[+,]/))
        .map((p) => p.trim())
        .filter(Boolean)
    )
  )
  const areaSuffix =
    typeof payload.totalAreaM2 === "number" &&
    Number.isFinite(payload.totalAreaM2) &&
    payload.totalAreaM2 > 0
      ? ` (${String(Math.round(payload.totalAreaM2)).replaceAll(/\B(?=(\d{3})+(?!\d))/g, ".")} m²)`
      : ""
  const koTrim =
    payload.koId !== null && payload.koId !== undefined
      ? String(payload.koId).trim()
      : ""

  if (dedupedParcels.length > 1) {
    return koTrim
      ? `Obravnavane nepremičnine: k.o. ${koTrim} · parcele ${dedupedParcels.join(", ")}${areaSuffix}.`
      : `Parcele: ${dedupedParcels.join(", ")}${areaSuffix}.`
  }

  if (payload.parcelLabel?.trim()) {
    return `Obravnavana nepremičnina: ${payload.parcelLabel.trim()}.`
  }

  if (dedupedParcels.length === 1) {
    return koTrim
      ? `Obravnavana nepremičnina: k.o. ${koTrim} · parcela ${dedupedParcels[0]}${areaSuffix}.`
      : `Obravnavana nepremičnina: parcela ${dedupedParcels[0]}${areaSuffix}.`
  }

  return null
}

/**
 * Unified user-facing order reference (blueprint §4.1): `#` + first 8 hex
 * chars, uppercased — `#6B7EC3B4`. Raw 36-char UUIDs never render in emails.
 */
export function formatShortOrderId(orderId: string): string {
  const cleaned = orderId.replaceAll(/[^0-9A-Za-z]/g, "")

  return `#${cleaned.slice(0, 8).toUpperCase()}`
}

/** `D. M. YYYY` in Europe/Ljubljana (Slovenian Pravopis, no leading zeros). */
export function formatLjubljanaDateSl(date: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("sl-SI", {
    timeZone: "Europe/Ljubljana",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  })

  return fmt.format(date).replaceAll(/\.\s*/g, ". ").replace(/\. $/, "")
}

/**
 * Slovenian `vpogled` plural (blueprint §3.3 / B3): 1 vpogled, 2 vpogleda,
 * 3/4 vpogledi, 5+ vpogledov (with 11–14 and X11–X14 exceptions).
 */
export function vpogledPluralSl(count: number): string {
  const abs = Math.abs(Math.trunc(count))
  const lastTwo = abs % 100
  if (lastTwo >= 11 && lastTwo <= 14) return "vpogledov"
  const last = abs % 10
  if (last === 1) return "vpogled"
  if (last === 2) return "vpogleda"
  if (last === 3 || last === 4) return "vpogledi"

  return "vpogledov"
}

export function formatVpogledCountSI(count: number): string {
  return `${String(count)} ${vpogledPluralSl(count)}`
}

/** Slovenian `parcela` plural (1 parcela / 2 parceli / 3–4 parcele / 5+ parcel). */
export function formatParcelCountSI(count: number): string {
  const abs = Math.abs(Math.trunc(count))
  const lastTwo = abs % 100
  const last = abs % 10
  const noun =
    lastTwo >= 11 && lastTwo <= 14
      ? "parcel"
      : last === 1
        ? "parcela"
        : last >= 2 && last <= 4
          ? "parcele"
          : "parcel"

  return `${String(count)} ${noun}`
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "(")
    .replaceAll(">", ")")
    .replaceAll('"', "'")
}

function ctaButtonHtml(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background-color:#C8431A;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px;line-height:1;">${escapeHtml(label)}</a>`
}

function secondaryButtonHtml(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background-color:#FAFAF9;color:#C8431A;border:1px solid #C8431A;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;font-size:13px;line-height:1;margin-right:8px;margin-top:4px;">${escapeHtml(label)}</a>`
}

function wrapHtmlEmail(
  title: string,
  bodyParagraphs: string[],
  options?: { preheader?: string }
): string {
  const body = bodyParagraphs
    .filter((p) => p !== "")
    .map(
      (p) =>
        `<p style="margin:0 0 12px;line-height:1.55;color:#0F172A;">${p}</p>`
    )
    .join("")
  const preheader = options?.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(options.preheader)}</div>`
    : ""

  const headingHtml = escapeHtml(title).replaceAll(
    "geopodatki.si",
    '<a href="https://geopodatki.si" style="color:#C8431A;text-decoration:none;">geopodatki.si</a>'
  )

  return [
    "<!doctype html>",
    '<html lang="sl">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `<title>${escapeHtml(title)}</title></head>`,
    "<body style=\"margin:0;padding:0;background:#FAFAF9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;\">",
    preheader,
    '<div style="background:#FAFAF9;padding:24px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;border-collapse:collapse;"><tr><td>',
    '<div style="background:#FFFFFF;border:1px solid #E5DEDA;border-bottom:3px solid #C8431A;border-radius:12px 12px 0 0;padding:20px 24px;">',
    '<a href="https://geopodatki.si" style="text-decoration:none;display:inline-block;"><img src="https://geopodatki.si/images/geopodatki-logo.png" alt="geopodatki.si" width="160" style="display:block;border:0;height:auto;"></a>',
    "</div>",
    '<div style="background:#ffffff;border:1px solid #E5DEDA;border-top:none;border-radius:0 0 12px 12px;padding:24px;">',
    `<h2 style="margin:0 0 16px;color:#C8431A;font-size:18px;">${headingHtml}</h2>`,
    body,
    "</div>",
    '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr><td style="padding:16px 4px 0;">',
    `<p style="margin:0;font-size:12px;color:#5A6570;line-height:1.6;">geopodatki.si · ECO-VIVO d.o.o. · podpora@geopodatki.si</p>`,
    "</td></tr></table>",
    "</td></tr></table>",
    "</div>",
    "</body></html>",
  ].join("")
}

export function renderEmailTemplate(
  payload: EmailTemplatePayload
): RenderedEmailTemplate {
  switch (payload.template) {
    case "auth_user_magic_link": {
      const subject = "Prijava v vaš poslovni račun geopodatki.si"
      const greeting = payload.recipientName
        ? `Spoštovani ${payload.recipientName},`
        : "Spoštovani,"
      const text = [
        greeting,
        "Za enoklikno prijavo v vaš račun geopodatki.si uporabite spodnjo povezavo:",
        payload.magicLinkUrl,
        "Če prijave niste zahtevali, to sporočilo prezrite.",
        "geopodatki.si · ECO-VIVO d.o.o. · podpora@geopodatki.si",
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          escapeHtml(greeting),
          "Za enoklikno prijavo v vaš račun geopodatki.si kliknite spodnji gumb:",
          ctaButtonHtml(payload.magicLinkUrl, "Prijavite se v račun"),
          '<span style="font-size:12px;color:#5A6570;">Če prijave niste zahtevali, to sporočilo prezrite.</span>',
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "auth_admin_magic_link": {
      const subject = "Prijava v nadzorno ploščo geopodatki.si"
      const text = [
        "Spoštovani,",
        "Za enoklikno prijavo v nadzorno ploščo geopodatki.si uporabite spodnjo povezavo:",
        payload.magicLinkUrl,
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          "Spoštovani,",
          "Za enoklikno prijavo v nadzorno ploščo geopodatki.si kliknite spodnji gumb:",
          ctaButtonHtml(payload.magicLinkUrl, "Odprite nadzorno ploščo"),
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "auth_admin_invite": {
      const subject = payload.isAdminPortal
        ? "Povabilo v nadzorno ploščo geopodatki.si"
        : "Povabilo v portal geopodatki.si"
      const text = [
        `Spoštovani ${payload.name},`,
        `Vabljeni ste v sistem geopodatki.si z vlogo ${payload.roleLabelSl}.`,
        `Odprite račun in se prijavite na povezavi: ${payload.inviteUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          `Spoštovani ${escapeHtml(payload.name)},`,
          `Vabljeni ste v sistem <strong>geopodatki.si</strong> z vlogo <strong>${escapeHtml(payload.roleLabelSl)}</strong>.`,
          "Za enkratno prijavo brez gesla (in po želji nastavitev ključa Passkey) kliknite spodnji gumb:",
          ctaButtonHtml(payload.inviteUrl, "Odprite račun in se prijavite"),
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "order_confirmed":
    case "order_confirmed_b2c": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Potrdilo naročila ${orderRef} — geopodatki.si`
      const accountUrl =
        payload.accountUrl ??
        payload.magicLoginUrl ??
        "https://geopodatki.si/racun"
      const primaryPdfUrl = payload.magicLoginUrl ?? payload.pdfUrl ?? null
      const isDxfOnly =
        payload.packageType === "dxf_only" || payload.sku === "dxf_only"
      const cadDownloadUrl =
        payload.dxfUrl ?? payload.gpkgUrl ?? primaryPdfUrl ?? accountUrl
      const parcelLine = formatOrderParcelLineSl(payload)
      const text = [
        "Spoštovani,",
        `Vaše naročilo ${orderRef} v znesku ${amount} je uspešno potrjeno.`,
        parcelLine ?? "Vaš dostop do naročenih vsebin je aktiven.",
        isDxfOnly
          ? `Prenos CAD datotek (DXF/GPKG): ${cadDownloadUrl}`
          : primaryPdfUrl
            ? `Prenos poročila PDF: ${primaryPdfUrl}`
            : "",
        payload.dxfUrl ? `Prenos vektorske skice DXF: ${payload.dxfUrl}` : "",
        payload.gpkgUrl
          ? `Prenos paketa GeoPackage GPKG: ${payload.gpkgUrl}`
          : "",
        payload.magicLoginUrl
          ? `Prijava in dostop do naročila z enim klikom: ${payload.magicLoginUrl}`
          : `Dostop do računa in naročil: ${accountUrl}`,
        "Potrditev soglasja (135. člen ZVPot-1): Strinjali ste se, da se digitalna vsebina dobavi takoj, in potrdili, da s tem izgubite pravico do odstopa od pogodbe.",
      ]
        .filter(Boolean)
        .join("\n\n")

      const htmlParagraphs = [
        "Spoštovani,",
        `Vaše naročilo <strong>${orderRef}</strong> v znesku <strong>${amount}</strong> je uspešno potrjeno.`,
        parcelLine
          ? escapeHtml(parcelLine)
          : "Vaš dostop do naročenih vsebin je aktiven.",
      ]
      if (isDxfOnly) {
        htmlParagraphs.push(
          ctaButtonHtml(cadDownloadUrl, "Prenesite CAD datoteke (DXF/GPKG)")
        )
        if (payload.magicLoginUrl) {
          htmlParagraphs.push(
            secondaryButtonHtml(
              payload.magicLoginUrl,
              "Prijava v račun z enim klikom"
            )
          )
        }
      } else if (primaryPdfUrl) {
        htmlParagraphs.push(
          ctaButtonHtml(
            primaryPdfUrl,
            payload.magicLoginUrl
              ? "Odprite analizo in prenesite PDF"
              : "Prenesite poročilo PDF"
          )
        )
      } else {
        htmlParagraphs.push(
          ctaButtonHtml(accountUrl, "Dostop do računa in naročil")
        )
      }
      if (payload.dxfUrl || payload.gpkgUrl) {
        const cadButtons = [
          payload.dxfUrl
            ? secondaryButtonHtml(payload.dxfUrl, "Prenesite DXF")
            : "",
          payload.gpkgUrl
            ? secondaryButtonHtml(payload.gpkgUrl, "Prenesite GPKG")
            : "",
        ]
          .filter(Boolean)
          .join("")
        htmlParagraphs.push(cadButtons)
      }
      if (isDxfOnly || primaryPdfUrl) {
        htmlParagraphs.push(secondaryButtonHtml(accountUrl, "Odpri Moj račun"))
      }
      htmlParagraphs.push(
        `<span style="font-size:12px;color:#57534e;">Potrditev soglasja (135. člen ZVPot-1): Strinjali ste se, da se digitalna vsebina dobavi takoj, in potrdili, da s tem izgubite pravico do odstopa od pogodbe.</span>`
      )

      return { subject, text, html: wrapHtmlEmail(subject, htmlParagraphs) }
    }

    case "order_confirmed_b2b": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Potrdilo poslovnega naročila ${orderRef} — geopodatki.si`
      const accountUrl =
        payload.accountUrl ??
        payload.magicLoginUrl ??
        "https://geopodatki.si/racun"
      const showAccountCta =
        Boolean(payload.isSubscriptionOrPack) ||
        !payload.pdfUrl ||
        /\/racun(?:[?#].*)?$/.test(payload.pdfUrl)
      const b2bParcelLine = formatOrderParcelLineSl(payload)
      const text = [
        "Spoštovani,",
        `Poslovno naročilo ${orderRef} za podjetje ${payload.companyName} (ID za DDV / DŠ: ${payload.taxNumber}) v znesku ${amount} je uspešno potrjeno.`,
        b2bParcelLine ?? "Vaš dostop do paketov je aktiven.",
        !showAccountCta && payload.pdfUrl
          ? `Prenos poročila PDF: ${payload.pdfUrl}`
          : "",
        payload.dxfUrl ? `Prenos vektorske skice DXF: ${payload.dxfUrl}` : "",
        payload.gpkgUrl
          ? `Prenos paketa GeoPackage GPKG: ${payload.gpkgUrl}`
          : "",
        payload.invoiceUrl
          ? `Prenos računa / predračuna PDF: ${payload.invoiceUrl}`
          : "",
        payload.magicLoginUrl
          ? `Prijava v račun z enim klikom: ${payload.magicLoginUrl}`
          : "",
        `Dostop do računa in naročil: ${accountUrl}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const htmlParagraphs = [
        "Spoštovani,",
        `Poslovno naročilo <strong>${orderRef}</strong> za podjetje <strong>${escapeHtml(payload.companyName)}</strong> (DŠ: ${escapeHtml(payload.taxNumber)}) v znesku <strong>${amount}</strong> je uspešno potrjeno.`,
        b2bParcelLine
          ? escapeHtml(b2bParcelLine)
          : "Vaš dostop do paketov je aktiven.",
        ...(showAccountCta
          ? [
              ctaButtonHtml(
                payload.magicLoginUrl ?? accountUrl,
                payload.magicLoginUrl
                  ? "Prijava v račun z enim klikom"
                  : "Odpri Moj račun"
              ),
            ]
          : [
              ctaButtonHtml(
                payload.magicLoginUrl ?? payload.pdfUrl!,
                payload.magicLoginUrl
                  ? "Odprite analizo in prenesite PDF"
                  : "Prenesite poročilo PDF"
              ),
            ]),
        ...(payload.dxfUrl || payload.gpkgUrl
          ? [
              [
                payload.dxfUrl
                  ? secondaryButtonHtml(payload.dxfUrl, "Prenesite DXF")
                  : "",
                payload.gpkgUrl
                  ? secondaryButtonHtml(payload.gpkgUrl, "Prenesite GPKG")
                  : "",
              ]
                .filter(Boolean)
                .join(""),
            ]
          : []),
        ...(payload.invoiceUrl
          ? [
              secondaryButtonHtml(
                payload.invoiceUrl,
                "Prenesite račun / predračun PDF"
              ),
            ]
          : []),
        ...(!showAccountCta && payload.pdfUrl
          ? [secondaryButtonHtml(accountUrl, "Odpri Moj račun")]
          : []),
      ]

      return { subject, text, html: wrapHtmlEmail(subject, htmlParagraphs) }
    }

    case "order_sepa_instructions": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const displayIban = formatIbanGroups(payload.iban)
      const displayRef = formatRfReferenceDisplay(payload.referenceSi00)
      const subject = `Predračun in SEPA navodila ${orderRef} — geopodatki.si`
      const accountUrl = payload.accountUrl ?? "https://geopodatki.si/racun"
      const hasProformaPdf = payload.hasProformaPdf === true
      const hasInlineQr = Boolean(payload.hasInlineQr ?? payload.epcQrCid)
      const attachmentNote = hasProformaPdf
        ? hasInlineQr
          ? "Predračun je v priponki; plačilno QR kodo najdete zgoraj."
          : "Predračun najdete v priponki tega sporočila."
        : ""
      const text = [
        "Spoštovani,",
        `za naročilo ${orderRef} smo pripravili predračun za SEPA nakazilo na račun podjetja.`,
        `Prejemnik: ${payload.recipientName}`,
        `IBAN: ${displayIban} (BIC: ${payload.bic})`,
        REVOLUT_SEPA_EXPLAINER,
        `Znesek: ${amount}`,
        `Sklic: ${displayRef}`,
        `Rok plačila (15 dni, Europe/Ljubljana): ${payload.dueDateSl}`,
        attachmentNote,
        `Odpri Moj račun in predračun: ${accountUrl}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          "Spoštovani,",
          `Za naročilo <strong>${orderRef}</strong> smo pripravili predračun za SEPA nakazilo na račun podjetja.`,
          `Prejemnik: <strong>${escapeHtml(payload.recipientName)}</strong><br>IBAN: <strong>${escapeHtml(displayIban)}</strong> (BIC: ${escapeHtml(payload.bic)})<br><span style="color:#5A6570;font-size:12px;">${escapeHtml(REVOLUT_SEPA_EXPLAINER)}</span><br>Znesek: <strong>${amount}</strong><br>Sklic: <strong>${escapeHtml(displayRef)}</strong><br>Rok plačila: <strong>${escapeHtml(payload.dueDateSl)}</strong>`,
          payload.epcQrCid
            ? `<img src="cid:${escapeHtml(payload.epcQrCid)}" alt="EPC QR plačilna koda" width="160" height="160" style="display:block;margin:8px 0;border:1px solid #E5DEDA;border-radius:8px;">`
            : "",
          attachmentNote,
          ctaButtonHtml(accountUrl, "Odpri Moj račun in predračun"),
        ],
        { preheader: `Znesek ${amount} · Sklic ${displayRef}` }
      )

      return { subject, text, html }
    }

    case "order_sepa_reminder_day3": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Opomnik za SEPA plačilo ${orderRef} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `prijazno vas opominjamo na odprti predračun za naročilo ${orderRef} v znesku ${amount}.`,
        `IBAN: ${payload.iban} · Sklic: ${payload.referenceSi00} · Rok plačila: ${payload.dueDateSl}.`,
        "Če ste plačilo že izvedli, to sporočilo prezrite.",
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Prijazno vas opominjamo na odprti SEPA predračun za naročilo <strong>${orderRef}</strong> v znesku <strong>${amount}</strong>.`,
        `IBAN: <strong>${escapeHtml(payload.iban)}</strong> · Sklic: <strong>${escapeHtml(payload.referenceSi00)}</strong> · Rok plačila: <strong>${escapeHtml(payload.dueDateSl)}</strong>`,
        "Če ste plačilo že izvedli, to sporočilo prezrite.",
      ])

      return { subject, text, html }
    }

    case "order_sepa_paid": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `SEPA plačilo prejeto ${orderRef} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `potrjujemo prejem vašega SEPA plačila v znesku ${amount} za naročilo ${orderRef}.`,
        payload.referenceSi00 ? `Sklic plačila: ${payload.referenceSi00}.` : "",
        `Do vaših dokumentov dostopate na: ${payload.accountUrl}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo prejem vašega SEPA plačila v znesku <strong>${amount}</strong> za naročilo <strong>${orderRef}</strong>.`,
        ...(payload.referenceSi00
          ? [
              `Sklic plačila: <strong>${escapeHtml(payload.referenceSi00)}</strong>`,
            ]
          : []),
        ctaButtonHtml(payload.accountUrl, "Odprite svoj račun"),
      ])

      return { subject, text, html }
    }

    case "invoice_minimax_issued": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Izdani račun št. ${payload.invoiceNumber} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `za naročilo ${orderRef} v znesku ${amount} smo izdali račun št. ${payload.invoiceNumber}.`,
        payload.eorCode ? `Oznaka EOR: ${payload.eorCode}` : "",
        `Račun lahko pregledate in prenesete na varni povezavi (veljavna 7 dni): ${payload.invoiceUrl}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Za naročilo <strong>${orderRef}</strong> v znesku <strong>${amount}</strong> smo izdali račun št. <strong>${escapeHtml(payload.invoiceNumber)}</strong>.`,
        ...(payload.eorCode
          ? [`EOR potrdilo: <code>${escapeHtml(payload.eorCode)}</code>`]
          : []),
        ctaButtonHtml(payload.invoiceUrl, "Odprite in prenesite račun"),
      ])

      return { subject, text, html }
    }

    case "order_refunded": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Potrdilo vračila kupnine ${orderRef} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `potrjujemo vračilo zneska ${amount} za naročilo ${orderRef}.`,
        payload.reasonSl ? `Razlog: ${payload.reasonSl}` : "",
        "Sredstva bodo vidna na vašem plačilnem sredstvu v 3–5 delovnih dneh.",
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo vračilo zneska <strong>${amount}</strong> za naročilo <strong>${orderRef}</strong>.`,
        ...(payload.reasonSl
          ? [`Razlog: ${escapeHtml(payload.reasonSl)}`]
          : []),
        "Sredstva bodo vidna na vašem plačilnem sredstvu v 3–5 delovnih dneh.",
      ])

      return { subject, text, html }
    }

    case "subscription_activated": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Aktivacija poslovne naročnine ${payload.tierLabelSl} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `vaša poslovna naročnina ${payload.tierLabelSl} (${amount}) je aktivirana.`,
        `Mesečna kvota vpogledov: ${formatVpogledCountSI(payload.monthlyCredits)} (brez prenosa v naslednji mesec).`,
        `Naročnino in prenose upravljate v portalu: ${payload.accountUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Vaša poslovna naročnina <strong>${escapeHtml(payload.tierLabelSl)}</strong> (${amount}) je aktivirana.`,
        `Mesečna kvota: <strong>${formatVpogledCountSI(payload.monthlyCredits)}</strong> (mesečna osvežitev, brez prenosa neporabljenih vpogledov).`,
        ctaButtonHtml(payload.accountUrl, "Odprite poslovni račun"),
      ])

      return { subject, text, html }
    }

    case "subscription_dunning": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const ts = payload.timestampSl ?? formatLjubljanaDateTime()
      const orderRef = formatShortOrderId(payload.orderId)
      const stageTitles: Record<1 | 2 | 3, string> = {
        1: "Neuspešna bremenitev naročnine — prvi opomnik",
        2: "Drugi opomnik pred začasno omejitvijo dostopa",
        3: "Zadnji opomnik: naročnina bo preklicana",
      }
      const subject = `${stageTitles[payload.stage]} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `ob ${ts} (Europe/Ljubljana) bremenitev vaše naročnine (${orderRef}) v znesku ${amount} ni uspela (opomnik ${String(payload.stage)}/3).`,
        `Prosimo, posodobite plačilno sredstvo na povezavi: ${payload.billingPortalUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Ob ${escapeHtml(ts)} (Europe/Ljubljana) bremenitev vaše naročnine (<strong>${orderRef}</strong>) v znesku <strong>${amount}</strong> ni uspela (opomnik ${String(payload.stage)}/3).`,
        ctaButtonHtml(payload.billingPortalUrl, "Posodobite plačilno sredstvo"),
      ])

      return { subject, text, html }
    }

    case "subscription_canceled": {
      const subject = `Preklic naročnine ${payload.tierLabelSl} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `potrjujemo preklic vaše naročnine ${payload.tierLabelSl}.`,
        `Dostop do vseh funkcij paketa ostaja aktiven do konca plačanega obdobja (${payload.accessUntilSl}).`,
        `Podrobnosti lahko preverite na: ${payload.accountUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo preklic vaše naročnine <strong>${escapeHtml(payload.tierLabelSl)}</strong>.`,
        `Dostop do vseh funkcij paketa ostaja aktiven do <strong>${escapeHtml(payload.accessUntilSl)}</strong>.`,
        ctaButtonHtml(payload.accountUrl, "Preglejte svoj račun"),
      ])

      return { subject, text, html }
    }

    case "contact_received":
    case "contact_user_receipt":
    case "contact_admin_alert": {
      const isAlert =
        payload.template === "contact_admin_alert" ||
        Boolean(payload.isAdminAlert)
      if (isAlert) {
        const subject = `[geopodatki.si] Novo sporočilo s kontaktnega obrazca: ${payload.topic}`
        const text = `Pošiljatelj: ${payload.senderName} (${payload.senderEmail})\nTema: ${payload.topic}\n\n${payload.messagePreview}`
        const html = wrapHtmlEmail(
          subject,
          [
            `Pošiljatelj: <strong>${escapeHtml(payload.senderName)}</strong> (${escapeHtml(payload.senderEmail)})`,
            `Tema: ${escapeHtml(payload.topic)}`,
            escapeHtml(payload.messagePreview),
          ],
          undefined
        )

        return { subject, text, html }
      }
      const subject = "Potrdilo prejema vašega sporočila — geopodatki.si"
      const text = [
        `Spoštovani ${payload.senderName},`,
        `zahvaljujemo se vam za vaše sporočilo glede teme "${payload.topic}". Odgovorili vam bomo v najkrajšem možnem času.`,
        "Lep pozdrav,\nEkipa geopodatki.si",
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          `Spoštovani ${escapeHtml(payload.senderName)},`,
          `Zahvaljujemo se vam za vaše sporočilo glede teme <strong>${escapeHtml(payload.topic)}</strong>. Odgovorili vam bomo v najkrajšem možnem času.`,
          "Lep pozdrav,<br>Ekipa geopodatki.si",
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "feedback_suggestion_receipt": {
      const subject = "Zahvala za vaš predlog izboljšave — geopodatki.si"
      const greeting = payload.senderName
        ? `Spoštovani ${payload.senderName},`
        : "Spoštovani,"
      const text = [
        greeting,
        "zahvaljujemo se vam za posredovani predlog izboljšave podatkov na portalu geopodatki.si.",
        payload.subjectKey ? `Oznaka predmeta: ${payload.subjectKey}` : "",
        `Vaš zapis: ${payload.messagePreview}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          escapeHtml(greeting),
          "Zahvaljujemo se vam za posredovani predlog izboljšave podatkov na portalu geopodatki.si.",
          ...(payload.subjectKey
            ? [
                `Oznaka predmeta: <code>${escapeHtml(payload.subjectKey)}</code>`,
              ]
            : []),
          escapeHtml(payload.messagePreview),
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "partner_application_receipt": {
      const subject = payload.isAdminAlert
        ? `[geopodatki.si] Nova partnerska prijava: ${payload.companyName}`
        : "Potrdilo prejema partnerske prijave — geopodatki.si"
      const text = payload.isAdminAlert
        ? `Podjetje: ${payload.companyName}\nKontakt: ${payload.contactEmail}`
        : [
            "Spoštovani,",
            `prejeli smo vašo prijavo za partnersko sodelovanje (${payload.companyName}).`,
            "Naša ekipa bo pregledala vaše podatke in se vam oglasila v 1–2 delovnih dneh.",
          ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        payload.isAdminAlert
          ? [
              `Podjetje: <strong>${escapeHtml(payload.companyName)}</strong>`,
              `Kontakt: ${escapeHtml(payload.contactEmail)}`,
            ]
          : [
              "Spoštovani,",
              `Prejeli smo vašo prijavo za partnersko sodelovanje (<strong>${escapeHtml(payload.companyName)}</strong>).`,
              "Naša ekipa bo pregledala vaše podatke in se vam oglasila v 1–2 delovnih dneh.",
            ],
        undefined
      )

      return { subject, text, html }
    }

    case "account_deleted_gdpr": {
      const subject = "Potrdilo izbrisa računa (GDPR) — geopodatki.si"
      const text = [
        "Spoštovani,",
        `potrjujemo, da smo dne ${payload.deletedAtSl} trajno izbrisali vaš uporabniški račun (${payload.email}) ter povezane osebne podatke v skladu s 17. členom GDPR.`,
        "Računovodske listine se hranijo skladno z zakonskimi roki.",
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          "Spoštovani,",
          `Potrjujemo, da smo dne <strong>${escapeHtml(payload.deletedAtSl)}</strong> trajno izbrisali vaš uporabniški račun (${escapeHtml(payload.email)}) ter povezane osebne podatke v skladu s 17. členom GDPR.`,
          "Računovodske listine se hranijo skladno z zakonskimi roki.",
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "gz1c_decree_alert_confirmation": {
      const subject =
        "Potrdilo prijave na enkratno obvestilo GZ-1C — geopodatki.si"
      const parcelLine = payload.parcelRef
        ? `Referenca zemljišča: ${payload.parcelRef}`
        : null
      const text = [
        "Spoštovani,",
        "potrjujemo vašo prijavo na enkratno obvestilo ob objavi novele Gradbenega zakona (GZ-1C) v Uradnem listu RS in sprejemu uredbe o nadomestilu.",
        ...(parcelLine ? [parcelLine] : []),
        "To ni redno marketinško obvestilo (e-novice), temveč izključno enkratno informativno obvestilo na podlagi vašega soglasja.",
        `Upravljavec: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana (geopodatki.si). Referenca soglasja: ${payload.consentAuditId} (${payload.consentDateSl}).`,
        `Politika zasebnosti: ${payload.privacyUrl}`,
        `Odjava z enim klikom: ${payload.unsubscribeUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          "Spoštovani,",
          "Potrjujemo vašo prijavo na <strong>enkratno obvestilo</strong> ob objavi novele Gradbenega zakona (GZ-1C) v Uradnem listu RS in sprejemu uredbe o nadomestilu.",
          ...(parcelLine
            ? [
                `Referenca zemljišča: <strong>${escapeHtml(payload.parcelRef ?? "")}</strong>`,
              ]
            : []),
          "To <strong>ni</strong> redno marketinško obvestilo (e-novice), temveč izključno enkratno informativno obvestilo na podlagi vašega izrecnega soglasja.",
          `Upravljavec: <strong>ECO-VIVO d.o.o.</strong>, Krakovska ulica 35, 1000 Ljubljana (geopodatki.si).<br />Referenca soglasja: <code>${escapeHtml(payload.consentAuditId)}</code> · Datum: ${escapeHtml(payload.consentDateSl)}.`,
          `Več o obdelavi podatkov najdete v <a href="${escapeHtml(payload.privacyUrl)}" style="color:${EMAIL_PALETTE.primary};">politiki zasebnosti</a>.`,
          `Če obvestila ne želite več prejeti: <a href="${escapeHtml(payload.unsubscribeUrl)}" style="color:${EMAIL_PALETTE.primary};font-weight:600;">Odjava z enim klikom</a>.`,
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "admin_ops_alert": {
      const ts = payload.timestampSl ?? formatLjubljanaDateTime()
      const orderRef = payload.orderId
        ? formatShortOrderId(payload.orderId)
        : null
      const subject = `[OPS ALERT] ${payload.titleSl} — geopodatki.si`
      const text = [
        `Vrsta alarma: ${payload.alertKind}`,
        `Čas (Europe/Ljubljana): ${ts}`,
        orderRef ? `Naročilo: ${orderRef}` : "",
        payload.detailsSl,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          `Vrsta alarma: <code>${escapeHtml(payload.alertKind)}</code> · Čas: ${escapeHtml(ts)}`,
          ...(orderRef ? [`Naročilo: <strong>${orderRef}</strong>`] : []),
          escapeHtml(payload.detailsSl),
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "order_expired": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Predračun je potekel ${orderRef} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `predračun v znesku ${amount} za naročilo ${orderRef} je potekel.`,
        "Če naročilo še vedno želite dokončati, pripravite novo naročilo na geopodatki.si.",
        `Novo naročilo: ${payload.orderUrl}`,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Predračun v znesku <strong>${amount}</strong> za naročilo <strong>${orderRef}</strong> je potekel.`,
        "Če naročilo še vedno želite dokončati, pripravite novo naročilo.",
        ctaButtonHtml(payload.orderUrl, "Pripravite novo naročilo"),
      ])

      return { subject, text, html }
    }

    case "team_invite": {
      const subject = `Povabilo v ekipo podjetja ${payload.companyName} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `${payload.invitedBySl} vas vabi v ekipo podjetja ${payload.companyName} na geopodatki.si.`,
        `Povabilo sprejmete na povezavi: ${payload.inviteUrl}`,
        "Če povabila niste pričakovali, to sporočilo prezrite.",
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          "Spoštovani,",
          `${escapeHtml(payload.invitedBySl)} vas vabi v ekipo podjetja <strong>${escapeHtml(payload.companyName)}</strong> na geopodatki.si.`,
          ctaButtonHtml(payload.inviteUrl, "Sprejmite povabilo"),
          '<span style="font-size:12px;color:#5A6570;">Če povabila niste pričakovali, to sporočilo prezrite.</span>',
        ],
        undefined
      )

      return { subject, text, html }
    }

    case "credit_note": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const orderRef = formatShortOrderId(payload.orderId)
      const subject = `Dobropis ${payload.creditNoteNumber} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `za naročilo ${orderRef} smo izdali dobropis št. ${payload.creditNoteNumber} v znesku ${amount}.`,
        payload.reasonSl ? `Razlog: ${payload.reasonSl}` : "",
        `Dobropis in zgodovino naročil najdete v svojem računu: ${payload.accountUrl}`,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Za naročilo <strong>${orderRef}</strong> smo izdali dobropis št. <strong>${escapeHtml(payload.creditNoteNumber)}</strong> v znesku <strong>${amount}</strong>.`,
        ...(payload.reasonSl
          ? [`Razlog: ${escapeHtml(payload.reasonSl)}`]
          : []),
        ctaButtonHtml(payload.accountUrl, "Odprite svoj račun"),
      ])

      return { subject, text, html }
    }
  }
}
