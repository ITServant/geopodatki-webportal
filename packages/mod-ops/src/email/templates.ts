import { createHmac, timingSafeEqual } from "node:crypto"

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
  | "admin_ops_alert"

export interface RenderedEmailTemplate {
  subject: string
  text: string
  html: string
}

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
      pdfUrl?: string | null
      dxfUrl?: string | null
      gpkgUrl?: string | null
    }
  | {
      template: "order_confirmed_b2b"
      orderId: string
      amountEurCents: number
      companyName: string
      taxNumber: string
      parcelLabel?: string | null
      pdfUrl?: string | null
      dxfUrl?: string | null
      gpkgUrl?: string | null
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
      epcQrPayload: string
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
      template: "admin_ops_alert"
      alertKind:
        | "paid_order"
        | "eor_outage"
        | "sepa_mismatch"
        | "paid_no_artifact_sla"
      titleSl: string
      detailsSl: string
      orderId?: string | null
      timestampSl?: string | null
    }

const NON_VAT_FOOTER_SL = "Nismo zavezanci za DDV. Cena je končna."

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
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })

  return fmt.format(due)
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

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "(")
    .replaceAll(">", ")")
    .replaceAll('"', "'")
}

function ctaButtonHtml(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background-color:#0f7352;color:#ffffff;padding:11px 22px;border-radius:9999px;text-decoration:none;font-weight:600;font-size:14px;">${escapeHtml(label)}</a>`
}

function wrapHtmlEmail(
  title: string,
  bodyParagraphs: string[],
  includeVatFooter = true
): string {
  const body = bodyParagraphs
    .map((p) => `<p style="margin:0 0 12px;line-height:1.55;">${p}</p>`)
    .join("")

  return [
    "<!doctype html>",
    '<html lang="sl"><body style="font-family:sans-serif;color:#1b232b;background:#f7f5f0;padding:24px;">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2ddd5;border-radius:10px;padding:24px;">',
    `<h2 style="margin:0 0 16px;color:#0f7352;font-size:18px;">${escapeHtml(title)}</h2>`,
    body,
    '<hr style="border:none;border-top:1px solid #e2ddd5;margin:18px 0;">',
    `<p style="margin:0;font-size:12px;color:#5a6570;">geopodatki.si · ECO-VIVO d.o.o.${includeVatFooter ? ` · ${NON_VAT_FOOTER_SL}` : ""}</p>`,
    "</div></body></html>",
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
      ].join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          escapeHtml(greeting),
          "Za enoklikno prijavo v vaš račun geopodatki.si kliknite spodnji gumb:",
          ctaButtonHtml(payload.magicLinkUrl, "Prijavite se v račun"),
          `<span style="font-size:12px;color:#5a6570;">Povezava: ${escapeHtml(payload.magicLinkUrl)}</span>`,
        ],
        false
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
          `<span style="font-size:12px;color:#5a6570;">Povezava: ${escapeHtml(payload.magicLinkUrl)}</span>`,
        ],
        false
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
          `<span style="font-size:12px;color:#5a6570;">Če povezave ne morete klikniti, jo kopirajte v brskalnik: ${escapeHtml(payload.inviteUrl)}</span>`,
        ],
        false
      )

      return { subject, text, html }
    }

    case "order_confirmed":
    case "order_confirmed_b2c": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Potrdilo naročila ${payload.orderId.slice(0, 8)} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `Vaše naročilo ${payload.orderId} v znesku ${amount} je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${payload.parcelLabel}.`
          : "Vaš dostop do naročenih vsebin je aktiven.",
        payload.pdfUrl ? `Prenos poročila PDF: ${payload.pdfUrl}` : "",
        payload.dxfUrl ? `Prenos vektorske skice DXF: ${payload.dxfUrl}` : "",
        payload.gpkgUrl
          ? `Prenos paketa GeoPackage GPKG: ${payload.gpkgUrl}`
          : "",
        NON_VAT_FOOTER_SL,
      ]
        .filter(Boolean)
        .join("\n\n")

      const htmlParagraphs = [
        "Spoštovani,",
        `Vaše naročilo <strong>${escapeHtml(payload.orderId)}</strong> v znesku <strong>${amount}</strong> je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${escapeHtml(payload.parcelLabel)}.`
          : "Vaš dostop do naročenih vsebin je aktiven.",
      ]
      if (payload.pdfUrl) {
        htmlParagraphs.push(
          ctaButtonHtml(payload.pdfUrl, "Prenesite poročilo PDF")
        )
      }
      if (payload.dxfUrl) {
        htmlParagraphs.push(
          `Vektorska skica DXF: <a href="${escapeHtml(payload.dxfUrl)}">${escapeHtml(payload.dxfUrl)}</a>`
        )
      }
      if (payload.gpkgUrl) {
        htmlParagraphs.push(
          `Paket GeoPackage GPKG: <a href="${escapeHtml(payload.gpkgUrl)}">${escapeHtml(payload.gpkgUrl)}</a>`
        )
      }
      htmlParagraphs.push(NON_VAT_FOOTER_SL)

      return { subject, text, html: wrapHtmlEmail(subject, htmlParagraphs) }
    }

    case "order_confirmed_b2b": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Potrdilo poslovnega naročila ${payload.orderId.slice(0, 8)} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `Poslovno naročilo ${payload.orderId} za podjetje ${payload.companyName} (ID za DDV / DŠ: ${payload.taxNumber}) v znesku ${amount} je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${payload.parcelLabel}.`
          : "Vaš dostop do paketov je aktiven.",
        payload.pdfUrl ? `Prenos poročila PDF: ${payload.pdfUrl}` : "",
        payload.dxfUrl ? `Prenos vektorske skice DXF: ${payload.dxfUrl}` : "",
        payload.gpkgUrl
          ? `Prenos paketa GeoPackage GPKG: ${payload.gpkgUrl}`
          : "",
        NON_VAT_FOOTER_SL,
      ]
        .filter(Boolean)
        .join("\n\n")
      const htmlParagraphs = [
        "Spoštovani,",
        `Poslovno naročilo <strong>${escapeHtml(payload.orderId)}</strong> za podjetje <strong>${escapeHtml(payload.companyName)}</strong> (DŠ: ${escapeHtml(payload.taxNumber)}) v znesku <strong>${amount}</strong> je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${escapeHtml(payload.parcelLabel)}.`
          : "Vaš dostop do paketov je aktiven.",
        ...(payload.pdfUrl
          ? [ctaButtonHtml(payload.pdfUrl, "Prenesite poročilo PDF")]
          : []),
        ...(payload.dxfUrl
          ? [
              `Vektorska skica DXF: <a href="${escapeHtml(payload.dxfUrl)}">${escapeHtml(payload.dxfUrl)}</a>`,
            ]
          : []),
        ...(payload.gpkgUrl
          ? [
              `Paket GeoPackage GPKG: <a href="${escapeHtml(payload.gpkgUrl)}">${escapeHtml(payload.gpkgUrl)}</a>`,
            ]
          : []),
        NON_VAT_FOOTER_SL,
      ]

      return { subject, text, html: wrapHtmlEmail(subject, htmlParagraphs) }
    }

    case "order_sepa_instructions": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Navodila za SEPA plačilo (sklic ${payload.referenceSi00}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `za vaše naročilo ${payload.orderId} smo pripravili predračun za SEPA nakazilo (UPN).`,
        `Prejemnik: ${payload.recipientName}`,
        `IBAN: ${payload.iban} (BIC: ${payload.bic})`,
        `Znesek: ${amount}`,
        `Sklic: ${payload.referenceSi00}`,
        `Rok plačila (15 dni, Europe/Ljubljana): ${payload.dueDateSl}`,
        `EPC QR koda (besedilo):\n${payload.epcQrPayload}`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Za vaše naročilo <strong>${escapeHtml(payload.orderId)}</strong> smo pripravili navodila za SEPA plačilo (UPN):`,
        `Prejemnik: <strong>${escapeHtml(payload.recipientName)}</strong><br>IBAN: <strong>${escapeHtml(payload.iban)}</strong> (BIC: ${escapeHtml(payload.bic)})<br>Znesek: <strong>${amount}</strong><br>Sklic: <strong>${escapeHtml(payload.referenceSi00)}</strong><br>Rok plačila: <strong>${escapeHtml(payload.dueDateSl)}</strong>`,
        `EPC QR vsebina:<br><code style="font-size:11px;word-break:break-all;">${escapeHtml(payload.epcQrPayload)}</code>`,
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "order_sepa_reminder_day3": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Opomnik za SEPA plačilo (sklic ${payload.referenceSi00}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `prijazno vas opominjamo na odprti predračun za naročilo ${payload.orderId} v znesku ${amount}.`,
        `IBAN: ${payload.iban} · Sklic: ${payload.referenceSi00} · Rok plačila: ${payload.dueDateSl}.`,
        "Če ste plačilo že izvedli, to sporočilo prezrite.",
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Prijazno vas opominjamo na odprti SEPA predračun za naročilo <strong>${escapeHtml(payload.orderId)}</strong> v znesku <strong>${amount}</strong>.`,
        `IBAN: <strong>${escapeHtml(payload.iban)}</strong> · Sklic: <strong>${escapeHtml(payload.referenceSi00)}</strong> · Rok plačila: <strong>${escapeHtml(payload.dueDateSl)}</strong>`,
        "Če ste plačilo že izvedli, to sporočilo prezrite.",
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "order_sepa_paid": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `SEPA plačilo prejeto (${payload.orderId.slice(0, 8)}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `potrjujemo prejem vašega SEPA plačila v znesku ${amount} za naročilo ${payload.orderId}.`,
        payload.referenceSi00 ? `Sklic plačila: ${payload.referenceSi00}.` : "",
        `Do vaših dokumentov dostopate na: ${payload.accountUrl}`,
        NON_VAT_FOOTER_SL,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo prejem vašega SEPA plačila v znesku <strong>${amount}</strong> za naročilo <strong>${escapeHtml(payload.orderId)}</strong>.`,
        ...(payload.referenceSi00
          ? [
              `Sklic plačila: <strong>${escapeHtml(payload.referenceSi00)}</strong>`,
            ]
          : []),
        ctaButtonHtml(payload.accountUrl, "Odprite svoj račun"),
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "invoice_minimax_issued": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Izdani račun št. ${payload.invoiceNumber} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `za vaše naročilo ${payload.orderId} v znesku ${amount} smo izdali račun št. ${payload.invoiceNumber}.`,
        payload.eorCode ? `Oznaka EOR: ${payload.eorCode}` : "",
        `Račun lahko pregledate in prenesete na varni povezavi (veljavna 7 dni): ${payload.invoiceUrl}`,
        NON_VAT_FOOTER_SL,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Za vaše naročilo <strong>${escapeHtml(payload.orderId)}</strong> v znesku <strong>${amount}</strong> smo izdali račun št. <strong>${escapeHtml(payload.invoiceNumber)}</strong>.`,
        ...(payload.eorCode
          ? [`EOR potrdilo: <code>${escapeHtml(payload.eorCode)}</code>`]
          : []),
        ctaButtonHtml(payload.invoiceUrl, "Odprite in prenesite račun"),
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "order_refunded": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Potrdilo vračila kupnine (${payload.orderId.slice(0, 8)}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `potrjujemo vračilo zneska ${amount} za naročilo ${payload.orderId}.`,
        payload.reasonSl ? `Razlog: ${payload.reasonSl}` : "",
        "Sredstva bodo vidna na vašem plačilnem sredstvu v 3–5 delovnih dneh.",
        NON_VAT_FOOTER_SL,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo vračilo zneska <strong>${amount}</strong> za naročilo <strong>${escapeHtml(payload.orderId)}</strong>.`,
        ...(payload.reasonSl
          ? [`Razlog: ${escapeHtml(payload.reasonSl)}`]
          : []),
        "Sredstva bodo vidna na vašem plačilnem sredstvu v 3–5 delovnih dneh.",
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "subscription_activated": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Aktivacija poslovne naročnine ${payload.tierLabelSl} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `vaša poslovna naročnina ${payload.tierLabelSl} (${amount}) je aktivirana.`,
        `Mesečna kvota kreditov: ${String(payload.monthlyCredits)} poročil (brez prenosa v naslednji mesec).`,
        `Naročnino in prenose upravljate v portalu: ${payload.accountUrl}`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Vaša poslovna naročnina <strong>${escapeHtml(payload.tierLabelSl)}</strong> (${amount}) je aktivirana.`,
        `Mesečna kvota kreditov: <strong>${String(payload.monthlyCredits)} poročil</strong> (mesečna osvežitev, brez prenosa neporabljenih kreditov).`,
        ctaButtonHtml(payload.accountUrl, "Odprite poslovni račun"),
        NON_VAT_FOOTER_SL,
      ])

      return { subject, text, html }
    }

    case "subscription_dunning": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const ts = payload.timestampSl ?? formatLjubljanaDateTime()
      const stageTitles: Record<1 | 2 | 3, string> = {
        1: "Neuspešna bremenitev naročnine — prvi opomnik",
        2: "Drugi opomnik pred začasno omejitvijo dostopa",
        3: "Zadnji opomnik: naročnina bo preklicana",
      }
      const subject = `${stageTitles[payload.stage]} — geopodatki.si`
      const text = [
        "Spoštovani,",
        `ob ${ts} (Europe/Ljubljana) bremenitev vaše naročnine (${payload.orderId}) v znesku ${amount} ni uspela (opomnik ${String(payload.stage)}/3).`,
        `Prosimo, posodobite plačilno sredstvo na povezavi: ${payload.billingPortalUrl}`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Ob ${escapeHtml(ts)} (Europe/Ljubljana) bremenitev vaše naročnine (<strong>${escapeHtml(payload.orderId)}</strong>) v znesku <strong>${amount}</strong> ni uspela (opomnik ${String(payload.stage)}/3).`,
        ctaButtonHtml(payload.billingPortalUrl, "Posodobite plačilno sredstvo"),
        NON_VAT_FOOTER_SL,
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
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `Potrjujemo preklic vaše naročnine <strong>${escapeHtml(payload.tierLabelSl)}</strong>.`,
        `Dostop do vseh funkcij paketa ostaja aktiven do <strong>${escapeHtml(payload.accessUntilSl)}</strong>.`,
        ctaButtonHtml(payload.accountUrl, "Preglejte svoj račun"),
        NON_VAT_FOOTER_SL,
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
          false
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
        false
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
        false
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
        false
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
        false
      )

      return { subject, text, html }
    }

    case "admin_ops_alert": {
      const ts = payload.timestampSl ?? formatLjubljanaDateTime()
      const subject = `[OPS ALERT] ${payload.titleSl} — geopodatki.si`
      const text = [
        `Vrsta alarma: ${payload.alertKind}`,
        `Čas (Europe/Ljubljana): ${ts}`,
        payload.orderId ? `Naročilo: ${payload.orderId}` : "",
        payload.detailsSl,
      ]
        .filter(Boolean)
        .join("\n\n")
      const html = wrapHtmlEmail(
        subject,
        [
          `Vrsta alarma: <code>${escapeHtml(payload.alertKind)}</code> · Čas: ${escapeHtml(ts)}`,
          ...(payload.orderId
            ? [`Naročilo: <strong>${escapeHtml(payload.orderId)}</strong>`]
            : []),
          escapeHtml(payload.detailsSl),
        ],
        false
      )

      return { subject, text, html }
    }
  }
}
