import { randomBytes } from "node:crypto"

import { executeModOpsCommand } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"
import {
  renderDirectEmailHtml,
  sendAndLogDirectEmail,
} from "@/lib/resend-mailer"

const OfferCreateSchema = z.object({
  companyId: z.string().uuid().optional().nullable(),
  fursTaxId: z.string().trim().min(6).max(32).optional().nullable(),
  sku: z.string().min(1),
  quantity: z.number().int().positive().default(1),
  customNote: z.string().max(500).optional(),
  validDays: z.number().int().min(1).max(90).default(15),
  recipientEmail: z.string().trim().email().max(200).optional().nullable(),
  sendEmail: z.boolean().optional().default(false),
})

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP is not configured" },
      { status: 503 }
    )
  }

  const parsed = OfferCreateSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid offer payload", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const body = parsed.data
  const actorId = auth.actor ?? "operator"
  const token = randomBytes(16).toString("hex")

  let resolvedCompanyId: string | null = body.companyId ?? null
  if (!resolvedCompanyId && body.fursTaxId) {
    const cleanTax = body.fursTaxId.replaceAll(/\s+/g, "").replace(/^SI/i, "")
    const existing = await sql.query<{ id: string }>(
      `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
      [cleanTax]
    )
    resolvedCompanyId = existing.rows[0]?.id ?? null
    if (!resolvedCompanyId) {
      const fursRes = await sql.query<{
        tax_id: string
        registration_no: string | null
        name: string
        name_normalized: string
        address: string | null
        postal_code: string | null
        city: string | null
        legal_form: string | null
        is_vat_payer: boolean
      }>(
        `SELECT tax_id, registration_no, name, name_normalized, address, postal_code, city, legal_form, is_vat_payer
         FROM ops.furs_registry
         WHERE tax_id = $1
         LIMIT 1`,
        [cleanTax]
      )
      const furs = fursRes.rows[0]
      if (furs) {
        const ins = await sql.query<{ id: string }>(
          `INSERT INTO ops.company (
             legal_name, normalized_name, tax_number, is_vat_payer,
             registration_number, legal_form, address, postal_code, city,
             country_code, status, source
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'SI', 'verified', 'prs_public')
           ON CONFLICT (country_code, tax_number) WHERE tax_number IS NOT NULL DO NOTHING
           RETURNING id`,
          [
            furs.name,
            furs.name_normalized,
            furs.tax_id,
            furs.is_vat_payer,
            furs.registration_no,
            furs.legal_form,
            furs.address,
            furs.postal_code,
            furs.city,
          ]
        )
        resolvedCompanyId = ins.rows[0]?.id ?? null
        if (!resolvedCompanyId) {
          const recheck = await sql.query<{ id: string }>(
            `SELECT id FROM ops.company WHERE country_code = 'SI' AND tax_number = $1 LIMIT 1`,
            [cleanTax]
          )
          resolvedCompanyId = recheck.rows[0]?.id ?? null
        }
      }
    }
  }

  const offerRes = await sql.query<{ id: string }>(
    `INSERT INTO ops.offer (token, company_id, status, valid_until, created_by)
     VALUES ($1, $2, 'sent', now() + ($3 || ' days')::interval, $4)
     RETURNING id`,
    [token, resolvedCompanyId, String(body.validDays), actorId]
  )

  const offerId = offerRes.rows[0]?.id
  if (offerId) {
    await sql.query(
      `INSERT INTO ops.offer_line (offer_id, price_version_id, quantity, custom_note)
       SELECT $1, pv.id, $2, $3
       FROM pricing.price_version pv
       WHERE pv.sku = $4
       ORDER BY pv.effective_from DESC
       LIMIT 1`,
      [offerId, body.quantity, body.customNote ?? null, body.sku]
    )
  }

  await executeModOpsCommand(sql, {
    commandName: "offer.create",
    idempotencyKey: `offer:${token}`,
    actorId,
    actorRole: "Operator",
    payload: { offerId, token, sku: body.sku, quantity: body.quantity },
  })

  const appPublicUrl = (
    process.env.APP_PUBLIC_URL ?? "https://geopodatki.si"
  ).replace(/\/$/, "")
  const offerUrl = `${appPublicUrl}/ponudba/${token}`

  let emailSent = false
  let emailError: string | null = null
  if (body.sendEmail && body.recipientEmail) {
    const emailSubject = `Ponudba Geopodatki.si (${body.sku})`
    const noteLine = body.customNote?.trim()
      ? `\n\nOpomba: ${body.customNote.trim()}`
      : ""
    const emailText = `Pozdravljeni,\n\npripravili smo vam ponudbo za paket ${body.sku} (količina: ${String(body.quantity)}). Ponudba velja ${String(body.validDays)} dni.${noteLine}\n\nPovezava do ponudbe: ${offerUrl}\n\nLep pozdrav,\nEkipa Geopodatki.si`
    const emailResult = await sendAndLogDirectEmail(sql, {
      to: body.recipientEmail,
      subject: emailSubject,
      text: emailText,
      html: renderDirectEmailHtml({
        subject: emailSubject,
        bodyText: `Pozdravljeni,\n\npripravili smo vam ponudbo za paket ${body.sku} (količina: ${String(body.quantity)}). Ponudba velja ${String(body.validDays)} dni.${noteLine}`,
        ctaLabel: "Odpri ponudbo",
        ctaUrl: offerUrl,
      }),
      template: "custom_offer_link",
      dedupeScope: `offer_email:${offerId ?? token}`,
      fromOverride: "Geopodatki.si <podpora@geopodatki.si>",
      replyTo: "podpora@geopodatki.si",
    })
    emailSent = emailResult.sent
    emailError = emailResult.error
  }

  return NextResponse.json({
    offerId,
    token,
    offerUrl,
    emailSent,
    emailError,
  })
}
