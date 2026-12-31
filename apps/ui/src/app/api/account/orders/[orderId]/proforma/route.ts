import {
  ECO_VIVO_BENEFICIARY,
  ECO_VIVO_SEPA_BIC,
  ECO_VIVO_SEPA_IBAN,
  buildEpcQrPng,
  buildInvoicePdf,
  buildProformaPdf,
  formatLjubljanaDateSl,
  formatShortOrderId,
  lookupSkuLabelSl,
  proformaNumberFromReference,
  verifyInvoiceLinkToken,
} from "@itservant/mod-ops/email"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import { getSessionSSR } from "@/lib/auth"
import { getObjectBuffer, validatePdfBufferWithSha256 } from "@/lib/s3-storage"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await context.params
  const token = req.nextUrl.searchParams.get("token")?.trim() || ""
  const linkSecret =
    process.env.INVOICE_LINK_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    ""
  const hasValidSignedToken =
    Boolean(token && linkSecret) &&
    verifyInvoiceLinkToken(orderId, token, linkSecret)

  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id && !hasValidSignedToken) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const res = hasValidSignedToken
    ? await client.query(
        `SELECT o.order_id,
                o.user_id,
                o.claimed_user_id,
                o.payment_method,
                o.payment_state,
                o.payment_reference_rf,
                o.amount_charged_cents,
                o.billing_snapshot_json,
                o.acquisition->>'buyerEmail' AS buyer_email,
                o.created_at,
                pv.sku,
                COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                p.name_sl
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         LEFT JOIN pricing.product p ON p.sku = pv.sku
         WHERE o.order_id = $1
         LIMIT 1`,
        [orderId]
      )
    : await client.query(
        `SELECT o.order_id,
                o.user_id,
                o.claimed_user_id,
                o.payment_method,
                o.payment_state,
                o.payment_reference_rf,
                o.amount_charged_cents,
                o.billing_snapshot_json,
                o.acquisition->>'buyerEmail' AS buyer_email,
                o.created_at,
                pv.sku,
                COALESCE(ROUND(pv.amount * 100)::int, 0) AS unit_amount_cents,
                p.name_sl
         FROM ops.order_ext o
         LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
         LEFT JOIN pricing.product p ON p.sku = pv.sku
         WHERE o.order_id = $1
           AND (o.user_id = $2 OR o.claimed_user_id = $2)
         LIMIT 1`,
        [orderId, session?.user?.id ?? ""]
      )

  const order = res.rows[0] as
    | undefined
    | {
        order_id: string
        payment_method: string
        payment_state: string
        payment_reference_rf: string | null
        amount_charged_cents: number | null
        unit_amount_cents: number
        billing_snapshot_json: null | {
          legalName?: string | null
          taxNumber?: string | null
          address?: string | null
          postalCode?: string | null
          city?: string | null
        }
        buyer_email: string | null
        created_at: string
        sku: string | null
        name_sl: string | null
      }

  if (!order) {
    return NextResponse.json(
      { error: "Naročilo ni bilo najdeno." },
      { status: 404 }
    )
  }

  const isSepa =
    order.payment_method === "bank_transfer" ||
    order.payment_state === "awaiting_bank_transfer"

  const amountEurCents = Number(
    order.amount_charged_cents ?? order.unit_amount_cents ?? 0
  )
  const reference =
    order.payment_reference_rf?.trim() ||
    `RF00${order.order_id.replaceAll("-", "").slice(0, 12).toUpperCase()}`
  const orderShortId = formatShortOrderId(order.order_id)
  const proformaNumber = proformaNumberFromReference(reference, order.order_id)

  const createdDate = new Date(order.created_at)
  const dueDate = new Date(createdDate.getTime() + 15 * 24 * 60 * 60 * 1000)

  const configuredIban = process.env.SEPA_RECIPIENT_IBAN?.trim()
  if (process.env.NODE_ENV === "production" && !configuredIban) {
    return NextResponse.json(
      { error: "SEPA podatki za plačilo niso konfigurirani." },
      { status: 503 }
    )
  }
  const configuredBic = process.env.SEPA_RECIPIENT_BIC?.trim()
  const iban = configuredIban || ECO_VIVO_SEPA_IBAN
  const bic = configuredBic || ECO_VIVO_SEPA_BIC
  const recipientName =
    process.env.SEPA_RECIPIENT_NAME?.trim() || ECO_VIVO_BENEFICIARY

  const skuLabel =
    order.name_sl?.trim() ||
    (order.sku ? lookupSkuLabelSl(order.sku) : "Geopodatki storitev")

  if (order.payment_state === "paid") {
    let officialInvoice:
      | undefined
      | { invoice_number: string; pdf_object_key: string | null }
    try {
      const invRes = await client.query(
        `SELECT invoice_number, pdf_object_key
         FROM accounting.issued_invoice
         WHERE order_id = $1
           AND COALESCE(is_test_mode, false) = false
           AND credit_note_of IS NULL
         ORDER BY issued_at DESC
         LIMIT 1`,
        [order.order_id]
      )
      officialInvoice = invRes.rows[0] as
        | undefined
        | { invoice_number: string; pdf_object_key: string | null }
    } catch {
      officialInvoice = undefined
    }

    if (officialInvoice?.pdf_object_key) {
      const archivedBytes = await getObjectBuffer(
        officialInvoice.pdf_object_key
      )
      if (archivedBytes) {
        const check = validatePdfBufferWithSha256(archivedBytes)
        if (check.valid) {
          const safeFilename = officialInvoice.invoice_number.replaceAll(
            /[^A-Za-z0-9._-]/g,
            "_"
          )

          return new NextResponse(Buffer.from(archivedBytes), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `attachment; filename="racun-${safeFilename}.pdf"`,
              "Cache-Control": "private, no-store",
              "Referrer-Policy": "no-referrer",
              "X-Content-Type-Options": "nosniff",
            },
          })
        }
      }
    }

    const isLivePaymentMode =
      process.env.PAYMENT_MODE?.trim().toLowerCase() === "live"
    if (isLivePaymentMode) {
      const acceptHeader = req.headers.get("accept") ?? ""
      if (acceptHeader.includes("text/html")) {
        const html = `<!doctype html>
<html lang="sl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="refresh" content="30" />
  <title>Račun je v pripravi — geopodatki.si</title>
  <style>
    body{font-family:ui-sans-serif,system-ui,sans-serif;background:#f7f7f5;color:#18181b;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}
    .card{max-width:480px;background:#fff;border:1px solid #e4e4e7;border-radius:16px;padding:32px;box-shadow:0 4px 20px rgba(0,0,0,.04)}
    h1{font-size:20px;margin:0 0 12px}
    p{font-size:14px;line-height:1.6;color:#52525b;margin:0 0 20px}
    .actions{display:flex;gap:12px;flex-wrap:wrap}
    a,button{display:inline-block;padding:10px 16px;border-radius:10px;font-size:14px;font-weight:600;text-decoration:none;cursor:pointer;border:1px solid #d4d4d8;background:#fff;color:#18181b}
    .primary{background:#b4532a;border-color:#b4532a;color:#fff}
  </style>
</head>
<body>
  <div class="card">
    <h1>Uradni račun je še v pripravi</h1>
    <p>Vaše naročilo <strong>${orderShortId}</strong> je potrjeno in dostop je že aktiven. Uradni davčno potrjeni račun (PDF) se pravkar sinhronizira z računovodskim sistemom Minimax in vam ga bomo poslali po e-pošti v nekaj minutah.</p>
    <div class="actions">
      <button class="primary" onclick="location.reload()">Preveri znova</button>
      <a href="/racun">Nazaj na Moj račun</a>
    </div>
  </div>
</body>
</html>`

        return new NextResponse(html, {
          status: 202,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
          },
        })
      }

      return NextResponse.json(
        {
          error:
            "Uradni račun je še v pripravi oziroma arhiviranju. Poskusite znova čez nekaj trenutkov.",
        },
        { status: 503 }
      )
    }

    const invoiceNumber = proformaNumber.replace(/^PR-/, "R-")
    const { pdfBytes } = await buildInvoicePdf({
      documentNumber: invoiceNumber,
      orderId: order.order_id,
      orderShortId,
      issuedAtSl: formatLjubljanaDateSl(createdDate),
      buyerName: order.billing_snapshot_json?.legalName ?? undefined,
      buyerEmail: order.buyer_email ?? session?.user?.email ?? undefined,
      buyerAddress: order.billing_snapshot_json?.address ?? undefined,
      buyerPostalCode: order.billing_snapshot_json?.postalCode ?? undefined,
      buyerCity: order.billing_snapshot_json?.city ?? undefined,
      buyerTaxNumber: order.billing_snapshot_json?.taxNumber ?? undefined,
      reference,
      iban,
      bic,
      paymentMethod: order.payment_method,
      isPaid: true,
      items: [
        {
          labelSl: `${skuLabel} (${orderShortId})`,
          unitLabelSl: "kos",
          qty: 1,
          unitAmountEur: amountEurCents / 100,
        },
      ],
      amountEurCents,
    })

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="racun-${invoiceNumber}.pdf"`,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    })
  }

  if (!isSepa) {
    return NextResponse.json(
      { error: "Predračun je na voljo samo za neplačana SEPA naročila." },
      { status: 400 }
    )
  }

  let epcQrPng: Uint8Array | undefined
  try {
    const qr = await buildEpcQrPng({
      iban,
      bic,
      recipientName,
      amountEurCents,
      reference,
      infoLine2: "SEPA nakazilo na račun podjetja",
    })
    epcQrPng = qr.pngBytes
  } catch {
    // Non-fatal: proforma PDF still renders without QR
  }

  const { pdfBytes } = await buildProformaPdf({
    documentNumber: proformaNumber,
    orderId: order.order_id,
    orderShortId,
    issuedAtSl: formatLjubljanaDateSl(createdDate),
    dueAtSl: formatLjubljanaDateSl(dueDate),
    buyerName: order.billing_snapshot_json?.legalName ?? undefined,
    buyerEmail: order.buyer_email ?? session?.user?.email ?? undefined,
    buyerAddress: order.billing_snapshot_json?.address ?? undefined,
    buyerPostalCode: order.billing_snapshot_json?.postalCode ?? undefined,
    buyerCity: order.billing_snapshot_json?.city ?? undefined,
    buyerTaxNumber: order.billing_snapshot_json?.taxNumber ?? undefined,
    reference,
    iban,
    bic,
    items: [
      {
        labelSl: `${skuLabel} (${orderShortId})`,
        unitLabelSl: "kos",
        qty: 1,
        unitAmountEur: amountEurCents / 100,
      },
    ],
    amountEurCents,
    epcQrPng,
  })

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="predracun-${proformaNumber}.pdf"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
