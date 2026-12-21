function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

/**
 * Branded Magic Link email template for geopodatki.si / ECO-VIVO d.o.o.
 * Keeps copy clean (no literal "(/racun)" path leak in user-facing text).
 */
export function buildBrandedMagicLinkEmail(safeUrl: string): {
  subject: string
  html: string
  text: string
} {
  const subject = "Prijava v vaš račun geopodatki.si"
  const escapedUrl = escapeHtmlAttr(safeUrl)
  const text = [
    "Spoštovani,",
    "Za enoklikno prijavo v vaš račun na geopodatki.si uporabite spodnjo povezavo:",
    safeUrl,
    "Povezava je veljavna 15 minut. Če prijave niste zahtevali vi, to sporočilo prezrite.",
    "geopodatki.si · ECO-VIVO d.o.o.",
  ].join("\n\n")

  const html = [
    "<!doctype html>",
    '<html lang="sl">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>',
    '<body style="margin:0;padding:0;background:#FAFAF9;font-family:sans-serif;color:#0F172A;">',
    '<div style="background:#FAFAF9;padding:24px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;border-collapse:collapse;"><tr><td>',
    '<div style="background:#C8431A;border-radius:12px 12px 0 0;padding:18px 24px;">',
    '<p style="margin:0;color:#FFFFFF;font-size:18px;font-weight:700;letter-spacing:0.2px;"><a href="https://geopodatki.si" style="color:#FFFFFF;text-decoration:none;">geopodatki.si</a></p>',
    "</div>",
    '<div style="background:#FFFFFF;border:1px solid #E2E8F0;border-top:none;border-radius:0 0 12px 12px;padding:24px;">',
    '<h2 style="margin:0 0 12px;color:#0F172A;font-size:18px;">Enoklikna prijava v geopodatki.si</h2>',
    '<p style="margin:0 0 16px;line-height:1.55;font-size:14px;color:#334155;">Za neposreden dostop do vašega računa, naročil in predračunov kliknite spodnji gumb:</p>',
    `<p style="margin:24px 0;"><a href="${escapedUrl}" style="display:inline-block;background-color:#A83612;color:#FFFFFF;padding:12px 24px;border-radius:9999px;text-decoration:none;font-size:14px;font-weight:600;">Odprite moj račun</a></p>`,
    '<p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">Povezava je veljavna 15 minut. Če prijave niste zahtevali vi, to sporočilo prezrite.</p>',
    "</div>",
    '<p style="margin:14px 4px 0;font-size:12px;color:#5A6570;line-height:1.6;">geopodatki.si · ECO-VIVO d.o.o.</p>',
    "</td></tr></table>",
    "</div>",
    "</body></html>",
  ].join("")

  return { subject, html, text }
}
