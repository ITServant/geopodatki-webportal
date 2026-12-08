export type EmailTemplateKind =
  | "order_confirmed"
  | "order_sepa_instructions"
  | "order_sepa_paid"
  | "subscription_dunning"
  | "contact_received"
  | "account_deleted_gdpr"

export interface RenderedEmailTemplate {
  subject: string
  text: string
  html: string
}

export type EmailTemplatePayload =
  | {
      template: "order_confirmed"
      orderId: string
      amountEurCents: number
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
      template: "order_sepa_paid"
      orderId: string
      amountEurCents: number
      referenceSi00?: string | null
      accountUrl: string
    }
  | {
      template: "subscription_dunning"
      orderId: string
      stage: 1 | 2 | 3
      amountEurCents: number
      billingPortalUrl: string
    }
  | {
      template: "contact_received"
      senderName: string
      senderEmail: string
      topic: string
      messagePreview: string
      isAdminAlert?: boolean
    }
  | {
      template: "account_deleted_gdpr"
      email: string
      deletedAtSl: string
    }

const NON_VAT_FOOTER_SL = "Cena je končna. Nismo zavezanci za DDV."

function formatEurCentsSl(cents: number): string {
  const eur = cents / 100

  return `${eur.toFixed(2).replace(".", ",")} €`
}

function escapeHtml(raw: string): string {
  return raw.replaceAll("&", " in ").replaceAll("<", "(").replaceAll(">", ")")
}

function wrapHtmlEmail(title: string, bodyParagraphs: string[]): string {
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
    `<p style="margin:0;font-size:12px;color:#5a6570;">geopodatki.si · ${NON_VAT_FOOTER_SL}</p>`,
    "</div></body></html>",
  ].join("")
}

export function renderEmailTemplate(
  payload: EmailTemplatePayload
): RenderedEmailTemplate {
  switch (payload.template) {
    case "order_confirmed": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Potrdilo naročila ${payload.orderId.slice(0, 8)} — geopodatki.si`
      const lines = [
        "Spoštovani,",
        `vaše naročilo ${payload.orderId} v znesku ${amount} je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${payload.parcelLabel}.`
          : "Vaš dostop do naročenih vsebin je aktiven.",
        payload.pdfUrl ? `Prenos poročila PDF: ${payload.pdfUrl}` : "",
        payload.dxfUrl ? `Prenos vektorske skice DXF: ${payload.dxfUrl}` : "",
        payload.gpkgUrl
          ? `Prenos paketa GeoPackage GPKG: ${payload.gpkgUrl}`
          : "",
        NON_VAT_FOOTER_SL,
      ].filter(Boolean)

      const htmlParagraphs = [
        "Spoštovani,",
        `vaše naročilo <strong>${escapeHtml(payload.orderId)}</strong> v znesku <strong>${amount}</strong> je uspešno potrjeno.`,
        payload.parcelLabel
          ? `Obravnavana nepremičnina: ${escapeHtml(payload.parcelLabel)}.`
          : "Vaš dostop do naročenih vsebin je aktiven.",
      ]
      if (payload.pdfUrl) {
        htmlParagraphs.push(
          `Poročilo PDF: <a href="${escapeHtml(payload.pdfUrl)}">${escapeHtml(payload.pdfUrl)}</a>`
        )
      }
      if (payload.dxfUrl) {
        htmlParagraphs.push(
          `Vektorska skica DXF: <a href="${escapeHtml(payload.dxfUrl)}">${escapeHtml(payload.dxfUrl)}</a>`
        )
      }
      if (payload.gpkgUrl) {
        htmlParagraphs.push(
          `GeoPackage GPKG: <a href="${escapeHtml(payload.gpkgUrl)}">${escapeHtml(payload.gpkgUrl)}</a>`
        )
      }

      return {
        subject,
        text: lines.join("\n\n"),
        html: wrapHtmlEmail(subject, htmlParagraphs),
      }
    }

    case "order_sepa_instructions": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `Navodila za SEPA nakazilo (${payload.referenceSi00}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `za zaključitev naročila ${payload.orderId} vas prosimo, da izvedete SEPA nakazilo z naslednjimi podatki:`,
        `Prejemnik: ${payload.recipientName}`,
        `IBAN: ${payload.iban}`,
        `BIC: ${payload.bic}`,
        `Znesek: ${amount}`,
        `Sklic / referenca: ${payload.referenceSi00}`,
        `Rok plačila (15 dni): ${payload.dueDateSl}`,
        `Vsebina kode UPN / EPC QR:\n${payload.epcQrPayload}`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")

      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `za zaključitev naročila <strong>${escapeHtml(payload.orderId)}</strong> vas prosimo, da izvedete SEPA nakazilo:`,
        `Prejemnik: <strong>${escapeHtml(payload.recipientName)}</strong><br>IBAN: <strong>${escapeHtml(payload.iban)}</strong><br>BIC: <strong>${escapeHtml(payload.bic)}</strong><br>Znesek: <strong>${amount}</strong><br>Sklic: <strong>${escapeHtml(payload.referenceSi00)}</strong><br>Rok plačila: <strong>${escapeHtml(payload.dueDateSl)}</strong>`,
        `<pre style="background:#f7f5f0;padding:10px;border-radius:6px;font-size:12px;">${escapeHtml(payload.epcQrPayload)}</pre>`,
      ])

      return { subject, text, html }
    }

    case "order_sepa_paid": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const subject = `SEPA plačilo potrjeno (${payload.orderId.slice(0, 8)}) — geopodatki.si`
      const text = [
        "Spoštovani,",
        `prejeli smo vaše SEPA nakazilo v znesku ${amount} za naročilo ${payload.orderId}${payload.referenceSi00 ? ` (sklic ${payload.referenceSi00})` : ""}.`,
        `Vaš paket in prenosi so zdaj odklenjeni na strani: ${payload.accountUrl}`,
        `Potrdilo plačila: ${NON_VAT_FOOTER_SL}`,
      ].join("\n\n")

      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `prejeli smo vaše SEPA nakazilo v znesku <strong>${amount}</strong> za naročilo <strong>${escapeHtml(payload.orderId)}</strong>.`,
        `Vaš paket in prenosi so zdaj aktivni v uporabniškem računu: <a href="${escapeHtml(payload.accountUrl)}">${escapeHtml(payload.accountUrl)}</a>`,
      ])

      return { subject, text, html }
    }

    case "subscription_dunning": {
      const amount = formatEurCentsSl(payload.amountEurCents)
      const stageLabels: Record<1 | 2 | 3, string> = {
        1: "Prvo obvestilo (dan 0)",
        2: "Drugi opomnik (dan 3)",
        3: "Zadnji opomnik pred začasno prekinitvijo (dan 7)",
      }
      const subject = `${stageLabels[payload.stage]}: neuspelo plačilo naročnine — geopodatki.si`
      const text = [
        "Spoštovani,",
        `obračun vaše naročnine (${payload.orderId}) v znesku ${amount} ni uspel (${stageLabels[payload.stage]}).`,
        `Prosimo, posodobite plačilno sredstvo na portalu za obračunavanje: ${payload.billingPortalUrl}`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")

      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `obračun vaše naročnine (<strong>${escapeHtml(payload.orderId)}</strong>) v znesku <strong>${amount}</strong> ni uspel (${stageLabels[payload.stage]}).`,
        `Prosimo, posodobite plačilno sredstvo na <a href="${escapeHtml(payload.billingPortalUrl)}">portalu za obračunavanje</a>.`,
      ])

      return { subject, text, html }
    }

    case "contact_received": {
      if (payload.isAdminAlert) {
        const subject = `Novo kontaktno sporočilo: ${payload.topic} — geopodatki.si`
        const text = [
          `Prejeto novo kontaktno sporočilo od ${payload.senderName} (${payload.senderEmail}).`,
          `Tema: ${payload.topic}`,
          `Sporočilo:\n${payload.messagePreview}`,
        ].join("\n\n")
        const html = wrapHtmlEmail(subject, [
          `Pošiljatelj: <strong>${escapeHtml(payload.senderName)}</strong> (${escapeHtml(payload.senderEmail)})`,
          `Tema: <strong>${escapeHtml(payload.topic)}</strong>`,
          `Sporočilo: ${escapeHtml(payload.messagePreview)}`,
        ])

        return { subject, text, html }
      }

      const subject = "Potrdilo prejema vašega sporočila — geopodatki.si"
      const text = [
        `Spoštovani ${payload.senderName},`,
        `prejeli smo vaše sporočilo glede teme "${payload.topic}". Odgovorili vam bomo v najkrajšem možnem času.`,
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        `Spoštovani ${escapeHtml(payload.senderName)},`,
        `prejeli smo vaše sporočilo glede teme <strong>${escapeHtml(payload.topic)}</strong>. Odgovorili vam bomo v najkrajšem možnem času.`,
      ])

      return { subject, text, html }
    }

    case "account_deleted_gdpr": {
      const subject = "Potrdilo trajnega izbrisa računa (GDPR) — geopodatki.si"
      const text = [
        "Spoštovani,",
        `potrjujemo, da je bil vaš uporabniški račun (${payload.email}) dne ${payload.deletedAtSl} trajno izbrisan v skladu z uredbo GDPR.`,
        "Vsi aktivni ključi API, shranjene parcele in partnerske nastavitve so odstranjeni.",
        NON_VAT_FOOTER_SL,
      ].join("\n\n")
      const html = wrapHtmlEmail(subject, [
        "Spoštovani,",
        `potrjujemo, da je bil vaš uporabniški račun (<strong>${escapeHtml(payload.email)}</strong>) dne <strong>${escapeHtml(payload.deletedAtSl)}</strong> trajno izbrisan v skladu z uredbo GDPR.`,
        "Vsi aktivni ključi API, shranjene parcele in partnerske nastavitve so odstranjeni.",
      ])

      return { subject, text, html }
    }
  }
}
