import { NextResponse, type NextRequest } from "next/server"

import {
  suppressUnsubscribedEmail,
  verifyUnsubscribeToken,
} from "@/lib/email-unsubscribe"
import { getEnvVar } from "@/lib/env-vars"

export const dynamic = "force-dynamic"

const SUCCESS_MESSAGE_SL =
  "Odjava je uspela. Vaš e-poštni naslov je odstranjen s seznama za enkratno obvestilo GZ-1C."

const SUCCESS_HEADING_SL = "Uspešno ste se odjavili od obvestila GZ-1C"

const INVALID_TOKEN_MESSAGE_SL =
  "Neveljavna ali potekla povezava za odjavo. Če potrebujete pomoč, nam pišite na podpora@geopodatki.si."

function renderUnsubscribeHtml(opts: {
  title: string
  heading: string
  message: string
  ok: boolean
  badgeLabel?: string
  confirmToken?: string | null
}): string {
  const accent = opts.confirmToken ? "#9a3412" : opts.ok ? "#166534" : "#9a3412"
  const bgBadge = opts.confirmToken
    ? "#ffedd5"
    : opts.ok
      ? "#dcfce7"
      : "#ffedd5"
  const escape = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")

  const badgeText =
    opts.badgeLabel ?? (opts.ok ? "Odjava potrjena" : "Odjava ni uspela")

  const confirmForm = opts.confirmToken
    ? `<form method="POST" action="/api/email/unsubscribe" style="margin:0 0 20px;">
      <input type="hidden" name="token" value="${escape(opts.confirmToken)}" />
      <input type="hidden" name="view" value="html" />
      <button type="submit" style="display:inline-block;padding:10px 22px;border:none;border-radius:999px;background:#c8431a;color:#ffffff;font-size:14px;font-weight:600;cursor:pointer;">Potrdi odjavo</button>
    </form>`
    : ""

  return `<!doctype html>
<html lang="sl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${escape(opts.title)} | geopodatki.si</title>
</head>
<body style="margin:0;padding:32px 16px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f7f4ee;color:#1f2937;">
  <main style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:28px;">
    <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:${bgBadge};color:${accent};font-size:12px;font-weight:600;margin-bottom:12px;">
      ${escape(badgeText)}
    </div>
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">${escape(opts.heading)}</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#4b5563;">${escape(opts.message)}</p>
    ${confirmForm}
    <p style="margin:0 0 16px;">
      <a href="/legalizacija" style="display:inline-block;padding:8px 16px;border-radius:999px;border:1px solid #d1d5db;color:#1f2937;text-decoration:none;font-size:13px;font-weight:600;">Nazaj na legalizacijo</a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">
      Upravljavec podatkov: ECO-VIVO d.o.o., Krakovska ulica 35, 1000 Ljubljana (geopodatki.si).
      <a href="/zasebnost" style="color:#b45309;font-weight:600;">Politika zasebnosti</a>
    </p>
  </main>
</body>
</html>`
}

function htmlResponse(html: string, status: number): NextResponse {
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  })
}

/**
 * Email-scanner-safe GET handler for GZ-1C unsubscribe links.
 * Never mutates DB state on GET; renders a Slovenian confirmation page with a
 * POST action button (`Potrdi odjavo`).
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() ?? null
  const payload = verifyUnsubscribeToken(token)

  if (!payload || !token) {
    return htmlResponse(
      renderUnsubscribeHtml({
        title: "Povezava za odjavo ni veljavna",
        heading: "Povezava za odjavo ni veljavna",
        message: INVALID_TOKEN_MESSAGE_SL,
        ok: false,
      }),
      400
    )
  }

  return htmlResponse(
    renderUnsubscribeHtml({
      title: "Potrditev odjave od obvestila GZ-1C",
      heading: "Potrditev odjave od obvestila GZ-1C",
      message: `Za dokončno odjavo e-poštnega naslova ${payload.email} od enkratnega obvestila ob uveljavitvi uredbe GZ-1C kliknite gumb spodaj.`,
      ok: true,
      badgeLabel: "Potrebna potrditev",
      confirmToken: token,
    }),
    200
  )
}

interface ParsedUnsubscribeRequest {
  token: string | null
  redirect: boolean
  viewHtml: boolean
}

async function parseUnsubscribeRequest(
  req: NextRequest
): Promise<ParsedUnsubscribeRequest> {
  const fromQuery = req.nextUrl.searchParams.get("token")?.trim()
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? ""

  try {
    if (contentType.includes("application/json")) {
      const body = (await req.json()) as { token?: unknown }
      const token =
        typeof body.token === "string" && body.token.trim().length > 0
          ? body.token.trim()
          : (fromQuery ?? null)

      return { token, redirect: false, viewHtml: false }
    }

    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const formData = await req.formData()
      const tokenVal = formData.get("token")
      const token =
        typeof tokenVal === "string" && tokenVal.trim().length > 0
          ? tokenVal.trim()
          : (fromQuery ?? null)

      return {
        token,
        redirect: formData.get("redirect") === "1",
        viewHtml: formData.get("view") === "html",
      }
    }
  } catch {
    return { token: fromQuery ?? null, redirect: false, viewHtml: false }
  }

  return { token: fromQuery ?? null, redirect: false, viewHtml: false }
}

/**
 * GDPR unsubscribe endpoint supporting both:
 * - RFC 8058 one-click (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`) returning JSON
 * - Browser confirmation form POSTs (`redirect=1` -> 303 to `/sl/odjava?status=done`, `view=html` -> HTML confirmation)
 */
export async function POST(req: NextRequest) {
  const { token, redirect, viewHtml } = await parseUnsubscribeRequest(req)
  const payload = verifyUnsubscribeToken(token)

  if (!payload) {
    if (redirect) {
      return NextResponse.redirect(
        new URL("/sl/odjava?status=error", req.nextUrl.origin),
        { status: 303 }
      )
    }
    if (viewHtml) {
      return htmlResponse(
        renderUnsubscribeHtml({
          title: "Povezava za odjavo ni veljavna",
          heading: "Povezava za odjavo ni veljavna",
          message: INVALID_TOKEN_MESSAGE_SL,
          ok: false,
        }),
        400
      )
    }

    return NextResponse.json(
      { ok: false, error: INVALID_TOKEN_MESSAGE_SL },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    if (redirect) {
      return NextResponse.redirect(
        new URL("/sl/odjava?status=error", req.nextUrl.origin),
        { status: 303 }
      )
    }
    if (viewHtml) {
      return htmlResponse(
        renderUnsubscribeHtml({
          title: "Napaka pri odjavi",
          heading: "Odjave trenutno ni bilo mogoče obdelati",
          message:
            "Strežniška konfiguracija baze manjka. Pišite nam na podpora@geopodatki.si.",
          ok: false,
        }),
        500
      )
    }

    return NextResponse.json(
      { ok: false, error: "Strežniška konfiguracija baze manjka." },
      { status: 500 }
    )
  }

  const suppressed = await suppressUnsubscribedEmail(dbUrl, payload.email)
  if (!suppressed) {
    if (redirect) {
      return NextResponse.redirect(
        new URL("/sl/odjava?status=error", req.nextUrl.origin),
        { status: 303 }
      )
    }
    if (viewHtml) {
      return htmlResponse(
        renderUnsubscribeHtml({
          title: "Napaka pri odjavi",
          heading: "Odjave trenutno ni bilo mogoče zabeležiti",
          message:
            "Prosimo, poskusite znova čez nekaj trenutkov ali nam pišite na podpora@geopodatki.si.",
          ok: false,
        }),
        500
      )
    }

    return NextResponse.json(
      { ok: false, error: "Odjave trenutno ni bilo mogoče zabeležiti." },
      { status: 500 }
    )
  }

  if (redirect) {
    return NextResponse.redirect(
      new URL("/sl/odjava?status=done", req.nextUrl.origin),
      { status: 303 }
    )
  }

  if (viewHtml) {
    return htmlResponse(
      renderUnsubscribeHtml({
        title: SUCCESS_HEADING_SL,
        heading: SUCCESS_HEADING_SL,
        message: SUCCESS_MESSAGE_SL,
        ok: true,
      }),
      200
    )
  }

  return NextResponse.json(
    {
      ok: true,
      email: payload.email,
      scope: payload.scope,
      message: SUCCESS_MESSAGE_SL,
    },
    { status: 200 }
  )
}
